import { describe, expect, it, vi } from "vitest";
import {
  createProtectSettingsStore,
  DEFAULT_PROTECT_SETTINGS,
  loadProtectSettings,
  parseProtectSettings,
  PROTECT_STORAGE_KEY,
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

describe("protect setting", () => {
  it("defaults to off when storage is empty without writing", () => {
    const storage = createMemoryStorage();
    const store = createProtectSettingsStore(storage);

    expect(store.get()).toEqual(DEFAULT_PROTECT_SETTINGS);
    expect(store.get().protect).toBe(false);
    expect(storage.values.size).toBe(0);
  });

  it("saves on/off updates to storage, reloads them, notifies listeners, and resets", () => {
    const storage = createMemoryStorage();
    const store = createProtectSettingsStore(storage);
    const listener = vi.fn();
    const unsubscribe = store.onChange(listener);

    // Updating to the same value does not notify or write.
    store.update({ protect: false });
    expect(listener).not.toHaveBeenCalled();

    const protectedState = store.update({ protect: true });
    expect(protectedState).toEqual({ protect: true });
    expect(store.get()).toEqual({ protect: true });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({ protect: true }, { protect: false });

    const persisted = storage.values.get(PROTECT_STORAGE_KEY);
    expect(persisted).toBeDefined();
    expect(JSON.parse(persisted ?? "")).toEqual({ protect: true });

    const reloaded = createProtectSettingsStore(storage);
    expect(reloaded.get()).toEqual({ protect: true });

    const reset = store.reset();
    expect(reset).toEqual({ protect: false });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(loadProtectSettings(storage)).toEqual({ protect: false });

    unsubscribe();
    store.update({ protect: true });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("falls back to off for broken JSON, wrong types, and old keys", () => {
    for (const raw of [
      "{not-valid-json",
      "",
      "null",
      "[]",
      "false",
      "0",
      '"on"',
    ]) {
      const storage = createMemoryStorage({ [PROTECT_STORAGE_KEY]: raw });
      expect(loadProtectSettings(storage)).toEqual({ protect: false });
    }

    for (const badValue of ["true", "false", 0, 1, null, [], { protected: true }]) {
      expect(parseProtectSettings({ protect: badValue })).toEqual({
        protect: false,
      });
    }

    // Old/unknown keys are ignored while a valid protect value is kept.
    const legacyStorage = createMemoryStorage({
      [PROTECT_STORAGE_KEY]: JSON.stringify({
        protect: true,
        legacyConfirmSeconds: 4,
      }),
    });
    expect(loadProtectSettings(legacyStorage)).toEqual({ protect: true });
  });

  it("works in memory when storage throws (blocked localStorage)", () => {
    const throwingStorage: SettingsStorage = {
      getItem(): string | null {
        throw new Error("storage blocked");
      },
      setItem(): void {
        throw new Error("storage blocked");
      },
    };

    const store = createProtectSettingsStore(throwingStorage);
    expect(store.get()).toEqual({ protect: false });

    const listener = vi.fn();
    store.onChange(listener);

    expect(store.update({ protect: true })).toEqual({ protect: true });
    expect(store.get()).toEqual({ protect: true });
    expect(listener).toHaveBeenCalledWith({ protect: true }, { protect: false });
  });
});
