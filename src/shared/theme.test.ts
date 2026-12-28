import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadTheme } from "./theme";
import {
  templateMetaSchema,
  themeManifestSchema,
  type ThemeManifest,
} from "./types";

const VALID_MANIFEST: ThemeManifest = {
  name: "aquarium",
  title: "Aquarium",
  background: {
    top: "#1b7fbd",
    bottom: "#08294d",
  },
  maxOnScreen: 30,
  motion: "swim",
  templates: ["fish-basic"],
};

describe("loadTheme", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("loads a valid manifest", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify(VALID_MANIFEST), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const manifest = await loadTheme("aquarium");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/themes/aquarium/theme.json");
    expect(manifest).toEqual(VALID_MANIFEST);
  });

  it("throws an error mentioning templates when templates is missing", async () => {
    const missingTemplates = {
      name: "aquarium",
      title: "Aquarium",
      background: {
        top: "#1b7fbd",
        bottom: "#08294d",
      },
      maxOnScreen: 30,
      motion: "swim",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify(missingTemplates), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
      ),
    );

    await expect(loadTheme("aquarium")).rejects.toThrow(
      /aquarium.*templates/i,
    );
  });

  it("throws an error mentioning maxOnScreen when maxOnScreen is -1", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ ...VALID_MANIFEST, maxOnScreen: -1 }),
            {
              status: 200,
              headers: { "content-type": "application/json" },
            },
          ),
      ),
    );

    await expect(loadTheme("aquarium")).rejects.toThrow(
      /aquarium.*maxOnScreen/i,
    );
  });

  it("throws a clear error on HTTP 404", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("Not Found", {
            status: 404,
            statusText: "Not Found",
          }),
      ),
    );

    await expect(loadTheme("missing")).rejects.toThrow(/missing.*404/i);
  });

  it("throws a clear error on an HTML response with status 200", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("<!doctype html><html><body>Living Canvas</body></html>", {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
      ),
    );

    await expect(loadTheme("missing")).rejects.toThrow(/missing.*JSON/i);
  });

  it("throws a clear error on an HTML body even without a text/html header", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("<!doctype html><html><body>Living Canvas</body></html>", {
            status: 200,
          }),
      ),
    );

    await expect(loadTheme("missing")).rejects.toThrow(/missing.*JSON/i);
  });

  it('rejects "../secret" with a clear error and never calls fetch', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(loadTheme("../secret")).rejects.toThrow(/\.\.\/secret/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("aquarium theme files", () => {
  const aquariumDir = fileURLToPath(
    new URL("../../public/themes/aquarium", import.meta.url),
  );

  it("theme.json passes themeManifestSchema", async () => {
    const raw = await readFile(join(aquariumDir, "theme.json"), "utf8");
    const manifest = themeManifestSchema.parse(JSON.parse(raw));

    expect(manifest.name).toBe("aquarium");
    expect(manifest.title).toBe("Aquarium");
    expect(manifest.maxOnScreen).toBe(40);
    expect(manifest.motion).toBe("swim");
    expect(manifest.templates).toContain("fish-basic");
  });

  it("every listed template has an .svg and a valid .json metadata file", async () => {
    const rawManifest = await readFile(join(aquariumDir, "theme.json"), "utf8");
    const manifest = themeManifestSchema.parse(JSON.parse(rawManifest));

    for (const templateId of manifest.templates) {
      const metaRaw = await readFile(
        join(aquariumDir, "templates", `${templateId}.json`),
        "utf8",
      );
      const meta = templateMetaSchema.parse(JSON.parse(metaRaw));
      expect(meta.baseSize).toBeGreaterThan(0);
      expect(meta.bend).toBeGreaterThanOrEqual(0);
      expect(meta.bend).toBeLessThanOrEqual(1);

      const svg = await readFile(
        join(aquariumDir, "templates", `${templateId}.svg`),
        "utf8",
      );
      expect(svg).toContain('viewBox="0 0 1024 1024"');
    }
  });

  it('fish-basic.svg contains exactly one <g id="outline"> and one <path id="silhouette">', async () => {
    const svg = await readFile(
      join(aquariumDir, "templates", "fish-basic.svg"),
      "utf8",
    );

    const outlineMatches = svg.match(/<g\b[^>]*\bid="outline"/g) ?? [];
    const silhouetteMatches = svg.match(/<path\b[^>]*\bid="silhouette"/g) ?? [];

    expect(outlineMatches).toHaveLength(1);
    expect(silhouetteMatches).toHaveLength(1);
    expect(svg).toContain('viewBox="0 0 1024 1024"');
  });
});

it("loads the known artwork when unlockOrder includes an unknown type", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({
      ...VALID_MANIFEST,
      templates: ["fish-basic", "crab"],
      unlockOrder: ["fish-basic", "unknown", "crab"],
    }),
  );
  try {
    expect((await loadTheme("aquarium")).unlockOrder).toEqual([
      "fish-basic",
      "crab",
    ]);
  } finally {
    vi.unstubAllGlobals();
  }
});
