import { z } from "zod";
import { isValidSessionId } from "./session.js";

export const tankId = z.string().refine(isValidSessionId).toLowerCase();
export const registration = z.strictObject({ s: tankId, key: z.uuidv4() });
export const registered = z.strictObject({ ok: z.literal(true) });
export const tankPlan = z.strictObject({
  maxAnimals: z.int().min(1).max(40),
  types: z.array(z.string()).nullable(),
});
export type TankPlan = z.infer<typeof tankPlan>;
