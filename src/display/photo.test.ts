import { expect, it } from "vitest";
import { photoFileName } from "./photo";

it.each([
  ["  Nemo's   Lagoon  ", "nemos-lagoon"],
  ["Némo’s Café 2", "nemos-cafe-2"],
  ["海洋馆", "aquarium"],
  ["🐠🌊", "aquarium"],
  ["Blue🐟Sea", "blue-sea"],
  ["", "aquarium"],
])("names a PNG for %j using the local calendar date", (name, slug) => {
  expect(photoFileName(name, new Date(2026, 11, 27))).toBe(
    `${slug}-2026-12-27.png`,
  );
});

it("pads single-digit months and days", () => {
  expect(photoFileName("Reef", new Date(2026, 0, 2))).toBe(
    "reef-2026-01-02.png",
  );
});
