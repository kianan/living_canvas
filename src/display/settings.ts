import { z } from "zod";

export const DISPLAY_SETTINGS_STORAGE_KEY = "lc.displaySettings";
export const ANIMALS_STAY_STORAGE_KEY = "lc.animalsStay";
export const SHOW_QR_STORAGE_KEY = "lc.showQr";
export const PROTECT_STORAGE_KEY = "lc.protect";
export const MAX_AQUARIUM_NAME_LENGTH = 30;
export const DEFAULT_AQUARIUM_HEADING = "Aquarium";

export const showQrSchema = z.boolean();

export const showQrSettingsFieldSchemas = {
  showQr: showQrSchema,
};

export const showQrSettingsSchema = z.object(showQrSettingsFieldSchemas);

export type ShowQrSettings = z.infer<typeof showQrSettingsSchema>;

export type ShowQrSettingsStore = SettingsStore<ShowQrSettings>;

export const DEFAULT_SHOW_QR_SETTINGS: Readonly<ShowQrSettings> = Object.freeze(
  {
    showQr: true,
  },
);

export const protectSchema = z.boolean();

export const protectSettingsFieldSchemas = {
  protect: protectSchema,
};

export const protectSettingsSchema = z.object(protectSettingsFieldSchemas);

export type ProtectSettings = z.infer<typeof protectSettingsSchema>;

export type ProtectSettingsStore = SettingsStore<ProtectSettings>;

export const DEFAULT_PROTECT_SETTINGS: Readonly<ProtectSettings> =
  Object.freeze({
    protect: false,
  });

export const ANIMALS_STAY_OPTIONS = [
  { value: "full", label: "Until the tank is full", durationMs: null },
  { value: 5, label: "5 minutes", durationMs: 5 * 60_000 },
  { value: 15, label: "15 minutes", durationMs: 15 * 60_000 },
  { value: 30, label: "30 minutes", durationMs: 30 * 60_000 },
  { value: 60, label: "1 hour", durationMs: 60 * 60_000 },
] as const;

export type AnimalsStayChoice = (typeof ANIMALS_STAY_OPTIONS)[number]["value"];

export const animalsStaySchema = z.union([
  z.literal("full"),
  z.literal(5),
  z.literal(15),
  z.literal(30),
  z.literal(60),
]);

export const animalsStaySettingsFieldSchemas = {
  animalsStay: animalsStaySchema,
};

export const animalsStaySettingsSchema = z.object(
  animalsStaySettingsFieldSchemas,
);

export type AnimalsStaySettings = z.infer<typeof animalsStaySettingsSchema>;

export type AnimalsStaySettingsStore = SettingsStore<AnimalsStaySettings>;

export const DEFAULT_ANIMALS_STAY_SETTINGS: Readonly<AnimalsStaySettings> =
  Object.freeze({
    animalsStay: "full",
  });

export function getAnimalsStayDurationMs(
  choice: AnimalsStayChoice,
): number | null {
  if (choice === "full") {
    return null;
  }
  return choice * 60_000;
}

export type SettingsStorage = Pick<Storage, "getItem" | "setItem">;

export interface FieldSchema<T> {
  safeParse(
    data: unknown,
  ):
    | { readonly success: true; readonly data: T }
    | { readonly success: false };
}

export type SettingsFieldSchemas<T extends Record<string, unknown>> = {
  readonly [K in keyof T]: FieldSchema<T[K]>;
};

export type SettingsChangeListener<T extends Record<string, unknown>> = (
  next: Readonly<T>,
  prev: Readonly<T>,
) => void;

export interface SettingsStore<T extends Record<string, unknown>> {
  get(): Readonly<T>;
  update(patch: Partial<T>): Readonly<T>;
  reset(): Readonly<T>;
  onChange(listener: SettingsChangeListener<T>): () => void;
}

export const displaySettingsFieldSchemas = {
  aquariumName: z.string().max(MAX_AQUARIUM_NAME_LENGTH),
};

export const displaySettingsSchema = z.object(displaySettingsFieldSchemas);

export type DisplaySettings = z.infer<typeof displaySettingsSchema>;

export type DisplaySettingsStore = SettingsStore<DisplaySettings>;

export const DEFAULT_DISPLAY_SETTINGS: Readonly<DisplaySettings> =
  Object.freeze({
    aquariumName: "",
  });

const NOOP_STORAGE: SettingsStorage = {
  getItem: () => null,
  setItem: () => {
    // Ignore when localStorage is inaccessible.
  },
};

export function getSafeSettingsStorage(): SettingsStorage {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore when localStorage is blocked (e.g. private browsing / sandboxed iframe).
  }
  return NOOP_STORAGE;
}

/**
 * Validates an arbitrary decoded value field-by-field using the provided Zod schemas.
 * Missing, unknown, or invalid fields fall back to their individual defaults while
 * valid fields are kept.
 */
export function parseSettingsObject<T extends Record<string, unknown>>(
  raw: unknown,
  schemas: SettingsFieldSchemas<T>,
  defaults: Readonly<T>,
): T {
  const result: Record<string, unknown> = {};
  const rawRecord =
    typeof raw === "object" && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : null;

  for (const key of Object.keys(schemas) as Array<keyof T & string>) {
    result[key] = defaults[key];
    if (
      rawRecord !== null &&
      Object.prototype.hasOwnProperty.call(rawRecord, key)
    ) {
      const parsed = schemas[key].safeParse(rawRecord[key]);
      if (parsed.success) {
        result[key] = parsed.data;
      }
    }
  }

  return result as T;
}

export function parseDisplaySettings(raw: unknown): DisplaySettings {
  return parseSettingsObject(
    raw,
    displaySettingsFieldSchemas,
    DEFAULT_DISPLAY_SETTINGS,
  );
}

export function resolveAquariumHeading(
  aquariumName: string,
  fallbackHeading: string = DEFAULT_AQUARIUM_HEADING,
): string {
  const trimmed = aquariumName.trim();
  return trimmed.length > 0 ? trimmed : fallbackHeading;
}

export function loadSettingsFromStorage<T extends Record<string, unknown>>(
  storage: SettingsStorage,
  storageKey: string,
  schemas: SettingsFieldSchemas<T>,
  defaults: Readonly<T>,
): T {
  let raw: string | null;
  try {
    raw = storage.getItem(storageKey);
  } catch {
    return { ...defaults };
  }

  if (raw === null) {
    return { ...defaults };
  }

  let decoded: unknown;
  try {
    decoded = JSON.parse(raw) as unknown;
  } catch {
    return { ...defaults };
  }

  return parseSettingsObject(decoded, schemas, defaults);
}

export function saveSettingsToStorage<T extends Record<string, unknown>>(
  storage: SettingsStorage,
  storageKey: string,
  settings: Readonly<T>,
): void {
  try {
    storage.setItem(storageKey, JSON.stringify(settings));
  } catch {
    // Ignore storage errors (e.g. quota exceeded or blocked localStorage).
  }
}

export interface CreateSettingsStoreOptions<T extends Record<string, unknown>> {
  readonly storage: SettingsStorage;
  readonly storageKey: string;
  readonly schemas: SettingsFieldSchemas<T>;
  readonly defaults: Readonly<T>;
}

export function createSettingsStore<T extends Record<string, unknown>>(
  options: CreateSettingsStoreOptions<T>,
): SettingsStore<T> {
  const { storage, storageKey, schemas, defaults } = options;
  let current: T = loadSettingsFromStorage(
    storage,
    storageKey,
    schemas,
    defaults,
  );
  const listeners: SettingsChangeListener<T>[] = [];

  const update = (patch: Partial<T>): Readonly<T> => {
    const next: Record<string, unknown> = { ...current };
    let changed = false;

    for (const key of Object.keys(schemas) as Array<keyof T & string>) {
      if (!Object.prototype.hasOwnProperty.call(patch, key)) {
        continue;
      }
      const incoming = patch[key];
      if (incoming === undefined) {
        continue;
      }
      const parsed = schemas[key].safeParse(incoming);
      const nextValue = parsed.success ? parsed.data : defaults[key];
      next[key] = nextValue;
      if (!Object.is(nextValue, current[key])) {
        changed = true;
      }
    }

    if (!changed) {
      return { ...current };
    }

    const prev = current;
    current = next as T;
    saveSettingsToStorage(storage, storageKey, current);

    const nextSnapshot: Readonly<T> = { ...current };
    const prevSnapshot: Readonly<T> = { ...prev };
    for (const listener of [...listeners]) {
      listener(nextSnapshot, prevSnapshot);
    }

    return nextSnapshot;
  };

  return {
    get(): Readonly<T> {
      return { ...current };
    },
    update,
    reset(): Readonly<T> {
      return update(defaults);
    },
    onChange(listener: SettingsChangeListener<T>): () => void {
      listeners.push(listener);
      return () => {
        const index = listeners.indexOf(listener);
        if (index !== -1) {
          listeners.splice(index, 1);
        }
      };
    },
  };
}

export function loadDisplaySettings(
  storage: SettingsStorage = getSafeSettingsStorage(),
): DisplaySettings {
  return loadSettingsFromStorage(
    storage,
    DISPLAY_SETTINGS_STORAGE_KEY,
    displaySettingsFieldSchemas,
    DEFAULT_DISPLAY_SETTINGS,
  );
}

export function saveDisplaySettings(
  storage: SettingsStorage,
  settings: Readonly<DisplaySettings>,
): void {
  saveSettingsToStorage(storage, DISPLAY_SETTINGS_STORAGE_KEY, settings);
}

export function createDisplaySettingsStore(
  storage: SettingsStorage = getSafeSettingsStorage(),
): DisplaySettingsStore {
  return createSettingsStore({
    storage,
    storageKey: DISPLAY_SETTINGS_STORAGE_KEY,
    schemas: displaySettingsFieldSchemas,
    defaults: DEFAULT_DISPLAY_SETTINGS,
  });
}

export function loadAnimalsStaySettings(
  storage: SettingsStorage = getSafeSettingsStorage(),
): AnimalsStaySettings {
  return loadSettingsFromStorage(
    storage,
    ANIMALS_STAY_STORAGE_KEY,
    animalsStaySettingsFieldSchemas,
    DEFAULT_ANIMALS_STAY_SETTINGS,
  );
}

export function createAnimalsStaySettingsStore(
  storage: SettingsStorage = getSafeSettingsStorage(),
): AnimalsStaySettingsStore {
  return createSettingsStore({
    storage,
    storageKey: ANIMALS_STAY_STORAGE_KEY,
    schemas: animalsStaySettingsFieldSchemas,
    defaults: DEFAULT_ANIMALS_STAY_SETTINGS,
  });
}

export function parseShowQrSettings(raw: unknown): ShowQrSettings {
  return parseSettingsObject(
    raw,
    showQrSettingsFieldSchemas,
    DEFAULT_SHOW_QR_SETTINGS,
  );
}

export function loadShowQrSettings(
  storage: SettingsStorage = getSafeSettingsStorage(),
): ShowQrSettings {
  return loadSettingsFromStorage(
    storage,
    SHOW_QR_STORAGE_KEY,
    showQrSettingsFieldSchemas,
    DEFAULT_SHOW_QR_SETTINGS,
  );
}

export function createShowQrSettingsStore(
  storage: SettingsStorage = getSafeSettingsStorage(),
): ShowQrSettingsStore {
  return createSettingsStore({
    storage,
    storageKey: SHOW_QR_STORAGE_KEY,
    schemas: showQrSettingsFieldSchemas,
    defaults: DEFAULT_SHOW_QR_SETTINGS,
  });
}

export function parseProtectSettings(raw: unknown): ProtectSettings {
  return parseSettingsObject(
    raw,
    protectSettingsFieldSchemas,
    DEFAULT_PROTECT_SETTINGS,
  );
}

export function loadProtectSettings(
  storage: SettingsStorage = getSafeSettingsStorage(),
): ProtectSettings {
  return loadSettingsFromStorage(
    storage,
    PROTECT_STORAGE_KEY,
    protectSettingsFieldSchemas,
    DEFAULT_PROTECT_SETTINGS,
  );
}

export function createProtectSettingsStore(
  storage: SettingsStorage = getSafeSettingsStorage(),
): ProtectSettingsStore {
  return createSettingsStore({
    storage,
    storageKey: PROTECT_STORAGE_KEY,
    schemas: protectSettingsFieldSchemas,
    defaults: DEFAULT_PROTECT_SETTINGS,
  });
}
