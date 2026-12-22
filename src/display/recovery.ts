/** Wait this long after `webglcontextlost` before reloading the page. */
export const CONTEXT_LOST_RELOAD_DELAY_MS = 10_000;

/** Minimum interval between automatic context-loss reloads (5 minutes). */
export const CONTEXT_LOST_RELOAD_COOLDOWN_MS = 5 * 60 * 1000;

/** Session storage key tracking the timestamp of the last automatic reload. */
export const CONTEXT_LOST_RELOAD_STORAGE_KEY = "lc:context-lost-reload-at";

export interface ReloadTimestampStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * Pure cooldown check: returns true if an automatic reload is allowed at `nowMs`.
 */
export function shouldReloadAfterContextLoss(
  lastReloadAtMs: number | null,
  nowMs: number,
  cooldownMs: number = CONTEXT_LOST_RELOAD_COOLDOWN_MS,
): boolean {
  if (!Number.isFinite(nowMs)) {
    return false;
  }
  if (lastReloadAtMs === null || !Number.isFinite(lastReloadAtMs)) {
    return true;
  }
  if (nowMs < lastReloadAtMs) {
    return true;
  }
  return nowMs - lastReloadAtMs >= cooldownMs;
}

/**
 * Triggers `reload()` at most once per `cooldownMs` across page loads using `storage`.
 */
export function attemptContextLostReload(
  storage: ReloadTimestampStorage | null,
  nowMs: number,
  reload: () => void,
  cooldownMs: number = CONTEXT_LOST_RELOAD_COOLDOWN_MS,
): boolean {
  let lastReloadAt: number | null = null;
  if (storage) {
    try {
      const raw = storage.getItem(CONTEXT_LOST_RELOAD_STORAGE_KEY);
      if (raw !== null && raw.trim() !== "") {
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) {
          lastReloadAt = parsed;
        }
      }
    } catch {
      lastReloadAt = null;
    }
  }

  if (!shouldReloadAfterContextLoss(lastReloadAt, nowMs, cooldownMs)) {
    return false;
  }

  if (storage) {
    try {
      storage.setItem(CONTEXT_LOST_RELOAD_STORAGE_KEY, String(nowMs));
    } catch {
      // Ignore storage quota / privacy errors and still reload.
    }
  }

  try {
    reload();
  } catch {
    return false;
  }
  return true;
}

export function getSafeSessionStorage(): ReloadTimestampStorage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}
