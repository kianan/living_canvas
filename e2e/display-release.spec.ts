import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { patient } from "./patience";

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
  color = "#38bdf8",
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

async function submitDrawings(
  page: Page,
  sessionId: string,
  base64Png: string,
  ids: readonly string[],
): Promise<void> {
  await page.evaluate(
    async ({ sid, b64, drawingIds }) => {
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
      for (const id of drawingIds) {
        await transport.submit(sid, blob, {
          id,
          templateId: "fish-basic",
        });
      }
    },
    { sid: sessionId, b64: base64Png, drawingIds: ids },
  );
}

test(
  "AC2: with 5 minutes and clock moved ahead, animals leave one by one, a newer one stays, and released ones stay away after reload",
  { tag: "@show" },
  async ({ page }) => {
  test.setTimeout(patient(45_000));
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  const sessionId = await getSessionId(page);
  const pngBase64 = await createSolidFishPngBase64(page, "#f97316");

  // Open settings, verify defaults & large controls, and select 5 minutes.
  await page.keyboard.press("s");
  await expect(page.getByTestId("settings-menu")).toBeVisible();

  const fullChoice = page.getByTestId("animals-stay-full");
  const fiveChoice = page.getByTestId("animals-stay-5");
  await expect(fullChoice).toHaveText("Until the tank is full");
  await expect(fullChoice).toHaveAttribute("aria-pressed", "true");
  await expect(fiveChoice).toHaveText("5 minutes");
  await expect(page.getByTestId("animals-stay-15")).toHaveText("15 minutes");
  await expect(page.getByTestId("animals-stay-30")).toHaveText("30 minutes");
  await expect(page.getByTestId("animals-stay-60")).toHaveText("1 hour");

  for (const testId of [
    "animals-stay-full",
    "animals-stay-5",
    "animals-stay-15",
    "animals-stay-30",
    "animals-stay-60",
    "clear-all-animals",
  ]) {
    const box = await page.getByTestId(testId).boundingBox();
    expect(box?.height ?? 0, `${testId} height >= 44px`).toBeGreaterThanOrEqual(
      44,
    );
  }

  await fiveChoice.click();
  await expect(fiveChoice).toHaveAttribute("aria-pressed", "true");
  await expect(fullChoice).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-menu")).toBeHidden();

  // Add two older animals and wait until both are in the tank.
  await submitDrawings(page, sessionId, pngBase64, ["rel-old-1", "rel-old-2"]);
  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.ids() ?? []), {
      timeout: patient(5_000),
    })
    .toEqual(["rel-old-1", "rel-old-2"]);

  const afterFirstTwoMs = await page.evaluate(() => Date.now());

  // Move the display clock ahead 3 minutes and add a newer animal.
  await page.evaluate((ms) => {
    window.__lc?.display?.setClock(ms);
  }, afterFirstTwoMs + 3 * 60_000);

  await submitDrawings(page, sessionId, pngBase64, ["rel-new-3"]);
  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.ids() ?? []), {
      timeout: patient(5_000),
    })
    .toEqual(["rel-old-1", "rel-old-2", "rel-new-3"]);

  // Move clock ahead to 5 min 30 s after the first two (2 min 30 s after the newer one).
  const firstLeftAt = Date.now();
  await page.evaluate((ms) => {
    window.__lc?.display?.setClock(ms);
  }, afterFirstTwoMs + 5 * 60_000 + 30_000);

  // Only the oldest animal leaves right away; the second waits ~2 s.
  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.ids() ?? []), {
      timeout: patient(2_000),
      intervals: [50],
    })
    .toEqual(["rel-old-2", "rel-new-3"]);

  // About 2 seconds later, the second older animal leaves while the newer one stays.
  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.ids() ?? []), {
      timeout: patient(6_000),
      intervals: [100],
    })
    .toEqual(["rel-new-3"]);

  expect(Date.now() - firstLeftAt).toBeGreaterThanOrEqual(1_500);

  // Wait longer than another spacing interval: the newer animal stays.
  await page.waitForTimeout(2_500);
  expect(
    await page.evaluate(() => window.__lc?.display?.ids() ?? []),
  ).toEqual(["rel-new-3"]);

  // Reloading keeps only the newer animal; released ones stay away.
  await page.reload();
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.ids() ?? []), {
      timeout: patient(5_000),
    })
    .toEqual(["rel-new-3"]);

  await page.waitForTimeout(500);
  expect(
    await page.evaluate(() => window.__lc?.display?.ids() ?? []),
  ).toEqual(["rel-new-3"]);

  // The chosen "5 minutes" setting persists across reload.
  await page.keyboard.press("s");
  await expect(page.getByTestId("animals-stay-5")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test(
  "AC3: clear all needs two presses, one press + 5 s does nothing, keeps QR, accepts new drawing, and reload shows only that one",
  { tag: "@show" },
  async ({ page }) => {
  test.setTimeout(patient(45_000));
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  const sessionId = await getSessionId(page);
  const pngBase64 = await createSolidFishPngBase64(page, "#10b981");

  const joinUrlEl = page.getByTestId("join-url");
  const qrEl = page.getByTestId("qr");
  await expect(qrEl).toHaveAttribute("src", /^data:image\/png;base64,/);

  const initialJoinUrl = (await joinUrlEl.textContent())?.trim() ?? "";
  const initialQrSrc = (await qrEl.getAttribute("src")) ?? "";

  await submitDrawings(page, sessionId, pngBase64, [
    "clear-old-1",
    "clear-old-2",
  ]);
  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.count() ?? -1), {
      timeout: patient(5_000),
    })
    .toBe(2);

  await page.keyboard.press("s");
  await expect(page.getByTestId("settings-menu")).toBeVisible();

  const clearButton = page.getByTestId("clear-all-animals");
  await expect(clearButton).toHaveText("Clear all animals");

  // One press arms confirmation; after 5 seconds without a second press, nothing happens.
  await clearButton.click();
  await expect(clearButton).toHaveText("Tap again to clear");
  expect(
    await page.evaluate(() => window.__lc?.display?.count() ?? -1),
  ).toBe(2);

  await page.waitForTimeout(5_000);
  await expect(clearButton).toHaveText("Clear all animals");
  expect(
    await page.evaluate(() => window.__lc?.display?.ids() ?? []),
  ).toEqual(["clear-old-1", "clear-old-2"]);

  // Two presses within 4 seconds clears all animals immediately and keeps the same tank & QR.
  await clearButton.click();
  await expect(clearButton).toHaveText("Tap again to clear");
  await clearButton.click();

  await expect(clearButton).toHaveText("Clear all animals");
  expect(
    await page.evaluate(() => window.__lc?.display?.count() ?? -1),
  ).toBe(0);
  expect(
    await page.evaluate(() => window.__lc?.display?.ids() ?? []),
  ).toEqual([]);

  await expect(page.locator("#app")).toHaveAttribute(
    "data-session-id",
    sessionId,
  );
  await expect(joinUrlEl).toHaveText(initialJoinUrl);
  await expect(qrEl).toHaveAttribute("src", initialQrSrc);

  // A drawing sent afterwards to the same tank appears.
  await submitDrawings(page, sessionId, pngBase64, ["clear-fresh-1"]);
  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.ids() ?? []), {
      timeout: patient(5_000),
    })
    .toEqual(["clear-fresh-1"]);

  // Reloading shows only the new drawing; cleared ones do not return.
  await page.reload();
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });
  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.ids() ?? []), {
      timeout: patient(5_000),
    })
    .toEqual(["clear-fresh-1"]);

  await page.waitForTimeout(500);
  expect(
    await page.evaluate(() => window.__lc?.display?.ids() ?? []),
  ).toEqual(["clear-fresh-1"]);
});

test(
  "clear all clears animals waiting in line too and they stay away after reload",
  { tag: "@show" },
  async ({ page }) => {
  test.setTimeout(patient(45_000));
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  const sessionId = await getSessionId(page);
  const pngBase64 = await createSolidFishPngBase64(page, "#a855f7");

  // Send 4 animals at once so 3 are waiting in the arrival line.
  await submitDrawings(page, sessionId, pngBase64, [
    "queued-1",
    "queued-2",
    "queued-3",
    "queued-4",
  ]);
  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.count() ?? -1), {
      timeout: patient(5_000),
    })
    .toBe(4);

  await page.keyboard.press("s");
  const clearButton = page.getByTestId("clear-all-animals");
  await clearButton.click();
  await clearButton.click();

  expect(
    await page.evaluate(() => window.__lc?.display?.count() ?? -1),
  ).toBe(0);

  // Wait past the arrival queue spacing: none of the queued animals appear.
  await page.waitForTimeout(2_000);
  expect(
    await page.evaluate(() => window.__lc?.display?.count() ?? -1),
  ).toBe(0);

  await page.reload();
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });
  await page.waitForTimeout(500);
  expect(
    await page.evaluate(() => window.__lc?.display?.count() ?? -1),
  ).toBe(0);
});
