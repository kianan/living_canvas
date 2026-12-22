import { describe, expect, it } from "vitest";
import { isTankId } from "./tankId";

describe("isTankId", () => {
  it("accepts a random UUID", () => {
    expect(isTankId(crypto.randomUUID())).toBe(true);
  });

  it("accepts upper-case and mixed-case UUIDs", () => {
    const id = crypto.randomUUID();
    expect(isTankId(id.toUpperCase())).toBe(true);
    expect(isTankId("550e8400-E29B-41d4-A716-446655440000")).toBe(true);
  });

  it("rejects empty and non-UUID strings", () => {
    expect(isTankId("")).toBe(false);
    expect(isTankId("fish")).toBe(false);
    expect(isTankId("550e8400e29b41d4a716446655440000")).toBe(false);
    expect(isTankId("gggggggg-gggg-4ggg-8ggg-gggggggggggg")).toBe(false);
  });

  it("rejects UUIDs with extra text before or after", () => {
    const id = crypto.randomUUID();
    expect(isTankId(`tank-${id}`)).toBe(false);
    expect(isTankId(`${id}-extra`)).toBe(false);
    expect(isTankId(` ${id}`)).toBe(false);
    expect(isTankId(`${id} `)).toBe(false);
    expect(isTankId(`${id}\n`)).toBe(false);
    expect(isTankId(`../${id}`)).toBe(false);
  });
});
