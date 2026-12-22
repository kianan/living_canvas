import { afterEach, describe, expect, it, vi } from "vitest";
import { getTransport } from "./transport";
import { LocalTransport } from "./transports/local";

describe("getTransport", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns one shared LocalTransport instance when VITE_TRANSPORT is unset", () => {
    const first = getTransport();
    const second = getTransport();

    expect(first).toBeInstanceOf(LocalTransport);
    expect(second).toBe(first);
  });

  it('returns the shared LocalTransport instance when VITE_TRANSPORT is "local"', () => {
    vi.stubEnv("VITE_TRANSPORT", "local");

    const first = getTransport();
    const second = getTransport();

    expect(first).toBeInstanceOf(LocalTransport);
    expect(second).toBe(first);
  });

  it("throws an error naming the unsupported VITE_TRANSPORT value", () => {
    vi.stubEnv("VITE_TRANSPORT", "supabase");

    expect(() => getTransport()).toThrow(/supabase/);
  });
});
