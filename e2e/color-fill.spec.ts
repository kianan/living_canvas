import type { Page } from "@playwright/test";
import type { RgbaPixel } from "../src/color/canvas/ColoringCanvas";
import { expect, test } from "./fixtures";

const VALID_SESSION_ID = "11111111-1111-4111-8111-111111111111";
const SEND_SESSION_ID = "33333333-3333-4333-8333-333333333333";
const TEST_COLOR_URL = `/color/?s=${VALID_SESSION_ID}&test=1`;

interface CanvasPoint {
  readonly x: number;
  readonly y: number;
}

const TAIL_POINT: CanvasPoint = { x: 240, y: 512 };
const BODY_POINTS: readonly CanvasPoint[] = [
  { x: 370, y: 512 },
  { x: 470, y: 420 },
  { x: 620, y: 420 },
  { x: 450, y: 600 },
  { x: 740, y: 590 },
];
const DORSAL_FIN_POINT: CanvasPoint = { x: 560, y: 280 };
const PELVIC_FIN_POINT: CanvasPoint = { x: 560, y: 730 };
const INNER_FIN_POINT: CanvasPoint = { x: 585, y: 560 };
const TAIL_BODY_LINE_POINT: CanvasPoint = { x: 310, y: 512 };

const BLUE_RGBA: RgbaPixel = [59, 130, 246, 255];
const GREEN_RGBA: RgbaPixel = [34, 197, 94, 255];
const PURPLE_RGBA: RgbaPixel = [139, 92, 246, 255];
const EMPTY_RGBA: RgbaPixel = [0, 0, 0, 0];

async function dispatchPointer(
  page: Page,
  points: readonly CanvasPoint[],
  options: { pointerId?: number; pointerType?: string } = {},
): Promise<void> {
  const pointerId = options.pointerId ?? 1;
  const pointerType = options.pointerType ?? "touch";

  await page.evaluate(
    ({ pts, id, type }) => {
      const target = document.querySelector<HTMLElement>(
        '[data-testid="canvas"]',
      );
      if (!target || pts.length === 0) {
        throw new Error("Canvas element not found or empty pointer sequence");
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

async function tapCanvas(page: Page, point: CanvasPoint): Promise<void> {
  await dispatchPointer(page, [point]);
}

async function samplePaint(
  page: Page,
  point: CanvasPoint,
): Promise<RgbaPixel> {
  return page.evaluate(
    ({ px, py }) => {
      const canvas = window.__lc?.canvas;
      if (!canvas) {
        throw new Error("window.__lc.canvas is not registered");
      }
      return canvas.samplePaint(px, py);
    },
    { px: point.x, py: point.y },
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

test("Fill button sits after Brush, dims brush sizes when selected, and tapping a brush size switches back to Brush", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  const toolLabels = await page
    .getByTestId("tools-group")
    .getByRole("button")
    .evaluateAll((buttons) =>
      buttons.map((btn) => btn.getAttribute("aria-label")),
    );
  expect(toolLabels).toEqual(["Brush", "Fill", "Eraser"]);

  const brushButton = page.getByRole("button", { name: "Brush", exact: true });
  const fillButton = page.getByRole("button", { name: "Fill", exact: true });
  const brushGroup = page.getByTestId("brush-group");

  await expect(brushButton).toHaveAttribute("aria-pressed", "true");
  await expect(fillButton).toHaveAttribute("aria-pressed", "false");
  await expect(fillButton.locator("svg")).toHaveCount(1);

  const fillBox = await fillButton.boundingBox();
  expect(fillBox).not.toBeNull();
  if (fillBox) {
    expect(fillBox.width).toBeGreaterThanOrEqual(56);
    expect(fillBox.height).toBeGreaterThanOrEqual(56);
  }

  await fillButton.click();
  await expect(fillButton).toHaveAttribute("aria-pressed", "true");
  await expect(brushButton).toHaveAttribute("aria-pressed", "false");
  await expect(brushGroup).toBeVisible();

  await expect
    .poll(async () =>
      brushGroup.evaluate((el) =>
        Number.parseFloat(window.getComputedStyle(el).opacity),
      ),
    )
    .toBeLessThan(0.7);

  // Tapping a brush size switches back to Brush and restores brush group opacity.
  await page.getByRole("button", { name: "Large brush" }).click();
  await expect(brushButton).toHaveAttribute("aria-pressed", "true");
  await expect(fillButton).toHaveAttribute("aria-pressed", "false");
  await expect(
    page.getByRole("button", { name: "Large brush" }),
  ).toHaveAttribute("aria-pressed", "true");

  await expect
    .poll(async () =>
      brushGroup.evaluate((el) =>
        Number.parseFloat(window.getComputedStyle(el).opacity),
      ),
    )
    .toBe(1);
});

test("fish-basic separates tail, body, outer fins and inner fin; tapping body fills it and leaves tail empty", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  const regionCheck = await page.evaluate(
    ({ tail, body, dorsal, pelvic, inner }) => {
      const canvas = window.__lc?.canvas;
      if (!canvas) {
        throw new Error("window.__lc.canvas is not registered");
      }
      return {
        count: canvas.regionCount(),
        tail: canvas.regionAt(tail.x, tail.y),
        body: canvas.regionAt(body.x, body.y),
        dorsal: canvas.regionAt(dorsal.x, dorsal.y),
        pelvic: canvas.regionAt(pelvic.x, pelvic.y),
        inner: canvas.regionAt(inner.x, inner.y),
        outside: canvas.regionAt(20, 20),
      };
    },
    {
      tail: TAIL_POINT,
      body: BODY_POINTS[1],
      dorsal: DORSAL_FIN_POINT,
      pelvic: PELVIC_FIN_POINT,
      inner: INNER_FIN_POINT,
    },
  );

  expect(regionCheck.count).toBeGreaterThanOrEqual(5);
  expect(regionCheck.outside).toBe(0);

  const areaIds = [
    regionCheck.tail,
    regionCheck.body,
    regionCheck.dorsal,
    regionCheck.pelvic,
    regionCheck.inner,
  ];
  for (const id of areaIds) {
    expect(id).toBeGreaterThan(0);
  }
  expect(new Set(areaIds).size).toBe(5);

  await page.getByRole("button", { name: "Fill", exact: true }).click();
  await page.getByRole("button", { name: "Blue" }).click();

  await tapCanvas(page, BODY_POINTS[1]);

  for (const pt of BODY_POINTS) {
    expect(await samplePaint(page, pt)).toEqual(BLUE_RGBA);
  }

  expect(await samplePaint(page, TAIL_POINT)).toEqual(EMPTY_RGBA);
  expect(await samplePaint(page, DORSAL_FIN_POINT)).toEqual(EMPTY_RGBA);
  expect(await samplePaint(page, PELVIC_FIN_POINT)).toEqual(EMPTY_RGBA);
  expect(await samplePaint(page, INNER_FIN_POINT)).toEqual(EMPTY_RGBA);

  // Filling the same area again with the same color records no extra undo step.
  await tapCanvas(page, BODY_POINTS[2]);
  await page.getByRole("button", { name: "Undo" }).click();
  expect(await isCanvasEmpty(page)).toBe(true);
});

test("filling body and tail in different colors leaves no unpainted gap between them and never paints outside silhouette", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  await page.getByRole("button", { name: "Fill", exact: true }).click();
  await page.getByRole("button", { name: "Blue" }).click();
  await tapCanvas(page, BODY_POINTS[1]);

  await page.getByRole("button", { name: "Green" }).click();
  await tapCanvas(page, TAIL_POINT);

  expect(await samplePaint(page, BODY_POINTS[0])).toEqual(BLUE_RGBA);
  expect(await samplePaint(page, TAIL_POINT)).toEqual(GREEN_RGBA);

  const seamAudit = await page.evaluate(() => {
    const canvas = window.__lc?.canvas;
    if (!canvas) {
      throw new Error("window.__lc.canvas is not registered");
    }

    const paperCtx = canvas.paperCanvas.getContext("2d");
    const outlineCtx = canvas.outlineCanvas.getContext("2d");
    const paintCtx = canvas.paintCanvas.getContext("2d");
    if (!paperCtx || !outlineCtx || !paintCtx) {
      throw new Error("Canvas layer contexts unavailable");
    }

    const paper = paperCtx.getImageData(0, 0, 1024, 1024).data;
    const outline = outlineCtx.getImageData(0, 0, 1024, 1024).data;
    const paint = paintCtx.getImageData(0, 0, 1024, 1024).data;

    let seamChecked = 0;
    let seamUnpainted = 0;
    for (let y = 460; y <= 564; y += 1) {
      for (let x = 250; x <= 360; x += 1) {
        const idx = (y * 1024 + x) * 4 + 3;
        if (paper[idx] > 0 && outline[idx] < 128) {
          seamChecked += 1;
          if (paint[idx] === 0) {
            seamUnpainted += 1;
          }
        }
      }
    }

    let outsidePainted = 0;
    for (let i = 3; i < paint.length; i += 4) {
      if (paper[i] === 0 && paint[i] > 0) {
        outsidePainted += 1;
      }
    }

    return { seamChecked, seamUnpainted, outsidePainted };
  });

  expect(seamAudit.seamChecked).toBeGreaterThan(1000);
  expect(seamAudit.seamUnpainted).toBe(0);
  expect(seamAudit.outsidePainted).toBe(0);
});

test("filling over a brush scribble makes the area one even color and Undo restores the exact scribble", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  // Scribble with the default Red brush inside the body.
  await dispatchPointer(
    page,
    [
      { x: 380, y: 450 },
      { x: 500, y: 440 },
      { x: 640, y: 455 },
    ],
    { pointerType: "pen" },
  );
  await dispatchPointer(
    page,
    [
      { x: 450, y: 400 },
      { x: 450, y: 500 },
      { x: 450, y: 600 },
    ],
    { pointerType: "pen" },
  );

  // Snapshot the paint layer before filling.
  const preFillLength = await page.evaluate(() => {
    const canvas = window.__lc?.canvas;
    const ctx = canvas?.paintCanvas.getContext("2d");
    if (!canvas || !ctx) {
      throw new Error("Canvas paint context unavailable");
    }
    const snapshot = new Uint8ClampedArray(
      ctx.getImageData(0, 0, 1024, 1024).data,
    );
    (
      window as unknown as { __lcPreFillSnapshot?: Uint8ClampedArray }
    ).__lcPreFillSnapshot = snapshot;
    return snapshot.length;
  });
  expect(preFillLength).toBe(1024 * 1024 * 4);

  // Fill the body with Green.
  await page.getByRole("button", { name: "Fill", exact: true }).click();
  await page.getByRole("button", { name: "Green" }).click();
  await tapCanvas(page, BODY_POINTS[1]);

  // Every pixel in the body region must now be uniform Green.
  const fillAudit = await page.evaluate(
    ({ bodyPt, expected }) => {
      const canvas = window.__lc?.canvas;
      const ctx = canvas?.paintCanvas.getContext("2d");
      if (!canvas || !ctx) {
        throw new Error("Canvas paint context unavailable");
      }
      const bodyId = canvas.regionAt(bodyPt.x, bodyPt.y);
      const data = ctx.getImageData(0, 0, 1024, 1024).data;
      let checked = 0;
      let nonUniform = 0;
      for (let y = 0; y < 1024; y += 1) {
        for (let x = 0; x < 1024; x += 1) {
          if (canvas.regionAt(x, y) !== bodyId) {
            continue;
          }
          checked += 1;
          const o = (y * 1024 + x) * 4;
          if (
            data[o] !== expected[0] ||
            data[o + 1] !== expected[1] ||
            data[o + 2] !== expected[2] ||
            data[o + 3] !== expected[3]
          ) {
            nonUniform += 1;
          }
        }
      }
      return { bodyId, checked, nonUniform };
    },
    { bodyPt: BODY_POINTS[1], expected: GREEN_RGBA },
  );

  expect(fillAudit.bodyId).toBeGreaterThan(0);
  expect(fillAudit.checked).toBeGreaterThan(50000);
  expect(fillAudit.nonUniform).toBe(0);

  // Undo must restore the exact pre-fill scribble pixel for pixel.
  await page.getByRole("button", { name: "Undo" }).click();

  const undoDiff = await page.evaluate(() => {
    const canvas = window.__lc?.canvas;
    const ctx = canvas?.paintCanvas.getContext("2d");
    const snapshot = (
      window as unknown as { __lcPreFillSnapshot?: Uint8ClampedArray }
    ).__lcPreFillSnapshot;
    if (!canvas || !ctx || !snapshot) {
      throw new Error("Missing canvas or snapshot");
    }
    const afterUndo = ctx.getImageData(0, 0, 1024, 1024).data;
    let mismatches = 0;
    for (let i = 0; i < snapshot.length; i += 1) {
      if (snapshot[i] !== afterUndo[i]) {
        mismatches += 1;
      }
    }
    return mismatches;
  });

  expect(undoDiff).toBe(0);
});

test("tap on a line fills a neighboring area, tap far outside does nothing, and 60 px drag fills nothing", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  await page.getByRole("button", { name: "Fill", exact: true }).click();
  await page.getByRole("button", { name: "Blue" }).click();

  // 1. Tap far outside the fish does nothing.
  await tapCanvas(page, { x: 30, y: 30 });
  expect(await isCanvasEmpty(page)).toBe(true);
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();

  // 2. A drag of 60 px inside the body fills nothing.
  await dispatchPointer(page, [
    { x: 420, y: 420 },
    { x: 450, y: 420 },
    { x: 480, y: 420 },
  ]);
  expect(await isCanvasEmpty(page)).toBe(true);
  expect(await samplePaint(page, { x: 420, y: 420 })).toEqual(EMPTY_RGBA);
  expect(await samplePaint(page, { x: 480, y: 420 })).toEqual(EMPTY_RGBA);
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();

  // 3. Tap directly on the dividing line between body and tail fills a neighboring area.
  const lineRegion = await page.evaluate(
    ({ pt }) => window.__lc?.canvas?.regionAt(pt.x, pt.y) ?? -1,
    { pt: TAIL_BODY_LINE_POINT },
  );
  expect(lineRegion).toBe(0);

  await tapCanvas(page, TAIL_BODY_LINE_POINT);
  expect(await isCanvasEmpty(page)).toBe(false);

  const bodyColor = await samplePaint(page, BODY_POINTS[1]);
  const tailColor = await samplePaint(page, TAIL_POINT);
  const bodyFilled =
    bodyColor[0] === BLUE_RGBA[0] &&
    bodyColor[1] === BLUE_RGBA[1] &&
    bodyColor[2] === BLUE_RGBA[2] &&
    bodyColor[3] === BLUE_RGBA[3];
  const tailFilled =
    tailColor[0] === BLUE_RGBA[0] &&
    tailColor[1] === BLUE_RGBA[1] &&
    tailColor[2] === BLUE_RGBA[2] &&
    tailColor[3] === BLUE_RGBA[3];

  expect(bodyFilled || tailFilled).toBe(true);
  expect(bodyFilled && tailFilled).toBe(false);
});

test("a filled fish can be sent and the exported picture has the fill color", async ({
  page,
}) => {
  await page.goto(`/color/?s=${SEND_SESSION_ID}&test=1`);
  await expect(page.getByTestId("canvas")).toBeVisible();

  const sendButton = page.getByTestId("send");
  await expect(sendButton).toBeDisabled();

  await page.getByRole("button", { name: "Fill", exact: true }).click();
  await page.getByRole("button", { name: "Purple" }).click();
  await tapCanvas(page, BODY_POINTS[1]);

  await expect(sendButton).toBeEnabled();
  await sendButton.click();
  await expect(page.getByTestId("sent")).toBeVisible();

  const exportedCheck = await page.evaluate(
    async ({ sessionId, expected }) => {
      const transport = window.__lc?.transport;
      if (!transport) {
        throw new Error("window.__lc.transport is not registered");
      }

      const drawings = await transport.list(sessionId);
      const latest = drawings[drawings.length - 1];
      if (!latest) {
        throw new Error("No drawing submitted to transport");
      }

      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Failed to decode submitted PNG"));
        el.src = latest.imageUrl;
      });

      const decodeCanvas = document.createElement("canvas");
      decodeCanvas.width = img.naturalWidth;
      decodeCanvas.height = img.naturalHeight;
      const ctx = decodeCanvas.getContext("2d");
      if (!ctx) {
        throw new Error("Could not initialize decode canvas context");
      }

      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(
        0,
        0,
        decodeCanvas.width,
        decodeCanvas.height,
      ).data;

      let matchingPixels = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (
          data[i] === expected[0] &&
          data[i + 1] === expected[1] &&
          data[i + 2] === expected[2] &&
          data[i + 3] === expected[3]
        ) {
          matchingPixels += 1;
        }
      }

      return {
        drawingCount: drawings.length,
        width: img.naturalWidth,
        height: img.naturalHeight,
        matchingPixels,
      };
    },
    { sessionId: SEND_SESSION_ID, expected: PURPLE_RGBA },
  );

  expect(exportedCheck.drawingCount).toBeGreaterThanOrEqual(1);
  expect(exportedCheck.width).toBeGreaterThan(0);
  expect(exportedCheck.height).toBeGreaterThan(0);
  expect(exportedCheck.matchingPixels).toBeGreaterThan(50000);
});
