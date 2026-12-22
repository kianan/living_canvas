import type { Page } from "@playwright/test";
import type { RgbaPixel } from "../src/color/canvas/ColoringCanvas";
import { expect, test } from "./fixtures";

const VALID_SESSION_ID = "11111111-1111-4111-8111-111111111111";
const TEST_COLOR_URL = `/color/?s=${VALID_SESSION_ID}&test=1`;

interface CanvasPoint {
  readonly x: number;
  readonly y: number;
}

interface OutlineSnapshotWindow extends Window {
  __outlineBefore?: Uint8ClampedArray;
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

async function samplePoints(
  page: Page,
  points: readonly CanvasPoint[],
): Promise<RgbaPixel[]> {
  return page.evaluate((pts) => {
    const canvas = window.__lc?.canvas;
    if (!canvas) {
      throw new Error("window.__lc.canvas is not registered");
    }
    return pts.map((p) => canvas.samplePaint(p.x, p.y));
  }, points);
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

test("three strokes, undo three times empties and disables Send, put back three times restores every sampled pixel", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  const undoButton = page.getByRole("button", { name: "Undo", exact: true });
  const redoButton = page.getByRole("button", {
    name: "Put back",
    exact: true,
  });
  const sendButton = page.getByTestId("send");

  await expect(undoButton).toBeDisabled();
  await expect(redoButton).toBeDisabled();
  await expect(sendButton).toBeDisabled();

  // Stroke 1: Red across upper body.
  await dispatchStroke(page, [
    { x: 400, y: 440 },
    { x: 520, y: 440 },
    { x: 640, y: 440 },
  ]);

  // Stroke 2: Blue across middle body.
  await page.getByRole("button", { name: "Blue" }).click();
  await dispatchStroke(page, [
    { x: 400, y: 520 },
    { x: 520, y: 520 },
    { x: 640, y: 520 },
  ]);

  // Stroke 3: Green dot on lower body.
  await page.getByRole("button", { name: "Green" }).click();
  await dispatchStroke(page, [{ x: 500, y: 600 }]);

  const probes: readonly CanvasPoint[] = [
    { x: 460, y: 440 },
    { x: 580, y: 440 },
    { x: 460, y: 520 },
    { x: 580, y: 520 },
    { x: 500, y: 600 },
    { x: 700, y: 580 },
  ];

  const beforeUndo = await samplePoints(page, probes);
  expect(beforeUndo).toEqual([
    [239, 68, 68, 255],
    [239, 68, 68, 255],
    [59, 130, 246, 255],
    [59, 130, 246, 255],
    [34, 197, 94, 255],
    [0, 0, 0, 0],
  ]);
  await expect(undoButton).toBeEnabled();
  await expect(redoButton).toBeDisabled();
  await expect(sendButton).toBeEnabled();

  // Undo three times.
  await undoButton.click();
  await expect(redoButton).toBeEnabled();
  await expect(sendButton).toBeEnabled();
  expect(await samplePoints(page, [{ x: 500, y: 600 }])).toEqual([
    [0, 0, 0, 0],
  ]);

  await undoButton.click();
  await expect(sendButton).toBeEnabled();
  expect(await samplePoints(page, [{ x: 520, y: 520 }])).toEqual([
    [0, 0, 0, 0],
  ]);

  await undoButton.click();
  expect(await isCanvasEmpty(page)).toBe(true);
  await expect(sendButton).toBeDisabled();
  await expect(undoButton).toBeDisabled();
  await expect(redoButton).toBeEnabled();
  expect(await samplePoints(page, probes)).toEqual([
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);

  // Put back three times -> every sampled pixel matches before.
  await redoButton.click();
  await expect(sendButton).toBeEnabled();
  await redoButton.click();
  await redoButton.click();

  expect(await isCanvasEmpty(page)).toBe(false);
  await expect(sendButton).toBeEnabled();
  await expect(undoButton).toBeEnabled();
  await expect(redoButton).toBeDisabled();
  expect(await samplePoints(page, probes)).toEqual(beforeUndo);

  // Keyboard shortcuts: Ctrl+Z undoes and Shift+Ctrl+Z puts back.
  await page.keyboard.press("Control+z");
  expect(await samplePoints(page, [{ x: 500, y: 600 }])).toEqual([
    [0, 0, 0, 0],
  ]);
  await expect(redoButton).toBeEnabled();

  await page.keyboard.press("Control+Shift+Z");
  expect(await samplePoints(page, probes)).toEqual(beforeUndo);
  await expect(redoButton).toBeDisabled();
});

test("Clear then Undo restores the painting exactly", async ({ page }) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  await dispatchStroke(page, [
    { x: 400, y: 450 },
    { x: 550, y: 450 },
  ]);
  await page.getByRole("button", { name: "Purple" }).click();
  await dispatchStroke(page, [
    { x: 460, y: 560 },
    { x: 620, y: 560 },
  ]);

  const probes: readonly CanvasPoint[] = [
    { x: 450, y: 450 },
    { x: 520, y: 450 },
    { x: 500, y: 560 },
    { x: 580, y: 560 },
    { x: 700, y: 500 },
  ];
  const beforeClear = await samplePoints(page, probes);
  expect(beforeClear).toEqual([
    [239, 68, 68, 255],
    [239, 68, 68, 255],
    [139, 92, 246, 255],
    [139, 92, 246, 255],
    [0, 0, 0, 0],
  ]);

  const sendButton = page.getByTestId("send");
  const undoButton = page.getByRole("button", { name: "Undo", exact: true });

  await page.getByRole("button", { name: "Clear", exact: true }).click();
  expect(await isCanvasEmpty(page)).toBe(true);
  await expect(sendButton).toBeDisabled();
  await expect(undoButton).toBeEnabled();
  expect(await samplePoints(page, probes)).toEqual([
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);

  await undoButton.click();
  expect(await isCanvasEmpty(page)).toBe(false);
  await expect(sendButton).toBeEnabled();
  expect(await samplePoints(page, probes)).toEqual(beforeClear);
});

test("eraser clears paint inside its stroke only, leaves outline unchanged, can be undone, and switches back when choosing a color", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  const brushButton = page.getByRole("button", { name: "Brush", exact: true });
  const eraserButton = page.getByRole("button", {
    name: "Eraser",
    exact: true,
  });
  const undoButton = page.getByRole("button", { name: "Undo", exact: true });
  const sendButton = page.getByTestId("send");

  // Paint a wide red band across the body and over the eye outline.
  await page.getByRole("button", { name: "Large brush" }).click();
  await dispatchStroke(page, [
    { x: 400, y: 462 },
    { x: 600, y: 462 },
    { x: 810, y: 462 },
  ]);

  // Snapshot the outline layer before erasing.
  const outlineNonZero = await page.evaluate(() => {
    const canvas = window.__lc?.canvas;
    if (!canvas) throw new Error("Canvas not registered");
    const outlineCtx = canvas.outlineCanvas.getContext("2d");
    if (!outlineCtx) throw new Error("Outline context unavailable");
    const data = outlineCtx.getImageData(0, 0, 1024, 1024).data;
    (window as OutlineSnapshotWindow).__outlineBefore = new Uint8ClampedArray(
      data,
    );
    let count = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > 0) count += 1;
    }
    return count;
  });
  expect(outlineNonZero).toBeGreaterThan(1000);

  // Select Eraser and Small brush, then erase across the middle and eye outline.
  await eraserButton.click();
  await expect(eraserButton).toHaveAttribute("aria-pressed", "true");
  await expect(brushButton).toHaveAttribute("aria-pressed", "false");

  await page.getByRole("button", { name: "Small brush" }).click();
  await expect(eraserButton).toHaveAttribute("aria-pressed", "true");

  await dispatchStroke(page, [
    { x: 580, y: 410 },
    { x: 580, y: 462 },
    { x: 580, y: 510 },
  ]);
  await dispatchStroke(page, [
    { x: 750, y: 462 },
    { x: 775, y: 462 },
    { x: 800, y: 462 },
  ]);

  // Inside eraser strokes is cleared; painted areas outside remain red.
  expect(
    await samplePoints(page, [
      { x: 450, y: 462 },
      { x: 580, y: 462 },
      { x: 660, y: 462 },
      { x: 775, y: 462 },
    ]),
  ).toEqual([
    [239, 68, 68, 255],
    [0, 0, 0, 0],
    [239, 68, 68, 255],
    [0, 0, 0, 0],
  ]);

  // Outline layer pixels are completely unchanged.
  const outlineMismatches = await page.evaluate(() => {
    const canvas = window.__lc?.canvas;
    const before = (window as OutlineSnapshotWindow).__outlineBefore;
    if (!canvas || !before) throw new Error("Missing canvas or snapshot");
    const outlineCtx = canvas.outlineCanvas.getContext("2d");
    if (!outlineCtx) throw new Error("Outline context unavailable");
    const after = outlineCtx.getImageData(0, 0, 1024, 1024).data;
    let mismatches = 0;
    for (let i = 0; i < before.length; i += 1) {
      if (before[i] !== after[i]) mismatches += 1;
    }
    return mismatches;
  });
  expect(outlineMismatches).toBe(0);

  // Undo restores the erased strokes.
  await undoButton.click();
  expect(await samplePoints(page, [{ x: 775, y: 462 }])).toEqual([
    [239, 68, 68, 255],
  ]);
  await undoButton.click();
  expect(await samplePoints(page, [{ x: 580, y: 462 }])).toEqual([
    [239, 68, 68, 255],
  ]);

  // Choosing a color while Eraser is on switches back to Brush.
  await expect(eraserButton).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Blue" }).click();
  await expect(brushButton).toHaveAttribute("aria-pressed", "true");
  await expect(eraserButton).toHaveAttribute("aria-pressed", "false");

  // Erasing everything makes isEmpty() true and disables Send.
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await page.getByRole("button", { name: "Small brush" }).click();
  await dispatchStroke(page, [{ x: 500, y: 500 }]);
  expect(await isCanvasEmpty(page)).toBe(false);
  await expect(sendButton).toBeEnabled();

  await eraserButton.click();
  await page.getByRole("button", { name: "Large brush" }).click();
  await dispatchStroke(page, [{ x: 500, y: 500 }]);
  expect(await isCanvasEmpty(page)).toBe(true);
  await expect(sendButton).toBeDisabled();
});

test("stroke outside the fish leaves Undo disabled, and Color another disables Undo and Put back", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  const undoButton = page.getByRole("button", { name: "Undo", exact: true });
  const redoButton = page.getByRole("button", {
    name: "Put back",
    exact: true,
  });
  const sendButton = page.getByTestId("send");

  // Stroke completely outside the fish records nothing.
  await dispatchStroke(page, [
    { x: 25, y: 25 },
    { x: 90, y: 60 },
    { x: 160, y: 40 },
  ]);
  expect(await isCanvasEmpty(page)).toBe(true);
  await expect(undoButton).toBeDisabled();
  await expect(redoButton).toBeDisabled();
  await expect(sendButton).toBeDisabled();

  // Paint two strokes, undo one so both Undo and Put back are enabled.
  await dispatchStroke(page, [
    { x: 420, y: 460 },
    { x: 540, y: 460 },
  ]);
  await dispatchStroke(page, [
    { x: 420, y: 540 },
    { x: 540, y: 540 },
  ]);
  await undoButton.click();
  await expect(undoButton).toBeEnabled();
  await expect(redoButton).toBeEnabled();
  await expect(sendButton).toBeEnabled();

  // Send and click "Color another".
  await sendButton.click();
  await expect(page.getByTestId("sent")).toBeVisible();

  await page.getByRole("button", { name: "Color another" }).click();
  await expect(page.getByTestId("sent")).toHaveCount(0);

  expect(await isCanvasEmpty(page)).toBe(true);
  await expect(sendButton).toBeDisabled();
  await expect(undoButton).toBeDisabled();
  await expect(redoButton).toBeDisabled();

  // Sent fish cannot come back via keyboard or direct undo().
  await page.keyboard.press("Control+z");
  await page.evaluate(() => window.__lc?.canvas?.undo());
  expect(await isCanvasEmpty(page)).toBe(true);
  expect(await samplePoints(page, [{ x: 480, y: 460 }])).toEqual([
    [0, 0, 0, 0],
  ]);
});

test("Undo during a stroke does nothing and the stroke finishes normally", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  const undoButton = page.getByRole("button", { name: "Undo", exact: true });

  // Stroke 1 (Red) so Undo is enabled.
  await dispatchStroke(page, [
    { x: 400, y: 440 },
    { x: 540, y: 440 },
  ]);
  await expect(undoButton).toBeEnabled();

  // Start Stroke 2 (Blue) without lifting the finger.
  await page.getByRole("button", { name: "Blue" }).click();
  await page.evaluate(() => {
    const target = document.querySelector<HTMLElement>(
      '[data-testid="canvas"]',
    );
    if (!target) throw new Error("Canvas element not found");
    const rect = target.getBoundingClientRect();
    const toClient = (x: number, y: number) => ({
      clientX: rect.left + (x / 1024) * rect.width,
      clientY: rect.top + (y / 1024) * rect.height,
    });

    const p1 = toClient(400, 560);
    const p2 = toClient(500, 560);
    target.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerId: 7,
        pointerType: "touch",
        isPrimary: true,
        bubbles: true,
        cancelable: true,
        clientX: p1.clientX,
        clientY: p1.clientY,
      }),
    );
    target.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId: 7,
        pointerType: "touch",
        isPrimary: true,
        bubbles: true,
        cancelable: true,
        clientX: p2.clientX,
        clientY: p2.clientY,
      }),
    );
  });

  // Attempt Undo during the stroke via direct call, keyboard, and button click.
  await page.evaluate(() => window.__lc?.canvas?.undo());
  await page.keyboard.press("Control+z");
  await undoButton.click();

  // Stroke 1 and the first part of Stroke 2 remain intact.
  expect(
    await samplePoints(page, [
      { x: 470, y: 440 },
      { x: 450, y: 560 },
    ]),
  ).toEqual([
    [239, 68, 68, 255],
    [59, 130, 246, 255],
  ]);

  // Finish Stroke 2 normally.
  await page.evaluate(() => {
    const target = document.querySelector<HTMLElement>(
      '[data-testid="canvas"]',
    );
    if (!target) throw new Error("Canvas element not found");
    const rect = target.getBoundingClientRect();
    const toClient = (x: number, y: number) => ({
      clientX: rect.left + (x / 1024) * rect.width,
      clientY: rect.top + (y / 1024) * rect.height,
    });

    const p3 = toClient(620, 560);
    target.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId: 7,
        pointerType: "touch",
        isPrimary: true,
        bubbles: true,
        cancelable: true,
        clientX: p3.clientX,
        clientY: p3.clientY,
      }),
    );
    target.dispatchEvent(
      new PointerEvent("pointerup", {
        pointerId: 7,
        pointerType: "touch",
        isPrimary: true,
        bubbles: true,
        cancelable: true,
        clientX: p3.clientX,
        clientY: p3.clientY,
      }),
    );
  });

  expect(
    await samplePoints(page, [
      { x: 470, y: 440 },
      { x: 450, y: 560 },
      { x: 560, y: 560 },
      { x: 610, y: 560 },
    ]),
  ).toEqual([
    [239, 68, 68, 255],
    [59, 130, 246, 255],
    [59, 130, 246, 255],
    [59, 130, 246, 255],
  ]);

  // Now that Stroke 2 finished, Undo removes Stroke 2 while keeping Stroke 1.
  await undoButton.click();
  expect(
    await samplePoints(page, [
      { x: 470, y: 440 },
      { x: 450, y: 560 },
      { x: 610, y: 560 },
    ]),
  ).toEqual([
    [239, 68, 68, 255],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
});
