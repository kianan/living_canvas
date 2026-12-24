import type { Page } from "@playwright/test";
import type { Drawing } from "../src/shared/types";
import { expect, test } from "./fixtures";
import { patient } from "./patience";

const AQUARIUM_TEMPLATES = [
  "fish-basic",
  "fish-puffer",
  "fish-angel",
  "fish-shark",
  "turtle",
  "jellyfish",
  "octopus",
  "seahorse",
  "crab",
] as const;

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

async function createColoredPngDataUrl(
  page: Page,
  color: string,
  width: number,
  height: number,
): Promise<string> {
  return page.evaluate(
    ({ fill, w, h }) => {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("2D canvas context unavailable");
      }
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.ellipse(w / 2, h / 2, w * 0.4, h * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();
      return canvas.toDataURL("image/png");
    },
    { fill: color, w: width, h: height },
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

test(
  "AC2: 40 animals with scenery work cleanly and count() is 40",
  { tag: "@show" },
  async ({ page }) => {
  test.setTimeout(patient(60_000));
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  const scenery = await page.evaluate(() =>
    window.__lc?.display?.sceneryInfo(),
  );
  expect(scenery?.active).toEqual(["rays", "floor", "seaweed", "bubbles"]);

  // Use an image larger than 512 px to exercise texture downscaling + mipmaps.
  const largePng = await createColoredPngDataUrl(page, "#f97316", 768, 512);
  const drawings = Array.from({ length: 40 }, (_, index) =>
    makeDrawing(
      `crowd-animal-${index}`,
      largePng,
      AQUARIUM_TEMPLATES[index % AQUARIUM_TEMPLATES.length],
    ),
  );

  const initial = await page.evaluate(async (items) => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("window.__lc.display is not registered");
    }
    await Promise.all(items.map((item) => display.addDrawing(item)));
    return {
      count: display.count(),
      idsLength: display.ids().length,
      positions: display.positions(),
    };
  }, drawings);

  expect(initial.count).toBe(40);
  expect(initial.idsLength).toBe(40);
  expect(initial.positions).toHaveLength(40);

  await waitForFrames(page, 3);

  // Confirm animals keep moving with all 40 active alongside scenery.
  const startCoords = initial.positions.map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`);
  await expect
    .poll(
      async () => {
        const current = await page.evaluate(
          () => window.__lc?.display?.positions() ?? [],
        );
        return current.some(
          (p, i) => `${p.x.toFixed(4)},${p.y.toFixed(4)}` !== startCoords[i],
        );
      },
      { timeout: patient(6_000) },
    )
    .toBe(true);

  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByTestId("theme-title")).toBeVisible();
  await expect(page.getByTestId("qr")).toBeVisible();
});

test(
  "AC3: adding and removing 200 drawings leaves geometries and textures at baseline",
  { tag: "@show" },
  async ({ page }) => {
  test.setTimeout(patient(90_000));
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });
  await waitForFrames(page, 2);

  const baseline = await page.evaluate(() =>
    window.__lc?.display?.rendererInfo(),
  );
  expect(baseline).toBeDefined();
  if (!baseline) {
    throw new Error("Expected rendererInfo baseline");
  }

  const smallPng = await createColoredPngDataUrl(page, "#38bdf8", 32, 32);

  // 4 batches x 50 drawings = 200 drawings total (exercising both eviction over 40 and clear()).
  for (let batch = 0; batch < 4; batch += 1) {
    const items = Array.from({ length: 50 }, (_, index) =>
      makeDrawing(`cycle-${batch}-${index}`, smallPng),
    );
    await page.evaluate(async (batchItems) => {
      const display = window.__lc?.display;
      if (!display) {
        throw new Error("window.__lc.display is not registered");
      }
      await Promise.all(batchItems.map((item) => display.addDrawing(item)));
    }, items);

    await waitForFrames(page, 2);

    if (batch === 0) {
      const during = await page.evaluate(() =>
        window.__lc?.display?.rendererInfo(),
      );
      expect(during?.geometries ?? 0).toBeGreaterThan(baseline.geometries);
      expect(during?.textures ?? 0).toBeGreaterThan(baseline.textures);
    }

    await page.evaluate(() => {
      window.__lc?.display?.clear();
    });
  }

  await waitForFrames(page, 2);

  const after = await page.evaluate(() => ({
    count: window.__lc?.display?.count(),
    info: window.__lc?.display?.rendererInfo(),
  }));

  expect(after.count).toBe(0);
  expect(after.info).toEqual(baseline);
});

test(
  "AC4: losing and restoring the WebGL context brings all animals back",
  { tag: "@show" },
  async ({ page }) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  const png = await createColoredPngDataUrl(page, "#22c55e", 128, 128);
  const drawings = [
    makeDrawing("recover-1", png, "fish-basic"),
    makeDrawing("recover-2", png, "turtle"),
    makeDrawing("recover-3", png, "jellyfish"),
    makeDrawing("recover-4", png, "octopus"),
    makeDrawing("recover-5", png, "seahorse"),
    makeDrawing("recover-6", png, "crab"),
  ];

  await page.evaluate(async (items) => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("window.__lc.display is not registered");
    }
    for (const item of items) {
      await display.addDrawing(item);
    }
  }, drawings);

  await waitForFrames(page, 3);

  const before = await page.evaluate(() => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("window.__lc.display is not registered");
    }
    return {
      count: display.count(),
      ids: display.ids(),
      info: display.rendererInfo(),
    };
  });
  expect(before.count).toBe(6);

  // Trigger WEBGL_lose_context and restore it.
  const contextEvents = await page.evaluate(
    () =>
      new Promise<{ lostFired: boolean; restoredFired: boolean }>(
        (resolve, reject) => {
          const canvas = document.querySelector<HTMLCanvasElement>(
            '[data-testid="aquarium-canvas"]',
          );
          if (!canvas) {
            reject(new Error("Aquarium canvas not found"));
            return;
          }
          const gl = canvas.getContext("webgl2");
          if (!gl) {
            reject(new Error("WebGL2 context not found"));
            return;
          }
          const ext = gl.getExtension("WEBGL_lose_context");
          if (!ext) {
            reject(new Error("WEBGL_lose_context extension unavailable"));
            return;
          }

          let lostFired = false;
          let restoredFired = false;

          const finish = (): void => {
            canvas.removeEventListener("webglcontextlost", onLost);
            canvas.removeEventListener("webglcontextrestored", onRestored);
            resolve({ lostFired, restoredFired });
          };

          const onLost = (): void => {
            lostFired = true;
            window.setTimeout(() => {
              ext.restoreContext();
            }, 150);
          };

          const onRestored = (): void => {
            restoredFired = true;
            finish();
          };

          canvas.addEventListener("webglcontextlost", onLost);
          canvas.addEventListener("webglcontextrestored", onRestored);

          ext.loseContext();
        },
      ),
  );

  expect(contextEvents).toEqual({ lostFired: true, restoredFired: true });

  await waitForFrames(page, 3);

  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const display = window.__lc?.display;
          if (!display) {
            return null;
          }
          return {
            count: display.count(),
            ids: display.ids(),
            info: display.rendererInfo(),
          };
        }),
      { timeout: patient(8_000) },
    )
    .toEqual(before);

  // Verify the animation loop restarted and animals keep moving after restore.
  const restoredCoords = await page.evaluate(() =>
    (window.__lc?.display?.positions() ?? []).map(
      (p) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`,
    ),
  );

  await expect
    .poll(
      async () => {
        const next = await page.evaluate(
          () => window.__lc?.display?.positions() ?? [],
        );
        return next.some(
          (p, i) => `${p.x.toFixed(4)},${p.y.toFixed(4)}` !== restoredCoords[i],
        );
      },
      { timeout: patient(6_000) },
    )
    .toBe(true);
});

test(
  "AC5: without navigator.wakeLock, nothing is logged as an error",
  { tag: "@show" },
  async ({ page }) => {
  await page.addInitScript(() => {
    try {
      Object.defineProperty(navigator, "wakeLock", {
        configurable: true,
        value: undefined,
      });
    } catch {
      Object.defineProperty(Navigator.prototype, "wakeLock", {
        configurable: true,
        get: () => undefined,
      });
    }
  });

  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });

  await waitForFrames(page, 2);
  expect(await page.evaluate(() => window.__lc?.display?.count())).toBe(0);
});

test(
  "AC5: with a wakeLock that refuses, nothing is logged as an error",
  { tag: "@show" },
  async ({ page }) => {
  await page.addInitScript(() => {
    const win = window as Window & { __wakeLockAttempts?: number };
    win.__wakeLockAttempts = 0;

    const refusingWakeLock = {
      request: () => {
        win.__wakeLockAttempts = (win.__wakeLockAttempts ?? 0) + 1;
        return Promise.reject(
          new DOMException("Wake lock refused", "NotAllowedError"),
        );
      },
    };

    try {
      Object.defineProperty(navigator, "wakeLock", {
        configurable: true,
        value: refusingWakeLock,
      });
    } catch {
      Object.defineProperty(Navigator.prototype, "wakeLock", {
        configurable: true,
        get: () => refusingWakeLock,
      });
    }
  });

  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (window as Window & { __wakeLockAttempts?: number })
              .__wakeLockAttempts ?? 0,
        ),
      { timeout: patient(5_000) },
    )
    .toBeGreaterThanOrEqual(1);

  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });

  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (window as Window & { __wakeLockAttempts?: number })
              .__wakeLockAttempts ?? 0,
        ),
      { timeout: patient(5_000) },
    )
    .toBeGreaterThanOrEqual(2);

  await waitForFrames(page, 2);
});

test(
  "AC6: pointer hides and comes back; ?stats=1 shows the panel, without it there is none",
  { tag: "@show" },
  async ({ page }) => {
  // Without ?stats=1, no stats panel is rendered.
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  await expect(page.getByTestId("stats-panel")).toHaveCount(0);

  // Move pointer so cursor starts visible.
  await page.mouse.move(100, 100);
  const cursorAfterMove = await page.evaluate(
    () => getComputedStyle(document.body).cursor,
  );
  expect(cursorAfterMove).not.toBe("none");

  // After 3 seconds without movement, cursor hides.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const canvas = document.querySelector<HTMLElement>(
            '[data-testid="aquarium-canvas"]',
          );
          return {
            bodyCursor: getComputedStyle(document.body).cursor,
            canvasCursor: canvas ? getComputedStyle(canvas).cursor : null,
          };
        }),
      { timeout: patient(7_000) },
    )
    .toEqual({ bodyCursor: "none", canvasCursor: "none" });

  // Moving the pointer brings the cursor back immediately.
  await page.mouse.move(220, 180);
  const cursorRestored = await page.evaluate(
    () => getComputedStyle(document.body).cursor,
  );
  expect(cursorRestored).not.toBe("none");

  // Pressing F toggles fullscreen without errors even if unsupported in headless mode.
  await page.keyboard.press("f");

  // With ?stats=1, the corner stats panel is shown with all required metrics.
  await page.goto("/display/?test=1&stats=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });
  await waitForFrames(page, 4);

  const panel = page.getByTestId("stats-panel");
  await expect(panel).toBeVisible();
  await expect(page.getByTestId("stats-fps")).toHaveText(/^\d+$/);
  await expect(page.getByTestId("stats-slowest")).toHaveText(/^\d+\.\d ms$/);
  await expect(page.getByTestId("stats-animals")).toHaveText("0");
  await expect(page.getByTestId("stats-geometries")).toHaveText(/^\d+$/);
  await expect(page.getByTestId("stats-textures")).toHaveText(/^\d+$/);

  const png = await createColoredPngDataUrl(page, "#a855f7", 64, 64);
  await page.evaluate(async (items) => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("window.__lc.display is not registered");
    }
    for (const item of items) {
      await display.addDrawing(item);
    }
  }, [makeDrawing("stats-a", png), makeDrawing("stats-b", png)]);

  await expect(page.getByTestId("stats-animals")).toHaveText("2");

  // QR card stays above the stats panel.
  const zOrder = await page.evaluate(() => {
    const qr = document.querySelector<HTMLElement>(".qr-card");
    const stats = document.querySelector<HTMLElement>(".stats-panel");
    return {
      qrZ: qr ? Number(getComputedStyle(qr).zIndex) || 0 : 0,
      statsZ: stats ? Number(getComputedStyle(stats).zIndex) || 0 : 0,
    };
  });
  expect(zOrder.qrZ).toBeGreaterThan(zOrder.statsZ);
});
