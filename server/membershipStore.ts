import type { SupabaseClient } from "@supabase/supabase-js";
import type { TankPlan } from "../src/shared/tank.js";
import { inputs, planOfTank, unlimited, type PlanInputs } from "./plans.js";

export interface MembershipStore {
  plan(id: string): Promise<TankPlan>;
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

export function createSupabaseMembershipStore(
  client: SupabaseClient,
): MembershipStore {
  return {
    plan(id) {
      return bounded(async (signal) => {
        const { data, error } = await client
          .rpc("lc_plan_inputs", { tank_id: id })
          .abortSignal(signal)
          .retry(false);
        return error ? unlimited : planOfTank(inputs.parse(data));
      }, unlimited);
    },
    register(id, keyHash) {
      return bounded(async (signal) => {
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

export function createMemoryMembershipStore() {
  const tanks = new Map<
    string,
    NonNullable<PlanInputs["tank"]> & { key_hash: string | null }
  >();
  const members = new Map<string, NonNullable<PlanInputs["member"]>>();
  return {
    tanks,
    members,
    limitsOn: false,
    plans: [
      { id: "guest", max_animals: 5, max_types: 10, can_choose: false },
      { id: "member", max_animals: 10, max_types: 15, can_choose: false },
      { id: "premium", max_animals: 40, max_types: 25, can_choose: true },
    ],
    async plan(id: string) {
      const tank = tanks.get(id) ?? null;
      const member = tank?.owner ? (members.get(tank.owner) ?? null) : null;
      return planOfTank({
        limitsOn: this.limitsOn,
        plans: this.plans,
        tank,
        member,
      });
    },
    async register(id: string, keyHash: string) {
      if (!tanks.has(id)) {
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
