import { unlockOrder } from "./unlockOrder.js";
import { z } from "zod";
import type { TankPlan } from "../src/shared/tank.js";

export const inputs = z.object({
  limitsOn: z.boolean(),
  tank: z
    .object({
      protected: z.boolean(),
      owner: z.string().nullable(),
      animals: z.int().nullable(),
    })
    .nullable(),
  member: z.object({ plan: z.string() }).nullable(),
  plans: z.array(
    z.object({
      id: z.string(),
      max_animals: z.int(),
      max_types: z.int(),
      can_choose: z.boolean(),
    }),
  ),
});
export type PlanInputs = z.infer<typeof inputs>;

export const unlimited: TankPlan = { maxAnimals: 40, types: null };

function clamp(value: number, max: number): number {
  return Math.max(1, Math.min(value, max));
}

export function planOfTank({
  limitsOn,
  tank,
  member,
  plans,
}: PlanInputs): TankPlan {
  if (!limitsOn || !tank || tank.protected || !unlockOrder) return unlimited;
  const id = tank.owner === null ? "guest" : member?.plan;
  if (id !== "guest" && id !== "member" && id !== "premium") return unlimited;
  const plan = plans.find((row) => row.id === id);
  if (!plan) return unlimited;

  const cap = clamp(plan.max_animals, 40);
  const maxAnimals =
    tank.owner && plan.can_choose && tank.animals !== null
      ? clamp(tank.animals, cap)
      : cap;
  const count = clamp(plan.max_types, 100);
  return {
    maxAnimals,
    types: count >= unlockOrder.length ? null : unlockOrder.slice(0, count),
  };
}

// Keep the legacy list size distinct from an active premium plan at 40.
export function planSnapshot(input: PlanInputs) {
  const plan = planOfTank(input);
  if (plan === unlimited) return null;
  const member = input.plans.find((row) => row.id === "member");
  const signInMax =
    input.tank?.owner === null && member ? clamp(member.max_animals, 40) : null;
  return { plan, signInMax };
}
