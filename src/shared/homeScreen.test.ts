import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

interface HeadTag {
  readonly tag: "link" | "meta";
  readonly attrs: Readonly<Record<string, string>>;
}

interface PageExpectation {
  readonly file: string;
  readonly appleTitle: string;
  readonly themeColor: string;
}

const PAGES: readonly PageExpectation[] = [
  { file: "index.html", appleTitle: "Living Canvas", themeColor: "#dbeafe" },
  {
    file: "privacy/index.html",
    appleTitle: "Living Canvas",
    themeColor: "#dbeafe",
  },
  {
    file: "color/index.html",
    appleTitle: "Color",
    themeColor: "#dbeafe",
  },
  {
    file: "display/index.html",
    appleTitle: "Aquarium",
    themeColor: "#08294d",
  },
];

function parseAttributes(rawAttrs: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrPattern = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  for (const match of rawAttrs.matchAll(attrPattern)) {
    const name = match[1].toLowerCase();
    attrs[name] = match[2] ?? match[3] ?? "";
  }
  return attrs;
}

function parseHeadTags(html: string): HeadTag[] {
  const tags: HeadTag[] = [];
  const tagPattern = /<(link|meta)\b([^>]*)>/gi;
  for (const match of html.matchAll(tagPattern)) {
    tags.push({
      tag: match[1].toLowerCase() as HeadTag["tag"],
      attrs: parseAttributes(match[2] ?? ""),
    });
  }
  return tags;
}

function readPage(file: string): HeadTag[] {
  const path = fileURLToPath(new URL(`../../${file}`, import.meta.url));
  return parseHeadTags(readFileSync(path, "utf8"));
}

function linksWithRel(tags: readonly HeadTag[], rel: string): HeadTag[] {
  return tags.filter(
    (tag) => tag.tag === "link" && tag.attrs.rel?.toLowerCase() === rel,
  );
}

function metasWithName(tags: readonly HeadTag[], name: string): HeadTag[] {
  return tags.filter(
    (tag) => tag.tag === "meta" && tag.attrs.name?.toLowerCase() === name,
  );
}

function expectSingleMeta(
  tags: readonly HeadTag[],
  name: string,
  content: string,
): void {
  const metas = metasWithName(tags, name);
  expect(metas).toHaveLength(1);
  expect(metas[0]?.attrs.content).toBe(content);
}

describe("home-screen tags", () => {
  for (const page of PAGES) {
    describe(page.file, () => {
      it("has the icon and apple-touch-icon links exactly once, with the right values", () => {
        const tags = readPage(page.file);

        const icons = linksWithRel(tags, "icon");
        expect(icons).toHaveLength(1);
        expect(icons[0]?.attrs.type).toBe("image/png");
        expect(icons[0]?.attrs.href).toBe("/icons/icon-180.png");

        const appleIcons = linksWithRel(tags, "apple-touch-icon");
        expect(appleIcons).toHaveLength(1);
        expect(appleIcons[0]?.attrs.href).toBe("/icons/icon-180.png");
      });

      it("has the web-app-capable, status-bar, title, and theme-color metas exactly once, with the right values", () => {
        const tags = readPage(page.file);

        expectSingleMeta(tags, "mobile-web-app-capable", "yes");
        expectSingleMeta(tags, "apple-mobile-web-app-capable", "yes");
        expectSingleMeta(
          tags,
          "apple-mobile-web-app-status-bar-style",
          "default",
        );
        expectSingleMeta(
          tags,
          "apple-mobile-web-app-title",
          page.appleTitle,
        );
        expectSingleMeta(tags, "theme-color", page.themeColor);
      });

      it("has no web app manifest", () => {
        const tags = readPage(page.file);
        expect(linksWithRel(tags, "manifest")).toEqual([]);
      });
    });
  }

  it("coloring page keeps its referrer and viewport settings", () => {
    const tags = readPage("color/index.html");

    expectSingleMeta(tags, "referrer", "strict-origin");
    expectSingleMeta(
      tags,
      "viewport",
      "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover",
    );
  });
});
