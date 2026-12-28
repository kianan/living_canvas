import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { membershipThemeSchema } from "../shared/types";
import { availableTypes, fetchTypes, startupTypes } from "./availableTypes";

const theme = membershipThemeSchema.parse(
  JSON.parse(readFileSync("public/themes/aquarium/theme.json", "utf8")),
);
const guest = theme.templates.filter((id) =>
  theme.unlockOrder.slice(0, 10).includes(id),
);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each([
  ["guest", 10],
  ["member", 15],
  ["premium", 25],
  ["protected", null],
  ["oversized", 100],
] as const)(
  "keeps %s cards in theme order and ignores unknown ids",
  (_, count) => {
    const types =
      count === null ? null : [...theme.unlockOrder.slice(0, count), "unknown"];
    const cards = availableTypes(theme, types);
    expect(cards).toHaveLength(Math.min(count ?? 25, 25));
    expect(cards).toEqual(
      theme.templates.filter((id) => !types || types.includes(id)),
    );
  },
);

it("isolates cached plans by tank and keeps the last answer through a database outage", async () => {
  vi.stubEnv("VITE_TRANSPORT", "cloud");
  const cache = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => cache.get(key),
    setItem: (key: string, value: string) => cache.set(key, value),
  });
  const member = { maxAnimals: 10, types: theme.unlockOrder.slice(0, 15) };
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(Response.json(member))
      .mockResolvedValueOnce(
        Response.json(
          { maxAnimals: 40, types: null },
          { headers: { "X-Plan-Unavailable": "1" } },
        ),
      ),
  );
  const cards = await fetchTypes(theme, "a");
  expect(cards).toHaveLength(15);
  expect(startupTypes(theme, "b")).toEqual(guest);
  expect(await fetchTypes(theme, "a")).toEqual(guest);
  expect(startupTypes(theme, "a")).toEqual(cards);
});
