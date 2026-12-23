import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { templateMetaSchema, themeManifestSchema } from "./types";

const ALLOWED_SVG_ELEMENTS = new Set([
  "svg",
  "g",
  "path",
  "circle",
  "ellipse",
]);

const OUTLINE_SHAPE_ELEMENTS = new Set(["path", "circle", "ellipse"]);

const FORBIDDEN_ATTRIBUTES = new Set([
  "transform",
  "style",
  "href",
  "xlink:href",
]);

interface ParsedElement {
  readonly tag: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly selfClosing: boolean;
  readonly insideOutline: boolean;
}

function parseAttributes(rawAttrs: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrPattern = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  for (const match of rawAttrs.matchAll(attrPattern)) {
    const name = match[1].toLowerCase();
    const value = match[2] ?? match[3] ?? "";
    attrs[name] = value;
  }
  return attrs;
}

function parseSvgElements(svg: string): ParsedElement[] {
  const cleaned = svg.replace(/<!--[\s\S]*?-->/g, "");
  const tokenPattern = /<(\/?)([a-zA-Z][\w:-]*)([^>]*)>/g;
  const elements: ParsedElement[] = [];
  let outlineDepth = 0;

  for (const match of cleaned.matchAll(tokenPattern)) {
    const isClosing = match[1] === "/";
    const tag = match[2].toLowerCase();
    const rawAttrs = match[3] ?? "";
    const selfClosing = rawAttrs.trimEnd().endsWith("/");

    if (isClosing) {
      if (tag === "g" && outlineDepth > 0) {
        outlineDepth -= 1;
      }
      continue;
    }

    const attrs = parseAttributes(rawAttrs);
    const insideOutline = outlineDepth > 0;
    elements.push({ tag, attrs, selfClosing, insideOutline });

    if (
      !selfClosing &&
      tag === "g" &&
      (outlineDepth > 0 || attrs.id === "outline")
    ) {
      outlineDepth += 1;
    }
  }

  return elements;
}

function isClosedPathData(d: string): boolean {
  const trimmed = d.trim();
  if (!trimmed || !/^[Mm]/.test(trimmed)) {
    return false;
  }
  if (!/[Zz]$/.test(trimmed)) {
    return false;
  }
  const commands = trimmed.match(/[a-zA-Z]/g) ?? [];
  let openSubpath = false;
  for (const cmd of commands) {
    if (cmd === "M" || cmd === "m") {
      if (openSubpath) {
        return false;
      }
      openSubpath = true;
    } else if (cmd === "Z" || cmd === "z") {
      openSubpath = false;
    }
  }
  return !openSubpath;
}

const aquariumDir = fileURLToPath(
  new URL("../../public/themes/aquarium", import.meta.url),
);
const manifest = themeManifestSchema.parse(
  JSON.parse(readFileSync(join(aquariumDir, "theme.json"), "utf8")),
);

describe("aquarium templates validation", () => {
  it("lists all twenty-five templates in order", () => {
    expect(manifest.templates[0]).toBe("fish-basic");
    expect(manifest.templates).toEqual([
      "fish-basic",
      "fish-puffer",
      "fish-angel",
      "fish-shark",
      "turtle",
      "jellyfish",
      "octopus",
      "seahorse",
      "crab",
      "clownfish",
      "boxfish",
      "parrotfish",
      "cuttlefish",
      "leaf-sheep",
      "sea-bunny",
      "garden-eels",
      "blue-whale",
      "whale-shark",
      "hammerhead",
      "manta-ray",
      "dolphin",
      "giant-jellyfish",
      "blacktip-shark",
      "mola-mola",
      "tuna",
    ]);
  });

  for (const templateId of manifest.templates) {
    describe(templateId, () => {
      it("has a valid .json metadata file with sensible baseSize and bend", async () => {
        const rawMeta = await readFile(
          join(aquariumDir, "templates", `${templateId}.json`),
          "utf8",
        );
        const meta = templateMetaSchema.parse(JSON.parse(rawMeta));

        expect(["right", "front"]).toContain(meta.facing);
        expect(["x", "y"]).toContain(meta.swimAxis);
        expect(meta.baseSize).toBeGreaterThanOrEqual(0.7);
        expect(meta.baseSize).toBeLessThanOrEqual(2);
        expect(meta.bend).toBeGreaterThanOrEqual(0);
        expect(meta.bend).toBeLessThanOrEqual(1);
      });

      it("uses only allowed SVG elements with no transforms, scripts, styles, links, or text", async () => {
        const svg = await readFile(
          join(aquariumDir, "templates", `${templateId}.svg`),
          "utf8",
        );

        expect(svg).not.toMatch(/<!(?:DOCTYPE|ENTITY)/i);
        expect(svg).not.toMatch(/<(?:script|style|a|link|text|tspan)\b/i);

        const elements = parseSvgElements(svg);
        expect(elements.length).toBeGreaterThan(2);
        expect(elements[0]?.tag).toBe("svg");
        expect(elements[0]?.attrs.viewbox).toBe("0 0 1024 1024");

        for (const el of elements) {
          expect(ALLOWED_SVG_ELEMENTS.has(el.tag)).toBe(true);
          for (const attrName of Object.keys(el.attrs)) {
            expect(FORBIDDEN_ATTRIBUTES.has(attrName)).toBe(false);
            expect(attrName.startsWith("on")).toBe(false);
          }
        }
      });

      it('has exactly one <g id="outline"> with matching stroke style and one closed <path id="silhouette">', async () => {
        const svg = await readFile(
          join(aquariumDir, "templates", `${templateId}.svg`),
          "utf8",
        );
        const elements = parseSvgElements(svg);

        const groups = elements.filter((el) => el.tag === "g");
        expect(groups).toHaveLength(1);
        const outlineGroup = groups[0];
        expect(outlineGroup?.attrs.id).toBe("outline");
        expect(outlineGroup?.attrs.fill).toBe("none");
        expect(outlineGroup?.attrs.stroke?.toLowerCase()).toBe("#000000");
        expect(outlineGroup?.attrs["stroke-linecap"]).toBe("round");
        expect(outlineGroup?.attrs["stroke-linejoin"]).toBe("round");

        const strokeWidth = Number(outlineGroup?.attrs["stroke-width"]);
        expect(Number.isFinite(strokeWidth)).toBe(true);
        expect(strokeWidth).toBeGreaterThanOrEqual(10);
        expect(strokeWidth).toBeLessThanOrEqual(14);

        const outlineChildren = elements.filter((el) => el.insideOutline);
        expect(outlineChildren.length).toBeGreaterThan(0);
        for (const child of outlineChildren) {
          expect(OUTLINE_SHAPE_ELEMENTS.has(child.tag)).toBe(true);
          if (child.attrs.fill !== undefined) {
            expect(child.attrs.fill).toBe("none");
          }
        }

        const silhouettes = elements.filter(
          (el) => el.attrs.id === "silhouette",
        );
        expect(silhouettes).toHaveLength(1);
        const silhouette = silhouettes[0];
        expect(silhouette?.tag).toBe("path");
        expect(silhouette?.insideOutline).toBe(false);
        expect(isClosedPathData(silhouette?.attrs.d ?? "")).toBe(true);
      });
    });
  }
});
