import type { Page } from "@playwright/test";
import { KNOWN_MOTIONS, type MotionKind } from "../src/display/motions/types";
import type { Drawing } from "../src/shared/types";
import { expect, test } from "./fixtures";

async function createSolidCircleDataUrl(
  page: Page,
  color = "#f97316",
): Promise<string> {
  return page.evaluate((fill) => {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("2D context unavailable");
    }
    ctx.clearRect(0, 0, 64, 64);
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(32, 32, 26, 0, Math.PI * 2);
    ctx.fill();
    return canvas.toDataURL("image/png");
  }, color);
}

async function createAsymmetricLeftRightDataUrl(page: Page): Promise<string> {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("2D context unavailable");
    }
    ctx.clearRect(0, 0, 128, 128);
    // Left half vivid red, right half vivid blue.
    ctx.fillStyle = "#ff0000";
    ctx.fillRect(8, 16, 56, 96);
    ctx.fillStyle = "#0000ff";
    ctx.fillRect(64, 16, 56, 96);
    return canvas.toDataURL("image/png");
  });
}

function makeDrawing(
  id: string,
  imageUrl: string,
  templateId = "fish-basic",
): Drawing {
  return {
    id,
    sessionId: "550e8400-e29b-41d4-a716-446655440000",
    templateId,
    imageUrl,
    createdAt: "2026-12-23T00:00:00.000Z",
  };
}

interface SampledHalfColors {
  readonly left: { readonly r: number; readonly g: number; readonly b: number };
  readonly right: { readonly r: number; readonly g: number; readonly b: number };
}

async function sampleDrawingLeftRightColors(
  page: Page,
  drawingId: string,
): Promise<SampledHalfColors> {
  const posAndRect = await page.evaluate((id) => {
    const canvas = document.querySelector<HTMLCanvasElement>(
      '[data-testid="aquarium-canvas"]',
    );
    const pos = window.__lc?.display?.positions().find((p) => p.id === id);
    if (!canvas || !pos) {
      return null;
    }
    const rect = canvas.getBoundingClientRect();
    return {
      screenX: pos.screenX,
      screenY: pos.screenY,
      screenWidth: pos.screenWidth,
      rectLeft: rect.left,
      rectTop: rect.top,
      rectWidth: rect.width,
      rectHeight: rect.height,
    };
  }, drawingId);

  if (!posAndRect) {
    throw new Error(`Could not locate drawing "${drawingId}" on canvas`);
  }

  const canvas = page.getByTestId("aquarium-canvas");
  const screenshotBuffer = await canvas.screenshot();
  const dataUrl = `data:image/png;base64,${screenshotBuffer.toString("base64")}`;

  return page.evaluate(
    async ({ src, info }) => {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Failed to decode screenshot"));
        img.src = src;
      });

      const offscreen = document.createElement("canvas");
      offscreen.width = img.naturalWidth;
      offscreen.height = img.naturalHeight;
      const ctx = offscreen.getContext("2d", { willReadFrequently: true });
      if (!ctx) {
        throw new Error("2D context unavailable");
      }
      ctx.drawImage(img, 0, 0);

      const scaleX = img.naturalWidth / Math.max(1, info.rectWidth);
      const scaleY = img.naturalHeight / Math.max(1, info.rectHeight);

      const samplePatch = (
        cssX: number,
        cssY: number,
      ): { r: number; g: number; b: number } => {
        const px = Math.round((cssX - info.rectLeft) * scaleX);
        const py = Math.round((cssY - info.rectTop) * scaleY);
        const half = 4;
        const x0 = Math.max(0, Math.min(img.naturalWidth - 1, px - half));
        const y0 = Math.max(0, Math.min(img.naturalHeight - 1, py - half));
        const w = Math.min(half * 2 + 1, img.naturalWidth - x0);
        const h = Math.min(half * 2 + 1, img.naturalHeight - y0);
        const data = ctx.getImageData(x0, y0, w, h).data;
        let r = 0;
        let g = 0;
        let b = 0;
        const count = w * h;
        for (let i = 0; i < data.length; i += 4) {
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
        }
        return {
          r: r / count,
          g: g / count,
          b: b / count,
        };
      };

      const offset = info.screenWidth * 0.22;
      return {
        left: samplePatch(info.screenX - offset, info.screenY),
        right: samplePatch(info.screenX + offset, info.screenY),
      };
    },
    { src: dataUrl, info: posAndRect },
  );
}

for (const kind of KNOWN_MOTIONS) {
  test(
    `AC4: ?motion=${kind} appears, moves, and survives L and a resize`,
    { tag: "@show" },
    async ({ page }) => {
    await page.goto(`/display/?test=1&motion=${kind}`);
    await page.waitForFunction(() => Boolean(window.__lc?.display));

    const imageUrl = await createSolidCircleDataUrl(page, "#22c55e");
    const drawing = makeDrawing(`motion-${kind}`, imageUrl);

    const initial = await page.evaluate(async (d) => {
      const display = window.__lc?.display;
      if (!display) {
        throw new Error("window.__lc.display is not registered");
      }
      await display.addDrawing(d);
      const pos = display.positions()[0];
      if (!pos) {
        throw new Error("Expected drawing position");
      }
      return {
        count: display.count(),
        look: display.look(),
        x: pos.x,
        y: pos.y,
        motion: pos.motion,
      };
    }, drawing);

    expect(initial.count).toBe(1);
    expect(initial.motion).toBe(kind satisfies MotionKind);

    // Drawing moves over time.
    await expect
      .poll(
        async () => {
          return page.evaluate(
            ({ startX, startY }) => {
              const pos = window.__lc?.display?.positions()[0];
              if (!pos) {
                return 0;
              }
              return Math.hypot(pos.x - startX, pos.y - startY);
            },
            { startX: initial.x, startY: initial.y },
          );
        },
        { timeout: 5_000, intervals: [80] },
      )
      .toBeGreaterThan(0.05);

    // Survives toggling L (flat <-> puffy) twice.
    await page.keyboard.press("l");
    const afterFirstL = await page.evaluate(() => ({
      look: window.__lc?.display?.look(),
      count: window.__lc?.display?.count(),
    }));
    expect(afterFirstL.look).not.toBe(initial.look);
    expect(afterFirstL.count).toBe(1);

    await page.keyboard.press("l");
    const afterSecondL = await page.evaluate(() => ({
      look: window.__lc?.display?.look(),
      count: window.__lc?.display?.count(),
    }));
    expect(afterSecondL.look).toBe(initial.look);
    expect(afterSecondL.count).toBe(1);

    // Survives a viewport resize with UI readable and drawing intact.
    await page.setViewportSize({ width: 820, height: 560 });

    await expect
      .poll(() =>
        page.evaluate(() => {
          const display = window.__lc?.display;
          const pos = display?.positions()[0];
          const canvas = document.querySelector<HTMLCanvasElement>(
            '[data-testid="aquarium-canvas"]',
          );
          if (!display || !pos || !canvas) {
            return null;
          }
          const rect = canvas.getBoundingClientRect();
          return {
            count: display.count(),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            finite:
              Number.isFinite(pos.x) &&
              Number.isFinite(pos.y) &&
              Number.isFinite(pos.screenX) &&
              Number.isFinite(pos.screenY),
          };
        }),
      )
      .toEqual({
        count: 1,
        width: 820,
        height: 560,
        finite: true,
      });

    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByTestId("theme-title")).toBeVisible();
    await expect(page.getByTestId("qr")).toBeVisible();
  });
}

test(
  'AC5: facing: "front" is never mirrored when moving left or right',
  { tag: "@show" },
  async ({ page }) => {
  await page.route("**/themes/aquarium/templates/fish-basic.json", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        facing: "front",
        swimAxis: "y",
        baseSize: 1.25,
        bend: 0,
        motion: "swim",
      }),
    }),
  );

  await page.goto("/display/?test=1&look=flat");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const asymmetricUrl = await createAsymmetricLeftRightDataUrl(page);

  // Add a front-facing drawing moving LEFT (heading: -1).
  await page.evaluate(
    async (d) => {
      const display = window.__lc?.display;
      if (!display) {
        throw new Error("window.__lc.display is not registered");
      }
      await display.addDrawing(d, {
        x: 0,
        y: 0.4,
        z: 1,
        heading: -1,
        speed: 0.25,
        bobAmplitude: 0,
        arrival: "instant",
      });
    },
    makeDrawing("front-left", asymmetricUrl, "fish-basic"),
  );

  // Let a couple of animation frames render.
  await page.waitForTimeout(120);

  const frontLeftMeta = await page.evaluate(() => {
    const pos = window.__lc?.display
      ?.positions()
      .find((p) => p.id === "front-left");
    return pos ? { heading: pos.heading, turn: pos.turn } : null;
  });
  expect(frontLeftMeta).toEqual({ heading: -1, turn: 1 });

  // Visual check in flat mode: red stays on the left, blue stays on the right.
  const flatLeftHeadingColors = await sampleDrawingLeftRightColors(
    page,
    "front-left",
  );
  expect(flatLeftHeadingColors.left.r).toBeGreaterThan(
    flatLeftHeadingColors.left.b + 100,
  );
  expect(flatLeftHeadingColors.right.b).toBeGreaterThan(
    flatLeftHeadingColors.right.r + 100,
  );

  // Visual check in puffy mode after pressing L: still never mirrored.
  await page.keyboard.press("l");
  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.look()))
    .toBe("puffy");
  await page.waitForTimeout(100);
  const puffyLeftHeadingColors = await sampleDrawingLeftRightColors(
    page,
    "front-left",
  );
  expect(puffyLeftHeadingColors.left.r).toBeGreaterThan(
    puffyLeftHeadingColors.left.b + 80,
  );
  expect(puffyLeftHeadingColors.right.b).toBeGreaterThan(
    puffyLeftHeadingColors.right.r + 80,
  );

  // Moving RIGHT (heading: 1) with facing: "front" keeps the exact same orientation.
  await page.keyboard.press("l"); // back to flat
  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.look()))
    .toBe("flat");
  await page.evaluate(
    async (d) => {
      const display = window.__lc?.display;
      if (!display) {
        throw new Error("window.__lc.display is not registered");
      }
      display.clear();
      await display.addDrawing(d, {
        x: 0,
        y: 0.4,
        z: 1,
        heading: 1,
        speed: 0.25,
        bobAmplitude: 0,
        arrival: "instant",
      });
    },
    makeDrawing("front-right", asymmetricUrl, "fish-basic"),
  );
  await page.waitForTimeout(120);
  const flatRightHeadingColors = await sampleDrawingLeftRightColors(
    page,
    "front-right",
  );
  expect(flatRightHeadingColors.left.r).toBeGreaterThan(
    flatRightHeadingColors.left.b + 100,
  );
  expect(flatRightHeadingColors.right.b).toBeGreaterThan(
    flatRightHeadingColors.right.r + 100,
  );

  // Contrast check: a right-facing template (fish-angel) moving LEFT IS mirrored (blue left, red right).
  await page.evaluate(
    async (d) => {
      const display = window.__lc?.display;
      if (!display) {
        throw new Error("window.__lc.display is not registered");
      }
      display.clear();
      await display.addDrawing(d, {
        x: 0,
        y: 0.4,
        z: 1,
        heading: -1,
        speed: 0.25,
        bobAmplitude: 0,
        arrival: "instant",
      });
    },
    makeDrawing("right-facing-left", asymmetricUrl, "fish-angel"),
  );

  await page.waitForTimeout(120);
  const mirroredColors = await sampleDrawingLeftRightColors(
    page,
    "right-facing-left",
  );
  expect(mirroredColors.left.b).toBeGreaterThan(mirroredColors.left.r + 100);
  expect(mirroredColors.right.r).toBeGreaterThan(mirroredColors.right.b + 100);
});
