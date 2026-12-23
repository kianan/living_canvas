import { cleanName } from "../shared/animalName";

export const NAME_SUGGESTIONS_STORAGE_KEY = "lc.animalNameSuggestions";
export const MAX_NAME_SUGGESTIONS = 4;

export type SuggestionsStorage = Pick<Storage, "getItem" | "setItem">;

interface StoredSuggestionsPayload {
  readonly day: string;
  readonly names: readonly string[];
}

const NOOP_STORAGE: SuggestionsStorage = {
  getItem: () => null,
  setItem: () => {
    // Ignore when localStorage is inaccessible.
  },
};

export function getSafeSuggestionsStorage(): SuggestionsStorage {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore when localStorage is blocked (e.g. private browsing or sandboxed iframe).
  }
  return NOOP_STORAGE;
}

/** Local calendar day key ("YYYY-MM-DD") for "today on this device". */
export function localDayKey(now: Date | number): string {
  const date = typeof now === "number" ? new Date(now) : now;
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function normalizeSuggestionKey(name: string): string {
  return name.toLocaleLowerCase();
}

export function sanitizeSuggestionList(
  candidates: readonly unknown[],
  maxCount: number = MAX_NAME_SUGGESTIONS,
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  for (const item of candidates) {
    if (typeof item !== "string") {
      continue;
    }
    const cleaned = cleanName(item);
    if (cleaned === undefined) {
      continue;
    }
    const key = normalizeSuggestionKey(cleaned);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(cleaned);
    if (result.length >= maxCount) {
      break;
    }
  }

  return result;
}

export function parseStoredSuggestions(
  raw: string | null,
  todayKey: string,
  maxCount: number = MAX_NAME_SUGGESTIONS,
): string[] {
  if (raw === null || raw.length === 0) {
    return [];
  }

  let decoded: unknown;
  try {
    decoded = JSON.parse(raw) as unknown;
  } catch {
    return [];
  }

  if (
    typeof decoded !== "object" ||
    decoded === null ||
    Array.isArray(decoded)
  ) {
    return [];
  }

  const record = decoded as { day?: unknown; names?: unknown };
  if (record.day !== todayKey || !Array.isArray(record.names)) {
    return [];
  }

  return sanitizeSuggestionList(record.names, maxCount);
}

export function addSuggestedName(
  existing: readonly string[],
  rawName: string | null | undefined,
  maxCount: number = MAX_NAME_SUGGESTIONS,
): string[] {
  const cleaned = cleanName(rawName);
  if (cleaned === undefined) {
    return sanitizeSuggestionList(existing, maxCount);
  }
  return sanitizeSuggestionList([cleaned, ...existing], maxCount);
}

export function removeSuggestedName(
  existing: readonly string[],
  targetName: string,
): string[] {
  const targetKey = normalizeSuggestionKey(targetName);
  return existing.filter((name) => normalizeSuggestionKey(name) !== targetKey);
}

export interface NameSuggestionsStoreOptions {
  readonly storage?: SuggestionsStorage;
  readonly storageKey?: string;
  readonly now?: () => number;
  readonly maxCount?: number;
}

export interface NameSuggestionsStore {
  list(): string[];
  add(rawName: string | null | undefined): string[];
  remove(targetName: string): string[];
}

export function createNameSuggestionsStore(
  options: NameSuggestionsStoreOptions = {},
): NameSuggestionsStore {
  const storage = options.storage ?? getSafeSuggestionsStorage();
  const storageKey = options.storageKey ?? NAME_SUGGESTIONS_STORAGE_KEY;
  const now = options.now ?? (() => Date.now());
  const maxCount = options.maxCount ?? MAX_NAME_SUGGESTIONS;

  let memoryDay = localDayKey(now());
  let memoryNames: string[] = [];

  const readForToday = (): { day: string; names: string[] } => {
    const today = localDayKey(now());
    try {
      const raw = storage.getItem(storageKey);
      if (raw !== null) {
        const parsed = parseStoredSuggestions(raw, today, maxCount);
        memoryDay = today;
        memoryNames = parsed;
        return { day: today, names: [...parsed] };
      }
    } catch {
      // Fall back to in-memory cache when localStorage is blocked.
    }

    if (memoryDay !== today) {
      memoryDay = today;
      memoryNames = [];
    }
    return { day: today, names: [...memoryNames] };
  };

  const writeForToday = (day: string, names: readonly string[]): void => {
    memoryDay = day;
    memoryNames = [...names];
    const payload: StoredSuggestionsPayload = { day, names };
    try {
      storage.setItem(storageKey, JSON.stringify(payload));
    } catch {
      // Ignore storage errors (blocked localStorage or quota exceeded).
    }
  };

  return {
    list(): string[] {
      return readForToday().names;
    },
    add(rawName: string | null | undefined): string[] {
      const { day, names } = readForToday();
      const next = addSuggestedName(names, rawName, maxCount);
      writeForToday(day, next);
      return [...next];
    },
    remove(targetName: string): string[] {
      const { day, names } = readForToday();
      const next = removeSuggestedName(names, targetName);
      writeForToday(day, next);
      return [...next];
    },
  };
}
