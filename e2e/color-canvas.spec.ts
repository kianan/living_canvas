import type { Page } from "@playwright/test";
import type { RgbaPixel } from "../src/color/canvas/ColoringCanvas";
import { expect, test } from "./fixtures";

const VALID_SESSION_ID = "11111111-1111-4111-8111-111111111111";
const TEST_COLOR_URL = `/color/?s=${VALID_SESSION_ID}&test=1`;

interface CanvasPoint {
  x: number;
  y: number;
}

async function dispatchStroke(
  page: Page,
  points: readonly CanvasPoint[],
  options: { pointerId?: number; pointerType?: string } = {},
): Promise<void> {
  const pointerId = options.pointerId ?? 1;
  const pointerType = options.pointerType ?? "pen";

  await page.evaluate(
    ({ pts, id, type }) => {
      const target = document.querySelector<HTMLElement>(
        '[data-testid="canvas"]',
      );
      if (!target || pts.length === 0) {
        throw new Error("Canvas element not found or empty stroke");
      }

      const rect = target.getBoundingClientRect();
      const toClient = (p: { x: number; y: number }) => ({
        clientX: rect.left + (p.x / 1024) * rect.width,
        clientY: rect.top + (p.y / 1024) * rect.height,
      });

      const first = toClient(pts[0]);
      target.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId: id,
          pointerType: type,
          isPrimary: true,
          button: 0,
          buttons: 1,
          bubbles: true,
          cancelable: true,
          clientX: first.clientX,
          clientY: first.clientY,
        }),
      );

      for (let i = 1; i < pts.length; i += 1) {
        const next = toClient(pts[i]);
        target.dispatchEvent(
          new PointerEvent("pointermove", {
            pointerId: id,
            pointerType: type,
            isPrimary: true,
            button: 0,
            buttons: 1,
            bubbles: true,
            cancelable: true,
            clientX: next.clientX,
            clientY: next.clientY,
          }),
        );
      }

      const last = toClient(pts[pts.length - 1]);
      target.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: id,
          pointerType: type,
          isPrimary: true,
          button: 0,
          buttons: 0,
          bubbles: true,
          cancelable: true,
          clientX: last.clientX,
          clientY: last.clientY,
        }),
      );
    },
    { pts: points, id: pointerId, type: pointerType },
  );
}

async function samplePaint(
  page: Page,
  x: number,
  y: number,
): Promise<RgbaPixel> {
  return page.evaluate(
    ({ px, py }) => {
      const canvas = window.__lc?.canvas;
      if (!canvas) {
        throw new Error("window.__lc.canvas is not registered");
      }
      return canvas.samplePaint(px, py);
    },
    { px: x, py: y },
  );
}

async function isCanvasEmpty(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const canvas = window.__lc?.canvas;
    if (!canvas) {
      throw new Error("window.__lc.canvas is not registered");
    }
    return canvas.isEmpty();
  });
}

test("stroke across the body paints chosen color with alpha 255 and tap leaves a dot", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();
  expect(await isCanvasEmpty(page)).toBe(true);

  await dispatchStroke(page, [
    { x: 400, y: 450 },
    { x: 520, y: 450 },
    { x: 660, y: 450 },
  ]);

  expect(await isCanvasEmpty(page)).toBe(false);
  expect(await samplePaint(page, 450, 450)).toEqual([239, 68, 68, 255]);
  expect(await samplePaint(page, 540, 450)).toEqual([239, 68, 68, 255]);
  expect(await samplePaint(page, 640, 450)).toEqual([239, 68, 68, 255]);

  // A single tap leaves a dot.
  await dispatchStroke(page, [{ x: 440, y: 560 }]);
  expect(await samplePaint(page, 440, 560)).toEqual([239, 68, 68, 255]);
});

test("stroke completely outside the fish leaves alpha 0 and isEmpty() true", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  await dispatchStroke(page, [
    { x: 30, y: 30 },
    { x: 100, y: 80 },
    { x: 180, y: 60 },
  ]);

  expect(await samplePaint(page, 30, 30)).toEqual([0, 0, 0, 0]);
  expect(await samplePaint(page, 100, 80)).toEqual([0, 0, 0, 0]);
  expect(await samplePaint(page, 180, 60)).toEqual([0, 0, 0, 0]);
  expect(await isCanvasEmpty(page)).toBe(true);
});

test("stroke starting inside and ending outside paints only the inside part", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  await dispatchStroke(page, [
    { x: 480, y: 512 },
    { x: 700, y: 512 },
    { x: 910, y: 512 },
    { x: 990, y: 512 },
  ]);

  expect(await isCanvasEmpty(page)).toBe(false);
  expect(await samplePaint(page, 500, 512)).toEqual([239, 68, 68, 255]);
  expect(await samplePaint(page, 700, 512)).toEqual([239, 68, 68, 255]);
  expect(await samplePaint(page, 955, 512)).toEqual([0, 0, 0, 0]);
  expect(await samplePaint(page, 985, 512)).toEqual([0, 0, 0, 0]);
});

test("outline layer pixels are identical before and after painting over an outline line", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  const result = await page.evaluate(() => {
    const canvas = window.__lc?.canvas;
    const container = document.querySelector<HTMLElement>(
      '[data-testid="canvas"]',
    );
    if (!canvas || !container) {
      throw new Error("Canvas not initialized");
    }

    const outlineCtx = canvas.outlineCanvas.getContext("2d");
    if (!outlineCtx) {
      throw new Error("Outline 2D context unavailable");
    }

    const before = new Uint8ClampedArray(
      outlineCtx.getImageData(0, 0, 1024, 1024).data,
    );

    let nonZeroBefore = 0;
    for (let i = 3; i < before.length; i += 4) {
      if (before[i] > 0) {
        nonZeroBefore += 1;
      }
    }

    // Paint directly across the top of the eye outline circle (775, 428).
    const rect = container.getBoundingClientRect();
    const toClient = (x: number, y: number) => ({
      clientX: rect.left + (x / 1024) * rect.width,
      clientY: rect.top + (y / 1024) * rect.height,
    });

    const start = toClient(710, 428);
    const mid = toClient(775, 428);
    const end = toClient(840, 428);

    container.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerId: 1,
        pointerType: "pen",
        isPrimary: true,
        bubbles: true,
        cancelable: true,
        clientX: start.clientX,
        clientY: start.clientY,
      }),
    );
    container.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId: 1,
        pointerType: "pen",
        isPrimary: true,
        bubbles: true,
        cancelable: true,
        clientX: mid.clientX,
        clientY: mid.clientY,
      }),
    );
    container.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId: 1,
        pointerType: "pen",
        isPrimary: true,
        bubbles: true,
        cancelable: true,
        clientX: end.clientX,
        clientY: end.clientY,
      }),
    );
    container.dispatchEvent(
      new PointerEvent("pointerup", {
        pointerId: 1,
        pointerType: "pen",
        isPrimary: true,
        bubbles: true,
        cancelable: true,
        clientX: end.clientX,
        clientY: end.clientY,
      }),
    );

    const after = outlineCtx.getImageData(0, 0, 1024, 1024).data;
    let mismatches = 0;
    for (let i = 0; i < before.length; i += 1) {
      if (before[i] !== after[i]) {
        mismatches += 1;
      }
    }

    return {
      nonZeroBefore,
      mismatches,
      paintUnderLine: canvas.samplePaint(775, 428),
    };
  });

  expect(result.nonZeroBefore).toBeGreaterThan(1000);
  expect(result.mismatches).toBe(0);
  expect(result.paintUnderLine).toEqual([239, 68, 68, 255]);
});

test("touch events draw, second pointer is ignored during stroke, touch-action is none, and iPad layouts do not scroll", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  const canvas = page.getByTestId("canvas");
  await expect(canvas).toBeVisible();

  const touchAction = await canvas.evaluate(
    (el) => window.getComputedStyle(el).touchAction,
  );
  expect(touchAction).toBe("none");

  // Touch stroke draws.
  await dispatchStroke(
    page,
    [
      { x: 400, y: 440 },
      { x: 500, y: 440 },
      { x: 600, y: 440 },
    ],
    { pointerId: 10, pointerType: "touch" },
  );
  expect(await samplePaint(page, 500, 440)).toEqual([239, 68, 68, 255]);

  // Clear, then test that a second simultaneous pointer adds nothing.
  await page.getByRole("button", { name: "Clear" }).click();
  expect(await isCanvasEmpty(page)).toBe(true);

  await page.evaluate(() => {
    const target = document.querySelector<HTMLElement>(
      '[data-testid="canvas"]',
    );
    if (!target) {
      throw new Error("Canvas element not found");
    }
    const rect = target.getBoundingClientRect();
    const toClient = (x: number, y: number) => ({
      clientX: rect.left + (x / 1024) * rect.width,
      clientY: rect.top + (y / 1024) * rect.height,
    });

    const p1Start = toClient(410, 450);
    const p1Mid = toClient(490, 450);
    const p1End = toClient(580, 450);
    const p2Start = toClient(440, 580);
    const p2End = toClient(540, 580);

    target.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerId: 1,
        pointerType: "touch",
        isPrimary: true,
        bubbles: true,
        cancelable: true,
        clientX: p1Start.clientX,
        clientY: p1Start.clientY,
      }),
    );
    target.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId: 1,
        pointerType: "touch",
        isPrimary: true,
        bubbles: true,
        cancelable: true,
        clientX: p1Mid.clientX,
        clientY: p1Mid.clientY,
      }),
    );

    // Second pointer arrives while pointer 1 is still active: must be ignored.
    target.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerId: 2,
        pointerType: "touch",
        isPrimary: false,
        bubbles: true,
        cancelable: true,
        clientX: p2Start.clientX,
        clientY: p2Start.clientY,
      }),
    );
    target.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId: 2,
        pointerType: "touch",
        isPrimary: false,
        bubbles: true,
        cancelable: true,
        clientX: p2End.clientX,
        clientY: p2End.clientY,
      }),
    );
    target.dispatchEvent(
      new PointerEvent("pointerup", {
        pointerId: 2,
        pointerType: "touch",
        isPrimary: false,
        bubbles: true,
        cancelable: true,
        clientX: p2End.clientX,
        clientY: p2End.clientY,
      }),
    );

    // First pointer finishes its stroke.
    target.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId: 1,
        pointerType: "touch",
        isPrimary: true,
        bubbles: true,
        cancelable: true,
        clientX: p1End.clientX,
        clientY: p1End.clientY,
      }),
    );
    target.dispatchEvent(
      new PointerEvent("pointerup", {
        pointerId: 1,
        pointerType: "touch",
        isPrimary: true,
        bubbles: true,
        cancelable: true,
        clientX: p1End.clientX,
        clientY: p1End.clientY,
      }),
    );
  });

  expect(await samplePaint(page, 500, 450)).toEqual([239, 68, 68, 255]);
  expect(await samplePaint(page, 440, 580)).toEqual([0, 0, 0, 0]);
  expect(await samplePaint(page, 490, 580)).toEqual([0, 0, 0, 0]);
  expect(await samplePaint(page, 540, 580)).toEqual([0, 0, 0, 0]);

  // Verify no scrollable overflow and >=56x56 buttons in both iPad orientations,
  // and that rotating preserves paint.
  for (const viewport of [
    { width: 1194, height: 834 },
    { width: 834, height: 1194 },
  ]) {
    await page.setViewportSize(viewport);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByTestId("theme-title")).toBeVisible();
    await expect(canvas).toBeVisible();

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
    expect(overflow.scrollHeight).toBeLessThanOrEqual(overflow.innerHeight);

    const canvasBox = await canvas.boundingBox();
    expect(canvasBox).not.toBeNull();
    if (canvasBox) {
      expect(canvasBox.x).toBeGreaterThanOrEqual(0);
      expect(canvasBox.y).toBeGreaterThanOrEqual(0);
      expect(canvasBox.x + canvasBox.width).toBeLessThanOrEqual(
        viewport.width,
      );
      expect(canvasBox.y + canvasBox.height).toBeLessThanOrEqual(
        viewport.height,
      );
    }

    const buttons = page.getByTestId("toolbar").getByRole("button");
    // Tools are added over time; every button found is checked below.
    await expect.poll(() => buttons.count()).toBeGreaterThanOrEqual(14);
    const buttonCount = await buttons.count();
    for (let i = 0; i < buttonCount; i += 1) {
      const box = await buttons.nth(i).boundingBox();
      expect(box).not.toBeNull();
      if (box) {
        expect(box.width).toBeGreaterThanOrEqual(56);
        expect(box.height).toBeGreaterThanOrEqual(56);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
        expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
      }
    }

    // Paint survives orientation changes.
    expect(await samplePaint(page, 500, 450)).toEqual([239, 68, 68, 255]);
  }
});

test("choosing another color and brush size changes next stroke and Clear empties paint", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  // Default selections: Red color and Medium brush.
  await expect(page.getByRole("button", { name: "Red" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(
    page.getByRole("button", { name: "Medium brush" }),
  ).toHaveAttribute("aria-pressed", "true");

  // Select Blue + Small brush (16px diameter, 8px radius).
  await page.getByRole("button", { name: "Blue" }).click();
  await expect(page.getByRole("button", { name: "Blue" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("button", { name: "Red" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );

  await page.getByRole("button", { name: "Small brush" }).click();
  await expect(
    page.getByRole("button", { name: "Small brush" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: "Medium brush" }),
  ).toHaveAttribute("aria-pressed", "false");

  await dispatchStroke(page, [{ x: 440, y: 450 }]);
  expect(await samplePaint(page, 440, 450)).toEqual([59, 130, 246, 255]);
  // 22px away is outside the 8px radius of the small brush.
  expect(await samplePaint(page, 440, 472)).toEqual([0, 0, 0, 0]);

  // Select Green + Large brush (64px diameter, 32px radius).
  await page.getByRole("button", { name: "Green" }).click();
  await page.getByRole("button", { name: "Large brush" }).click();
  await expect(
    page.getByRole("button", { name: "Large brush" }),
  ).toHaveAttribute("aria-pressed", "true");

  await dispatchStroke(page, [{ x: 600, y: 450 }]);
  expect(await samplePaint(page, 600, 450)).toEqual([34, 197, 94, 255]);
  // 22px away is inside the 32px radius of the large brush.
  expect(await samplePaint(page, 600, 472)).toEqual([34, 197, 94, 255]);

  // Clear empties all paint.
  await page.getByRole("button", { name: "Clear" }).click();
  expect(await isCanvasEmpty(page)).toBe(true);
  expect(await samplePaint(page, 440, 450)).toEqual([0, 0, 0, 0]);
  expect(await samplePaint(page, 600, 450)).toEqual([0, 0, 0, 0]);
});

test("/color/ without valid s has no canvas or tools, and test hooks stay off without test=1", async ({
  page,
}) => {
  await page.goto("/color/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Color your fish",
  );
  await expect(page.getByTestId("theme-title")).toHaveText("Aquarium");
  await expect(page.getByTestId("canvas")).toHaveCount(0);
  await expect(page.getByTestId("toolbar")).toHaveCount(0);
  await expect(page.getByRole("button")).toHaveCount(0);

  await page.goto("/color/?s=not-a-valid-session");
  await expect(page.getByTestId("canvas")).toHaveCount(0);
  await expect(page.getByTestId("toolbar")).toHaveCount(0);

  // With valid s but without test=1, canvas loads and window.__lc is not set.
  await page.goto(`/color/?s=${VALID_SESSION_ID}`);
  await expect(page.getByTestId("canvas")).toBeVisible();
  const hasTestHook = await page.evaluate(() => window.__lc !== undefined);
  expect(hasTestHook).toBe(false);
});

test("shows a friendly message without console errors when the template cannot load", async ({
  page,
}) => {
  await page.route("**/themes/aquarium/templates/fish-basic.svg", (route) =>
    route.fulfill({
      status: 200,
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><g id="outline"></g></svg>',
    }),
  );

  await page.goto(`/color/?s=${VALID_SESSION_ID}`);
  await expect(page.getByTestId("template-error")).toBeVisible();
  await expect(page.getByTestId("canvas")).toHaveCount(0);
  await expect(page.getByTestId("toolbar")).toHaveCount(0);
});
