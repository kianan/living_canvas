import type { Page } from "@playwright/test";
import type { RgbaPixel } from "../src/color/canvas/ColoringCanvas";
import { expect, test } from "./fixtures";

const VALID_SESSION_ID = "11111111-1111-4111-8111-111111111111";
const TEST_COLOR_URL = `/color/?s=${VALID_SESSION_ID}&test=1`;
const TWO_MEGABYTES = 2 * 1024 * 1024;

interface CanvasPoint {
  x: number;
  y: number;
}

async function dispatchStroke(
  page: Page,
  points: readonly CanvasPoint[],
): Promise<void> {
  await page.evaluate((pts) => {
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
        pointerId: 1,
        pointerType: "pen",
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
          pointerId: 1,
          pointerType: "pen",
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
        pointerId: 1,
        pointerType: "pen",
        isPrimary: true,
        button: 0,
        buttons: 0,
        bubbles: true,
        cancelable: true,
        clientX: last.clientX,
        clientY: last.clientY,
      }),
    );
  }, points);
}

test("exported PNG has transparent corners, painted color, white unpainted body, and dark outline", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  // Select Blue (#3b82f6 -> [59, 130, 246, 255]).
  await page.getByRole("button", { name: "Blue" }).click();

  // Paint part of the fish body and also paint across the top of the eye outline.
  await dispatchStroke(page, [
    { x: 400, y: 440 },
    { x: 460, y: 440 },
    { x: 510, y: 440 },
  ]);
  await dispatchStroke(page, [
    { x: 730, y: 428 },
    { x: 775, y: 428 },
    { x: 820, y: 428 },
  ]);

  const decoded = await page.evaluate(async () => {
    const canvas = window.__lc?.canvas;
    if (!canvas) {
      throw new Error("window.__lc.canvas is not registered");
    }

    const paperCtx = canvas.paperCanvas.getContext("2d");
    const outlineCtx = canvas.outlineCanvas.getContext("2d");
    if (!paperCtx || !outlineCtx) {
      throw new Error("Canvas layer contexts unavailable");
    }

    const paperData = paperCtx.getImageData(0, 0, 1024, 1024).data;
    const outlineData = outlineCtx.getImageData(0, 0, 1024, 1024).data;
    let minX = 1024;
    let minY = 1024;
    for (let y = 0; y < 1024; y += 1) {
      const row = y * 1024 * 4;
      for (let x = 0; x < 1024; x += 1) {
        const alphaIdx = row + x * 4 + 3;
        if (paperData[alphaIdx] > 0 || outlineData[alphaIdx] > 0) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
        }
      }
    }
    const cropX = Math.max(0, minX - 8);
    const cropY = Math.max(0, minY - 8);

    const blob = await canvas.exportPng();
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Failed to decode exported PNG"));
        el.src = url;
      });

      const decodeCanvas = document.createElement("canvas");
      decodeCanvas.width = img.naturalWidth;
      decodeCanvas.height = img.naturalHeight;
      const ctx = decodeCanvas.getContext("2d");
      if (!ctx) {
        throw new Error("Could not initialize decode canvas context");
      }

      ctx.drawImage(img, 0, 0);
      const imageData = ctx.getImageData(
        0,
        0,
        decodeCanvas.width,
        decodeCanvas.height,
      );

      const readPixel = (x: number, y: number): RgbaPixel => {
        const offset = (y * imageData.width + x) * 4;
        return [
          imageData.data[offset],
          imageData.data[offset + 1],
          imageData.data[offset + 2],
          imageData.data[offset + 3],
        ];
      };

      return {
        type: blob.type,
        width: imageData.width,
        height: imageData.height,
        corners: [
          readPixel(0, 0),
          readPixel(imageData.width - 1, 0),
          readPixel(0, imageData.height - 1),
          readPixel(imageData.width - 1, imageData.height - 1),
        ] as RgbaPixel[],
        paintedBody: readPixel(460 - cropX, 440 - cropY),
        unpaintedBody: readPixel(700 - cropX, 580 - cropY),
        outline: readPixel(775 - cropX, 428 - cropY),
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  });

  expect(decoded.type).toBe("image/png");
  expect(decoded.width).toBeGreaterThan(0);
  expect(decoded.height).toBeGreaterThan(0);
  expect(decoded.width).toBeLessThan(1024);
  expect(decoded.height).toBeLessThan(1024);

  for (const corner of decoded.corners) {
    expect(corner[3]).toBe(0);
  }

  // Painted body pixel matches chosen Blue swatch.
  expect(decoded.paintedBody).toEqual([59, 130, 246, 255]);
  // Unpainted body pixel is opaque white (not transparent).
  expect(decoded.unpaintedBody).toEqual([255, 255, 255, 255]);
  // Outline pixel (even after painting over it) is opaque dark.
  expect(decoded.outline[0]).toBeLessThan(30);
  expect(decoded.outline[1]).toBeLessThan(30);
  expect(decoded.outline[2]).toBeLessThan(30);
  expect(decoded.outline[3]).toBe(255);
});

test("exportPng({ maxSize: 256 }) has a long side of 256 and preserves aspect ratio", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  await dispatchStroke(page, [
    { x: 420, y: 450 },
    { x: 600, y: 450 },
  ]);

  const sizes = await page.evaluate(async () => {
    const canvas = window.__lc?.canvas;
    if (!canvas) {
      throw new Error("window.__lc.canvas is not registered");
    }

    const decodeBlob = async (blob: Blob) => {
      const url = URL.createObjectURL(blob);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error("Failed to decode PNG"));
          el.src = url;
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
        const alphaAt = (x: number, y: number) =>
          data[(y * decodeCanvas.width + x) * 4 + 3];

        return {
          type: blob.type,
          width: img.naturalWidth,
          height: img.naturalHeight,
          cornerAlphas: [
            alphaAt(0, 0),
            alphaAt(img.naturalWidth - 1, 0),
            alphaAt(0, img.naturalHeight - 1),
            alphaAt(img.naturalWidth - 1, img.naturalHeight - 1),
          ],
        };
      } finally {
        URL.revokeObjectURL(url);
      }
    };

    const full = await decodeBlob(await canvas.exportPng());
    const small = await decodeBlob(await canvas.exportPng({ maxSize: 256 }));

    return { full, small };
  });

  expect(sizes.small.type).toBe("image/png");
  expect(Math.max(sizes.small.width, sizes.small.height)).toBe(256);
  expect(sizes.small.cornerAlphas).toEqual([0, 0, 0, 0]);

  if (sizes.full.width >= sizes.full.height) {
    expect(sizes.small.width).toBe(256);
    const expectedHeight = (sizes.full.height / sizes.full.width) * 256;
    expect(Math.abs(sizes.small.height - expectedHeight)).toBeLessThanOrEqual(
      1,
    );
  } else {
    expect(sizes.small.height).toBe(256);
    const expectedWidth = (sizes.full.width / sizes.full.height) * 256;
    expect(Math.abs(sizes.small.width - expectedWidth)).toBeLessThanOrEqual(1);
  }
});

test("fully painted fish exports as image/png under 2 MB", async ({ page }) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  await page.getByRole("button", { name: "Large brush" }).click();

  const colors = [
    "Red",
    "Orange",
    "Yellow",
    "Green",
    "Teal",
    "Blue",
    "Purple",
    "Pink",
  ];

  // Paint overlapping multi-color stripes across the entire fish area.
  let colorIndex = 0;
  for (let y = 240; y <= 765; y += 45) {
    await page.getByRole("button", { name: colors[colorIndex] }).click();
    colorIndex = (colorIndex + 1) % colors.length;
    await dispatchStroke(page, [
      { x: 100, y },
      { x: 350, y },
      { x: 600, y },
      { x: 920, y },
    ]);
  }

  const exported = await page.evaluate(async () => {
    const canvas = window.__lc?.canvas;
    if (!canvas) {
      throw new Error("window.__lc.canvas is not registered");
    }

    const blob = await canvas.exportPng();
    return {
      type: blob.type,
      size: blob.size,
      bodyAlpha: canvas.samplePaint(500, 512)[3],
      tailAlpha: canvas.samplePaint(200, 512)[3],
      dorsalAlpha: canvas.samplePaint(560, 290)[3],
      pelvicAlpha: canvas.samplePaint(560, 730)[3],
    };
  });

  expect(exported.bodyAlpha).toBe(255);
  expect(exported.tailAlpha).toBe(255);
  expect(exported.dorsalAlpha).toBe(255);
  expect(exported.pelvicAlpha).toBe(255);
  expect(exported.type).toBe("image/png");
  expect(exported.size).toBeGreaterThan(0);
  expect(exported.size).toBeLessThan(TWO_MEGABYTES);
});

test("exporting leaves samplePaint values unchanged and rejects cleanly when toBlob returns null", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  // Paint with Red, then switch to Green and paint another region.
  await dispatchStroke(page, [
    { x: 400, y: 440 },
    { x: 540, y: 440 },
  ]);
  await page.getByRole("button", { name: "Green" }).click();
  await dispatchStroke(page, [
    { x: 560, y: 560 },
    { x: 680, y: 560 },
  ]);

  const result = await page.evaluate(async () => {
    const canvas = window.__lc?.canvas;
    if (!canvas) {
      throw new Error("window.__lc.canvas is not registered");
    }

    const samplePoints: Array<[number, number]> = [
      [460, 440],
      [620, 560],
      [700, 580],
      [50, 50],
      [775, 428],
    ];
    const sampleAll = (): RgbaPixel[] =>
      samplePoints.map(([x, y]) => canvas.samplePaint(x, y));

    const before = sampleAll();
    const emptyBefore = canvas.isEmpty();

    await canvas.exportPng();
    await canvas.exportPng({ maxSize: 256 });

    const after = sampleAll();
    const emptyAfter = canvas.isEmpty();

    // Verify rejection when the browser returns no blob.
    const originalToBlob = HTMLCanvasElement.prototype.toBlob;
    let rejectionMessage = "";
    try {
      HTMLCanvasElement.prototype.toBlob = function (
        callback: BlobCallback,
      ): void {
        callback(null);
      };
      try {
        await canvas.exportPng();
      } catch (error) {
        rejectionMessage =
          error instanceof Error ? error.message : String(error);
      }
    } finally {
      HTMLCanvasElement.prototype.toBlob = originalToBlob;
    }

    const afterFailure = sampleAll();

    return {
      before,
      after,
      afterFailure,
      emptyBefore,
      emptyAfter,
      rejectionMessage,
    };
  });

  expect(result.emptyBefore).toBe(false);
  expect(result.emptyAfter).toBe(false);
  expect(result.after).toEqual(result.before);
  expect(result.afterFailure).toEqual(result.before);
  expect(result.rejectionMessage).toMatch(/blob|png/i);
});
