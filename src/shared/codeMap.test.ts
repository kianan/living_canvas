import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const root = new URL("../../", import.meta.url);

it("docs/code-map.md only names files that exist", () => {
  const map = readFileSync(new URL("docs/code-map.md", root), "utf8");
  const paths = [
    ...map.matchAll(/`((?:src|server|supabase|public)\/[\w./-]+)`/g),
  ].map((match) => match[1]);
  expect(paths.length).toBeGreaterThan(40);
  expect(paths.filter((path) => !existsSync(new URL(path, root)))).toEqual([]);
});
