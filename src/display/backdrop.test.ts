import { statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import aquarium from "../../public/themes/aquarium/theme.json";
import { themeManifestSchema } from "../shared/types";
import {
  backdropCrop,
  nextBackdrop,
  readBackdrop,
  saveBackdrop,
} from "./backdrop";

const theme = themeManifestSchema.parse(aquarium);
const [lagoon] = theme.backdrops!;
const candy = theme.backdrops!.find((item) => item.id === "candy")!;

describe("backdrop manifest", () => {
  it("keeps the original Blue lagoon first", () => {
    expect(lagoon).toEqual({
      id: "lagoon",
      name: "Blue lagoon",
      top: "#1b7fbd",
      bottom: "#08294d",
      scenery: ["rays", "floor", "seaweed", "bubbles"],
    });
    expect(theme.background).toEqual({
      top: lagoon.top,
      bottom: lagoon.bottom,
    });
    expect(theme.scenery).toEqual(lagoon.scenery);
    expect(candy.image).toBe("candy.webp");
  });
  it("has eight backdrops, and every picture is there and small enough", () => {
    expect(theme.backdrops!.map((item) => item.id)).toEqual([
      "lagoon",
      "reef",
      "wreck",
      "ice",
      "space",
      "candy",
      "bowl",
      "sunset",
    ]);
    for (const { image } of theme.backdrops!.slice(1)) {
      const file = new URL(
        `../../public/themes/aquarium/backdrops/${image}`,
        import.meta.url,
      );
      expect(statSync(file).size, image).toBeLessThanOrEqual(250_000);
    }
  });
  it("allows a legacy theme without a list", () => {
    const legacy = themeManifestSchema.parse({
      ...aquarium,
      backdrops: undefined,
    });
    expect(readBackdrop(legacy, storage(null))).toMatchObject({
      ...legacy.background,
      scenery: legacy.scenery,
    });
  });
  it("rejects empty lists, duplicates, invalid colors and unsafe filenames", () => {
    for (const backdrops of [
      [],
      [lagoon, lagoon],
      [{ ...candy, top: "pink" }],
      [{ ...candy, palette: { bubbleRim: "#00000g" } }],
      [{ ...candy, image: "../candy.webp" }],
      [{ ...candy, image: "candy.png" }],
    ]) {
      expect(
        themeManifestSchema.safeParse({ ...theme, backdrops }).success,
      ).toBe(false);
    }
  });
});

function storage(value: string | null) {
  return {
    getItem: (key: string) => (key === "lc.backdrop" ? value : null),
    setItem(key: string, next: string) {
      if (key === "lc.backdrop") value = next;
    },
  };
}

it("restores a known choice and defaults for missing, broken or unavailable storage", () => {
  const store = storage(null);
  saveBackdrop(store, candy);
  expect(readBackdrop(theme, store)).toEqual(candy);
  for (const raw of [null, "{", "null", '{"id":"unknown"}', "42"]) {
    expect(readBackdrop(theme, storage(raw))).toEqual(lagoon);
  }
  const blocked = () => {
    throw new Error("blocked");
  };
  const unavailable = { getItem: blocked, setItem: blocked };
  saveBackdrop(unavailable, candy);
  expect(readBackdrop(theme, unavailable)).toEqual(lagoon);
});

it("cycles in order, starting at the first for unknown ids", () => {
  const ids = ["lagoon", "reef", "ice"];
  expect(nextBackdrop(ids, "lagoon")).toBe("reef");
  expect(nextBackdrop(ids, "ice")).toBe("lagoon");
  expect(nextBackdrop(ids, "missing")).toBe("lagoon");
});

it.each([
  [16, 9],
  [4, 3],
  [21, 9],
  [9, 16],
])("covers %i:%i with a bottom-aligned undistorted crop", (w, h) => {
  const { x, y, width, height } = backdropCrop(16 / 9, w / h);
  expect((width * 16) / (height * 9)).toBeCloseTo(w / h);
  expect(x).toBeGreaterThanOrEqual(0);
  expect(x * 2 + width).toBeCloseTo(1);
  expect(y).toBe(0);
  expect(Math.max(width, height)).toBe(1);
  expect(Math.min(width, height)).toBeGreaterThan(0);
});
