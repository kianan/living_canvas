import { test as browserTest, type Page } from "@playwright/test";
import aquarium from "../public/themes/aquarium/theme.json" with { type: "json" };
import { expect, test } from "./fixtures";

const { backdrops } = aquarium;

async function openDisplay(page: Page) {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));
}

async function addAnimals(page: Page) {
  await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.getContext("2d")!.fillRect(0, 0, canvas.width, canvas.height);
    for (const [i, name] of ["Fin", "Pip"].entries()) {
      await window.__lc!.display!.addDrawing(
        {
          id: name,
          name,
          sessionId:
            document.querySelector<HTMLElement>("#app")!.dataset.sessionId!,
          templateId: "fish-basic",
          imageUrl: canvas.toDataURL(),
          createdAt: new Date().toISOString(),
        },
        { arrival: "instant", x: i ? 3 : -3, y: 0, z: 0, speed: 1, heading: 1 },
      );
    }
  });
}

const scenery = (page: Page) =>
  page.evaluate(() => window.__lc!.display!.sceneryInfo());

test("an unknown saved backdrop shows lagoon colors even before the theme arrives", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "lc.backdrop",
      JSON.stringify({ id: "retired", top: "#ff0000", bottom: "#ffff00" }),
    );
  });
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const manifest = "**/themes/aquarium/theme.json";
  await page.route(manifest, async (route) => {
    await pending;
    await route.continue();
  });
  const requested = page.waitForRequest(manifest);
  await page.goto("/display/?test=1", { waitUntil: "domcontentloaded" });
  await requested;
  const first = await page.evaluate(() => getComputedStyle(document.body).backgroundImage);
  release();
  await page.waitForFunction(() => Boolean(window.__lc?.display));
  expect((await scenery(page)).backdropId).toBe("lagoon");
  const restored = await page.evaluate(() => getComputedStyle(document.body).backgroundImage);
  expect(first).toBe(restored);
});

test("choosing Candy sea keeps the same named animals and restores the painting on reload", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/backdrops/")) requests.push(request.url());
  });
  await openDisplay(page);
  await addAnimals(page);
  expect(requests).toEqual([]);
  const animals = () =>
    page.evaluate(() => {
      const display = window.__lc!.display!;
      return {
        ids: display.ids(),
        count: display.count(),
        names: display.positions().map((p) => p.name),
      };
    });
  const before = await animals();
  expect(before.count).toBe(2);
  await page.mouse.move(300, 300);
  const trigger = page.getByRole("button", { name: "Backdrop", exact: true });
  await trigger.click();
  const panel = page.getByTestId("backdrop-panel");
  const candy = panel.getByRole("button", { name: "Candy sea" });
  await expect(candy.locator("img")).toHaveAttribute("src", /candy.webp$/);
  await candy.click();
  await expect(candy).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(() => scenery(page))
    .toMatchObject({
      backdropId: "candy",
      imageLoaded: true,
      active: ["rays", "bubbles"],
    });
  expect(await animals()).toEqual(before);
  await page.getByTestId("settings-button").click();
  await expect(panel).toBeHidden();
  await expect(page.getByTestId("settings-menu")).toBeVisible();
  await trigger.click();
  await expect(page.getByTestId("settings-menu")).toBeHidden();
  await expect(panel).toBeVisible();
  await page.locator("h1").click();
  await expect(panel).toBeHidden();
  await page.reload();
  await page.waitForFunction(() => Boolean(window.__lc?.display));
  expect((await scenery(page)).backdropId).toBe("candy");
  await expect.poll(() => scenery(page)).toMatchObject({ imageLoaded: true });
});

// The intentional 404 produces a browser console error.
browserTest(
  "a missing painting leaves the selected gradient and swimming animals",
  async ({ page }) => {
    await page.route("**/backdrops/candy.webp", (route) =>
      route.fulfill({ status: 404 }),
    );
    await openDisplay(page);
    await addAnimals(page);
    const candy = backdrops.find((item) => item.id === "candy")!;
    for (let i = 0; i < backdrops.indexOf(candy); i++)
      await page.keyboard.press("b");
    await expect
      .poll(() => scenery(page))
      .toMatchObject({
        backdropId: "candy",
        imageLoaded: false,
        imageLoading: false,
      });
    expect(
      await page.evaluate(({ top, bottom }) => {
        const sample = document.createElement("div");
        sample.style.background = `linear-gradient(180deg, ${top} 0%, ${bottom} 100%)`;
        return sample.style.background === document.body.style.background;
      }, candy),
    ).toBe(true);
    const positions = await page.evaluate(() =>
      window.__lc!.display!.positions(),
    );
    expect(positions.map((p) => p.phase)).toEqual(["swimming", "swimming"]);
  },
);

test("B visits each backdrop once and ignores typing and modified shortcuts", async ({
  page,
}) => {
  await openDisplay(page);
  for (const item of [...backdrops.slice(1), backdrops[0]]) {
    await page.keyboard.press("b");
    expect((await scenery(page)).backdropId).toBe(item.id);
  }
  for (const key of ["Alt+b", "Control+b", "Meta+b"]) {
    await page.keyboard.press(key);
    expect((await scenery(page)).backdropId).toBe(backdrops[0].id);
  }
  await page.keyboard.press("s");
  const input = page.getByTestId("aquarium-name-input");
  await input.fill("");
  for (const key of "Bob") {
    await input.pressSequentially(key);
    expect((await scenery(page)).backdropId).toBe(backdrops[0].id);
  }
  await expect(input).toHaveValue("Bob");
});

for (const [width, height] of [
  [1280, 720],
  [1024, 768],
  [1920, 1080],
]) {
  test(`remote control and unobstructed backdrop panel at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await openDisplay(page);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByTestId("backdrop-button")).toBeFocused();
    await page.keyboard.press("Enter");
    const panel = page.getByTestId("backdrop-panel");
    await expect(panel).toBeInViewport({ ratio: 1 });
    await expect(panel.getByRole("button")).toHaveCount(backdrops.length);
    expect(
      await panel.evaluate((el) => {
        const p = el.getBoundingClientRect();
        return (
          el.scrollHeight <= el.clientHeight &&
          [
            ...document.querySelectorAll(
              'h1, [data-testid="theme-title"], .settings-button, .qr-card',
            ),
          ].every((node) => {
            const r = node.getBoundingClientRect();
            return (
              p.left >= r.right ||
              p.right <= r.left ||
              p.top >= r.bottom ||
              p.bottom <= r.top
            );
          })
        );
      }),
    ).toBe(true);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    expect((await scenery(page)).backdropId).toBe(backdrops[1].id);
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  });
}

test(
  "two full cycles release old textures and geometries",
  { tag: "@show" },
  async ({ page }) => {
    await openDisplay(page);
    const resources = () =>
      page.evaluate(() => window.__lc!.display!.rendererInfo());
    const start = await resources();
    for (let i = 0; i < 2; i++) {
      for (const item of [...backdrops.slice(1), backdrops[0]]) {
        await page.keyboard.press("b");
        await expect
          .poll(() => scenery(page))
          .toMatchObject({ backdropId: item.id, imageLoaded: !!item.image });
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() => resolve()),
            ),
        );
      }
      await expect.poll(resources).toEqual(start);
    }
  },
);
