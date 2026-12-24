import { describe, expect, it, vi } from "vitest";
import {
  cleanAnalyticsUrl,
  startAnalytics,
  type AnalyticsInject,
} from "./analytics";

const TANK_ID = "550e8400-e29b-41d4-a716-446655440000";

describe("cleanAnalyticsUrl", () => {
  it("strips the tank id query parameter from /color/?s=<uuid>", () => {
    const cleaned = cleanAnalyticsUrl(
      `https://canvas.kianan.dev/color/?s=${TANK_ID}`,
    );

    expect(cleaned).toBe("https://canvas.kianan.dev/color/");
    expect(cleaned).not.toContain(TANK_ID);
  });

  it("strips hash fragments", () => {
    const withQueryAndHash = cleanAnalyticsUrl(
      `https://canvas.kianan.dev/color/?s=${TANK_ID}#fish`,
    );
    const withHashOnly = cleanAnalyticsUrl(
      "https://canvas.kianan.dev/display/#top",
    );

    expect(withQueryAndHash).toBe("https://canvas.kianan.dev/color/");
    expect(withQueryAndHash).not.toContain(TANK_ID);
    expect(withHashOnly).toBe("https://canvas.kianan.dev/display/");
  });

  it("strips extra query parameters along with the tank id", () => {
    const cleaned = cleanAnalyticsUrl(
      `https://canvas.kianan.dev/color/?theme=aquarium&s=${TANK_ID}&ref=qr`,
    );

    expect(cleaned).toBe("https://canvas.kianan.dev/color/");
    expect(cleaned).not.toContain(TANK_ID);
  });

  it("keeps origin and path when there is no query or hash", () => {
    expect(cleanAnalyticsUrl("https://canvas.kianan.dev/")).toBe(
      "https://canvas.kianan.dev/",
    );
    expect(cleanAnalyticsUrl("https://canvas.kianan.dev/display/")).toBe(
      "https://canvas.kianan.dev/display/",
    );
  });

  it("returns null for a path-only address without an origin", () => {
    const barePath = cleanAnalyticsUrl("/color/");
    const pathWithId = cleanAnalyticsUrl(`/color/?s=${TANK_ID}`);

    expect(barePath).toBeNull();
    expect(pathWithId).toBeNull();
  });

  it("returns null for empty, broken, and non-http(s) addresses", () => {
    const badInputs = [
      "",
      "   ",
      "not a url",
      "://missing-scheme",
      "http://[::1",
      `javascript:alert('${TANK_ID}')`,
      `data:text/plain,${TANK_ID}`,
    ];

    for (const input of badInputs) {
      expect(cleanAnalyticsUrl(input)).toBeNull();
    }
  });
});

describe("startAnalytics", () => {
  it("calls inject once when enabled and cleans page view URLs", () => {
    const fakeInject = vi.fn<AnalyticsInject>();

    startAnalytics({
      enabled: true,
      search: `?s=${TANK_ID}`,
      inject: fakeInject,
    });

    expect(fakeInject).toHaveBeenCalledTimes(1);
    const config = fakeInject.mock.calls[0]?.[0];
    expect(config?.mode).toBe("production");
    expect(config?.debug).toBe(false);
    expect(config?.beforeSend).toBeTypeOf("function");

    const cleanedEvent = config?.beforeSend?.({
      type: "pageview",
      url: `https://canvas.kianan.dev/color/?s=${TANK_ID}&extra=1#top`,
    });
    expect(cleanedEvent).toEqual({
      type: "pageview",
      url: "https://canvas.kianan.dev/color/",
    });
    expect(cleanedEvent?.url).not.toContain(TANK_ID);

    const droppedEvent = config?.beforeSend?.({
      type: "pageview",
      url: `/color/?s=${TANK_ID}`,
    });
    expect(droppedEvent).toBeNull();

    const emptyEvent = config?.beforeSend?.({
      type: "pageview",
      url: "",
    });
    expect(emptyEvent).toBeNull();
  });

  it("does not call inject when disabled or by default in tests", () => {
    const fakeInject = vi.fn<AnalyticsInject>();

    startAnalytics({ enabled: false, search: "", inject: fakeInject });
    startAnalytics({ search: "", inject: fakeInject });

    expect(fakeInject).not.toHaveBeenCalled();
  });

  it("does not call inject when ?test=1 is present", () => {
    const fakeInject = vi.fn<AnalyticsInject>();

    startAnalytics({ enabled: true, search: "?test=1", inject: fakeInject });
    startAnalytics({
      enabled: true,
      search: `?s=${TANK_ID}&test=1`,
      inject: fakeInject,
    });

    expect(fakeInject).not.toHaveBeenCalled();
  });

  it("swallows errors thrown by inject", () => {
    const throwingInject = vi.fn<AnalyticsInject>(() => {
      throw new Error("script blocked");
    });

    expect(() => {
      startAnalytics({
        enabled: true,
        search: "",
        inject: throwingInject,
      });
    }).not.toThrow();
    expect(throwingInject).toHaveBeenCalledTimes(1);
  });
});
