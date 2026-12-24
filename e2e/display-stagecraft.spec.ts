import type { Page } from "@playwright/test";
import { crowdScale } from "../src/display/crowd";
import type { Drawing, ThemeManifest } from "../src/shared/types";
import { expect, test } from "./fixtures";
import { patient } from "./patience";

const VALID_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";

function makeDrawing(id: string, templateId = "fish-basic"): Drawing {
  return {
    id,
    sessionId: "550e8400-e29b-41d4-a716-446655440000",
    templateId,
    imageUrl: VALID_PNG_DATA_URL,
    createdAt: "2026-12-22T00:00:00.000Z",
  };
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

async function createSolidFishPngBase64(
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
    ctx.arc(32, 32, 24, 0, Math.PI * 2);
    ctx.fill();
    const dataUrl = canvas.toDataURL("image/png");
    return dataUrl.slice("data:image/png;base64,".length);
  }, color);
}

async function submitLiveDrawings(
  page: Page,
  sessionId: string,
  base64Png: string,
  items: ReadonlyArray<{ readonly id: string; readonly templateId?: string }>,
): Promise<void> {
  await page.evaluate(
    async ({ sid, b64, entries }) => {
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
      await Promise.all(
        entries.map((entry) =>
          transport.submit(sid, blob, {
            id: entry.id,
            templateId: entry.templateId ?? "fish-basic",
          }),
        ),
      );
    },
    { sid: sessionId, b64: base64Png, entries: items },
  );
}

test(
  "AC2: a live drawing grows to at least 1.5x its normal size within 3 s and returns to normal within 7 s",
  { tag: "@show" },
  async ({ page }) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const sessionId = await getSessionId(page);
  const pngBase64 = await createSolidFishPngBase64(page);

  const startedAt = Date.now();
  await submitLiveDrawings(page, sessionId, pngBase64, [
    { id: "live-hero-1", templateId: "fish-basic" },
  ]);

  // Wait until the drawing reaches its full show size (>= 1.75x normal width) within 3 s.
  let peakWidth = 0;
  let peakScreenWidth = 0;
  await expect
    .poll(
      async () => {
        const pos = await page.evaluate(() =>
          window.__lc?.display?.positions().find((p) => p.id === "live-hero-1"),
        );
        if (!pos) {
          return 0;
        }
        if (pos.width > peakWidth) {
          peakWidth = pos.width;
        }
        if (pos.screenWidth > peakScreenWidth) {
          peakScreenWidth = pos.screenWidth;
        }
        return peakWidth;
      },
      { timeout: patient(3_000), intervals: [50] },
    )
    .toBeGreaterThanOrEqual(3.2 * 1.75);

  expect(Date.now() - startedAt).toBeLessThanOrEqual(patient(3_000));

  // Wait until it settles back to normal swimming size (~3.2) within 7 s of arrival.
  let settledWidth = 0;
  let settledScreenWidth = 0;
  await expect
    .poll(
      async () => {
        const pos = await page.evaluate(() =>
          window.__lc?.display?.positions().find((p) => p.id === "live-hero-1"),
        );
        if (!pos) {
          return false;
        }
        settledWidth = pos.width;
        settledScreenWidth = pos.screenWidth;
        return pos.phase === "swimming" && Math.abs(pos.width - 3.2) < 0.08;
      },
      {
        timeout: Math.max(1_000, patient(7_000) - (Date.now() - startedAt)),
        intervals: [100],
      },
    )
    .toBe(true);

  expect(Date.now() - startedAt).toBeLessThanOrEqual(patient(7_000));
  expect(peakWidth).toBeGreaterThanOrEqual(settledWidth * 1.5);
  expect(peakScreenWidth).toBeGreaterThanOrEqual(settledScreenWidth * 1.5);
});

test(
  "AC3: after a refresh with 5 drawings, none gets the big entrance",
  { tag: "@show" },
  async ({ page }) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const sessionId = await getSessionId(page);
  const pngBase64 = await createSolidFishPngBase64(page, "#38bdf8");

  const fiveItems = Array.from({ length: 5 }, (_, i) => ({
    id: `stored-${i + 1}`,
    templateId: "fish-basic",
  }));
  await submitLiveDrawings(page, sessionId, pngBase64, fiveItems);

  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.count() ?? -1), {
      timeout: patient(5_000),
    })
    .toBe(5);

  await page.reload();
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.count() ?? -1), {
      timeout: patient(5_000),
    })
    .toBe(5);

  // Sample across 2.4 s after reload: none should enter arriving/showing or enlarge.
  let maxObservedWidth = 0;
  const nonSwimmingPhases: string[] = [];

  for (let i = 0; i < 16; i += 1) {
    const positions = await page.evaluate(
      () => window.__lc?.display?.positions() ?? [],
    );
    for (const pos of positions) {
      if (pos.width > maxObservedWidth) {
        maxObservedWidth = pos.width;
      }
      if (pos.phase && pos.phase !== "swimming") {
        nonSwimmingPhases.push(`${pos.id}:${pos.phase}`);
      }
    }
    await page.waitForTimeout(150);
  }

  expect(nonSwimmingPhases).toEqual([]);
  expect(maxObservedWidth).toBeLessThan(3.2 * 1.2);
});

test(
  "AC4: maxOnScreen + 1, clear(), and N give the expected count() and ids()",
  { tag: "@show" },
  async ({ page }) => {
  const themeRes = await page.request.get("/themes/aquarium/theme.json");
  expect(themeRes.ok()).toBe(true);
  const theme = (await themeRes.json()) as ThemeManifest;
  const maxOnScreen = theme.maxOnScreen;

  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const baseline = await page.evaluate(() =>
    window.__lc?.display?.rendererInfo(),
  );

  // maxOnScreen + 1 evicts fish-0 immediately from count() and ids().
  const drawings = Array.from({ length: maxOnScreen + 1 }, (_, i) =>
    makeDrawing(`cap-fish-${i}`),
  );
  const capResult = await page.evaluate(async (items) => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("window.__lc.display is not registered");
    }
    for (const item of items) {
      await display.addDrawing(item);
    }
    return {
      count: display.count(),
      ids: display.ids(),
    };
  }, drawings);

  expect(capResult.count).toBe(maxOnScreen);
  expect(capResult.ids).not.toContain("cap-fish-0");
  expect(capResult.ids).toContain("cap-fish-1");
  expect(capResult.ids).toContain(`cap-fish-${maxOnScreen}`);

  // clear() empties immediately.
  const clearResult = await page.evaluate(() => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("window.__lc.display is not registered");
    }
    display.clear();
    return {
      count: display.count(),
      ids: display.ids(),
      info: display.rendererInfo(),
    };
  });

  expect(clearResult.count).toBe(0);
  expect(clearResult.ids).toEqual([]);
  expect(clearResult.info).toEqual(baseline);

  // N empties count() and ids() at once, starts a new tank immediately, and frees old fish after swim-off.
  const firstSession = await getSessionId(page);
  const pngBase64 = await createSolidFishPngBase64(page, "#a855f7");
  await submitLiveDrawings(page, firstSession, pngBase64, [
    { id: "tank1-a" },
    { id: "tank1-b" },
  ]);

  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.count() ?? -1), {
      timeout: patient(5_000),
    })
    .toBe(2);

  await page.keyboard.press("n");

  const afterNewTank = await page.evaluate(() => ({
    count: window.__lc?.display?.count(),
    ids: window.__lc?.display?.ids(),
  }));
  expect(afterNewTank.count).toBe(0);
  expect(afterNewTank.ids).toEqual([]);

  await expect(page.locator("#app")).not.toHaveAttribute(
    "data-session-id",
    firstSession,
  );
  const secondSession = await getSessionId(page);

  await submitLiveDrawings(page, secondSession, pngBase64, [
    { id: "tank2-a" },
  ]);

  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.ids() ?? []), {
      timeout: patient(5_000),
    })
    .toEqual(["tank2-a"]);

  // Once old fish finish swimming off (~1.5 s) and new splash finishes (~1.4 s),
  // GPU resources return to baseline + 1 active fish.
  await expect
    .poll(
      () => page.evaluate(() => window.__lc?.display?.rendererInfo()),
      { timeout: patient(6_000) },
    )
    .toEqual({
      geometries: (baseline?.geometries ?? 0) + 1,
      textures: (baseline?.textures ?? 0) + 1,
    });
});

test(
  "AC5: 12 drawings within one second all arrive and the scene is calm again within 15 s",
  { tag: "@show" },
  async ({ page }) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const baseline = await page.evaluate(() =>
    window.__lc?.display?.rendererInfo(),
  );
  if (!baseline) {
    throw new Error("Expected rendererInfo baseline");
  }

  const sessionId = await getSessionId(page);
  const pngBase64 = await createSolidFishPngBase64(page, "#10b981");

  const items = Array.from({ length: 12 }, (_, i) => ({
    id: `burst-${i + 1}`,
    templateId: "fish-basic",
  }));

  const startMs = Date.now();
  await submitLiveDrawings(page, sessionId, pngBase64, items);
  // Still a burst: arrivals are shown 1.2 s apart, so most have to wait in line.
  // (Machines without a graphics card need more than a second just to send 12.)
  expect(Date.now() - startMs).toBeLessThan(patient(4_000));

  // All 12 drawings arrive.
  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.count() ?? -1), {
      timeout: patient(5_000),
    })
    .toBe(12);

  // Scene is calm again within 15 s: all 12 swimming at normal crowd-scaled size, no splashes left.
  const expectedWidth = 3.2 * crowdScale(12);

  await expect
    .poll(
      async () => {
        return page.evaluate(
          ({ expectedW, baseGeo, baseTex }) => {
            const display = window.__lc?.display;
            if (!display) {
              return false;
            }
            const positions = display.positions();
            if (positions.length !== 12) {
              return false;
            }
            const allCalmSwimming = positions.every(
              (pos) =>
                pos.phase === "swimming" &&
                Math.abs(pos.width - expectedW) < 0.08,
            );
            const info = display.rendererInfo();
            const resourcesCalm =
              info.geometries === baseGeo + 12 &&
              info.textures === baseTex + 12;
            return allCalmSwimming && resourcesCalm;
          },
          {
            expectedW: expectedWidth,
            baseGeo: baseline.geometries,
            baseTex: baseline.textures,
          },
        );
      },
      {
        timeout: Math.max(1_000, patient(15_000) - (Date.now() - startMs)),
        intervals: [150],
      },
    )
    .toBe(true);

  expect(Date.now() - startMs).toBeLessThanOrEqual(patient(15_000));
});

test(
  "AC6: nothing overlaps the QR card during the show",
  { tag: "@show" },
  async ({ page }) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const sessionId = await getSessionId(page);
  const pngBase64 = await createSolidFishPngBase64(page, "#f43f5e");

  const qrInfo = await page.evaluate(() => {
    const qrCard = document.querySelector<HTMLElement>(".qr-card");
    const canvas = document.querySelector<HTMLElement>(
      '[data-testid="aquarium-canvas"]',
    );
    if (!qrCard || !canvas) {
      throw new Error("Expected .qr-card and canvas");
    }
    const rect = qrCard.getBoundingClientRect();
    return {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      qrZIndex: Number(getComputedStyle(qrCard).zIndex) || 0,
      canvasZIndex: Number(getComputedStyle(canvas).zIndex) || 0,
    };
  });

  expect(qrInfo.qrZIndex).toBeGreaterThan(qrInfo.canvasZIndex);

  await submitLiveDrawings(page, sessionId, pngBase64, [
    { id: "show-shark", templateId: "fish-shark" },
  ]);

  // Wait for the fish to enter the showing phase.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const pos = window.__lc?.display
            ?.positions()
            .find((p) => p.id === "show-shark");
          return pos?.phase ?? null;
        }),
      { timeout: patient(3_000), intervals: [50] },
    )
    .toBe("showing");

  // Sample across the show to verify zero overlap between fish bounds and QR card.
  let showingSamples = 0;
  for (let i = 0; i < 10; i += 1) {
    const sample = await page.evaluate(() => {
      const pos = window.__lc?.display
        ?.positions()
        .find((p) => p.id === "show-shark");
      const qrCard = document.querySelector<HTMLElement>(".qr-card");
      if (!pos || !qrCard) {
        return null;
      }
      const qr = qrCard.getBoundingClientRect();
      return {
        phase: pos.phase,
        fishLeft: pos.screenX - pos.screenWidth / 2,
        fishRight: pos.screenX + pos.screenWidth / 2,
        fishTop: pos.screenY - pos.screenHeight / 2,
        fishBottom: pos.screenY + pos.screenHeight / 2,
        qrLeft: qr.left,
        qrTop: qr.top,
        qrRight: qr.right,
        qrBottom: qr.bottom,
      };
    });

    if (sample && sample.phase === "showing") {
      showingSamples += 1;
      const overlaps =
        sample.fishLeft < sample.qrRight &&
        sample.fishRight > sample.qrLeft &&
        sample.fishTop < sample.qrBottom &&
        sample.fishBottom > sample.qrTop;
      expect(overlaps, "Showing fish must not overlap the QR card").toBe(false);
    }

    await page.waitForTimeout(120);
  }

  expect(showingSamples).toBeGreaterThanOrEqual(3);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByTestId("theme-title")).toBeVisible();
  await expect(page.getByTestId("qr")).toBeVisible();
});

test(
  "prefers-reduced-motion fades live arrivals in without splash or big show",
  { tag: "@show" },
  async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const baseline = await page.evaluate(() =>
    window.__lc?.display?.rendererInfo(),
  );
  if (!baseline) {
    throw new Error("Expected rendererInfo baseline");
  }

  const sessionId = await getSessionId(page);
  const pngBase64 = await createSolidFishPngBase64(page, "#eab308");

  await submitLiveDrawings(page, sessionId, pngBase64, [
    { id: "reduced-1", templateId: "fish-basic" },
  ]);

  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.count() ?? -1), {
      timeout: patient(5_000),
    })
    .toBe(1);

  for (let i = 0; i < 8; i += 1) {
    const check = await page.evaluate(() => {
      const display = window.__lc?.display;
      const pos = display?.positions().find((p) => p.id === "reduced-1");
      return {
        phase: pos?.phase,
        width: pos?.width ?? 0,
        info: display?.rendererInfo(),
      };
    });
    expect(check.phase).toBe("swimming");
    expect(check.width).toBeLessThan(3.2 * 1.1);
    expect(check.info?.geometries ?? 0).toBeLessThanOrEqual(
      baseline.geometries + 1,
    );
    expect(check.info?.textures ?? 0).toBeLessThanOrEqual(
      baseline.textures + 1,
    );
    await page.waitForTimeout(150);
  }

  const finalInfo = await page.evaluate(() =>
    window.__lc?.display?.rendererInfo(),
  );
  expect(finalInfo).toEqual({
    geometries: baseline.geometries + 1,
    textures: baseline.textures + 1,
  });
});
