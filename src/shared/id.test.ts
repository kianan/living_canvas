import { describe, expect, it } from "vitest";
import { newId } from "./id";
import { isValidSessionId } from "./session";

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("newId", () => {
  it("returns a valid UUID v4 that passes isValidSessionId", () => {
    const id = newId();
    expect(isValidSessionId(id)).toBe(true);
    expect(id).toMatch(UUID_V4_PATTERN);
  });

  it("produces 1000 distinct UUID v4 values across 1000 calls", () => {
    const ids = new Set<string>();
    for (let i = 0; i < 1000; i += 1) {
      const id = newId();
      expect(isValidSessionId(id)).toBe(true);
      expect(id).toMatch(UUID_V4_PATTERN);
      ids.add(id);
    }
    expect(ids.size).toBe(1000);
  });
});
