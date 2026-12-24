import type { Page } from "@playwright/test";
import type { DisplayFishPosition } from "../src/shared/testHooks";
import type { Drawing } from "../src/shared/types";
import { expect, test } from "./fixtures";

function makeDrawing(id: string, imageUrl: string): Drawing {
  return {
    id,
    sessionId: "550e8400-e29b-41d4-a716-446655440000",
    templateId: "fish-basic",
    imageUrl,
    createdAt: "2026-12-22T00:00:00.000Z",
  };
}

async function createSolidDiscDataUrl(
  page: Page,
  fillColor: string,
  size = 128,
): Promise<string> {
  return page.evaluate(
    ({ color, dim }) => {
      const canvas = document.createElement("canvas");
      canvas.width = dim;
      canvas.height = dim;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("2D canvas context unavailable");
      }
      ctx.clearRect(0, 0, dim, dim);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(dim / 2, dim / 2, dim * 0.44, 0, Math.PI * 2);
      ctx.fill();
      return canvas.toDataURL("image/png");
    },
    { color: fillColor, dim: size },
  );
}

async function waitForFrames(page: Page, count = 2): Promise<void> {
  await page.evaluate(
    (frames) =>
      new Promise<void>((resolve) => {
        let remaining = frames;
        const step = (): void => {
          remaining -= 1;
          if (remaining <= 0) {
            resolve();
          } else {
            window.requestAnimationFrame(step);
          }
        };
        window.requestAnimationFrame(step);
      }),
    count,
  );
}

interface DiscSampleResult {
  readonly samples: ReadonlyArray<readonly [number, number, number]>;
  readonly topMeanR: number;
  readonly bottomMeanR: number;
}

async function sampleDiscScreenshot(
  page: Page,
  screenshotBase64: string,
  pos: DisplayFishPosition,
): Promise<DiscSampleResult> {
  return page.evaluate(
    async ({ base64, fish }) => {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Failed to decode screenshot"));
        el.src = `data:image/png;base64,${base64}`;
      });

      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("2D canvas context unavailable");
      }
      ctx.drawImage(img, 0, 0);

      const scaleX = img.naturalWidth / window.innerWidth;
      const scaleY = img.naturalHeight / window.innerHeight;
      const cx = fish.screenX * scaleX;
      const cy = fish.screenY * scaleY;
      const radius =
        0.44 * Math.min(fish.screenWidth * scaleX, fish.screenHeight * scaleY);

      const maxSampleRadius = radius * 0.78;
      const minX = Math.max(0, Math.floor(cx - maxSampleRadius));
      const maxX = Math.min(
        canvas.width - 1,
        Math.ceil(cx + maxSampleRadius),
      );
      const minY = Math.max(0, Math.floor(cy - maxSampleRadius));
      const maxY = Math.min(
        canvas.height - 1,
        Math.ceil(cy + maxSampleRadius),
      );

      const width = maxX - minX + 1;
      const height = maxY - minY + 1;
      const data = ctx.getImageData(minX, minY, width, height).data;

      const step = Math.max(2, Math.floor(radius / 16));
      const samples: Array<[number, number, number]> = [];
      let topSumR = 0;
      let topCount = 0;
      let bottomSumR = 0;
      let bottomCount = 0;

      for (let py = minY; py <= maxY; py += step) {
        for (let px = minX; px <= maxX; px += step) {
          const dx = px - cx;
          const dy = py - cy;
          const dist = Math.hypot(dx, dy);
          if (dist > maxSampleRadius) {
            continue;
          }
          const offset = ((py - minY) * width + (px - minX)) * 4;
          const r = data[offset];
          const g = data[offset + 1];
          const b = data[offset + 2];
          samples.push([r, g, b]);

          if (Math.abs(dx) <= radius * 0.25) {
            if (dy < -radius * 0.45) {
              topSumR += r;
              topCount += 1;
            } else if (dy > radius * 0.45) {
              bottomSumR += r;
              bottomCount += 1;
            }
          }
        }
      }

      return {
        samples,
        topMeanR: topCount > 0 ? topSumR / topCount : 0,
        bottomMeanR: bottomCount > 0 ? bottomSumR / bottomCount : 0,
      };
    },
    { base64: screenshotBase64, fish: pos },
  );
}

test(
  "L switches look() while keeping ids, ?look=puffy starts puffy, and invalid look counts as flat",
  { tag: "@show" },
  async ({ page }) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const discUrl = await createSolidDiscDataUrl(page, "#f0641e", 96);
  const initialState = await page.evaluate(
    async (drawings) => {
      const display = window.__lc?.display;
      if (!display) {
        throw new Error("window.__lc.display is not registered");
      }
      for (const drawing of drawings) {
        await display.addDrawing(drawing);
      }
      return {
        look: display.look(),
        ids: display.ids(),
      };
    },
    [
      makeDrawing("fish-a", discUrl),
      makeDrawing("fish-b", discUrl),
      makeDrawing("fish-c", discUrl),
    ],
  );

  expect(initialState.look).toBe("flat");
  expect(initialState.ids).toEqual(["fish-a", "fish-b", "fish-c"]);

  await page.keyboard.press("L");
  const afterFirstToggle = await page.evaluate(() => ({
    look: window.__lc?.display?.look(),
    ids: window.__lc?.display?.ids(),
  }));
  expect(afterFirstToggle.look).toBe("puffy");
  expect(afterFirstToggle.ids).toEqual(["fish-a", "fish-b", "fish-c"]);

  // Reloading does not save the look chosen with L.
  await page.reload();
  await page.waitForFunction(() => Boolean(window.__lc?.display));
  const afterReload = await page.evaluate(() => window.__lc?.display?.look());
  expect(afterReload).toBe("flat");

  // Pressing lowercase l toggles to puffy and back to flat.
  await page.keyboard.press("l");
  expect(await page.evaluate(() => window.__lc?.display?.look())).toBe("puffy");
  await page.keyboard.press("l");
  expect(await page.evaluate(() => window.__lc?.display?.look())).toBe("flat");

  // ?look=puffy starts in puffy mode.
  await page.goto("/display/?test=1&look=puffy");
  await page.waitForFunction(() => Boolean(window.__lc?.display));
  expect(await page.evaluate(() => window.__lc?.display?.look())).toBe("puffy");

  // Invalid ?look value counts as flat.
  await page.goto("/display/?test=1&look=invalid-value");
  await page.waitForFunction(() => Boolean(window.__lc?.display));
  expect(await page.evaluate(() => window.__lc?.display?.look())).toBe("flat");
});

test(
  "seen from the front, a single-color body stays unchanged in flat and within 30% everywhere in puffy",
  { tag: "@show" },
  async ({ page }) => {
  const targetR = 240;
  const targetG = 100;
  const targetB = 30;

  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const discUrl = await createSolidDiscDataUrl(
    page,
    `rgb(${targetR}, ${targetG}, ${targetB})`,
    256,
  );

  const pos = await page.evaluate(
    async (drawing) => {
      const display = window.__lc?.display;
      if (!display) {
        throw new Error("window.__lc.display is not registered");
      }
      await display.addDrawing(drawing, {
        x: 0,
        y: 0,
        z: 2,
        heading: 1,
        speed: 0,
        bobAmplitude: 0,
      });
      const fish = display.positions()[0];
      if (!fish) {
        throw new Error("Expected added fish position");
      }
      return fish;
    },
    makeDrawing("solid-color-fish", discUrl),
  );

  await waitForFrames(page, 3);
  const flatShot = await page.screenshot();
  const flatSample = await sampleDiscScreenshot(
    page,
    flatShot.toString("base64"),
    pos,
  );

  expect(flatSample.samples.length).toBeGreaterThan(50);
  for (const [r, g, b] of flatSample.samples) {
    expect(Math.abs(r - targetR)).toBeLessThanOrEqual(3);
    expect(Math.abs(g - targetG)).toBeLessThanOrEqual(3);
    expect(Math.abs(b - targetB)).toBeLessThanOrEqual(3);
  }

  // Switch to puffy and verify color stays within 30% everywhere with gentle top lighting.
  await page.keyboard.press("L");
  expect(await page.evaluate(() => window.__lc?.display?.look())).toBe("puffy");
  await waitForFrames(page, 3);

  const puffyShot = await page.screenshot();
  const puffySample = await sampleDiscScreenshot(
    page,
    puffyShot.toString("base64"),
    pos,
  );

  expect(puffySample.samples.length).toBeGreaterThan(50);
  for (const [r, g, b] of puffySample.samples) {
    expect(r).toBeGreaterThanOrEqual(targetR * 0.7 - 2);
    expect(r).toBeLessThanOrEqual(targetR + 3);
    expect(g).toBeGreaterThanOrEqual(targetG * 0.7 - 2);
    expect(g).toBeLessThanOrEqual(targetG + 3);
    expect(b).toBeGreaterThanOrEqual(targetB * 0.7 - 2);
    expect(b).toBeLessThanOrEqual(targetB + 3);
  }
  expect(puffySample.topMeanR).toBeGreaterThan(puffySample.bottomMeanR);
});

test(
  "with 30 animals, switching looks ten times leaves geometries and textures unchanged",
  { tag: "@show" },
  async ({ page }) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const baseline = await page.evaluate(() => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("window.__lc.display is not registered");
    }
    return display.rendererInfo();
  });

  const discUrl = await createSolidDiscDataUrl(page, "#22c55e", 96);
  const drawings = Array.from({ length: 30 }, (_, index) =>
    makeDrawing(`animal-${index}`, discUrl),
  );

  await page.evaluate(async (items) => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("window.__lc.display is not registered");
    }
    for (const item of items) {
      await display.addDrawing(item);
    }
  }, drawings);

  await waitForFrames(page, 2);

  const before = await page.evaluate(() => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("window.__lc.display is not registered");
    }
    return {
      count: display.count(),
      look: display.look(),
      info: display.rendererInfo(),
    };
  });

  expect(before.count).toBe(30);
  expect(before.look).toBe("flat");
  expect(before.info.geometries).toBe(baseline.geometries + 30);
  expect(before.info.textures).toBe(baseline.textures + 30);

  for (let i = 0; i < 10; i += 1) {
    await page.keyboard.press("L");
    if (i === 0) {
      const mid = await page.evaluate(() => {
        const display = window.__lc?.display;
        if (!display) {
          throw new Error("window.__lc.display is not registered");
        }
        return {
          look: display.look(),
          info: display.rendererInfo(),
        };
      });
      expect(mid.look).toBe("puffy");
      expect(mid.info.geometries).toBe(before.info.geometries);
      expect(mid.info.textures).toBe(before.info.textures);
    }
  }

  await waitForFrames(page, 2);

  const after = await page.evaluate(() => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("window.__lc.display is not registered");
    }
    return {
      count: display.count(),
      look: display.look(),
      info: display.rendererInfo(),
    };
  });

  expect(after.count).toBe(30);
  expect(after.look).toBe("flat");
  expect(after.info.geometries).toBe(before.info.geometries);
  expect(after.info.textures).toBe(before.info.textures);
});
