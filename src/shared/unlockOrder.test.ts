import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { membershipThemeSchema } from "./types";

it("unlocks each aquarium template exactly once in plan order, fish-basic first", () => {
  const manifest = membershipThemeSchema.parse(
    JSON.parse(readFileSync("public/themes/aquarium/theme.json", "utf8")),
  );
  const order = manifest.unlockOrder;
  expect(order).toHaveLength(25);
  expect(order[0]).toBe("fish-basic");
  expect([...order].sort()).toEqual([...manifest.templates].sort());
  expect(new Set(order).size).toBe(order.length);
  for (const unlockOrder of [
    undefined,
    order.slice(1),
    [...order, order[0]],
    [...order].reverse(),
    [...order.slice(0, -1), order[1]],
    [...order.slice(0, -1), "unknown"],
  ]) {
    expect(
      membershipThemeSchema.safeParse({ ...manifest, unlockOrder }).success,
    ).toBe(false);
  }
});
