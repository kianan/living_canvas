import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { deletionPreview } from "../src/shared/me.js";
import type { DrawingStore } from "./types.js";
import type { createMemoryMembershipStore } from "./membershipStore.js";
import type { SupabaseStore } from "./supabaseStore.js";

const rows = z.array(z.object({ id: z.uuid(), protected: z.boolean() }));
export interface DeletionStore {
  owned(user: string): Promise<z.infer<typeof rows>>;
  count(id: string): Promise<number>;
  clear(user: string, id: string, expected: number): Promise<void>;
  removeTank(user: string, id: string): Promise<void>;
  removeMember(user: string): Promise<void>;
}

export async function preview(store: DeletionStore, user: string) {
  const owned = rows.parse(await store.owned(user));
  const targets: { id: string; count: number }[] = [];
  const hash = createHash("sha256").update(user);
  let drawings = 0;
  // Bound parallel Storage reads independently of the account list limit.
  for (let offset = 0; offset < owned.length; offset += 10) {
    const page = owned.slice(offset, offset + 10);
    const counts = await Promise.all(
      page.map((tank) => (tank.protected ? 0 : store.count(tank.id))),
    );
    for (const [index, tank] of page.entries()) {
      const count = z.int().nonnegative().parse(counts[index]);
      hash.update(JSON.stringify([tank.id, tank.protected, count]));
      if (!tank.protected) targets.push({ id: tank.id, count });
      drawings += count;
    }
  }
  const summary = deletionPreview.parse({
    aquariums: targets.length,
    drawings,
    protected: owned.length - targets.length,
    version: hash.digest("hex"),
  });
  return { targets, summary };
}

export async function deleteAccount(
  store: DeletionStore,
  user: string,
  version: string,
) {
  const { targets, summary } = await preview(store, user);
  if (version !== summary.version) return false;
  for (const { id, count } of targets) await store.clear(user, id, count);
  for (const { id } of targets) {
    if ((await store.count(id)) !== 0) throw new Error("Drawings remain");
    await store.removeTank(user, id);
  }
  if ((await store.owned(user)).some((row) => row.protected !== true))
    throw new Error("Aquariums remain");
  // lc_tanks.owner ON DELETE SET NULL detaches protected tanks.
  await store.removeMember(user);
  return true;
}

export function supabaseDeletion(
  client: SupabaseClient,
  drawings: SupabaseStore,
): DeletionStore {
  return {
    async owned(user) {
      const all: z.infer<typeof rows> = [];
      for (;;) {
        const query = client
          .from("lc_tanks")
          .select("id,protected")
          .eq("owner", user)
          .order("id")
          .limit(100);
        if (all.length) query.gt("id", all[all.length - 1].id);
        const page = rows.parse((await query.throwOnError()).data);
        if (!page.length) return all;
        all.push(...page);
      }
    },
    count: (id) => drawings.count(id),
    async clear(user, id, expected) {
      await drawings.removeOldest(id, 0, async (total) => {
        if (total !== expected) throw new Error("Drawing count changed");
        const { data } = await client
          .from("lc_tanks")
          .select("id,owner,protected")
          .eq("id", id)
          .eq("owner", user)
          .eq("protected", false)
          .single()
          .throwOnError();
        if (data?.id !== id || data.owner !== user || data.protected !== false)
          throw new Error("Cannot confirm ownership and protection");
      });
    },
    async removeTank(user, id) {
      await client
        .from("lc_tanks")
        .delete()
        .eq("id", id)
        .eq("owner", user)
        .eq("protected", false)
        .select("id")
        .single()
        .throwOnError();
    },
    async removeMember(user) {
      await client
        .from("lc_members")
        .delete()
        .eq("user_id", user)
        .throwOnError();
    },
  };
}

export function memoryDeletion(
  membership: ReturnType<typeof createMemoryMembershipStore>,
  drawings: DrawingStore,
): DeletionStore {
  const { tanks, dates, members } = membership;
  function check(user: string, id: string) {
    const tank = tanks.get(id);
    if (tank?.owner !== user || tank.protected !== false)
      throw new Error("Ownership changed");
  }
  return {
    async owned(user) {
      return [...tanks]
        .filter(([, tank]) => tank.owner === user)
        .map(([id, tank]) => ({ id, protected: tank.protected }));
    },
    count: (id) => drawings.count(id),
    async clear(user, id, expected) {
      if ((await drawings.count(id)) !== expected)
        throw new Error("Drawing count changed");
      check(user, id);
      await drawings.removeOldest(id, 0);
    },
    async removeTank(user, id) {
      check(user, id);
      tanks.delete(id);
      dates.delete(id);
    },
    async removeMember(user) {
      for (const tank of tanks.values())
        if (tank.owner === user) tank.owner = null;
      members.delete(user);
    },
  };
}
