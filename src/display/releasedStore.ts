import { getSafeSettingsStorage, type SettingsStorage } from "./settings";

export const RELEASED_IDS_STORAGE_KEY = "lc.releasedAnimals";
export const MAX_RELEASED_IDS_PER_TANK = 500;
export const MAX_RELEASED_TANKS = 5;

interface TankReleasedEntry {
  readonly sessionId: string;
  readonly ids: string[];
  readonly idSet: Set<string>;
}

interface PersistedReleasedData {
  readonly tanks: ReadonlyArray<{
    readonly sessionId: string;
    readonly ids: readonly string[];
  }>;
}

export interface ReleasedStoreOptions {
  readonly storage?: SettingsStorage;
  readonly storageKey?: string;
  readonly maxIdsPerTank?: number;
  readonly maxTanks?: number;
}

export interface ReleasedStore {
  has(sessionId: string, id: string): boolean;
  getIds(sessionId: string): string[];
  add(sessionId: string, ids: string | readonly string[]): void;
  tankCount(): number;
}

function normalizePositiveLimit(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(1, Math.floor(value));
}

function parsePersistedTanks(
  raw: unknown,
  maxIdsPerTank: number,
  maxTanks: number,
): TankReleasedEntry[] {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return [];
  }

  const candidate = (raw as { tanks?: unknown }).tanks;
  if (!Array.isArray(candidate)) {
    return [];
  }

  const dedupedOrder: string[] = [];
  const bySession = new Map<string, TankReleasedEntry>();

  for (const item of candidate) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      continue;
    }

    const sessionId = (item as { sessionId?: unknown }).sessionId;
    const rawIds = (item as { ids?: unknown }).ids;
    if (typeof sessionId !== "string" || sessionId.length === 0) {
      continue;
    }
    if (!Array.isArray(rawIds)) {
      continue;
    }

    let entry = bySession.get(sessionId);
    if (!entry) {
      entry = { sessionId, ids: [], idSet: new Set<string>() };
      bySession.set(sessionId, entry);
      dedupedOrder.push(sessionId);
    } else {
      const prevIdx = dedupedOrder.indexOf(sessionId);
      if (prevIdx !== -1) {
        dedupedOrder.splice(prevIdx, 1);
      }
      dedupedOrder.push(sessionId);
    }

    for (const rawId of rawIds) {
      if (typeof rawId !== "string" || rawId.length === 0) {
        continue;
      }
      if (entry.idSet.has(rawId)) {
        const idx = entry.ids.indexOf(rawId);
        if (idx !== -1) {
          entry.ids.splice(idx, 1);
        }
      } else {
        entry.idSet.add(rawId);
      }
      entry.ids.push(rawId);
    }

    if (entry.ids.length > maxIdsPerTank) {
      const dropped = entry.ids.splice(0, entry.ids.length - maxIdsPerTank);
      for (const id of dropped) {
        entry.idSet.delete(id);
      }
    }
  }

  const nonEmptyOrder = dedupedOrder.filter((sid) => {
    const entry = bySession.get(sid);
    return entry !== undefined && entry.ids.length > 0;
  });

  const keptSessions =
    nonEmptyOrder.length > maxTanks
      ? nonEmptyOrder.slice(nonEmptyOrder.length - maxTanks)
      : nonEmptyOrder;

  const entries: TankReleasedEntry[] = [];
  for (const sid of keptSessions) {
    const entry = bySession.get(sid);
    if (entry) {
      entries.push(entry);
    }
  }
  return entries;
}

function loadReleasedEntries(
  storage: SettingsStorage,
  storageKey: string,
  maxIdsPerTank: number,
  maxTanks: number,
): TankReleasedEntry[] {
  let raw: string | null;
  try {
    raw = storage.getItem(storageKey);
  } catch {
    return [];
  }

  if (raw === null || raw.length === 0) {
    return [];
  }

  let decoded: unknown;
  try {
    decoded = JSON.parse(raw) as unknown;
  } catch {
    return [];
  }

  return parsePersistedTanks(decoded, maxIdsPerTank, maxTanks);
}

function saveReleasedEntries(
  storage: SettingsStorage,
  storageKey: string,
  entries: readonly TankReleasedEntry[],
): void {
  const payload: PersistedReleasedData = {
    tanks: entries.map((entry) => ({
      sessionId: entry.sessionId,
      ids: entry.ids,
    })),
  };

  try {
    storage.setItem(storageKey, JSON.stringify(payload));
  } catch {
    // Ignore storage errors (e.g. quota exceeded or blocked localStorage).
  }
}

export function createReleasedStore(
  options: ReleasedStoreOptions = {},
): ReleasedStore {
  const storage = options.storage ?? getSafeSettingsStorage();
  const storageKey = options.storageKey ?? RELEASED_IDS_STORAGE_KEY;
  const maxIdsPerTank = normalizePositiveLimit(
    options.maxIdsPerTank,
    MAX_RELEASED_IDS_PER_TANK,
  );
  const maxTanks = normalizePositiveLimit(options.maxTanks, MAX_RELEASED_TANKS);

  const entries = loadReleasedEntries(
    storage,
    storageKey,
    maxIdsPerTank,
    maxTanks,
  );

  const findEntryIndex = (sessionId: string): number =>
    entries.findIndex((entry) => entry.sessionId === sessionId);

  return {
    has(sessionId: string, id: string): boolean {
      const idx = findEntryIndex(sessionId);
      if (idx === -1) {
        return false;
      }
      return entries[idx].idSet.has(id);
    },

    getIds(sessionId: string): string[] {
      const idx = findEntryIndex(sessionId);
      if (idx === -1) {
        return [];
      }
      return [...entries[idx].ids];
    },

    add(sessionId: string, ids: string | readonly string[]): void {
      if (sessionId.length === 0) {
        return;
      }
      const list = typeof ids === "string" ? [ids] : ids;
      const validIds = list.filter((id) => id.length > 0);
      if (validIds.length === 0) {
        return;
      }

      const existingIdx = findEntryIndex(sessionId);
      let entry: TankReleasedEntry;
      if (existingIdx !== -1) {
        entry = entries.splice(existingIdx, 1)[0];
      } else {
        entry = {
          sessionId,
          ids: [],
          idSet: new Set<string>(),
        };
      }

      for (const id of validIds) {
        if (entry.idSet.has(id)) {
          const idIdx = entry.ids.indexOf(id);
          if (idIdx !== -1) {
            entry.ids.splice(idIdx, 1);
          }
        } else {
          entry.idSet.add(id);
        }
        entry.ids.push(id);
      }

      if (entry.ids.length > maxIdsPerTank) {
        const dropped = entry.ids.splice(0, entry.ids.length - maxIdsPerTank);
        for (const id of dropped) {
          entry.idSet.delete(id);
        }
      }

      entries.push(entry);

      if (entries.length > maxTanks) {
        entries.splice(0, entries.length - maxTanks);
      }

      saveReleasedEntries(storage, storageKey, entries);
    },

    tankCount(): number {
      return entries.length;
    },
  };
}
