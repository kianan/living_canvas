import type { Page } from "@playwright/test";
import aquarium from "../public/themes/aquarium/theme.json" with { type: "json" };
import { expect, test } from "./fixtures";
import { patient } from "./patience";

async function rendered(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

async function cycle(page: Page) {
  const { backdrops } = aquarium;
  const current = await page.evaluate(
    () => window.__lc!.display!.sceneryInfo().backdropId,
  );
  const first = backdrops.findIndex((item) => item.id === current) + 1;
  for (const item of [
    ...backdrops.slice(first),
    ...backdrops.slice(0, first),
  ]) {
    await page.keyboard.press("b");
    await page.waitForFunction(
      ({ id, painted }) => {
        const info = window.__lc!.display!.sceneryInfo();
        return (
          info.backdropId === id &&
          !info.imageLoading &&
          info.imageLoaded === painted
        );
      },
      { id: item.id, painted: !!item.image },
    );
    await rendered(page);
    const info = await page.evaluate(() => window.__lc!.display!.sceneryInfo());
    expect(info.effects, item.id).toEqual(item.scenery);
  }
}

test.beforeEach(async ({ page }) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));
  await rendered(page);
});

test("every painting loads and renders its declared effects without page errors", async ({
  page,
}) => {
  await cycle(page);
});

test(
  "ten backdrop cycles release all extra textures and geometries",
  { tag: "@show" },
  async ({ page }) => {
    test.setTimeout(patient(180_000));
    const resources = () =>
      page.evaluate(() => window.__lc!.display!.rendererInfo());
    // Lagoon can lose two geometries when adaptive quality turns off rays
    // and shimmer. Wreck has the same resource count at every quality level.
    await page.mouse.move(300, 300);
    await page.getByTestId("backdrop-button").click();
    await page.getByRole("button", { name: "Sunken ship" }).click();
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => {
      const info = window.__lc!.display!.sceneryInfo();
      return info.backdropId === "wreck" && info.imageLoaded;
    });
    await rendered(page);
    const start = await resources();
    for (let i = 0; i < 10; i++) await cycle(page);
    await expect.poll(resources).toEqual(start);
  },
);
