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
  expect(await fetchTypes(theme, "a")).toEqual(cards);
  expect(startupTypes(theme, "a")).toEqual(cards);
});

const protectedPlan = JSON.stringify({ maxAnimals: 40, types: null });

function stubPlanStorage(saved: string | null) {
  vi.stubGlobal("localStorage", {
    getItem: () => saved,
    setItem: (_key: string, value: string) => {
      saved = value;
    },
  });
}

it.each([
  ["protected", protectedPlan, theme.templates],
  ["missing", null, guest],
] as const)(
  "falls back after three seconds with a %s plan",
  async (_, saved, expected) => {
    stubPlanStorage(saved);
    vi.useFakeTimers();
    try {
      vi.stubGlobal(
        "fetch",
        (_url: string, { signal }: RequestInit) =>
          new Promise<Response>((_, reject) => {
            signal!.addEventListener("abort", () => reject(signal!.reason));
          }),
      );
      const cards = fetchTypes(theme, "a");
      await vi.advanceTimersByTimeAsync(3000);
      expect(await cards).toEqual(expected);
    } finally {
      vi.useRealTimers();
    }
  },
);

it("offers guest cards when the saved plan is broken and the network fails", async () => {
  stubPlanStorage("{");
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
  expect(await fetchTypes(theme, "a")).toEqual(guest);
});

it.each([
  ["failed", new Response(null, { status: 503 })],
  ["unreadable", new Response("{")],
  ["invalid", Response.json({ types: [] })],
] as const)(
  "keeps protected cards after a %s response",
  async (_, response) => {
    stubPlanStorage(protectedPlan);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
    expect(await fetchTypes(theme, "a")).toEqual(theme.templates);
  },
);

it("uses and saves a good guest answer over a protected plan", async () => {
  vi.stubEnv("VITE_TRANSPORT", "cloud");
  stubPlanStorage(protectedPlan);
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(Response.json({ maxAnimals: 5, types: guest })),
  );
  expect(await fetchTypes(theme, "a")).toEqual(guest);
  expect(JSON.parse(localStorage.getItem("lc.colorPlan.a")!)).toEqual({
    maxAnimals: 5,
    types: guest,
  });
  expect(startupTypes(theme, "a")).toEqual(guest);
});
