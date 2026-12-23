import { describe, expect, it } from "vitest";
import {
  createReleasedStore,
  MAX_RELEASED_IDS_PER_TANK,
  MAX_RELEASED_TANKS,
  RELEASED_IDS_STORAGE_KEY,
} from "./releasedStore";
import type { SettingsStorage } from "./settings";

function createMemoryStorage(
  initial: Record<string, string> = {},
): SettingsStorage & { values: Map<string, string> } {
  const values = new Map<string, string>(Object.entries(initial));
  return {
    values,
    getItem(key: string): string | null {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      values.set(key, value);
    },
  };
}

describe("releasedStore", () => {
  it("remembers released ids per tank and reloads them from storage", () => {
    const storage = createMemoryStorage();
    const store = createReleasedStore({ storage });

    store.add("tank-a", "fish-1");
    store.add("tank-a", ["fish-2", "fish-3"]);
    store.add("tank-b", "fish-9");

    expect(store.has("tank-a", "fish-1")).toBe(true);
    expect(store.has("tank-a", "fish-2")).toBe(true);
    expect(store.has("tank-a", "fish-9")).toBe(false);
    expect(store.has("tank-b", "fish-9")).toBe(true);
    expect(store.has("tank-b", "fish-1")).toBe(false);

    const reloaded = createReleasedStore({ storage });
    expect(reloaded.getIds("tank-a")).toEqual(["fish-1", "fish-2", "fish-3"]);
    expect(reloaded.getIds("tank-b")).toEqual(["fish-9"]);
    expect(reloaded.tankCount()).toBe(2);
  });

  it("enforces at most 500 ids per tank by dropping the oldest ids", () => {
    const storage = createMemoryStorage();
    const store = createReleasedStore({ storage });

    const ids = Array.from(
      { length: MAX_RELEASED_IDS_PER_TANK + 15 },
      (_, i) => `fish-${i + 1}`,
    );
    store.add("tank-1", ids);

    expect(store.getIds("tank-1")).toHaveLength(MAX_RELEASED_IDS_PER_TANK);
    expect(store.has("tank-1", "fish-1")).toBe(false);
    expect(store.has("tank-1", "fish-15")).toBe(false);
    expect(store.has("tank-1", "fish-16")).toBe(true);
    expect(store.has("tank-1", `fish-${MAX_RELEASED_IDS_PER_TANK + 15}`)).toBe(
      true,
    );

    // Reloading preserves the capped 500 newest ids.
    const reloaded = createReleasedStore({ storage });
    expect(reloaded.getIds("tank-1")).toHaveLength(MAX_RELEASED_IDS_PER_TANK);
    expect(reloaded.has("tank-1", "fish-15")).toBe(false);
    expect(reloaded.has("tank-1", "fish-16")).toBe(true);
  });

  it("enforces at most 5 tanks by dropping the least recently used tank", () => {
    const storage = createMemoryStorage();
    const store = createReleasedStore({ storage });

    for (let i = 1; i <= MAX_RELEASED_TANKS; i += 1) {
      store.add(`tank-${i}`, `fish-${i}`);
    }
    expect(store.tankCount()).toBe(MAX_RELEASED_TANKS);

    // Touch tank-1 so tank-2 becomes the oldest tank.
    store.add("tank-1", "fish-1-extra");

    // Adding a 6th tank evicts tank-2, keeping tank-1 and tank-3..6.
    store.add("tank-6", "fish-6");
    expect(store.tankCount()).toBe(MAX_RELEASED_TANKS);
    expect(store.has("tank-2", "fish-2")).toBe(false);
    expect(store.has("tank-1", "fish-1")).toBe(true);
    expect(store.has("tank-1", "fish-1-extra")).toBe(true);
    expect(store.has("tank-6", "fish-6")).toBe(true);

    // Empty adds do not evict existing tanks.
    store.add("tank-empty", []);
    expect(store.tankCount()).toBe(MAX_RELEASED_TANKS);
    expect(store.has("tank-3", "fish-3")).toBe(true);

    const reloaded = createReleasedStore({ storage });
    expect(reloaded.tankCount()).toBe(MAX_RELEASED_TANKS);
    expect(reloaded.has("tank-2", "fish-2")).toBe(false);
    expect(reloaded.has("tank-6", "fish-6")).toBe(true);
  });

  it("recovers cleanly from broken JSON, wrong shapes, and oversized persisted entries", () => {
    for (const raw of ["{broken-json", "", "null", "[]", "42", '"hello"', "{}"]) {
      const storage = createMemoryStorage({
        [RELEASED_IDS_STORAGE_KEY]: raw,
      });
      const store = createReleasedStore({ storage });
      expect(store.tankCount()).toBe(0);
      expect(store.has("tank-a", "fish-1")).toBe(false);
    }

    const oversizedIds = Array.from({ length: 520 }, (_, i) => `id-${i}`);
    const storage = createMemoryStorage({
      [RELEASED_IDS_STORAGE_KEY]: JSON.stringify({
        tanks: [
          null,
          42,
          { sessionId: 123, ids: ["bad"] },
          { sessionId: "tank-bad-ids", ids: "not-an-array" },
          { sessionId: "tank-0", ids: ["old-0"] },
          { sessionId: "tank-1", ids: ["a", 99, "", null, "b", "a"] },
          { sessionId: "tank-2", ids: ["c"] },
          { sessionId: "tank-3", ids: ["d"] },
          { sessionId: "tank-4", ids: ["e"] },
          { sessionId: "tank-5", ids: oversizedIds },
        ],
      }),
    });

    const store = createReleasedStore({ storage });
    expect(store.tankCount()).toBe(MAX_RELEASED_TANKS);
    expect(store.has("tank-0", "old-0")).toBe(false);
    expect(store.getIds("tank-1")).toEqual(["b", "a"]);
    expect(store.getIds("tank-5")).toHaveLength(MAX_RELEASED_IDS_PER_TANK);
    expect(store.has("tank-5", "id-19")).toBe(false);
    expect(store.has("tank-5", "id-20")).toBe(true);
  });

  it("keeps remembering released ids in memory when storage throws (blocked storage)", () => {
    const blockedStorage: SettingsStorage = {
      getItem(): string | null {
        throw new Error("localStorage blocked");
      },
      setItem(): void {
        throw new Error("localStorage blocked");
      },
    };

    const store = createReleasedStore({ storage: blockedStorage });
    expect(store.tankCount()).toBe(0);

    expect(() => store.add("tank-blocked", ["fish-1", "fish-2"])).not.toThrow();
    expect(store.has("tank-blocked", "fish-1")).toBe(true);
    expect(store.has("tank-blocked", "fish-2")).toBe(true);
    expect(store.has("tank-blocked", "fish-3")).toBe(false);
  });
});
