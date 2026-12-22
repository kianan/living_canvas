import { describe, expect, it } from "vitest";
import { isValidSessionId } from "./session";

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
