import type { Drawing, ThemeManifest } from "../src/shared/types";
import { expect, test } from "./fixtures";

const VALID_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";

const BROKEN_IMAGE_DATA_URL = "data:image/png;base64,not-a-valid-png";
const CORRUPT_PNG_DATA_URL = "data:image/png;base64,AAAA";

function makeDrawing(id: string, imageUrl = VALID_PNG_DATA_URL): Drawing {
  return {
    id,
    sessionId: "550e8400-e29b-41d4-a716-446655440000",
    templateId: "fish-basic",
    imageUrl,
    createdAt: "2026-12-22T00:00:00.000Z",
  };
}

test("addDrawing adds a fish once and ignores duplicate ids", async ({
  page,
}) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const drawing = makeDrawing("fish-1");

  const counts = await page.evaluate(async (d) => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("window.__lc.display is not registered");
    }

    await Promise.all([display.addDrawing(d), display.addDrawing(d)]);
    const afterFirst = display.count();

    await display.addDrawing(d);
    const afterDuplicate = display.count();

    return { afterFirst, afterDuplicate, ids: display.ids() };
  }, drawing);

  expect(counts.afterFirst).toBe(1);
  expect(counts.afterDuplicate).toBe(1);
  expect(counts.ids).toEqual(["fish-1"]);
});

test("a fish's x position changes over time", async ({ page }) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const initialX = await page.evaluate(async (d) => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("window.__lc.display is not registered");
    }
    await display.addDrawing(d);
    const pos = display.positions()[0];
    if (!pos) {
      throw new Error("Expected at least one fish position");
    }
    return pos.x;
  }, makeDrawing("mover-1"));

  await expect
    .poll(async () => {
      return page.evaluate(() => {
        const pos = window.__lc?.display?.positions()[0];
        return pos ? pos.x : null;
      });
    })
    .not.toBe(initialX);
});

test("adding maxOnScreen + 1 drawings caps count at maxOnScreen and evicts the first id", async ({
  page,
}) => {
  const themeRes = await page.request.get("/themes/aquarium/theme.json");
  expect(themeRes.ok()).toBe(true);
  const theme = (await themeRes.json()) as ThemeManifest;
  const maxOnScreen = theme.maxOnScreen;

  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const drawings = Array.from({ length: maxOnScreen + 1 }, (_, index) =>
    makeDrawing(`fish-${index}`),
  );

  const result = await page.evaluate(async (items) => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("window.__lc.display is not registered");
    }
    for (const item of items) {
      await display.addDrawing(item);
    }
    return {
      count: display.count(),
      ids: display.ids(),
    };
  }, drawings);

  expect(result.count).toBe(maxOnScreen);
  expect(result.ids).not.toContain("fish-0");
  expect(result.ids).toContain("fish-1");
  expect(result.ids).toContain(`fish-${maxOnScreen}`);
});

test("clear() removes all fish and broken image URLs leave count unchanged without console.error", async ({
  page,
}) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const result = await page.evaluate(
    async ({ validDrawing, brokenDrawing, corruptDrawing }) => {
      const display = window.__lc?.display;
      if (!display) {
        throw new Error("window.__lc.display is not registered");
      }

      await display.addDrawing(validDrawing);
      const countAfterValid = display.count();

      await display.addDrawing(brokenDrawing);
      const countAfterBroken = display.count();

      await display.addDrawing(corruptDrawing);
      const countAfterCorrupt = display.count();

      display.clear();
      const countAfterClear = display.count();
      const idsAfterClear = display.ids();

      const inFlight = display.addDrawing({
        ...validDrawing,
        id: "in-flight-1",
      });
      display.clear();
      await inFlight;
      const countAfterClearWhileLoading = display.count();

      return {
        countAfterValid,
        countAfterBroken,
        countAfterCorrupt,
        countAfterClear,
        idsAfterClear,
        countAfterClearWhileLoading,
      };
    },
    {
      validDrawing: makeDrawing("valid-1", VALID_PNG_DATA_URL),
      brokenDrawing: makeDrawing("broken-1", BROKEN_IMAGE_DATA_URL),
      corruptDrawing: makeDrawing("corrupt-1", CORRUPT_PNG_DATA_URL),
    },
  );

  expect(result.countAfterValid).toBe(1);
  expect(result.countAfterBroken).toBe(1);
  expect(result.countAfterCorrupt).toBe(1);
  expect(result.countAfterClear).toBe(0);
  expect(result.idsAfterClear).toEqual([]);
  expect(result.countAfterClearWhileLoading).toBe(0);
});

test("canvas fills the window after viewport resize and h1, theme title, and QR stay visible", async ({
  page,
}) => {
  await page.goto("/display/");

  const canvas = page.getByTestId("aquarium-canvas");
  await expect(canvas).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByTestId("theme-title")).toHaveText("Aquarium");
  await expect(page.getByTestId("qr")).toBeVisible();

  for (const size of [
    { width: 900, height: 600 },
    { width: 640, height: 480 },
  ]) {
    await page.setViewportSize(size);

    await expect
      .poll(async () => {
        return page.evaluate(() => {
          const el = document.querySelector<HTMLCanvasElement>(
            '[data-testid="aquarium-canvas"]',
          );
          if (!el) {
            return null;
          }
          const rect = el.getBoundingClientRect();
          const cappedDpr = Math.min(window.devicePixelRatio || 1, 2);
          return {
            rectWidth: Math.round(rect.width),
            rectHeight: Math.round(rect.height),
            innerWidth: window.innerWidth,
            innerHeight: window.innerHeight,
            bufferMatches:
              Math.abs(el.width - Math.floor(window.innerWidth * cappedDpr)) <=
                1 &&
              Math.abs(
                el.height - Math.floor(window.innerHeight * cappedDpr),
              ) <= 1,
          };
        });
      })
      .toEqual({
        rectWidth: size.width,
        rectHeight: size.height,
        innerWidth: size.width,
        innerHeight: size.height,
        bufferMatches: true,
      });

    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByTestId("theme-title")).toBeVisible();
    await expect(page.getByTestId("qr")).toBeVisible();
  }
});

test("built /color/ page does not load Three.js (no script contains WebGLRenderer)", async ({
  page,
}) => {
  const scriptUrls: string[] = [];

  page.on("response", (response) => {
    const contentType = response.headers()["content-type"] ?? "";
    const url = response.url();
    if (
      contentType.includes("javascript") ||
      new URL(url).pathname.endsWith(".js")
    ) {
      scriptUrls.push(url);
    }
  });

  await page.goto("/color/?s=550e8400-e29b-41d4-a716-446655440000");
  await expect(page.getByTestId("canvas")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByTestId("theme-title")).toHaveText("Aquarium");

  expect(scriptUrls.length).toBeGreaterThan(0);

  for (const url of new Set(scriptUrls)) {
    const res = await page.request.get(url);
    expect(res.ok()).toBe(true);
    const body = await res.text();
    expect(body, `Script ${url} must not contain WebGLRenderer`).not.toContain(
      "WebGLRenderer",
    );
  }
});

test("shows fallback message instead of crashing when WebGL is unavailable", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      configurable: true,
      writable: true,
      value(
        this: HTMLCanvasElement,
        contextId: string,
        options?: unknown,
      ): RenderingContext | null {
        if (
          contextId === "webgl2" ||
          contextId === "webgl" ||
          contextId === "experimental-webgl"
        ) {
          return null;
        }
        return Reflect.apply(originalGetContext, this, [
          contextId,
          options,
        ]) as RenderingContext | null;
      },
    });
  });

  await page.goto("/display/");

  await expect(page.getByTestId("webgl-fallback")).toBeVisible();
  await expect(page.getByTestId("webgl-fallback")).toHaveText(
    "This screen can't show the aquarium",
  );
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByTestId("theme-title")).toHaveText("Aquarium");
  await expect(page.getByTestId("qr")).toBeVisible();
});
