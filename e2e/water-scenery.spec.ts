import type { ConsoleMessage, Page } from "@playwright/test";
import type { Drawing, ThemeManifest } from "../src/shared/types";
import { expect, test } from "./fixtures";

const VALID_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";

interface OverlayBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

interface ImageAnalysis {
  readonly width: number;
  readonly height: number;
  readonly maxRowSpread: number;
  readonly changedPixels: number;
  readonly maxPixelDiff: number;
}

interface RegionPlacementAnalysis {
  readonly floorDeltaVsWater: number;
  readonly leftSideMaxDeltaVsCenter: number;
  readonly rightSideMaxDeltaVsCenter: number;
}

function makeDrawing(id: string): Drawing {
  return {
    id,
    sessionId: "550e8400-e29b-41d4-a716-446655440000",
    templateId: "fish-basic",
    imageUrl: VALID_PNG_DATA_URL,
    createdAt: "2026-12-23T00:00:00.000Z",
  };
}

async function getUiOverlayBoxes(page: Page): Promise<OverlayBox[]> {
  return page.evaluate(() => {
    const pad = 16;
    const selectors = ["h1", '[data-testid="theme-title"]', ".qr-card"];
    const boxes: OverlayBox[] = [];
    for (const selector of selectors) {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) {
        continue;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        boxes.push({
          left: Math.max(0, rect.left - pad),
          top: Math.max(0, rect.top - pad),
          right: rect.right + pad,
          bottom: rect.bottom + pad,
        });
      }
    }
    return boxes;
  });
}

async function analyzeCanvasShots(
  page: Page,
  shotA: Buffer,
  shotB: Buffer,
  overlays: readonly OverlayBox[],
): Promise<ImageAnalysis> {
  const b64A = shotA.toString("base64");
  const b64B = shotB.toString("base64");

  return page.evaluate(
    async ({ a, b, masks }) => {
      const decode = (base64: string): Promise<ImageData> =>
        new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => {
            const canvas = document.createElement("canvas");
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const ctx = canvas.getContext("2d");
            if (!ctx) {
              reject(new Error("2D context unavailable"));
              return;
            }
            ctx.drawImage(img, 0, 0);
            resolve(ctx.getImageData(0, 0, canvas.width, canvas.height));
          };
          img.onerror = () => reject(new Error("Failed to decode screenshot"));
          img.src = `data:image/png;base64,${base64}`;
        });

      const [imgA, imgB] = await Promise.all([decode(a), decode(b)]);
      const width = imgA.width;
      const height = imgA.height;
      const scaleX = width / Math.max(1, window.innerWidth);
      const scaleY = height / Math.max(1, window.innerHeight);

      const isMasked = (px: number, py: number): boolean => {
        const cssX = px / scaleX;
        const cssY = py / scaleY;
        for (const box of masks) {
          if (
            cssX >= box.left &&
            cssX <= box.right &&
            cssY >= box.top &&
            cssY <= box.bottom
          ) {
            return true;
          }
        }
        return false;
      };

      // Check horizontal color variation along rows (a flat vertical gradient has ~0 spread).
      let maxRowSpread = 0;
      const rowStep = Math.max(1, Math.floor(height / 40));
      const colStep = Math.max(1, Math.floor(width / 80));

      for (let y = rowStep; y < height - rowStep; y += rowStep) {
        let minR = 255;
        let maxR = 0;
        let minG = 255;
        let maxG = 0;
        let minB = 255;
        let maxB = 0;
        let sampled = 0;

        for (let x = colStep; x < width - colStep; x += colStep) {
          if (isMasked(x, y)) {
            continue;
          }
          const idx = (y * width + x) * 4;
          const r = imgA.data[idx];
          const g = imgA.data[idx + 1];
          const bl = imgA.data[idx + 2];
          if (r < minR) minR = r;
          if (r > maxR) maxR = r;
          if (g < minG) minG = g;
          if (g > maxG) maxG = g;
          if (bl < minB) minB = bl;
          if (bl > maxB) maxB = bl;
          sampled += 1;
        }

        if (sampled >= 5) {
          const spread = Math.max(maxR - minR, maxG - minG, maxB - minB);
          if (spread > maxRowSpread) {
            maxRowSpread = spread;
          }
        }
      }

      // Check pixel differences between shot A and shot B outside UI overlays.
      let changedPixels = 0;
      let maxPixelDiff = 0;
      const diffStep = Math.max(1, Math.floor(Math.min(width, height) / 140));

      for (let y = 0; y < height; y += diffStep) {
        for (let x = 0; x < width; x += diffStep) {
          if (isMasked(x, y)) {
            continue;
          }
          const idx = (y * width + x) * 4;
          const dr = Math.abs(imgA.data[idx] - imgB.data[idx]);
          const dg = Math.abs(imgA.data[idx + 1] - imgB.data[idx + 1]);
          const db = Math.abs(imgA.data[idx + 2] - imgB.data[idx + 2]);
          const diff = dr + dg + db;
          if (diff > maxPixelDiff) {
            maxPixelDiff = diff;
          }
          if (diff >= 5) {
            changedPixels += 1;
          }
        }
      }

      return { width, height, maxRowSpread, changedPixels, maxPixelDiff };
    },
    { a: b64A, b: b64B, masks: overlays },
  );
}

async function analyzeFloorAndSeaweedRegions(
  page: Page,
  shot: Buffer,
  overlays: readonly OverlayBox[],
): Promise<RegionPlacementAnalysis> {
  const b64 = shot.toString("base64");
  return page.evaluate(
    async ({ base64, masks }) => {
      const img = await new Promise<ImageData>((resolve, reject) => {
        const el = new Image();
        el.onload = () => {
          const canvas = document.createElement("canvas");
          canvas.width = el.naturalWidth;
          canvas.height = el.naturalHeight;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            reject(new Error("2D context unavailable"));
            return;
          }
          ctx.drawImage(el, 0, 0);
          resolve(ctx.getImageData(0, 0, canvas.width, canvas.height));
        };
        el.onerror = () => reject(new Error("Failed to decode screenshot"));
        el.src = `data:image/png;base64,${base64}`;
      });

      const width = img.width;
      const height = img.height;
      const scaleX = width / Math.max(1, window.innerWidth);
      const scaleY = height / Math.max(1, window.innerHeight);

      const isMasked = (px: number, py: number): boolean => {
        const cssX = px / scaleX;
        const cssY = py / scaleY;
        for (const box of masks) {
          if (
            cssX >= box.left &&
            cssX <= box.right &&
            cssY >= box.top &&
            cssY <= box.bottom
          ) {
            return true;
          }
        }
        return false;
      };

      const avgColor = (
        x0Frac: number,
        x1Frac: number,
        y0Frac: number,
        y1Frac: number,
      ): [number, number, number] => {
        const x0 = Math.max(0, Math.floor(x0Frac * width));
        const x1 = Math.min(width - 1, Math.floor(x1Frac * width));
        const y0 = Math.max(0, Math.floor(y0Frac * height));
        const y1 = Math.min(height - 1, Math.floor(y1Frac * height));
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let n = 0;
        for (let y = y0; y <= y1; y += 2) {
          for (let x = x0; x <= x1; x += 2) {
            if (isMasked(x, y)) {
              continue;
            }
            const idx = (y * width + x) * 4;
            sr += img.data[idx];
            sg += img.data[idx + 1];
            sb += img.data[idx + 2];
            n += 1;
          }
        }
        return n > 0 ? [sr / n, sg / n, sb / n] : [0, 0, 0];
      };

      const maxBandDelta = (
        x0Frac: number,
        x1Frac: number,
        y0Frac: number,
        y1Frac: number,
      ): number => {
        const x0 = Math.max(0, Math.floor(x0Frac * width));
        const x1 = Math.min(width - 1, Math.floor(x1Frac * width));
        const y0 = Math.max(0, Math.floor(y0Frac * height));
        const y1 = Math.min(height - 1, Math.floor(y1Frac * height));
        let best = 0;

        for (let y = y0; y <= y1; y += 3) {
          // Compare against open center water on the exact same row y.
          const centerX = Math.floor(width * 0.5);
          if (isMasked(centerX, y)) {
            continue;
          }
          const cIdx = (y * width + centerX) * 4;
          const cr = img.data[cIdx];
          const cg = img.data[cIdx + 1];
          const cb = img.data[cIdx + 2];

          for (let x = x0; x <= x1; x += 2) {
            if (isMasked(x, y)) {
              continue;
            }
            const idx = (y * width + x) * 4;
            const delta =
              Math.abs(img.data[idx] - cr) +
              Math.abs(img.data[idx + 1] - cg) +
              Math.abs(img.data[idx + 2] - cb);
            if (delta > best) {
              best = delta;
            }
          }
        }
        return best;
      };

      // Bottom floor strip (left-center, well clear of QR) vs open lower-mid water above it.
      const floorRgb = avgColor(0.15, 0.45, 0.94, 0.99);
      const waterRgb = avgColor(0.35, 0.65, 0.72, 0.78);
      const floorDeltaVsWater =
        Math.abs(floorRgb[0] - waterRgb[0]) +
        Math.abs(floorRgb[1] - waterRgb[1]) +
        Math.abs(floorRgb[2] - waterRgb[2]);

      const leftSideMaxDeltaVsCenter = maxBandDelta(0.01, 0.13, 0.4, 0.86);
      const rightSideMaxDeltaVsCenter = maxBandDelta(0.87, 0.99, 0.38, 0.84);

      return {
        floorDeltaVsWater,
        leftSideMaxDeltaVsCenter,
        rightSideMaxDeltaVsCenter,
      };
    },
    { base64: b64, masks: overlays },
  );
}

async function overrideThemeScenery(
  page: Page,
  scenery: readonly string[] | undefined,
): Promise<void> {
  await page.route("**/themes/aquarium/theme.json", async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as ThemeManifest & {
      scenery?: readonly string[];
    };
    const next: Record<string, unknown> = { ...manifest };
    if (scenery === undefined) {
      delete next.scenery;
    } else {
      next.scenery = [...scenery];
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(next),
    });
  });
}

test(
  "AC2: empty tank with scenery looks different after 1 second and is not a flat gradient",
  { tag: "@show" },
  async ({ page }) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const info = await page.evaluate(() => ({
    count: window.__lc?.display?.count(),
    scenery: window.__lc?.display?.sceneryInfo(),
  }));

  expect(info.count).toBe(0);
  expect(info.scenery?.active).toEqual(["rays", "floor", "seaweed", "bubbles"]);

  const canvas = page.getByTestId("aquarium-canvas");
  await expect(canvas).toBeVisible();
  const overlays = await getUiOverlayBoxes(page);

  const shot1 = await canvas.screenshot();
  await page.waitForTimeout(1200);
  const shot2 = await canvas.screenshot();

  const analysis = await analyzeCanvasShots(page, shot1, shot2, overlays);
  expect(analysis.maxRowSpread).toBeGreaterThanOrEqual(25);
  expect(analysis.changedPixels).toBeGreaterThanOrEqual(15);
  expect(analysis.maxPixelDiff).toBeGreaterThanOrEqual(8);

  // Confirm frame timing is tracked with scenery enabled.
  const stats = await page.evaluate(() => window.__lc?.display?.frameStats());
  expect(stats?.samples ?? 0).toBeGreaterThan(5);
  expect(Number.isFinite(stats?.averageMs ?? NaN)).toBe(true);
});

test(
  "AC3: scenery: [] gives the old flat-gradient look, and an unknown scenery name warns without breaking",
  { tag: "@show" },
  async ({ page }) => {
  await overrideThemeScenery(page, []);

  const warningsEmpty: string[] = [];
  const onWarnEmpty = (msg: ConsoleMessage) => {
    if (msg.type() === "warning") {
      warningsEmpty.push(msg.text());
    }
  };
  page.on("console", onWarnEmpty);

  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const emptyState = await page.evaluate(() => ({
    scenery: window.__lc?.display?.sceneryInfo(),
    renderer: window.__lc?.display?.rendererInfo(),
  }));
  expect(emptyState.scenery?.active).toEqual([]);
  // At most 1 internal Three.js background quad geometry; zero scenery geometries.
  expect(emptyState.renderer?.geometries ?? 99).toBeLessThanOrEqual(1);
  expect(warningsEmpty).toEqual([]);

  const canvas = page.getByTestId("aquarium-canvas");
  const overlays = await getUiOverlayBoxes(page);
  const shot1 = await canvas.screenshot();
  await page.waitForTimeout(1100);
  const shot2 = await canvas.screenshot();

  const flatAnalysis = await analyzeCanvasShots(page, shot1, shot2, overlays);
  expect(flatAnalysis.maxRowSpread).toBeLessThanOrEqual(8);
  expect(flatAnalysis.changedPixels).toBe(0);

  page.off("console", onWarnEmpty);
  await page.unroute("**/themes/aquarium/theme.json");

  // Unknown scenery name warns and does not break the page.
  await overrideThemeScenery(page, ["floor", "seaweed", "sea-monster"]);
  const warningsUnknown: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "warning") {
      warningsUnknown.push(msg.text());
    }
  });

  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const unknownState = await page.evaluate(async (drawing) => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("Expected window.__lc.display");
    }
    await display.addDrawing(drawing);
    return {
      scenery: display.sceneryInfo(),
      count: display.count(),
    };
  }, makeDrawing("after-unknown-1"));

  expect(unknownState.scenery.active).toEqual(["floor", "seaweed"]);
  expect(unknownState.count).toBe(1);
  expect(
    warningsUnknown.some((text) => text.includes("sea-monster")),
    `Expected console.warn mentioning "sea-monster", got: ${warningsUnknown.join("; ")}`,
  ).toBe(true);
});

test(
  "AC4: resizing keeps the floor at the bottom and seaweed at the sides (16:9, 4:3, 21:9, portrait)",
  { tag: "@show" },
  async ({ page }) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const viewports = [
    { name: "16:9", width: 1280, height: 720 },
    { name: "4:3", width: 1024, height: 768 },
    { name: "21:9", width: 1470, height: 630 },
    { name: "portrait", width: 540, height: 960 },
  ] as const;

  const canvas = page.getByTestId("aquarium-canvas");

  for (const vp of viewports) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.waitForTimeout(200);

    const layout = await page.evaluate(() => {
      const display = window.__lc?.display;
      const qr = document.querySelector<HTMLElement>(".qr-card");
      const cvs = document.querySelector<HTMLElement>(
        '[data-testid="aquarium-canvas"]',
      );
      return {
        scenery: display?.sceneryInfo(),
        qrZ: qr ? Number(getComputedStyle(qr).zIndex) || 0 : 0,
        canvasZ: cvs ? Number(getComputedStyle(cvs).zIndex) || 0 : 0,
      };
    });

    expect(layout.scenery?.floorTopFraction, vp.name).toBeCloseTo(0.88, 2);
    expect(layout.scenery?.floorBottomFraction, vp.name).toBe(1);
    expect(
      layout.scenery?.seaweedLeftMaxFraction ?? 1,
      vp.name,
    ).toBeLessThanOrEqual(0.15);
    expect(
      layout.scenery?.seaweedRightMinFraction ?? 0,
      vp.name,
    ).toBeGreaterThanOrEqual(0.85);
    expect(
      layout.scenery?.seaweedFrontWidthFraction ?? 1,
      vp.name,
    ).toBeLessThanOrEqual(0.15);
    expect(layout.qrZ, vp.name).toBeGreaterThan(layout.canvasZ);

    const overlays = await getUiOverlayBoxes(page);
    const shot = await canvas.screenshot();
    const regions = await analyzeFloorAndSeaweedRegions(page, shot, overlays);

    expect(
      regions.floorDeltaVsWater,
      `${vp.name}: sandy floor must be visible at the bottom`,
    ).toBeGreaterThanOrEqual(30);
    expect(
      regions.leftSideMaxDeltaVsCenter,
      `${vp.name}: left seaweed must be visible at the left side`,
    ).toBeGreaterThanOrEqual(18);
    expect(
      regions.rightSideMaxDeltaVsCenter,
      `${vp.name}: right seaweed must be visible at the right side`,
    ).toBeGreaterThanOrEqual(18);

    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByTestId("theme-title")).toBeVisible();
    await expect(page.getByTestId("qr")).toBeVisible();
  }
});

test(
  "AC5: clear() leaves the scenery intact and leaving the page frees everything",
  { tag: "@show" },
  async ({ page }) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const baseline = await page.evaluate(() => ({
    renderer: window.__lc?.display?.rendererInfo(),
    scenery: window.__lc?.display?.sceneryInfo(),
  }));

  expect(baseline.renderer?.geometries ?? 0).toBeGreaterThan(0);
  expect(baseline.scenery?.active).toEqual([
    "rays",
    "floor",
    "seaweed",
    "bubbles",
  ]);

  await page.evaluate(async (drawing) => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("Expected window.__lc.display");
    }
    await display.addDrawing(drawing);
  }, makeDrawing("clear-keep-scenery"));

  // Wait for two animation frames so Three.js uploads the fish geometry and texture.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => resolve());
        });
      }),
  );

  const afterClear = await page.evaluate(() => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("Expected window.__lc.display");
    }
    const withFish = display.rendererInfo();
    display.clear();
    return {
      withFish,
      count: display.count(),
      ids: display.ids(),
      renderer: display.rendererInfo(),
      scenery: display.sceneryInfo(),
    };
  });

  expect(afterClear.withFish.geometries).toBe(
    (baseline.renderer?.geometries ?? 0) + 1,
  );
  expect(afterClear.withFish.textures).toBe(
    (baseline.renderer?.textures ?? 0) + 1,
  );
  expect(afterClear.count).toBe(0);
  expect(afterClear.ids).toEqual([]);
  expect(afterClear.renderer).toEqual(baseline.renderer);
  // Seaweed sways all the time, so its measured edges move a little.
  const settled = (info: typeof baseline.scenery) => ({
    ...info,
    seaweedFrontWidthFraction: info?.seaweedFrontWidthFraction?.toFixed(1),
    seaweedLeftMaxFraction: info?.seaweedLeftMaxFraction?.toFixed(1),
    seaweedRightMinFraction: info?.seaweedRightMinFraction?.toFixed(1),
  });
  expect(settled(afterClear.scenery)).toEqual(settled(baseline.scenery));

  // Scenery still renders and animates after clear().
  const canvas = page.getByTestId("aquarium-canvas");
  const overlays = await getUiOverlayBoxes(page);
  const shot1 = await canvas.screenshot();
  await page.waitForTimeout(1100);
  const shot2 = await canvas.screenshot();
  const afterClearVisual = await analyzeCanvasShots(
    page,
    shot1,
    shot2,
    overlays,
  );
  expect(afterClearVisual.maxRowSpread).toBeGreaterThanOrEqual(25);
  expect(afterClearVisual.changedPixels).toBeGreaterThanOrEqual(15);

  // Register a pagehide observer (runs after main.ts's pagehide handler) and navigate away.
  await page.evaluate(() => {
    sessionStorage.removeItem("__lc_dispose_check");
    window.addEventListener("pagehide", () => {
      const display = window.__lc?.display;
      sessionStorage.setItem(
        "__lc_dispose_check",
        JSON.stringify({
          disposed: display?.isDisposed() ?? false,
          renderer: display?.rendererInfo() ?? null,
          canvasCount: document.querySelectorAll(
            '[data-testid="aquarium-canvas"]',
          ).length,
        }),
      );
    });
  });

  await page.goto("/");

  const unloadCheck = await page.evaluate(() => {
    const raw = sessionStorage.getItem("__lc_dispose_check");
    sessionStorage.removeItem("__lc_dispose_check");
    return raw
      ? (JSON.parse(raw) as {
          disposed: boolean;
          renderer: { geometries: number; textures: number } | null;
          canvasCount: number;
        })
      : null;
  });

  expect(unloadCheck).not.toBeNull();
  expect(unloadCheck?.disposed).toBe(true);
  // Every user texture (background + fish) is freed and all scenery/fish geometries are freed
  // (leaving at most Three.js's private WebGLBackground quad geometry, <= 1).
  expect(unloadCheck?.renderer?.textures).toBe(0);
  expect(unloadCheck?.renderer?.geometries ?? 99).toBeLessThanOrEqual(1);
  expect(unloadCheck?.renderer?.geometries ?? 99).toBeLessThan(
    baseline.renderer?.geometries ?? 0,
  );
  expect(unloadCheck?.canvasCount).toBe(0);
});

test(
  "prefers-reduced-motion keeps scenery still without flashing or animation",
  { tag: "@show" },
  async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const scenery = await page.evaluate(() =>
    window.__lc?.display?.sceneryInfo(),
  );
  expect(scenery?.reducedMotion).toBe(true);

  const canvas = page.getByTestId("aquarium-canvas");
  const overlays = await getUiOverlayBoxes(page);
  const shot1 = await canvas.screenshot();
  await page.waitForTimeout(1100);
  const shot2 = await canvas.screenshot();

  const analysis = await analyzeCanvasShots(page, shot1, shot2, overlays);
  expect(analysis.changedPixels).toBe(0);
});
