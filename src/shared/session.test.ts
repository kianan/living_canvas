import { describe, expect, it } from "vitest";
import {
  getOrCreateSessionId,
  isValidSessionId,
  newSession,
  SESSION_STORAGE_KEY,
  type SessionStorage,
} from "./session";

describe("isValidSessionId", () => {
  it("accepts a random UUID", () => {
    expect(isValidSessionId(crypto.randomUUID())).toBe(true);
  });

  it("accepts upper-case and mixed-case UUIDs", () => {
    const id = crypto.randomUUID();
    expect(isValidSessionId(id.toUpperCase())).toBe(true);
    expect(isValidSessionId("550e8400-E29B-41d4-A716-446655440000")).toBe(true);
  });

  it("rejects empty and non-UUID strings", () => {
    expect(isValidSessionId("")).toBe(false);
    expect(isValidSessionId("fish")).toBe(false);
    expect(isValidSessionId("550e8400e29b41d4a716446655440000")).toBe(false);
    expect(isValidSessionId("gggggggg-gggg-4ggg-8ggg-gggggggggggg")).toBe(false);
  });

  it("rejects UUIDs with extra text before or after", () => {
    const id = crypto.randomUUID();
    expect(isValidSessionId(`tank-${id}`)).toBe(false);
    expect(isValidSessionId(`${id}-extra`)).toBe(false);
    expect(isValidSessionId(` ${id}`)).toBe(false);
    expect(isValidSessionId(`${id} `)).toBe(false);
    expect(isValidSessionId(`${id}\n`)).toBe(false);
    expect(isValidSessionId(`../${id}`)).toBe(false);
  });
});

function createMemoryStorage(
  initial: Record<string, string> = {},
): SessionStorage & { values: Map<string, string> } {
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

describe("getOrCreateSessionId and newSession", () => {
  it("creates a valid session ID once and reuses it on subsequent calls", () => {
    const storage = createMemoryStorage();
    const first = getOrCreateSessionId(storage);
    const second = getOrCreateSessionId(storage);

    expect(isValidSessionId(first)).toBe(true);
    expect(second).toBe(first);
    expect(storage.values.get(SESSION_STORAGE_KEY)).toBe(first);
  });

  it("replaces a garbage stored value with a valid session ID", () => {
    const storage = createMemoryStorage({
      [SESSION_STORAGE_KEY]: "not-a-valid-uuid",
    });

    const id = getOrCreateSessionId(storage);

    expect(isValidSessionId(id)).toBe(true);
    expect(id).not.toBe("not-a-valid-uuid");
    expect(storage.values.get(SESSION_STORAGE_KEY)).toBe(id);
  });

  it("changes the stored session ID when newSession is called", () => {
    const storage = createMemoryStorage();
    const first = getOrCreateSessionId(storage);
    const next = newSession(storage);

    expect(isValidSessionId(next)).toBe(true);
    expect(next).not.toBe(first);
    expect(storage.values.get(SESSION_STORAGE_KEY)).toBe(next);
    expect(getOrCreateSessionId(storage)).toBe(next);
  });

  it("still returns a valid ID when storage throws", () => {
    const throwingStorage: SessionStorage = {
      getItem(): string | null {
        throw new Error("storage unavailable");
      },
      setItem(): void {
        throw new Error("storage read-only");
      },
    };

    const initial = getOrCreateSessionId(throwingStorage);
    const rotated = newSession(throwingStorage);

    expect(isValidSessionId(initial)).toBe(true);
    expect(isValidSessionId(rotated)).toBe(true);
  });
});
