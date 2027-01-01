import { readFile } from "node:fs/promises";
import { expect, test } from "./fixtures";

test.skip(({ browserName }) => browserName !== "chromium", "Desktop display");
test.use({ timezoneId: "UTC", viewport: { width: 1280, height: 720 } });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-27T12:00:00Z"));
  await page.goto("/display/?test=1&stats=1");
  await page.waitForFunction(() => window.__lc?.display);
  await page.keyboard.press("s");
  await expect(page.getByTestId("settings-menu")).toBeVisible();
});

test("Take a photo downloads a full-size PNG with a named animal in the tank", async ({
  page,
}) => {
  await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ff6600";
    ctx.beginPath();
    ctx.ellipse(150, 75, 140, 65, 0, 0, 2 * Math.PI);
    ctx.fill();
    await window.__lc!.display!.addDrawing(
      {
        id: "photo-fish",
        sessionId:
          document.querySelector<HTMLElement>("#app")!.dataset.sessionId!,
        templateId: "fish-basic",
        imageUrl: canvas.toDataURL(),
        name: "Pip",
        createdAt: new Date().toISOString(),
      },
      { x: 0, y: 0, z: -1, arrival: "instant" },
    );
  });
  await page.waitForFunction(
    () => window.__lc?.display?.positions()[0]?.nameTag,
  );
  await page.getByTestId("aquarium-name-input").fill("Nemo's Lagoon");
  const size = await page
    .getByTestId("aquarium-canvas")
    .evaluate((canvas: HTMLCanvasElement) => [canvas.width, canvas.height]);
  const pending = page.waitForEvent("download");
  await page.getByTestId("take-photo").click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe("nemos-lagoon-2026-12-27.png");
  const bytes = await readFile(await download.path());
  expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  const photo = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = "data:image/png;base64," + data;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    // Sample below the title so text on an empty buffer cannot pass.
    const pixels = new Uint32Array(
      ctx.getImageData(0, image.height / 2, image.width, image.height / 2).data
        .buffer,
    );
    return {
      size: [image.width, image.height],
      varied: pixels.some((pixel) => pixel !== pixels[0]),
    };
  }, bytes.toString("base64"));
  expect(photo).toEqual({ size, varied: true });
});

test("P saves a photo only outside the name field", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const input = page.getByTestId("aquarium-name-input");
  await input.focus();
  const snapshots = await page.evaluateHandle(() => {
    const canvas = document.querySelector<HTMLCanvasElement>(".scene-canvas")!;
    const original = canvas.toBlob.bind(canvas);
    const calls: number[] = [];
    canvas.toBlob = (...args) => {
      calls.push(1);
      original(...args);
    };
    return calls;
  });
  await input.pressSequentially("Pip");
  await expect(input).toHaveValue("Pip");
  expect(await snapshots.jsonValue()).toEqual([]);
  await page.getByTestId("take-photo").focus();
  const pending = page.waitForEvent("download");
  await page.keyboard.press("Shift+p");
  expect((await pending).suggestedFilename()).toBe("pip-2026-12-27.png");
  await expect(page.getByTestId("take-photo")).toHaveText("Saved");
});

test("photo fits above the last Clear all animals button at 1280×720", async ({
  page,
}) => {
  const menu = page.getByTestId("settings-menu");
  await expect(menu).toBeInViewport({ ratio: 1 });
  const photo = menu.getByTestId("take-photo");
  await expect(photo).toHaveText("Take a photo");
  await expect(photo).toBeInViewport({ ratio: 1 });
  const last = menu.locator("button").last();
  await expect(last).toHaveText("Clear all animals");
  await expect(last).toBeInViewport({ ratio: 1 });
  expect(
    await menu
      .locator(".settings-menu-columns")
      .evaluate(
        (el) =>
          el.scrollHeight <= el.clientHeight &&
          el.scrollWidth <= el.clientWidth,
      ),
  ).toBe(true);
});
