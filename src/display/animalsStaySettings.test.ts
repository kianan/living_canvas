import { describe, expect, it, vi } from "vitest";
import {
  ANIMALS_STAY_STORAGE_KEY,
  createAnimalsStaySettingsStore,
  DEFAULT_ANIMALS_STAY_SETTINGS,
  getAnimalsStayDurationMs,
  loadAnimalsStaySettings,
  type SettingsStorage,
} from "./settings";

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

describe("animalsStay settings", () => {
  it('defaults to "full" (Until the tank is full) and maps all five choices to durations', () => {
    const storage = createMemoryStorage();
    const store = createAnimalsStaySettingsStore(storage);

    expect(store.get()).toEqual(DEFAULT_ANIMALS_STAY_SETTINGS);
    expect(store.get().animalsStay).toBe("full");
    expect(getAnimalsStayDurationMs("full")).toBeNull();
    expect(getAnimalsStayDurationMs(5)).toBe(5 * 60_000);
    expect(getAnimalsStayDurationMs(15)).toBe(15 * 60_000);
    expect(getAnimalsStayDurationMs(30)).toBe(30 * 60_000);
    expect(getAnimalsStayDurationMs(60)).toBe(60 * 60_000);
  });

  it("saves updates, notifies onChange listeners, and reloads from storage", () => {
    const storage = createMemoryStorage();
    const store = createAnimalsStaySettingsStore(storage);
    const listener = vi.fn();
    store.onChange(listener);

    store.update({ animalsStay: 5 });
    expect(store.get()).toEqual({ animalsStay: 5 });
    expect(listener).toHaveBeenCalledWith(
      { animalsStay: 5 },
      { animalsStay: "full" },
    );

    const reloaded = createAnimalsStaySettingsStore(storage);
    expect(reloaded.get()).toEqual({ animalsStay: 5 });
  });

  it("falls back to default for broken JSON or unknown choices and handles throwing storage", () => {
    for (const raw of [
      "{bad",
      JSON.stringify({ animalsStay: 10 }),
      JSON.stringify({ animalsStay: "5" }),
      JSON.stringify({ animalsStay: null }),
    ]) {
      const storage = createMemoryStorage({
        [ANIMALS_STAY_STORAGE_KEY]: raw,
      });
      expect(loadAnimalsStaySettings(storage)).toEqual({
        animalsStay: "full",
      });
    }

    const throwingStorage: SettingsStorage = {
      getItem(): string | null {
        throw new Error("blocked");
      },
      setItem(): void {
        throw new Error("blocked");
      },
    };
    const store = createAnimalsStaySettingsStore(throwingStorage);
    expect(store.get()).toEqual({ animalsStay: "full" });
    store.update({ animalsStay: 30 });
    expect(store.get()).toEqual({ animalsStay: 30 });
  });
});
