import type { Page } from "@playwright/test";
import type { RgbaPixel } from "../src/color/canvas/ColoringCanvas";
import { expect, test } from "./fixtures";

const VALID_SESSION_ID = "11111111-1111-4111-8111-111111111111";
const TEST_COLOR_URL = `/color/?s=${VALID_SESSION_ID}&test=1`;

const RED_RGBA: RgbaPixel = [239, 68, 68, 255];
const EMPTY_RGBA: RgbaPixel = [0, 0, 0, 0];

interface StrokePoint {
  readonly x: number;
  readonly y: number;
  readonly pressure?: number;
}

interface StrokeOptions {
  readonly pointerId?: number;
  readonly pointerType?: string;
  readonly width?: number;
  readonly height?: number;
  readonly pressure?: number;
}

async function dispatchStroke(
  page: Page,
  points: readonly StrokePoint[],
  options: StrokeOptions = {},
): Promise<void> {
  const pointerId = options.pointerId ?? 1;
  const pointerType = options.pointerType ?? "pen";
  const width = options.width ?? 1;
  const height = options.height ?? 1;
  const defaultPressure = options.pressure ?? 0;

  await page.evaluate(
    ({ pts, id, type, contactWidth, contactHeight, pressure }) => {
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
          width: contactWidth,
          height: contactHeight,
          pressure: pts[0].pressure ?? pressure,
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
            width: contactWidth,
            height: contactHeight,
            pressure: pts[i].pressure ?? pressure,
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
          width: contactWidth,
          height: contactHeight,
          pressure: 0,
          bubbles: true,
          cancelable: true,
          clientX: last.clientX,
          clientY: last.clientY,
        }),
      );
    },
    {
      pts: points,
      id: pointerId,
      type: pointerType,
      contactWidth: width,
      contactHeight: height,
      pressure: defaultPressure,
    },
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

async function measureVerticalAlphaSpan(
  page: Page,
  x: number,
  yStart: number,
  yEnd: number,
  predicate: "painted" | "empty",
): Promise<number> {
  return page.evaluate(
    ({ colX, startY, endY, mode }) => {
      const canvas = window.__lc?.canvas;
      const ctx = canvas?.paintCanvas.getContext("2d");
      if (!canvas || !ctx) {
        throw new Error("Canvas paint context unavailable");
      }
      const height = endY - startY + 1;
      const { data } = ctx.getImageData(colX, startY, 1, height);
      let count = 0;
      for (let i = 0; i < height; i += 1) {
        const alpha = data[i * 4 + 3];
        if (mode === "painted" ? alpha > 0 : alpha === 0) {
          count += 1;
        }
      }
      return count;
    },
    { colX: x, startY: yStart, endY: yEnd, mode: predicate },
  );
}

test("AC3: high Pencil pressure paints and erases a wider line than low pressure, measured across the stroke", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  // Low-pressure Pencil stroke across the upper body (y = 440).
  await dispatchStroke(
    page,
    [
      { x: 390, y: 440 },
      { x: 460, y: 440 },
      { x: 530, y: 440 },
    ],
    { pointerId: 1, pointerType: "pen", pressure: 0.1 },
  );

  // High-pressure Pencil stroke across the lower body (y = 580).
  await dispatchStroke(
    page,
    [
      { x: 390, y: 580 },
      { x: 460, y: 580 },
      { x: 530, y: 580 },
    ],
    { pointerId: 2, pointerType: "pen", pressure: 0.95 },
  );

  const lowBrushWidth = await measureVerticalAlphaSpan(
    page,
    460,
    390,
    490,
    "painted",
  );
  const highBrushWidth = await measureVerticalAlphaSpan(
    page,
    460,
    530,
    630,
    "painted",
  );

  expect(lowBrushWidth).toBeGreaterThanOrEqual(12);
  expect(highBrushWidth).toBeGreaterThan(lowBrushWidth * 2);

  // Pressure also scales the eraser width.
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await page.getByRole("button", { name: "Fill", exact: true }).click();
  await dispatchStroke(page, [{ x: 460, y: 440 }], {
    pointerId: 3,
    pointerType: "pen",
    pressure: 0.5,
  });

  expect(await measureVerticalAlphaSpan(page, 460, 390, 490, "empty")).toBe(0);
  expect(await measureVerticalAlphaSpan(page, 460, 530, 630, "empty")).toBe(0);

  await page.getByRole("button", { name: "Eraser", exact: true }).click();
  await dispatchStroke(
    page,
    [
      { x: 390, y: 440 },
      { x: 460, y: 440 },
      { x: 530, y: 440 },
    ],
    { pointerId: 4, pointerType: "pen", pressure: 0.1 },
  );
  await dispatchStroke(
    page,
    [
      { x: 390, y: 580 },
      { x: 460, y: 580 },
      { x: 530, y: 580 },
    ],
    { pointerId: 5, pointerType: "pen", pressure: 0.95 },
  );

  const lowEraserWidth = await measureVerticalAlphaSpan(
    page,
    460,
    390,
    490,
    "empty",
  );
  const highEraserWidth = await measureVerticalAlphaSpan(
    page,
    460,
    530,
    630,
    "empty",
  );

  expect(lowEraserWidth).toBeGreaterThanOrEqual(12);
  expect(highEraserWidth).toBeGreaterThan(lowEraserWidth * 2);
});

test("AC4: Pencil coming down during a touch stroke removes the touch paint completely and leaves exactly one undo step", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  const undoButton = page.getByRole("button", { name: "Undo", exact: true });
  const redoButton = page.getByRole("button", {
    name: "Put back",
    exact: true,
  });

  // Start a touch stroke at y = 440 without lifting the finger.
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

    const t1 = toClient(420, 440);
    const t2 = toClient(500, 440);
    const t3 = toClient(580, 440);

    target.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerId: 10,
        pointerType: "touch",
        isPrimary: true,
        width: 30,
        height: 30,
        bubbles: true,
        cancelable: true,
        clientX: t1.clientX,
        clientY: t1.clientY,
      }),
    );
    target.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId: 10,
        pointerType: "touch",
        isPrimary: true,
        width: 30,
        height: 30,
        bubbles: true,
        cancelable: true,
        clientX: t2.clientX,
        clientY: t2.clientY,
      }),
    );
    target.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId: 10,
        pointerType: "touch",
        isPrimary: true,
        width: 30,
        height: 30,
        bubbles: true,
        cancelable: true,
        clientX: t3.clientX,
        clientY: t3.clientY,
      }),
    );
  });

  // Confirm the touch stroke was actively painting before the Pencil arrived.
  expect(await samplePaint(page, 500, 440)).toEqual(RED_RGBA);

  // Pencil arrives while touch is still down, draws at y = 580, and touch lifts mid-stroke.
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

    const p1 = toClient(420, 580);
    const p2 = toClient(500, 580);
    const p3 = toClient(580, 580);
    const tEnd = toClient(620, 440);

    target.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerId: 20,
        pointerType: "pen",
        isPrimary: true,
        pressure: 0.7,
        bubbles: true,
        cancelable: true,
        clientX: p1.clientX,
        clientY: p1.clientY,
      }),
    );
    // Replaced touch keeps moving and lifts; must be completely ignored.
    target.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId: 10,
        pointerType: "touch",
        isPrimary: true,
        width: 30,
        height: 30,
        bubbles: true,
        cancelable: true,
        clientX: tEnd.clientX,
        clientY: tEnd.clientY,
      }),
    );
    target.dispatchEvent(
      new PointerEvent("pointerup", {
        pointerId: 10,
        pointerType: "touch",
        isPrimary: true,
        width: 30,
        height: 30,
        bubbles: true,
        cancelable: true,
        clientX: tEnd.clientX,
        clientY: tEnd.clientY,
      }),
    );

    target.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId: 20,
        pointerType: "pen",
        isPrimary: true,
        pressure: 0.7,
        bubbles: true,
        cancelable: true,
        clientX: p2.clientX,
        clientY: p2.clientY,
      }),
    );
    target.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId: 20,
        pointerType: "pen",
        isPrimary: true,
        pressure: 0.7,
        bubbles: true,
        cancelable: true,
        clientX: p3.clientX,
        clientY: p3.clientY,
      }),
    );
    target.dispatchEvent(
      new PointerEvent("pointerup", {
        pointerId: 20,
        pointerType: "pen",
        isPrimary: true,
        pressure: 0,
        bubbles: true,
        cancelable: true,
        clientX: p3.clientX,
        clientY: p3.clientY,
      }),
    );
  });

  // Only the Pencil's paint exists; all touch paint is gone.
  expect(await samplePaint(page, 420, 440)).toEqual(EMPTY_RGBA);
  expect(await samplePaint(page, 500, 440)).toEqual(EMPTY_RGBA);
  expect(await samplePaint(page, 580, 440)).toEqual(EMPTY_RGBA);
  expect(await samplePaint(page, 620, 440)).toEqual(EMPTY_RGBA);
  expect(await samplePaint(page, 500, 580)).toEqual(RED_RGBA);

  // Exactly one undo step exists (for the Pencil stroke only), and nothing to put back.
  await expect(undoButton).toBeEnabled();
  await expect(redoButton).toBeDisabled();

  await undoButton.click();
  expect(await isCanvasEmpty(page)).toBe(true);
  expect(await samplePaint(page, 500, 580)).toEqual(EMPTY_RGBA);
  await expect(undoButton).toBeDisabled();
  await expect(redoButton).toBeEnabled();

  // Putting back restores only the Pencil's paint, never the discarded touch stroke.
  await redoButton.click();
  expect(await samplePaint(page, 500, 580)).toEqual(RED_RGBA);
  expect(await samplePaint(page, 500, 440)).toEqual(EMPTY_RGBA);
});

test("AC5: touch of 100 px width paints and fills nothing; the same touch at 30 px paints normally", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  const undoButton = page.getByRole("button", { name: "Undo", exact: true });

  // Palm touch (100 px width) paints nothing.
  await dispatchStroke(
    page,
    [
      { x: 420, y: 440 },
      { x: 520, y: 440 },
      { x: 620, y: 440 },
    ],
    { pointerId: 1, pointerType: "touch", width: 100, height: 20 },
  );
  expect(await isCanvasEmpty(page)).toBe(true);
  expect(await samplePaint(page, 520, 440)).toEqual(EMPTY_RGBA);
  await expect(undoButton).toBeDisabled();

  // Palm tap in Fill mode fills nothing.
  await page.getByRole("button", { name: "Fill", exact: true }).click();
  await dispatchStroke(page, [{ x: 520, y: 440 }], {
    pointerId: 2,
    pointerType: "touch",
    width: 100,
    height: 20,
  });
  expect(await isCanvasEmpty(page)).toBe(true);
  await expect(undoButton).toBeDisabled();

  // Same stroke at 30 px width in Brush mode paints normally.
  await page.getByRole("button", { name: "Brush", exact: true }).click();
  await dispatchStroke(
    page,
    [
      { x: 420, y: 440 },
      { x: 520, y: 440 },
      { x: 620, y: 440 },
    ],
    { pointerId: 3, pointerType: "touch", width: 30, height: 30 },
  );
  expect(await isCanvasEmpty(page)).toBe(false);
  expect(await samplePaint(page, 520, 440)).toEqual(RED_RGBA);
  await expect(undoButton).toBeEnabled();
});

test(
  "touches are ignored right after a Pencil stroke and work again after 1 second",
  { tag: "@show" },
  async ({ page }) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  await dispatchStroke(
    page,
    [
      { x: 420, y: 440 },
      { x: 520, y: 440 },
    ],
    { pointerId: 1, pointerType: "pen", pressure: 0.6 },
  );
  expect(await samplePaint(page, 470, 440)).toEqual(RED_RGBA);

  // Immediate touch within 1 s is ignored.
  await dispatchStroke(
    page,
    [
      { x: 420, y: 580 },
      { x: 520, y: 580 },
    ],
    { pointerId: 2, pointerType: "touch", width: 30, height: 30 },
  );
  expect(await samplePaint(page, 470, 580)).toEqual(EMPTY_RGBA);

  // Touch after > 1 s draws normally.
  await page.waitForTimeout(1150);
  await dispatchStroke(
    page,
    [
      { x: 420, y: 580 },
      { x: 520, y: 580 },
    ],
    { pointerId: 3, pointerType: "touch", width: 30, height: 30 },
  );
  expect(await samplePaint(page, 470, 580)).toEqual(RED_RGBA);
});
