import { z } from "zod";
import { tankId } from "./tank.js";

export const me = z.strictObject({
  plan: z.enum(["member", "premium"]),
  canChoose: z.boolean(),
  maxChoice: z.int().min(1).max(40),
  tanks: z
    .array(
      z.strictObject({
        id: tankId,
        animals: z.int().min(1).max(40).nullable(),
        count: z.int().nonnegative(),
        createdAt: z.iso.datetime({ offset: true }),
        lastUsedAt: z.iso.datetime({ offset: true }),
      }),
    )
    .max(20),
});

export const deletionPreview = z.strictObject({
  aquariums: z.int().nonnegative(),
  drawings: z.int().nonnegative(),
  protected: z.int().nonnegative(),
  version: z.string().regex(/^[a-f0-9]{64}$/),
});
export const deleted = z.strictObject({ deleted: z.literal(true) });
