import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearTemplateMetaCache,
  DEFAULT_TEMPLATE_META,
  loadTemplateMeta,
} from "./templateMeta";
import type { TemplateMeta } from "./types";

const SHARK_META: TemplateMeta = {
  facing: "right",
  swimAxis: "x",
  baseSize: 1.4,
  bend: 0.35,
};

const PUFFER_META: TemplateMeta = {
  facing: "right",
  swimAxis: "x",
  baseSize: 0.85,
  bend: 0.15,
};

describe("loadTemplateMeta", () => {
  beforeEach(() => {
    clearTemplateMetaCache();
  });

  afterEach(() => {
    clearTemplateMetaCache();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("loads valid metadata once across ten drawings (concurrent and sequential)", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify(SHARK_META), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {
      // suppress expected output in test
    });
    vi.stubGlobal("fetch", fetchMock);

    const concurrent = await Promise.all(
      Array.from({ length: 5 }, () => loadTemplateMeta("aquarium", "fish-shark")),
    );
    const sequential: TemplateMeta[] = [];
    for (let i = 0; i < 5; i += 1) {
      sequential.push(await loadTemplateMeta("aquarium", "fish-shark"));
    }

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/themes/aquarium/templates/fish-shark.json",
    );
    expect(warnSpy).not.toHaveBeenCalled();

    for (const meta of [...concurrent, ...sequential]) {
      expect(meta).toEqual(SHARK_META);
    }
  });

  it("caches each template id independently", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("fish-shark.json")) {
        return new Response(JSON.stringify(SHARK_META), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify(PUFFER_META), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const [shark, puffer] = await Promise.all([
      loadTemplateMeta("aquarium", "fish-shark"),
      loadTemplateMeta("aquarium", "fish-puffer"),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(shark).toEqual(SHARK_META);
    expect(puffer).toEqual(PUFFER_META);
  });

  it("returns defaults with one console.warn on HTTP 404", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response("Not Found", {
          status: 404,
          statusText: "Not Found",
        }),
    );
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {
      // suppress expected warning
    });
    vi.stubGlobal("fetch", fetchMock);

    const results = await Promise.all([
      loadTemplateMeta("aquarium", "missing-fish"),
      loadTemplateMeta("aquarium", "missing-fish"),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(results[0]).toEqual(DEFAULT_TEMPLATE_META);
    expect(results[1]).toEqual(DEFAULT_TEMPLATE_META);
  });

  it("returns defaults with one console.warn for an unknown template without calling fetch", async () => {
    const fetchMock = vi.fn();
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {
      // suppress expected warning
    });
    vi.stubGlobal("fetch", fetchMock);

    const known = new Set(["fish-basic", "fish-shark"]);
    const first = await loadTemplateMeta("aquarium", "mystery-fish", known);
    const second = await loadTemplateMeta("aquarium", "mystery-fish", known);
    const fromArray = await loadTemplateMeta("aquarium", "other-mystery", [
      "fish-basic",
      "fish-shark",
    ]);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(2);
    expect(first).toEqual(DEFAULT_TEMPLATE_META);
    expect(second).toEqual(DEFAULT_TEMPLATE_META);
    expect(fromArray).toEqual(DEFAULT_TEMPLATE_META);
  });

  it("returns defaults with one console.warn when template id or theme name is invalid", async () => {
    const fetchMock = vi.fn();
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {
      // suppress expected warning
    });
    vi.stubGlobal("fetch", fetchMock);

    const badTemplate = await loadTemplateMeta("aquarium", "../secret");
    const badTheme = await loadTemplateMeta("../secret", "fish-basic");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(2);
    expect(badTemplate).toEqual(DEFAULT_TEMPLATE_META);
    expect(badTheme).toEqual(DEFAULT_TEMPLATE_META);
  });

  it("returns defaults with one console.warn on network failure", async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {
      // suppress expected warning
    });
    vi.stubGlobal("fetch", fetchMock);

    const meta = await loadTemplateMeta("aquarium", "fish-basic");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(meta).toEqual(DEFAULT_TEMPLATE_META);
  });

  it("returns defaults with one console.warn on HTML 200 or malformed JSON", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {
      // suppress expected warning
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("<!doctype html><html></html>", {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
      ),
    );
    const htmlMeta = await loadTemplateMeta("aquarium", "html-fallback");
    expect(htmlMeta).toEqual(DEFAULT_TEMPLATE_META);
    expect(warnSpy).toHaveBeenCalledTimes(1);

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("{not-json", {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
      ),
    );
    const badJsonMeta = await loadTemplateMeta("aquarium", "bad-json");
    expect(badJsonMeta).toEqual(DEFAULT_TEMPLATE_META);
    expect(warnSpy).toHaveBeenCalledTimes(2);
  });

  it("returns defaults with one console.warn when metadata fails schema validation", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {
      // suppress expected warning
    });

    const invalidPayloads: unknown[] = [
      { facing: "right", swimAxis: "x", baseSize: -1, bend: 0.25 },
      { facing: "right", swimAxis: "x", baseSize: 1, bend: 1.5 },
      { facing: "diagonal", swimAxis: "x", baseSize: 1, bend: 0.25 },
      { facing: "right" },
    ];

    for (let i = 0; i < invalidPayloads.length; i += 1) {
      const payload = invalidPayloads[i];
      vi.stubGlobal(
        "fetch",
        vi.fn(
          async () =>
            new Response(JSON.stringify(payload), {
              status: 200,
              headers: { "content-type": "application/json" },
            }),
        ),
      );
      const meta = await loadTemplateMeta("aquarium", `invalid-${i}`);
      expect(meta).toEqual(DEFAULT_TEMPLATE_META);
    }

    expect(warnSpy).toHaveBeenCalledTimes(invalidPayloads.length);
  });
});
