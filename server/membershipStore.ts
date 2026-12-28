import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { inputs, planSnapshot, type PlanInputs } from "./plans.js";
import { ensureMember, verifyUser } from "./meHandler.js";
import { createMemoryStore } from "./memoryStore.js";
import { createSupabaseStore } from "./supabaseStore.js";
import type { DrawingStore } from "./types.js";

type DrawingCounter = Pick<DrawingStore, "count">;

async function registrationState(
  id: string,
  exists: boolean,
  drawings: DrawingCounter,
) {
  if (exists) return "existing";
  return (await drawings.count(id)) === 0 ? "new" : "legacy";
}

const hour = 3600000;

export interface MembershipStore {
  verify(token: string): Promise<string | null>;
  claim(id: string, hash: string | null, user: string): Promise<boolean>;
  // null means unlimited, undefined means the lookup failed.
  plan(id: string): Promise<ReturnType<typeof planSnapshot> | undefined>;
  register(id: string, keyHash: string): Promise<boolean>;
}

// Bound the whole operation even if a transport ignores cancellation.
async function bounded<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  fallback: T,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<T>((resolve) => {
    timer = setTimeout(() => {
      resolve(fallback);
      controller.abort();
    }, 1500);
  });
  try {
    return await Promise.race([operation(controller.signal), deadline]);
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

const protectionRows = z
  .array(z.strictObject({ protected: z.boolean() }))
  .max(1);

type RemovalPolicy = "allow" | "keep" | "unknown";

// Only an explicit false permits deletion. An empty result is a legacy tank.
export function removalPolicy(
  read: (signal: AbortSignal) => Promise<unknown>,
): Promise<RemovalPolicy> {
  return bounded<RemovalPolicy>(async (signal) => {
    const rows = protectionRows.parse(await read(signal));
    return rows[0]?.protected === false ? "allow" : "keep";
  }, "unknown");
}

export function createSupabaseMembershipStore(
  client: SupabaseClient,
): MembershipStore {
  const drawings = createSupabaseStore(client.storage);
  async function state(id: string, signal?: AbortSignal) {
    const query = client.from("lc_tanks").select("id").eq("id", id);
    if (signal) query.abortSignal(signal);
    query.retry(false);
    const { data } = await query.maybeSingle().throwOnError();
    return registrationState(id, data !== null, drawings);
  }
  return {
    verify: (token) => verifyUser(client, token),
    async claim(id, hash, user) {
      if (hash) {
        const status = await state(id);
        if (status === "legacy") return false;
        await ensureMember(client, user);
        if (status === "new") {
          // Insert new tanks with their owner. Never replace an existing key.
          await client
            .from("lc_tanks")
            .upsert(
              { id, key_hash: hash, owner: user },
              { onConflict: "id", ignoreDuplicates: true },
            )
            .throwOnError();
        }
        // Postgres rechecks both predicates after waiting for a concurrent writer.
        await client
          .from("lc_tanks")
          .update({ owner: user })
          .eq("id", id)
          .is("owner", null)
          .eq("key_hash", hash)
          .throwOnError();
      }
      const { data } = await client
        .from("lc_tanks")
        .select("last_used_at")
        .eq("id", id)
        .eq("owner", user)
        .maybeSingle()
        .throwOnError();
      if (!data) return false;
      const now = Date.now();
      if (Date.parse(data.last_used_at) <= now - hour) {
        await client
          .from("lc_tanks")
          .update({ last_used_at: new Date(now).toISOString() })
          .eq("id", id)
          .eq("owner", user)
          .lte("last_used_at", new Date(now - hour).toISOString())
          .throwOnError();
      }
      return true;
    },
    plan(id) {
      return bounded(async (signal) => {
        const { data, error } = await client
          .rpc("lc_plan_inputs", { tank_id: id })
          .abortSignal(signal)
          .retry(false);
        return error ? undefined : planSnapshot(inputs.parse(data));
      }, undefined);
    },
    register(id, keyHash) {
      return bounded(async (signal) => {
        if ((await state(id, signal)) !== "new") return true;
        signal.throwIfAborted();
        const { error } = await client
          .from("lc_tanks")
          .upsert(
            { id, key_hash: keyHash },
            { onConflict: "id", ignoreDuplicates: true },
          )
          .abortSignal(signal)
          .retry(false);
        return !error;
      }, false);
    },
  };
}

export function createMemoryMembershipStore(
  drawings: DrawingCounter = createMemoryStore(),
) {
  const tanks = new Map<
    string,
    NonNullable<PlanInputs["tank"]> & { key_hash: string | null }
  >();
  const dates = new Map<string, { createdAt: string; lastUsedAt: string }>();
  const members = new Map<string, NonNullable<PlanInputs["member"]>>();
  return {
    tanks,
    dates,
    async verify(token: string) {
      if (token === "pretend-access") return "pretend-member";
      return /^pretend-access-[a-f0-9-]{36}$/.test(token)
        ? token.slice(15)
        : null;
    },
    async claim(id: string, hash: string | null, user: string) {
      if (hash && !tanks.has(id)) await this.register(id, hash);
      const tank = tanks.get(id);
      if (!tank) return false;
      if (!members.has(user)) members.set(user, { plan: "member" });
      if (tank.owner === null && hash && hash === tank.key_hash)
        tank.owner = user;
      if (tank.owner !== user) return false;
      const date = dates.get(id);
      if (date && Date.parse(date.lastUsedAt) <= Date.now() - hour)
        date.lastUsedAt = new Date().toISOString();
      return true;
    },
    members,
    limitsOn: false,
    plans: [
      { id: "guest", max_animals: 5, max_types: 10, can_choose: false },
      { id: "member", max_animals: 10, max_types: 15, can_choose: false },
      { id: "premium", max_animals: 40, max_types: 25, can_choose: true },
    ],
    testLimits: new Map<string, number>(),
    async plan(id: string) {
      const tank = tanks.get(id) ?? null;
      const member = tank?.owner ? (members.get(tank.owner) ?? null) : null;
      // Per-tank overrides keep concurrent fake-server tests isolated.
      const max = this.testLimits.get(id);
      return planSnapshot({
        limitsOn: this.limitsOn || max !== undefined,
        plans: this.plans.map((row) =>
          row.id === "guest" && max !== undefined
            ? { ...row, max_animals: max }
            : row,
        ),
        tank,
        member,
      });
    },
    async register(id: string, keyHash: string) {
      const status = await registrationState(id, tanks.has(id), drawings);
      if (status === "new" && !tanks.has(id)) {
        const now = new Date().toISOString();
        dates.set(id, { createdAt: now, lastUsedAt: now });
        tanks.set(id, {
          owner: null,
          protected: false,
          animals: null,
          key_hash: keyHash,
        });
      }
      return true;
    },
  };
}
