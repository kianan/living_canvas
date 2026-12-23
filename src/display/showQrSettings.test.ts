import { describe, expect, it, vi } from "vitest";
import {
  createNameTagState,
  stepNameTags,
  type NameTagEnvironment,
  type NameTagInput,
} from "./nameTag";
import {
  ANIMALS_STAY_STORAGE_KEY,
  animalsStaySettingsFieldSchemas,
  createAnimalsStaySettingsStore,
  createDisplaySettingsStore,
  createShowQrSettingsStore,
  DEFAULT_ANIMALS_STAY_SETTINGS,
  DEFAULT_DISPLAY_SETTINGS,
  DEFAULT_SHOW_QR_SETTINGS,
  DISPLAY_SETTINGS_STORAGE_KEY,
  displaySettingsFieldSchemas,
  loadAnimalsStaySettings,
  loadDisplaySettings,
  loadShowQrSettings,
  parseSettingsObject,
  parseShowQrSettings,
  SHOW_QR_STORAGE_KEY,
  showQrSettingsFieldSchemas,
  type AnimalsStayChoice,
  type SettingsStorage,
} from "./settings";
import type { ScreenRect } from "./stagecraft";
import {
  createTankAnimal,
  isAnimalInFrontQrArea,
  QR_FRONT_Z,
  stepTankAnimals,
  type TankEnvironment,
} from "./tankMotion";
import { FLOOR_MAX_HEIGHT_FRACTION } from "./water/types";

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

describe("showQr setting", () => {
  it("defaults to on when storage is empty without writing", () => {
    const storage = createMemoryStorage();
    const store = createShowQrSettingsStore(storage);

    expect(store.get()).toEqual(DEFAULT_SHOW_QR_SETTINGS);
    expect(store.get().showQr).toBe(true);
    expect(storage.values.size).toBe(0);
  });

  it("saves off/on updates to storage, reloads them, notifies listeners, and resets", () => {
    const storage = createMemoryStorage();
    const store = createShowQrSettingsStore(storage);
    const listener = vi.fn();
    const unsubscribe = store.onChange(listener);

    // Updating to the same value does not notify or write.
    store.update({ showQr: true });
    expect(listener).not.toHaveBeenCalled();

    const hidden = store.update({ showQr: false });
    expect(hidden).toEqual({ showQr: false });
    expect(store.get()).toEqual({ showQr: false });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({ showQr: false }, { showQr: true });

    const persisted = storage.values.get(SHOW_QR_STORAGE_KEY);
    expect(persisted).toBeDefined();
    expect(JSON.parse(persisted ?? "")).toEqual({ showQr: false });

    const reloaded = createShowQrSettingsStore(storage);
    expect(reloaded.get()).toEqual({ showQr: false });

    const reset = store.reset();
    expect(reset).toEqual({ showQr: true });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(loadShowQrSettings(storage)).toEqual({ showQr: true });

    unsubscribe();
    store.update({ showQr: false });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("falls back to on for broken JSON, wrong types, and old keys", () => {
    for (const raw of [
      "{not-valid-json",
      "",
      "null",
      "[]",
      "false",
      "0",
      '"off"',
    ]) {
      const storage = createMemoryStorage({ [SHOW_QR_STORAGE_KEY]: raw });
      expect(loadShowQrSettings(storage)).toEqual({ showQr: true });
    }

    for (const badValue of ["false", "true", 0, 1, null, [], { on: false }]) {
      expect(parseShowQrSettings({ showQr: badValue })).toEqual({
        showQr: true,
      });
    }

    // Old/unknown keys are ignored while valid showQr is kept.
    const legacyStorage = createMemoryStorage({
      [SHOW_QR_STORAGE_KEY]: JSON.stringify({
        showQr: false,
        legacyHideTimer: 60,
      }),
    });
    expect(loadShowQrSettings(legacyStorage)).toEqual({ showQr: false });
  });

  it("falls back one broken value to its default while keeping the other settings", () => {
    // 1. Combined multi-field schema using the real display field schemas.
    const allSchemas = {
      ...displaySettingsFieldSchemas,
      ...animalsStaySettingsFieldSchemas,
      ...showQrSettingsFieldSchemas,
    };
    type AllDisplaySettings = {
      aquariumName: string;
      animalsStay: AnimalsStayChoice;
      showQr: boolean;
    };
    const allDefaults: Readonly<AllDisplaySettings> = {
      ...DEFAULT_DISPLAY_SETTINGS,
      ...DEFAULT_ANIMALS_STAY_SETTINGS,
      ...DEFAULT_SHOW_QR_SETTINGS,
    };

    // Broken showQr keeps aquariumName and animalsStay.
    expect(
      parseSettingsObject<AllDisplaySettings>(
        {
          aquariumName: "Coral Cove",
          animalsStay: 15,
          showQr: "no",
        },
        allSchemas,
        allDefaults,
      ),
    ).toEqual({
      aquariumName: "Coral Cove",
      animalsStay: 15,
      showQr: true,
    });

    // Broken aquariumName keeps showQr: false and animalsStay.
    expect(
      parseSettingsObject<AllDisplaySettings>(
        {
          aquariumName: 12345,
          animalsStay: 30,
          showQr: false,
        },
        allSchemas,
        allDefaults,
      ),
    ).toEqual({
      aquariumName: "",
      animalsStay: 30,
      showQr: false,
    });

    // Broken animalsStay keeps aquariumName and showQr: false.
    expect(
      parseSettingsObject<AllDisplaySettings>(
        {
          aquariumName: "Sunny Reef",
          animalsStay: "forever",
          showQr: false,
        },
        allSchemas,
        allDefaults,
      ),
    ).toEqual({
      aquariumName: "Sunny Reef",
      animalsStay: "full",
      showQr: false,
    });

    // 2. Shared storage across the live display setting stores.
    const storage = createMemoryStorage({
      [DISPLAY_SETTINGS_STORAGE_KEY]: JSON.stringify({
        aquariumName: "Nemo's Lagoon",
      }),
      [ANIMALS_STAY_STORAGE_KEY]: JSON.stringify({ animalsStay: 15 }),
      [SHOW_QR_STORAGE_KEY]: JSON.stringify({ showQr: "broken" }),
    });

    expect(loadShowQrSettings(storage)).toEqual({ showQr: true });
    expect(loadDisplaySettings(storage)).toEqual({
      aquariumName: "Nemo's Lagoon",
    });
    expect(loadAnimalsStaySettings(storage)).toEqual({ animalsStay: 15 });

    // Conversely, breaking aquariumName and animalsStay keeps showQr: false.
    const otherBrokenStorage = createMemoryStorage({
      [DISPLAY_SETTINGS_STORAGE_KEY]: "{broken",
      [ANIMALS_STAY_STORAGE_KEY]: JSON.stringify({ animalsStay: 999 }),
      [SHOW_QR_STORAGE_KEY]: JSON.stringify({ showQr: false }),
    });

    expect(createShowQrSettingsStore(otherBrokenStorage).get()).toEqual({
      showQr: false,
    });
    expect(createDisplaySettingsStore(otherBrokenStorage).get()).toEqual(
      DEFAULT_DISPLAY_SETTINGS,
    );
    expect(createAnimalsStaySettingsStore(otherBrokenStorage).get()).toEqual(
      DEFAULT_ANIMALS_STAY_SETTINGS,
    );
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

    const store = createShowQrSettingsStore(throwingStorage);
    expect(store.get()).toEqual({ showQr: true });

    const listener = vi.fn();
    store.onChange(listener);

    expect(store.update({ showQr: false })).toEqual({ showQr: false });
    expect(store.get()).toEqual({ showQr: false });
    expect(listener).toHaveBeenCalledWith({ showQr: false }, { showQr: true });
  });
});

describe("QR card hidden vs shown in motion and name tags", () => {
  const QR_RECT: ScreenRect = {
    left: 1060,
    top: 468,
    right: 1264,
    bottom: 704,
  };

  it("allows an animal in the corner when qrRect is null and moves it away smoothly when qrRect returns", () => {
    const envHidden: TankEnvironment = {
      viewportWidth: 1280,
      viewportHeight: 720,
      cameraZ: 10,
      cameraFovDeg: 50,
      minDepthZ: -6,
      maxDepthZ: 2,
      viewportMargin: 0.15,
      floorFraction: FLOOR_MAX_HEIGHT_FRACTION,
      qrRect: null,
    };
    const envShown: TankEnvironment = {
      ...envHidden,
      qrRect: QR_RECT,
    };

    let animals = [
      createTankAnimal({
        id: "corner-fish",
        width: 2.2,
        height: 1.6,
        env: envHidden,
        minSpeed: 0.9,
        maxSpeed: 1.2,
        minBobAmplitude: 0.05,
        maxBobAmplitude: 0.08,
        minBobFrequency: 1.2,
        maxBobFrequency: 1.6,
        overrides: {
          x: 5.2,
          y: -1.6,
          z: 1.4,
          heading: 1,
          speed: 0.9,
          bobAmplitude: 0.05,
        },
      }),
    ];

    // With QR hidden, stepping briefly keeps the animal near the front corner.
    for (let i = 0; i < 10; i += 1) {
      animals = stepTankAnimals(animals, 1 / 60, envHidden);
    }
    expect(animals[0].swimmer.z).toBeGreaterThanOrEqual(QR_FRONT_Z);
    expect(
      isAnimalInFrontQrArea(envShown, {
        x: animals[0].swimmer.x,
        y: animals[0].swimmer.y,
        z: animals[0].swimmer.z,
        width: animals[0].width,
        height: animals[0].height,
      }),
    ).toBe(true);

    // When QR comes back, the animal leaves smoothly with no sudden jump.
    let maxStepDist = 0;
    const dt = 1 / 60;
    for (let i = 0; i < 180; i += 1) {
      const prev = animals[0].swimmer;
      animals = stepTankAnimals(animals, dt, envShown);
      const next = animals[0].swimmer;
      const dist = Math.hypot(
        next.x - prev.x,
        next.y - prev.y,
        next.z - prev.z,
      );
      if (dist > maxStepDist) {
        maxStepDist = dist;
      }
    }

    expect(maxStepDist).toBeLessThan(0.2);
    expect(
      isAnimalInFrontQrArea(envShown, {
        x: animals[0].swimmer.x,
        y: animals[0].swimmer.y,
        z: animals[0].swimmer.z,
        width: animals[0].width,
        height: animals[0].height,
      }),
    ).toBe(false);
  });

  it("reveals a QR-hidden name tag immediately when qrRect becomes null", () => {
    const envWithQr: NameTagEnvironment = {
      viewportWidth: 1280,
      viewportHeight: 720,
      cameraZ: 10,
      cameraFovDeg: 50,
      minDepthZ: -6,
      maxDepthZ: 2,
      qrRect: QR_RECT,
    };
    const envWithoutQr: NameTagEnvironment = {
      ...envWithQr,
      qrRect: null,
    };

    const input: NameTagInput = {
      id: "corner-tag",
      name: "Corner",
      x: 5.7,
      y: -2.0,
      z: 1.4,
      width: 2.0,
      height: 1.5,
      crowdScale: 1,
      stageScale: 1,
      phase: "swimming",
      shapeBounds: { topFrac: 0.15, bottomFrac: 0.85 },
      widthToLetterRatio: 3.2,
      stageVisible: true,
      stageOpacity: 1,
    };

    // With QR shown, the tag over the QR card is hidden (never over the QR card).
    const withQr = stepNameTags(createNameTagState(), [input], 0, envWithQr);
    const hiddenPlacement = withQr.placements.get("corner-tag");
    expect(hiddenPlacement).toBeDefined();
    expect(hiddenPlacement?.visible).toBe(false);

    // As soon as QR is hidden (even with dt = 0), the tag becomes visible right away.
    const withoutQr = stepNameTags(withQr.state, [input], 0, envWithoutQr);
    const shownPlacement = withoutQr.placements.get("corner-tag");
    expect(shownPlacement).toBeDefined();
    expect(shownPlacement?.visible).toBe(true);
  });
});
