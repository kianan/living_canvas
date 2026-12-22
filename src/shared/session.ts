import { newId } from "./id.js";

export const SESSION_STORAGE_KEY = "lc.sessionId";

export type SessionStorage = Pick<Storage, "getItem" | "setItem">;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidSessionId(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function readStoredSessionId(storage: SessionStorage): string | null {
  try {
    return storage.getItem(SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredSessionId(storage: SessionStorage, id: string): void {
  try {
    storage.setItem(SESSION_STORAGE_KEY, id);
  } catch {
    // Ignore storage errors (e.g., private browsing or quota restrictions).
  }
}

export function getOrCreateSessionId(storage: SessionStorage): string {
  const existing = readStoredSessionId(storage);
  if (existing !== null && isValidSessionId(existing)) {
    return existing;
  }

  const id = newId();
  writeStoredSessionId(storage, id);
  return id;
}

export function newSession(storage: SessionStorage): string {
  const id = newId();
  writeStoredSessionId(storage, id);
  return id;
}

export function buildJoinUrl(origin: string, sessionId: string): string {
  return `${origin}/color/?s=${encodeURIComponent(sessionId)}`;
}

export function readSessionIdFromSearch(search: string): string | null {
  const value = new URLSearchParams(search).get("s");
  if (value === null || !isValidSessionId(value)) {
    return null;
  }
  return value;
}
