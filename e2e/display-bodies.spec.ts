import type { Drawing } from "../src/shared/types";
import { expect, test } from "./fixtures";
import { PATIENCE } from "./patience";

const VALID_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";

function makeDrawing(
  id: string,
  templateId: string,
  imageUrl = VALID_PNG_DATA_URL,
): Drawing {
  return {
    id,
    sessionId: "550e8400-e29b-41d4-a716-446655440000",
    templateId,
    imageUrl,
    createdAt: "2026-12-22T00:00:00.000Z",
  };
}

test(
  "a shark is wider than a puffer and a drawing with an unknown template still appears",
  { tag: "@show" },
  async ({ page }) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const result = await page.evaluate(
    async ({ shark, puffer, unknown }) => {
      const display = window.__lc?.display;
      if (!display) {
        throw new Error("window.__lc.display is not registered");
      }

      await display.addDrawing(shark, { z: -2 });
      await display.addDrawing(puffer, { z: -2 });
      await display.addDrawing(unknown, { z: -2 });

      const positions = display.positions();
      const sharkPos = positions.find((p) => p.id === shark.id);
      const pufferPos = positions.find((p) => p.id === puffer.id);
      const unknownPos = positions.find((p) => p.id === unknown.id);

      return {
        count: display.count(),
        ids: display.ids(),
        sharkWidth: sharkPos?.width ?? 0,
        pufferWidth: pufferPos?.width ?? 0,
        unknownWidth: unknownPos?.width ?? 0,
        sharkScreenWidth: sharkPos?.screenWidth ?? 0,
        pufferScreenWidth: pufferPos?.screenWidth ?? 0,
      };
    },
    {
      shark: makeDrawing("shark-1", "fish-shark"),
      puffer: makeDrawing("puffer-1", "fish-puffer"),
      unknown: makeDrawing("unknown-1", "mystery-creature"),
    },
  );

  expect(result.count).toBe(3);
  expect(result.ids).toContain("unknown-1");
  expect(result.sharkWidth).toBeGreaterThan(result.pufferWidth);
  expect(result.sharkScreenWidth).toBeGreaterThan(result.pufferScreenWidth);
  expect(result.unknownWidth).toBeGreaterThan(result.pufferWidth);
  expect(result.unknownWidth).toBeLessThan(result.sharkWidth);
});

test(
  "two screenshots of a slow fish 300 ms apart differ more in the tail half than in the head half",
  { tag: "@show" },
  async ({ page }) => {
  test.skip(PATIENCE > 1, "needs real-time speed, so a graphics card");
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  // Symmetric horizontal bar on transparent background so head and tail halves
  // have identical shape and edge contrast before the body-wave shader bends them.
  const fishPngDataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Could not create 2D context");
    }
    ctx.fillStyle = "#ff6b1a";
    ctx.fillRect(8, 28, 240, 72);
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 8;
    ctx.strokeRect(12, 32, 232, 64);
    return canvas.toDataURL("image/png");
  });

  const box = await page.evaluate(async (imageUrl) => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("window.__lc.display is not registered");
    }

    await display.addDrawing(
      {
        id: "slow-bender",
        sessionId: "550e8400-e29b-41d4-a716-446655440000",
        templateId: "fish-shark",
        imageUrl,
        createdAt: "2026-12-22T00:00:00.000Z",
      },
      {
        x: 0,
        y: 0,
        z: -2,
        heading: 1,
        speed: 0.05,
        bobAmplitude: 0,
      },
    );

    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );

    const pos = display.positions()[0];
    if (!pos) {
      throw new Error("Expected slow-bender position");
    }

    return {
      screenX: pos.screenX,
      screenY: pos.screenY,
      screenWidth: pos.screenWidth,
      screenHeight: pos.screenHeight,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    };
  }, fishPngDataUrl);

  const padX = Math.ceil(box.screenWidth * 0.15);
  const padY = Math.ceil(box.screenHeight * 0.5);
  const halfClipW = Math.max(
    2,
    Math.min(
      Math.ceil(box.screenWidth / 2 + padX),
      Math.floor(box.screenX),
      Math.floor(box.viewportWidth - box.screenX),
    ),
  );
  const x = Math.round(box.screenX - halfClipW);
  const width = halfClipW * 2;
  const rawY = Math.floor(box.screenY - box.screenHeight / 2 - padY);
  const y = Math.max(0, rawY);
  const height = Math.min(
    box.viewportHeight - y,
    Math.ceil(box.screenHeight + padY * 2),
  );

  const clip = { x, y, width, height };
  const shot1 = await page.screenshot({ clip });
  await page.waitForTimeout(300);
  const shot2 = await page.screenshot({ clip });

  const { tailDiff, headDiff } = await page.evaluate(
    async ({ url1, url2 }) => {
      const loadImg = (src: string): Promise<HTMLImageElement> =>
        new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error("Failed to decode screenshot"));
          img.src = src;
        });

      const [img1, img2] = await Promise.all([loadImg(url1), loadImg(url2)]);
      const w = Math.min(img1.naturalWidth, img2.naturalWidth);
      const h = Math.min(img1.naturalHeight, img2.naturalHeight);

      const readPixels = (img: HTMLImageElement): Uint8ClampedArray => {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d");
        if (!ctx) {
          throw new Error("Could not create 2D context");
        }
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, w, h).data;
      };

      const data1 = readPixels(img1);
      const data2 = readPixels(img2);
      const midX = Math.floor(w / 2);

      let tailTotal = 0;
      let headTotal = 0;

      for (let py = 0; py < h; py += 1) {
        for (let px = 0; px < w; px += 1) {
          const idx = (py * w + px) * 4;
          const diff =
            Math.abs(data1[idx] - data2[idx]) +
            Math.abs(data1[idx + 1] - data2[idx + 1]) +
            Math.abs(data1[idx + 2] - data2[idx + 2]);
          // Fish faces right (heading = +1), so left half is tail and right half is head.
          if (px < midX) {
            tailTotal += diff;
          } else {
            headTotal += diff;
          }
        }
      }

      return { tailDiff: tailTotal, headDiff: headTotal };
    },
    {
      url1: `data:image/png;base64,${shot1.toString("base64")}`,
      url2: `data:image/png;base64,${shot2.toString("base64")}`,
    },
  );

  expect(tailDiff).toBeGreaterThan(0);
  expect(tailDiff).toBeGreaterThan(headDiff * 2);
});
