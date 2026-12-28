import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import aquarium from "../public/themes/aquarium/theme.json";

it("offers the aquarium's animal count and all its backdrop names", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const theme = html
    .split('<section data-theme="aquarium">')[1]
    .split("<section data-theme=")[0];
  expect(theme).toContain(
    `Pick one of ${aquarium.templates.length} sea animals`,
  );
  const captions = Array.from(
    theme.matchAll(/<figcaption>(.*?)<\/figcaption>/gs),
    ([, name]) => name.trim(),
  );
  expect(captions.sort()).toEqual(
    aquarium.backdrops.map(({ name }) => name).sort(),
  );
});
