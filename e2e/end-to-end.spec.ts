import type { Page } from "@playwright/test";
import type { RgbaPixel } from "../src/color/canvas/ColoringCanvas";
import type { DrawingMeta } from "../src/shared/transport";
import type { Drawing } from "../src/shared/types";
import { collectPageErrors, expect, test } from "./fixtures";

const VALID_SESSION_ID = "11111111-1111-4111-8111-111111111111";

interface CanvasPoint {
  readonly x: number;
  readonly y: number;
}

interface RetryTestWindow extends Window {
  __origSubmit?: (
    sessionId: string,
    png: Blob,
    meta: DrawingMeta,
  ) => Promise<Drawing>;
  __submittedIds?: string[];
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

async function paintInsideFish(page: Page): Promise<void> {
  await dispatchStroke(page, [
    { x: 420, y: 460 },
    { x: 520, y: 460 },
    { x: 620, y: 460 },
  ]);
}

async function getDisplayCount(displayPage: Page): Promise<number> {
  return displayPage.evaluate(() => window.__lc?.display?.count() ?? -1);
}

async function readJoinUrl(displayPage: Page): Promise<string> {
  const joinUrlEl = displayPage.getByTestId("join-url");
  await expect(joinUrlEl).toHaveText(/\/color\/\?s=/);
  const joinUrl = (await joinUrlEl.textContent())?.trim();
  if (!joinUrl) {
    throw new Error("Expected join URL text on display page");
  }
  return joinUrl;
}

async function samplePaint(
  page: Page,
  x: number,
  y: number,
): Promise<RgbaPixel> {
  return page.evaluate(
    ({ px, py }) => {
      const canvas = window.__lc?.canvas;
      if (!canvas) {
        throw new Error("window.__lc.canvas is not registered");
      }
      return canvas.samplePaint(px, py);
    },
    { px: x, py: y },
  );
}

test("color, send, display reload, and Color another full loop", async ({
  context,
  page: displayPage,
}) => {
  const colorPage = await context.newPage();
  const colorErrors = collectPageErrors(colorPage);

  try {
    await displayPage.goto("/display/?test=1");
    await displayPage.waitForFunction(() => Boolean(window.__lc?.display));
    expect(await getDisplayCount(displayPage)).toBe(0);

    const joinUrl = await readJoinUrl(displayPage);
    await colorPage.goto(`${joinUrl}&test=1`);
    await expect(colorPage.getByTestId("canvas")).toBeVisible();
    await colorPage.waitForFunction(() => Boolean(window.__lc?.canvas));

    await paintInsideFish(colorPage);
    const sendButton = colorPage.getByTestId("send");
    await expect(sendButton).toBeEnabled();
    await sendButton.click();

    const sentBanner = colorPage.getByTestId("sent");
    await expect(sentBanner).toBeVisible();
    await expect(sentBanner).toHaveText("Your fish is swimming! 🐟");

    await expect
      .poll(() => getDisplayCount(displayPage), { timeout: 5_000 })
      .toBe(1);

    // Both pages keep their headings and theme titles visible.
    await expect(displayPage.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(displayPage.getByTestId("theme-title")).toHaveText("Aquarium");
    await expect(colorPage.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(colorPage.getByTestId("theme-title")).toHaveText("Aquarium");

    // Canvas cannot be painted while the sent confirmation is showing.
    const beforeBlockedStroke = await samplePaint(colorPage, 500, 560);
    await dispatchStroke(colorPage, [
      { x: 460, y: 560 },
      { x: 540, y: 560 },
    ]);
    expect(await samplePaint(colorPage, 500, 560)).toEqual(beforeBlockedStroke);

    // AC 2: reload /display/ -> count is 1 again.
    await displayPage.reload();
    await displayPage.waitForFunction(() => Boolean(window.__lc?.display));
    await expect
      .poll(() => getDisplayCount(displayPage), { timeout: 5_000 })
      .toBe(1);

    // AC 3: "Color another", paint, send -> count 2.
    await colorPage.getByRole("button", { name: "Color another" }).click();
    await expect(sentBanner).toHaveCount(0);
    await expect(sendButton).toBeDisabled();

    await colorPage.getByRole("button", { name: "Blue", exact: true }).click();
    await paintInsideFish(colorPage);
    await expect(sendButton).toBeEnabled();
    await sendButton.click();

    await expect(sentBanner).toBeVisible();
    await expect
      .poll(() => getDisplayCount(displayPage), { timeout: 5_000 })
      .toBe(2);
  } finally {
    await colorPage.close();
  }

  expect(colorErrors).toEqual([]);
});

test("failed submit shows send-error, keeps paint, and retrying adds exactly one fish", async ({
  context,
  page: displayPage,
}) => {
  const colorPage = await context.newPage();
  const colorErrors = collectPageErrors(colorPage);

  try {
    await displayPage.goto("/display/?test=1");
    await displayPage.waitForFunction(() => Boolean(window.__lc?.display));
    expect(await getDisplayCount(displayPage)).toBe(0);

    const joinUrl = await readJoinUrl(displayPage);
    await colorPage.goto(`${joinUrl}&test=1`);
    await expect(colorPage.getByTestId("canvas")).toBeVisible();
    await colorPage.waitForFunction(() => Boolean(window.__lc?.canvas));

    await paintInsideFish(colorPage);
    const paintBeforeSend = await samplePaint(colorPage, 520, 460);
    expect(paintBeforeSend).toEqual([239, 68, 68, 255]);

    await colorPage.evaluate(() => {
      const transport = window.__lc?.transport;
      if (!transport) {
        throw new Error("window.__lc.transport is not registered");
      }
      const win = window as RetryTestWindow;
      win.__origSubmit = transport.submit.bind(transport);
      win.__submittedIds = [];
      transport.submit = (sessionId, png, meta) => {
        if (sessionId && png.size > 0 && meta.id) {
          win.__submittedIds?.push(meta.id);
        }
        return Promise.reject(new Error("Simulated submit failure"));
      };
    });

    const sendButton = colorPage.getByTestId("send");
    await sendButton.click();

    const sendError = colorPage.getByTestId("send-error");
    await expect(sendError).toBeVisible();
    await expect(sendError).toHaveText("Oops, try again");
    await expect(colorPage.getByTestId("sent")).toHaveCount(0);
    await expect(sendButton).toBeEnabled();
    expect(await samplePaint(colorPage, 520, 460)).toEqual(paintBeforeSend);
    expect(await getDisplayCount(displayPage)).toBe(0);

    // Restore original submit (tracking meta.id to confirm id reuse on retry).
    await colorPage.evaluate(() => {
      const transport = window.__lc?.transport;
      const win = window as RetryTestWindow;
      if (!transport || !win.__origSubmit) {
        throw new Error("Original submit was not saved");
      }
      const orig = win.__origSubmit;
      transport.submit = (sessionId, png, meta) => {
        if (meta.id) {
          win.__submittedIds?.push(meta.id);
        }
        return orig(sessionId, png, meta);
      };
    });

    await sendButton.click();

    await expect(sendError).toHaveCount(0);
    await expect(colorPage.getByTestId("sent")).toBeVisible();
    await expect
      .poll(() => getDisplayCount(displayPage), { timeout: 5_000 })
      .toBe(1);

    const submittedIds = await colorPage.evaluate(
      () => (window as RetryTestWindow).__submittedIds ?? [],
    );
    expect(submittedIds).toHaveLength(2);
    expect(submittedIds[0]).toBe(submittedIds[1]);
  } finally {
    await colorPage.close();
  }

  expect(colorErrors).toEqual([]);
});

test("send button is disabled before painting, after outside-only stroke, and after Clear", async ({
  page,
}) => {
  await page.goto(`/color/?s=${VALID_SESSION_ID}&test=1`);
  await expect(page.getByTestId("canvas")).toBeVisible();

  const sendButton = page.getByTestId("send");
  await expect(sendButton).toBeVisible();
  await expect(sendButton).toHaveText("Send to aquarium");
  await expect(sendButton).toBeDisabled();

  // Painting completely outside the silhouette leaves the fish unpainted.
  await dispatchStroke(page, [
    { x: 30, y: 30 },
    { x: 100, y: 60 },
  ]);
  await expect(sendButton).toBeDisabled();

  // Painting inside the fish enables the send button.
  await paintInsideFish(page);
  await expect(sendButton).toBeEnabled();

  // Clicking Clear disables the send button again.
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(sendButton).toBeDisabled();
});

test("pressing N clears display, rotates join URL, and accepts new tank", async ({
  context,
  page: displayPage,
}) => {
  const oldColorPage = await context.newPage();
  const newColorPage = await context.newPage();
  const oldErrors = collectPageErrors(oldColorPage);
  const newErrors = collectPageErrors(newColorPage);

  try {
    await displayPage.goto("/display/?test=1");
    await displayPage.waitForFunction(() => Boolean(window.__lc?.display));

    const oldJoinUrl = await readJoinUrl(displayPage);

    await oldColorPage.goto(`${oldJoinUrl}&test=1`);
    await expect(oldColorPage.getByTestId("canvas")).toBeVisible();
    await paintInsideFish(oldColorPage);
    await oldColorPage.getByTestId("send").click();
    await expect(oldColorPage.getByTestId("sent")).toBeVisible();

    await expect
      .poll(() => getDisplayCount(displayPage), { timeout: 5_000 })
      .toBe(1);

    // Press N on the display to start a new tank.
    await displayPage.keyboard.press("n");

    const joinUrlEl = displayPage.getByTestId("join-url");
    await expect(joinUrlEl).not.toHaveText(oldJoinUrl);
    const newJoinUrl = await readJoinUrl(displayPage);
    expect(newJoinUrl).not.toBe(oldJoinUrl);

    await expect
      .poll(() => getDisplayCount(displayPage), { timeout: 5_000 })
      .toBe(0);

    // Open the new join URL and send a fish: it must appear on the display.
    await newColorPage.goto(`${newJoinUrl}&test=1`);
    await expect(newColorPage.getByTestId("canvas")).toBeVisible();
    await paintInsideFish(newColorPage);
    await newColorPage.getByTestId("send").click();
    await expect(newColorPage.getByTestId("sent")).toBeVisible();

    await expect
      .poll(() => getDisplayCount(displayPage), { timeout: 5_000 })
      .toBe(1);
  } finally {
    await oldColorPage.close();
    await newColorPage.close();
  }

  expect(oldErrors).toEqual([]);
  expect(newErrors).toEqual([]);
});

test(
  "after pressing N, a fish sent to the old tank does not appear",
  { tag: "@show" },
  async ({ context, page: displayPage }) => {
    const oldColorPage = await context.newPage();
    const oldErrors = collectPageErrors(oldColorPage);

    try {
      await displayPage.goto("/display/?test=1");
      await displayPage.waitForFunction(() => Boolean(window.__lc?.display));

      const oldJoinUrl = await readJoinUrl(displayPage);

      await oldColorPage.goto(`${oldJoinUrl}&test=1`);
      await expect(oldColorPage.getByTestId("canvas")).toBeVisible();
      await paintInsideFish(oldColorPage);
      await oldColorPage.getByTestId("send").click();
      await expect(oldColorPage.getByTestId("sent")).toBeVisible();

      await expect
        .poll(() => getDisplayCount(displayPage), { timeout: 5_000 })
        .toBe(1);

      // Prepare the old color page to send another fish to the old tank.
      await oldColorPage.getByRole("button", { name: "Color another" }).click();

      // Press N on the display to start a new tank.
      await displayPage.keyboard.press("n");

      const joinUrlEl = displayPage.getByTestId("join-url");
      await expect(joinUrlEl).not.toHaveText(oldJoinUrl);

      await expect
        .poll(() => getDisplayCount(displayPage), { timeout: 5_000 })
        .toBe(0);

      // Send a fish to the old tank: it must not appear on the display.
      await paintInsideFish(oldColorPage);
      await oldColorPage.getByTestId("send").click();
      await expect(oldColorPage.getByTestId("sent")).toBeVisible();

      await displayPage.waitForTimeout(400);
      expect(await getDisplayCount(displayPage)).toBe(0);
    } finally {
      await oldColorPage.close();
    }

    expect(oldErrors).toEqual([]);
  },
);
