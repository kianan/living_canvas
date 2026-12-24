import type { Page } from "@playwright/test";
import type { DisplayNameTagScreenRect } from "../src/shared/testHooks";
import type { Drawing } from "../src/shared/types";
import { expect, test } from "./fixtures";
import { patient } from "./patience";

function makeDrawing(
  id: string,
  imageUrl: string,
  options?: { readonly templateId?: string; readonly name?: string },
): Drawing {
  return {
    id,
    sessionId: "550e8400-e29b-41d4-a716-446655440000",
    templateId: options?.templateId ?? "fish-basic",
    imageUrl,
    createdAt: "2026-12-23T00:00:00.000Z",
    ...(options?.name !== undefined ? { name: options.name } : {}),
  };
}

async function createSolidFishDataUrl(
  page: Page,
  color = "#f97316",
  size = 128,
): Promise<string> {
  return page.evaluate(
    ({ fill, dim }) => {
      const canvas = document.createElement("canvas");
      canvas.width = dim;
      canvas.height = dim;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("2D context unavailable");
      }
      ctx.clearRect(0, 0, dim, dim);
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.ellipse(
        dim * 0.5,
        dim * 0.5,
        dim * 0.4,
        dim * 0.28,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      return canvas.toDataURL("image/png");
    },
    { fill: color, dim: size },
  );
}

async function createAsymmetricFishDataUrl(page: Page): Promise<string> {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("2D context unavailable");
    }
    ctx.clearRect(0, 0, 128, 128);
    // Left half red, right half blue inside a centered horizontal band.
    ctx.fillStyle = "#ff0000";
    ctx.fillRect(16, 36, 48, 56);
    ctx.fillStyle = "#0000ff";
    ctx.fillRect(64, 36, 48, 56);
    return canvas.toDataURL("image/png");
  });
}

async function waitForFrames(page: Page, count = 3): Promise<void> {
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

async function getSessionId(page: Page): Promise<string> {
  const app = page.locator("#app");
  await expect(app).toHaveAttribute("data-session-id", /.+/);
  const sessionId = await app.getAttribute("data-session-id");
  if (!sessionId) {
    throw new Error("Expected #app[data-session-id]");
  }
  return sessionId;
}

interface SampledTagPatch {
  readonly width: number;
  readonly height: number;
  readonly luma: readonly number[];
  readonly brightWhiteCount: number;
}

async function sampleTagPatch(
  page: Page,
  tag: Readonly<DisplayNameTagScreenRect>,
): Promise<SampledTagPatch> {
  const canvas = page.getByTestId("aquarium-canvas");
  const screenshot = await canvas.screenshot();
  const src = `data:image/png;base64,${screenshot.toString("base64")}`;

  return page.evaluate(
    async ({ dataUrl, rect }) => {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Failed to decode screenshot"));
        el.src = dataUrl;
      });

      const canvasEl = document.querySelector<HTMLCanvasElement>(
        '[data-testid="aquarium-canvas"]',
      );
      if (!canvasEl) {
        throw new Error("Missing aquarium canvas");
      }
      const bounds = canvasEl.getBoundingClientRect();
      const scaleX = img.naturalWidth / Math.max(1, bounds.width);
      const scaleY = img.naturalHeight / Math.max(1, bounds.height);

      const offscreen = document.createElement("canvas");
      offscreen.width = img.naturalWidth;
      offscreen.height = img.naturalHeight;
      const ctx = offscreen.getContext("2d", { willReadFrequently: true });
      if (!ctx) {
        throw new Error("2D context unavailable");
      }
      ctx.drawImage(img, 0, 0);

      const pad = 4;
      const x0 = Math.max(
        0,
        Math.floor((rect.x - rect.width / 2 - pad - bounds.left) * scaleX),
      );
      const y0 = Math.max(
        0,
        Math.floor((rect.y - rect.height / 2 - pad - bounds.top) * scaleY),
      );
      const w = Math.max(
        1,
        Math.min(
          img.naturalWidth - x0,
          Math.ceil((rect.width + pad * 2) * scaleX),
        ),
      );
      const h = Math.max(
        1,
        Math.min(
          img.naturalHeight - y0,
          Math.ceil((rect.height + pad * 2) * scaleY),
        ),
      );

      const data = ctx.getImageData(x0, y0, w, h).data;
      const luma: number[] = new Array<number>(w * h);
      let brightWhiteCount = 0;

      for (let i = 0; i < w * h; i += 1) {
        const r = data[i * 4];
        const g = data[i * 4 + 1];
        const b = data[i * 4 + 2];
        const y = 0.299 * r + 0.587 * g + 0.114 * b;
        luma[i] = y;
        if (r > 210 && g > 210 && b > 210) {
          brightWhiteCount += 1;
        }
      }

      return { width: w, height: h, luma, brightWhiteCount };
    },
    { dataUrl: src, rect: tag },
  );
}

async function sampleBodyLeftRightRedBlue(
  page: Page,
  drawingId: string,
): Promise<{
  readonly leftRedMinusBlue: number;
  readonly rightBlueMinusRed: number;
}> {
  const info = await page.evaluate((id) => {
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

  if (!info) {
    throw new Error(`Missing drawing "${drawingId}"`);
  }

  const canvas = page.getByTestId("aquarium-canvas");
  const screenshot = await canvas.screenshot();
  const src = `data:image/png;base64,${screenshot.toString("base64")}`;

  return page.evaluate(
    async ({ dataUrl, target }) => {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Failed to decode screenshot"));
        el.src = dataUrl;
      });
      const offscreen = document.createElement("canvas");
      offscreen.width = img.naturalWidth;
      offscreen.height = img.naturalHeight;
      const ctx = offscreen.getContext("2d", { willReadFrequently: true });
      if (!ctx) {
        throw new Error("2D context unavailable");
      }
      ctx.drawImage(img, 0, 0);

      const scaleX = img.naturalWidth / Math.max(1, target.rectWidth);
      const scaleY = img.naturalHeight / Math.max(1, target.rectHeight);

      const sampleAt = (
        cssX: number,
        cssY: number,
      ): { r: number; g: number; b: number } => {
        const px = Math.round((cssX - target.rectLeft) * scaleX);
        const py = Math.round((cssY - target.rectTop) * scaleY);
        const x0 = Math.max(0, Math.min(img.naturalWidth - 5, px - 2));
        const y0 = Math.max(0, Math.min(img.naturalHeight - 5, py - 2));
        const d = ctx.getImageData(x0, y0, 5, 5).data;
        let r = 0;
        let g = 0;
        let b = 0;
        for (let i = 0; i < d.length; i += 4) {
          r += d[i];
          g += d[i + 1];
          b += d[i + 2];
        }
        return { r: r / 25, g: g / 25, b: b / 25 };
      };

      const offset = target.screenWidth * 0.18;
      const left = sampleAt(target.screenX - offset, target.screenY);
      const right = sampleAt(target.screenX + offset, target.screenY);
      return {
        leftRedMinusBlue: left.r - left.b,
        rightBlueMinusRed: right.b - right.r,
      };
    },
    { dataUrl: src, target: info },
  );
}

test(
  "AC2: named animal tag stays below it while arriving, swimming, and turning; unnamed animal has none",
  { tag: "@show" },
  async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  const fishUrl = await createSolidFishDataUrl(page, "#f97316", 128);
  const sessionId = await getSessionId(page);

  // Unnamed animal has no name and no nameTag.
  await page.evaluate(
    async (drawing) => {
      const display = window.__lc?.display;
      if (!display) {
        throw new Error("window.__lc.display is not registered");
      }
      await display.addDrawing(drawing, {
        x: -3,
        y: 1.0,
        z: -1,
        arrival: "instant",
      });
    },
    makeDrawing("unnamed-1", fishUrl),
  );

  const unnamedPos = await page.evaluate(() =>
    window.__lc?.display?.positions().find((p) => p.id === "unnamed-1"),
  );
  expect(unnamedPos).toBeDefined();
  expect(unnamedPos?.name).toBeUndefined();
  expect(unnamedPos?.nameTag).toBeUndefined();

  // Submit a live named animal through transport so it goes through arriving -> showing -> swimming.
  const pngBase64 = fishUrl.slice("data:image/png;base64,".length);
  await page.evaluate(
    async ({ sid, b64 }) => {
      const transport = window.__lc?.transport;
      if (!transport) {
        throw new Error("window.__lc.transport is not registered");
      }
      const binary = atob(b64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: "image/png" });
      await transport.submit(sid, blob, {
        id: "live-named-1",
        templateId: "fish-basic",
        name: "Nemo",
      });
    },
    { sid: sessionId, b64: pngBase64 },
  );

  // Track the named animal through arriving/showing.
  let sawArrivalOrShow = false;
  await expect
    .poll(
      async () => {
        const pos = await page.evaluate(() =>
          window.__lc?.display
            ?.positions()
            .find((p) => p.id === "live-named-1"),
        );
        if (!pos || !pos.nameTag) {
          return false;
        }
        if (pos.phase === "arriving" || pos.phase === "showing") {
          sawArrivalOrShow = true;
          expect(pos.name).toBe("Nemo");
          expect(pos.nameTag.visible).toBe(true);
          expect(pos.nameTag.side).toBe("below");
          expect(pos.nameTag.y).toBeGreaterThan(pos.screenY);
          expect(pos.nameTag.letterHeight).toBeLessThanOrEqual(720 * 0.07 + 1);
          const shapeBottom = pos.screenY + 0.28 * pos.screenHeight;
          const gap = pos.nameTag.y - pos.nameTag.height / 2 - shapeBottom;
          expect(gap).toBeGreaterThan(-6);
          expect(gap).toBeLessThan(pos.nameTag.letterHeight * 2.5);
        }
        return pos.phase === "showing";
      },
      { timeout: patient(5_000), intervals: [50] },
    )
    .toBe(true);

  expect(sawArrivalOrShow).toBe(true);

  // Now verify swimming & turning with a named fish placed near the right boundary heading right.
  const startHeading = await page.evaluate(
    async ({ turningFish, cjkFish }) => {
      const display = window.__lc?.display;
      if (!display) {
        throw new Error("window.__lc.display is not registered");
      }
      display.clear();
      await display.addDrawing(turningFish, {
        x: 5.2,
        y: 0.6,
        z: 0,
        heading: 1,
        speed: 2.2,
        bobAmplitude: 0.15,
        arrival: "instant",
      });
      // Read at once: on a busy computer the fish may have turned before the first poll.
      const heading = display
        .positions()
        .find((p) => p.id === "turner-1")?.heading;
      await display.addDrawing(cjkFish, {
        x: -2.2,
        y: 0.6,
        z: 1.2,
        heading: 1,
        speed: 0,
        bobAmplitude: 0,
        arrival: "instant",
      });
      return heading;
    },
    {
      turningFish: makeDrawing("turner-1", fishUrl, { name: "Sunny" }),
      cjkFish: makeDrawing("cjk-1", fishUrl, { name: "小鱼🐠" }),
    },
  );

  // Confirm Chinese + emoji name renders crisp white pixels on canvas.
  await waitForFrames(page, 3);
  const cjkPos = await page.evaluate(() =>
    window.__lc?.display?.positions().find((p) => p.id === "cjk-1"),
  );
  expect(cjkPos?.name).toBe("小鱼🐠");
  expect(cjkPos?.nameTag?.visible).toBe(true);
  if (cjkPos?.nameTag) {
    const patch = await sampleTagPatch(page, cjkPos.nameTag);
    expect(patch.brightWhiteCount).toBeGreaterThan(10);
  }

  // Poll until the right-swimming fish hits the right edge and turns to swim left.
  let sawRight = startHeading === 1;
  let sawLeft = false;
  await expect
    .poll(
      async () => {
        const pos = await page.evaluate(() =>
          window.__lc?.display?.positions().find((p) => p.id === "turner-1"),
        );
        if (!pos || !pos.nameTag) {
          return false;
        }
        if (pos.heading === 1) {
          sawRight = true;
        }
        if (pos.heading === -1) {
          sawLeft = true;
        }
        expect(pos.name).toBe("Sunny");
        expect(pos.nameTag.visible).toBe(true);
        expect(pos.nameTag.side).toBe("below");
        expect(Math.abs(pos.nameTag.x - pos.screenX)).toBeLessThan(
          pos.nameTag.width * 0.6 + 24,
        );
        const shapeBottom = pos.screenY + 0.28 * pos.screenHeight;
        const gap = pos.nameTag.y - pos.nameTag.height / 2 - shapeBottom;
        expect(gap).toBeGreaterThan(-6);
        expect(gap).toBeLessThan(pos.nameTag.letterHeight * 2.5);
        expect(pos.nameTag.letterHeight).toBeGreaterThanOrEqual(
          720 * 0.016 - 1,
        );
        expect(pos.nameTag.letterHeight).toBeLessThanOrEqual(720 * 0.04 + 1);
        return sawRight && sawLeft;
      },
      { timeout: patient(6_000), intervals: [60] },
    )
    .toBe(true);
});

test(
  "AC3: swimming left does not mirror the name tag pixels (flat and puffy)",
  { tag: "@show" },
  async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/display/?test=1&look=flat");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  const asymmetricUrl = await createAsymmetricFishDataUrl(page);
  const asymmetricName = "L...";

  // 1. Right-swimming animal (heading: 1, facing: "right") -> body unmirrored (red left, blue right).
  await page.evaluate(
    async (drawing) => {
      const display = window.__lc?.display;
      if (!display) {
        throw new Error("window.__lc.display is not registered");
      }
      await display.addDrawing(drawing, {
        x: 0,
        y: 0.6,
        z: 1.5,
        heading: 1,
        speed: 0,
        bobAmplitude: 0,
        arrival: "instant",
      });
    },
    makeDrawing("dir-right", asymmetricUrl, {
      templateId: "fish-angel",
      name: asymmetricName,
    }),
  );

  await waitForFrames(page, 3);
  const rightBody = await sampleBodyLeftRightRedBlue(page, "dir-right");
  expect(rightBody.leftRedMinusBlue).toBeGreaterThan(100);
  expect(rightBody.rightBlueMinusRed).toBeGreaterThan(100);

  const rightPos = await page.evaluate(() =>
    window.__lc?.display?.positions().find((p) => p.id === "dir-right"),
  );
  expect(rightPos?.nameTag).toBeDefined();
  if (!rightPos?.nameTag) {
    throw new Error("Expected right-swimming tag rect");
  }
  const rightTagPatch = await sampleTagPatch(page, rightPos.nameTag);
  expect(rightTagPatch.brightWhiteCount).toBeGreaterThan(20);

  // 2. Left-swimming animal at the exact same spot -> body IS mirrored (blue left, red right), tag MUST NOT mirror!
  await page.evaluate(
    async (drawing) => {
      const display = window.__lc?.display;
      if (!display) {
        throw new Error("window.__lc.display is not registered");
      }
      display.clear();
      await display.addDrawing(drawing, {
        x: 0,
        y: 0.6,
        z: 1.5,
        heading: -1,
        speed: 0,
        bobAmplitude: 0,
        arrival: "instant",
      });
    },
    makeDrawing("dir-left", asymmetricUrl, {
      templateId: "fish-angel",
      name: asymmetricName,
    }),
  );

  await waitForFrames(page, 3);
  const leftBody = await sampleBodyLeftRightRedBlue(page, "dir-left");
  // Body is mirrored when swimming left: blue on left, red on right.
  expect(leftBody.leftRedMinusBlue).toBeLessThan(-100);
  expect(leftBody.rightBlueMinusRed).toBeLessThan(-100);

  const compareWithRight = (
    other: SampledTagPatch,
  ): { readonly directDiff: number; readonly flippedDiff: number } => {
    const w = Math.min(rightTagPatch.width, other.width);
    const h = Math.min(rightTagPatch.height, other.height);
    let directSum = 0;
    let flippedSum = 0;
    let count = 0;
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const refVal = rightTagPatch.luma[y * rightTagPatch.width + x];
        const directVal = other.luma[y * other.width + x];
        const flippedVal = other.luma[y * other.width + (w - 1 - x)];
        directSum += Math.abs(refVal - directVal);
        flippedSum += Math.abs(refVal - flippedVal);
        count += 1;
      }
    }
    return {
      directDiff: directSum / Math.max(1, count),
      flippedDiff: flippedSum / Math.max(1, count),
    };
  };

  const leftFlatPatch = await sampleTagPatch(page, rightPos.nameTag);
  expect(leftFlatPatch.brightWhiteCount).toBeGreaterThan(20);
  // A mirrored tag would match the flipped picture better. No fixed margin: fonts differ per machine.
  const flatComparison = compareWithRight(leftFlatPatch);
  expect(flatComparison.directDiff).toBeLessThan(15);
  expect(flatComparison.flippedDiff).toBeGreaterThan(
    flatComparison.directDiff * 2,
  );

  // 3. Switch to puffy with L and confirm the left-swimming tag is still unmirrored.
  await page.keyboard.press("l");
  expect(await page.evaluate(() => window.__lc?.display?.look())).toBe("puffy");
  await waitForFrames(page, 3);

  const leftPuffyPatch = await sampleTagPatch(page, rightPos.nameTag);
  expect(leftPuffyPatch.brightWhiteCount).toBeGreaterThan(20);
  const puffyComparison = compareWithRight(leftPuffyPatch);
  expect(puffyComparison.directDiff).toBeLessThan(15);
  expect(puffyComparison.flippedDiff).toBeGreaterThan(
    puffyComparison.directDiff * 2,
  );
});

test(
  "AC4: 40 named animals share textures/geometry and clearing all restores starting textures and geometries",
  { tag: "@show" },
  async ({ page }) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  const baseline = await page.evaluate(() =>
    window.__lc?.display?.rendererInfo(),
  );
  if (!baseline) {
    throw new Error("Expected rendererInfo baseline");
  }

  const fishUrl = await createSolidFishDataUrl(page, "#22c55e", 64);
  // 40 animals sharing 25 distinct names -> proves 1 shared geometry + 1 texture per unique name.
  const drawings = Array.from({ length: 40 }, (_, i) =>
    makeDrawing(`named-${i}`, fishUrl, { name: `Buddy ${i % 25}` }),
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

  const loaded = await page.evaluate(() => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("window.__lc.display is not registered");
    }
    const positions = display.positions();
    return {
      count: display.count(),
      namedCount: positions.filter((p) => Boolean(p.name && p.nameTag)).length,
      info: display.rendererInfo(),
    };
  });

  expect(loaded.count).toBe(40);
  expect(loaded.namedCount).toBe(40);
  expect(loaded.info.geometries).toBe(baseline.geometries + 40 + 1);
  expect(loaded.info.textures).toBeGreaterThan(baseline.textures + 40);
  expect(loaded.info.textures).toBeLessThanOrEqual(baseline.textures + 40 + 25);

  // Clear via test hook: resources immediately return to baseline.
  const afterHookClear = await page.evaluate(() => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("window.__lc.display is not registered");
    }
    display.clear();
    return {
      count: display.count(),
      info: display.rendererInfo(),
    };
  });
  expect(afterHookClear.count).toBe(0);
  expect(afterHookClear.info).toEqual(baseline);

  // Also verify clearing via the Settings menu ("Clear all animals") frees every tag texture & geometry.
  await page.evaluate(async (items) => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("window.__lc.display is not registered");
    }
    for (const item of items) {
      await display.addDrawing(item);
    }
  }, drawings.slice(0, 8));

  await page.keyboard.press("s");
  await expect(page.getByTestId("settings-menu")).toBeVisible();
  const clearBtn = page.getByTestId("clear-all-animals");
  await clearBtn.click();
  await clearBtn.click();

  await expect
    .poll(
      () =>
        page.evaluate(() => ({
          count: window.__lc?.display?.count() ?? -1,
          info: window.__lc?.display?.rendererInfo(),
        })),
      { timeout: patient(6_000), intervals: [100] },
    )
    .toEqual({
      count: 0,
      info: baseline,
    });
});

test(
  "AC5: L, viewport resize, and lost & restored WebGL context keep the names visible",
  { tag: "@show" },
  async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/display/?test=1&look=flat");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  const fishUrl = await createSolidFishDataUrl(page, "#38bdf8", 128);

  await page.evaluate(
    async ({ a, b, c }) => {
      const display = window.__lc?.display;
      if (!display) {
        throw new Error("window.__lc.display is not registered");
      }
      await display.addDrawing(a, {
        x: -2.0,
        y: 0.7,
        z: 1.2,
        heading: 1,
        speed: 0,
        bobAmplitude: 0,
        arrival: "instant",
      });
      await display.addDrawing(b, {
        x: 1.8,
        y: 0.7,
        z: 0.5,
        heading: -1,
        speed: 0,
        bobAmplitude: 0,
        arrival: "instant",
      });
      await display.addDrawing(c, {
        x: -0.2,
        y: -1.8,
        z: 0.2,
        heading: 1,
        speed: 0,
        bobAmplitude: 0,
        arrival: "instant",
      });
    },
    {
      a: makeDrawing("keep-1", fishUrl, { name: "Coral" }),
      b: makeDrawing("keep-2", fishUrl, { name: "小鱼🐠" }),
      c: makeDrawing("keep-3", fishUrl, {
        templateId: "crab",
        name: "Pinchy",
      }),
    },
  );

  const assertNamesPresentAndRendered = async (): Promise<void> => {
    await waitForFrames(page, 3);
    const positions = await page.evaluate(
      () => window.__lc?.display?.positions() ?? [],
    );
    expect(positions.map((p) => p.name)).toEqual(["Coral", "小鱼🐠", "Pinchy"]);
    for (const pos of positions) {
      expect(pos.nameTag).toBeDefined();
      expect(pos.nameTag?.visible).toBe(true);
      expect(Number.isFinite(pos.nameTag?.x ?? NaN)).toBe(true);
      expect(Number.isFinite(pos.nameTag?.y ?? NaN)).toBe(true);
    }
    const coralTag = positions[0]?.nameTag;
    expect(coralTag).toBeDefined();
    if (coralTag) {
      const patch = await sampleTagPatch(page, coralTag);
      expect(patch.brightWhiteCount).toBeGreaterThan(15);
    }
  };

  // Initial flat mode.
  await assertNamesPresentAndRendered();

  // 1. Toggle L -> puffy.
  await page.keyboard.press("l");
  expect(await page.evaluate(() => window.__lc?.display?.look())).toBe("puffy");
  await assertNamesPresentAndRendered();

  // 2. Resize viewport.
  await page.setViewportSize({ width: 900, height: 600 });
  await expect
    .poll(() => page.evaluate(() => window.innerWidth), {
      timeout: patient(3_000),
    })
    .toBe(900);
  await assertNamesPresentAndRendered();

  // 3. Lose and restore WebGL graphics context.
  const contextCycleSucceeded = await page.evaluate(async () => {
    const canvas = document.querySelector<HTMLCanvasElement>(
      '[data-testid="aquarium-canvas"]',
    );
    if (!canvas) {
      throw new Error("Missing aquarium canvas");
    }
    const gl = canvas.getContext("webgl2");
    if (!gl) {
      throw new Error("Missing WebGL2 context");
    }
    const ext = gl.getExtension("WEBGL_lose_context");
    if (!ext) {
      return false;
    }

    const lostPromise = new Promise<void>((resolve) => {
      canvas.addEventListener("webglcontextlost", () => resolve(), {
        once: true,
      });
    });
    const restoredPromise = new Promise<void>((resolve) => {
      canvas.addEventListener("webglcontextrestored", () => resolve(), {
        once: true,
      });
    });

    ext.loseContext();
    await lostPromise;
    // The browser only allows restoring after the "lost" event has been fully handled.
    await new Promise((resolve) => setTimeout(resolve, 50));
    ext.restoreContext();
    await restoredPromise;
    return !gl.isContextLost();
  });

  expect(contextCycleSucceeded).toBe(true);
  await assertNamesPresentAndRendered();
});

test(
  "named animals work cleanly with prefers-reduced-motion",
  { tag: "@show" },
  async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  const fishUrl = await createSolidFishDataUrl(page, "#a855f7", 128);
  await page.evaluate(
    async (drawing) => {
      const display = window.__lc?.display;
      if (!display) {
        throw new Error("window.__lc.display is not registered");
      }
      await display.addDrawing(drawing, {
        x: 0,
        y: 0.5,
        z: 1.0,
        speed: 0,
        bobAmplitude: 0,
        arrival: "instant",
      });
    },
    makeDrawing("reduced-named", fishUrl, { name: "Calm" }),
  );

  await waitForFrames(page, 3);
  const pos = await page.evaluate(() =>
    window.__lc?.display?.positions().find((p) => p.id === "reduced-named"),
  );
  expect(pos?.name).toBe("Calm");
  expect(pos?.nameTag?.visible).toBe(true);
  if (pos?.nameTag) {
    const patch = await sampleTagPatch(page, pos.nameTag);
    expect(patch.brightWhiteCount).toBeGreaterThan(15);
  }
});

test(
  "every kind of animal shows its name tag once it swims",
  { tag: "@show" },
  async ({ page }) => {
    test.setTimeout(patient(60_000));
    await page.goto("/display/?test=1");
    await page.waitForFunction(() => Boolean(window.__lc?.display));
    const templateIds = await page.evaluate(
      async () =>
        (
          (await (await fetch("/themes/aquarium/theme.json")).json()) as {
            templates: string[];
          }
        ).templates,
    );
    const imageUrl = await createSolidFishDataUrl(page, "#22c55e", 64);
    // One at a time: together, some tags are always behind the QR code or another animal.
    for (const templateId of templateIds) {
      await page.evaluate(async (drawing) => {
        window.__lc?.display?.clear();
        await window.__lc?.display?.addDrawing(drawing, { arrival: "instant" });
      }, { ...makeDrawing(`tag-${templateId}`, imageUrl, { name: "Nemo" }), templateId });
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const pos = window.__lc?.display?.positions()[0];
              return pos?.nameTag?.visible === true && pos.nameTag.opacity > 0.5;
            }),
          { message: templateId, timeout: patient(10_000) },
        )
        .toBe(true);
    }
  },
);
