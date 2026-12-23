import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  createDisplaySettingsStore,
  createSettingsStore,
  DEFAULT_DISPLAY_SETTINGS,
  DISPLAY_SETTINGS_STORAGE_KEY,
  loadDisplaySettings,
  MAX_AQUARIUM_NAME_LENGTH,
  parseDisplaySettings,
  parseSettingsObject,
  resolveAquariumHeading,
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

describe("display settings defaults and saving", () => {
  it("returns default settings when storage is empty", () => {
    const storage = createMemoryStorage();
    const store = createDisplaySettingsStore(storage);

    expect(store.get()).toEqual(DEFAULT_DISPLAY_SETTINGS);
    expect(store.get().aquariumName).toBe("");
    expect(storage.values.size).toBe(0);
  });

  it("saves updates to storage and reloads them in a new store", () => {
    const storage = createMemoryStorage();
    const store = createDisplaySettingsStore(storage);

    const updated = store.update({ aquariumName: "Nemo's Lagoon" });
    expect(updated).toEqual({ aquariumName: "Nemo's Lagoon" });
    expect(store.get()).toEqual({ aquariumName: "Nemo's Lagoon" });

    const persisted = storage.values.get(DISPLAY_SETTINGS_STORAGE_KEY);
    expect(persisted).toBeDefined();
    expect(JSON.parse(persisted ?? "")).toEqual({
      aquariumName: "Nemo's Lagoon",
    });

    const reloaded = createDisplaySettingsStore(storage);
    expect(reloaded.get()).toEqual({ aquariumName: "Nemo's Lagoon" });
  });

  it("accepts a name of exactly 30 characters and falls back on longer stored names", () => {
    const exactMax = "a".repeat(MAX_AQUARIUM_NAME_LENGTH);
    const tooLong = "a".repeat(MAX_AQUARIUM_NAME_LENGTH + 1);

    expect(parseDisplaySettings({ aquariumName: exactMax })).toEqual({
      aquariumName: exactMax,
    });
    expect(parseDisplaySettings({ aquariumName: tooLong })).toEqual({
      aquariumName: "",
    });
  });

  it("notifies onChange listeners only when values change and supports unsubscribing", () => {
    const storage = createMemoryStorage();
    const store = createDisplaySettingsStore(storage);
    const listener = vi.fn();

    const unsubscribe = store.onChange(listener);

    store.update({ aquariumName: "" });
    expect(listener).not.toHaveBeenCalled();

    store.update({ aquariumName: "Coral Cove" });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(
      { aquariumName: "Coral Cove" },
      { aquariumName: "" },
    );

    store.update({ aquariumName: "Coral Cove" });
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    store.update({ aquariumName: "Deep Blue" });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("resets settings back to defaults", () => {
    const storage = createMemoryStorage();
    const store = createDisplaySettingsStore(storage);
    const listener = vi.fn();

    store.update({ aquariumName: "Reef" });
    store.onChange(listener);

    const resetResult = store.reset();
    expect(resetResult).toEqual(DEFAULT_DISPLAY_SETTINGS);
    expect(listener).toHaveBeenCalledWith(
      { aquariumName: "" },
      { aquariumName: "Reef" },
    );
    expect(loadDisplaySettings(storage)).toEqual(DEFAULT_DISPLAY_SETTINGS);
  });
});

describe("broken JSON and per-field fallback", () => {
  it("falls back to defaults on broken or non-object JSON", () => {
    for (const raw of ["{not-valid-json", "", "null", "[]", "42", '"hello"']) {
      const storage = createMemoryStorage({
        [DISPLAY_SETTINGS_STORAGE_KEY]: raw,
      });
      expect(loadDisplaySettings(storage)).toEqual(DEFAULT_DISPLAY_SETTINGS);
    }
  });

  it("ignores unknown or old keys while keeping valid display settings", () => {
    const storage = createMemoryStorage({
      [DISPLAY_SETTINGS_STORAGE_KEY]: JSON.stringify({
        aquariumName: "Sunny Reef",
        oldLegacySetting: true,
        removedMode: 99,
      }),
    });

    expect(loadDisplaySettings(storage)).toEqual({
      aquariumName: "Sunny Reef",
    });
  });

  it("falls back to default when aquariumName has a wrong type", () => {
    for (const badName of [123, null, true, ["Reef"], { text: "Reef" }]) {
      expect(parseDisplaySettings({ aquariumName: badName })).toEqual({
        aquariumName: "",
      });
    }
  });

  it("falls back one bad value to its default while keeping good values in a multi-field schema", () => {
    const multiSchemas = {
      aquariumName: z.string().max(MAX_AQUARIUM_NAME_LENGTH),
      idleMinutes: z.number().int().min(5).max(240),
      showNames: z.boolean(),
    };
    type MultiSettings = {
      aquariumName: string;
      idleMinutes: number;
      showNames: boolean;
    };

    const multiDefaults: Readonly<MultiSettings> = {
      aquariumName: "",
      idleMinutes: 30,
      showNames: true,
    };

    const parsed = parseSettingsObject<MultiSettings>(
      {
        aquariumName: "Nemo's Lagoon",
        idleMinutes: "not-a-number",
        showNames: false,
        legacyField: "ignored",
      },
      multiSchemas,
      multiDefaults,
    );

    expect(parsed).toEqual({
      aquariumName: "Nemo's Lagoon",
      idleMinutes: 30,
      showNames: false,
    });

    // Also verify through createSettingsStore when loaded from storage.
    const storage = createMemoryStorage({
      "lc.multiTest": JSON.stringify({
        aquariumName: "x".repeat(MAX_AQUARIUM_NAME_LENGTH + 5),
        idleMinutes: 45,
        showNames: false,
      }),
    });
    const store = createSettingsStore<MultiSettings>({
      storage,
      storageKey: "lc.multiTest",
      schemas: multiSchemas,
      defaults: multiDefaults,
    });

    expect(store.get()).toEqual({
      aquariumName: "",
      idleMinutes: 45,
      showNames: false,
    });
  });
});

describe("storage that throws", () => {
  it("loads defaults and still updates in-memory when getItem and setItem throw", () => {
    const throwingStorage: SettingsStorage = {
      getItem(): string | null {
        throw new Error("storage blocked");
      },
      setItem(): void {
        throw new Error("quota exceeded");
      },
    };

    const store = createDisplaySettingsStore(throwingStorage);
    expect(store.get()).toEqual(DEFAULT_DISPLAY_SETTINGS);

    const listener = vi.fn();
    store.onChange(listener);

    const updated = store.update({ aquariumName: "Offline Reef" });
    expect(updated).toEqual({ aquariumName: "Offline Reef" });
    expect(store.get()).toEqual({ aquariumName: "Offline Reef" });
    expect(listener).toHaveBeenCalledWith(
      { aquariumName: "Offline Reef" },
      { aquariumName: "" },
    );
  });
});

describe("resolveAquariumHeading", () => {
  it("falls back to Aquarium for empty or whitespace-only names", () => {
    expect(resolveAquariumHeading("")).toBe("Aquarium");
    expect(resolveAquariumHeading("   ")).toBe("Aquarium");
  });

  it("returns the trimmed name and preserves literal characters", () => {
    expect(resolveAquariumHeading("  Nemo's Lagoon FNLS  ")).toBe(
      "Nemo's Lagoon FNLS",
    );
    expect(resolveAquariumHeading("<b>x</b>")).toBe("<b>x</b>");
  });
});
