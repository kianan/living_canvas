import type { Page } from "@playwright/test";
import type { RgbaPixel } from "../../src/color/canvas/ColoringCanvas";
import { collectPageErrors, expect, test } from "../fixtures";

interface CanvasPoint {
  readonly x: number;
  readonly y: number;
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

test("fish sent from one browser context appears on another context's display within 15 s", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(45_000);

  const displayContext = await browser.newContext({ baseURL });
  const colorContext = await browser.newContext({ baseURL });
  const displayPage = await displayContext.newPage();
  const colorPage = await colorContext.newPage();
  const displayErrors = collectPageErrors(displayPage);
  const colorErrors = collectPageErrors(colorPage);

  try {
    await displayPage.goto("/display/?test=1");
    await displayPage.waitForFunction(() => Boolean(window.__lc?.display));
    expect(await getDisplayCount(displayPage)).toBe(0);

    const joinUrl = await readJoinUrl(displayPage);
    expect(joinUrl).toContain("localhost:4274/color/?s=");

    await colorPage.goto(`${joinUrl}&test=1`);
    await expect(colorPage.getByTestId("canvas")).toBeVisible();
    await colorPage.waitForFunction(() => Boolean(window.__lc?.canvas));

    await paintInsideFish(colorPage);
    await colorPage.getByTestId("send").click();
    await expect(colorPage.getByTestId("sent")).toBeVisible();

    await expect
      .poll(() => getDisplayCount(displayPage), { timeout: 15_000 })
      .toBe(1);
  } finally {
    await displayContext.close();
    await colorContext.close();
  }

  expect(displayErrors).toEqual([]);
  expect(colorErrors).toEqual([]);
});

test("reloading display keeps the fish and pressing N empties it", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(45_000);

  const displayContext = await browser.newContext({ baseURL });
  const colorContext = await browser.newContext({ baseURL });
  const displayPage = await displayContext.newPage();
  const colorPage = await colorContext.newPage();
  const displayErrors = collectPageErrors(displayPage);
  const colorErrors = collectPageErrors(colorPage);

  try {
    await displayPage.goto("/display/?test=1");
    await displayPage.waitForFunction(() => Boolean(window.__lc?.display));

    const oldJoinUrl = await readJoinUrl(displayPage);
    await colorPage.goto(`${oldJoinUrl}&test=1`);
    await expect(colorPage.getByTestId("canvas")).toBeVisible();
    await paintInsideFish(colorPage);
    await colorPage.getByTestId("send").click();
    await expect(colorPage.getByTestId("sent")).toBeVisible();

    await expect
      .poll(() => getDisplayCount(displayPage), { timeout: 15_000 })
      .toBe(1);

    // Reloading the display restores the fish from the server.
    await displayPage.reload();
    await displayPage.waitForFunction(() => Boolean(window.__lc?.display));
    await expect
      .poll(() => getDisplayCount(displayPage), { timeout: 10_000 })
      .toBe(1);

    // Press N on display -> empties tank and rotates join URL.
    await displayPage.keyboard.press("n");
    const joinUrlEl = displayPage.getByTestId("join-url");
    await expect(joinUrlEl).not.toHaveText(oldJoinUrl);
    const newJoinUrl = await readJoinUrl(displayPage);
    const newSessionId = new URL(newJoinUrl).searchParams.get("s");
    expect(newSessionId).toBeTruthy();

    await expect
      .poll(() => getDisplayCount(displayPage), { timeout: 5_000 })
      .toBe(0);
  } finally {
    await displayContext.close();
    await colorContext.close();
  }

  expect(displayErrors).toEqual([]);
  expect(colorErrors).toEqual([]);
});

test(
  "after pressing N, a fish sent to the old tank does not appear",
  { tag: "@show" },
  async ({ browser, baseURL }) => {
    test.setTimeout(45_000);

    const displayContext = await browser.newContext({ baseURL });
    const colorContext = await browser.newContext({ baseURL });
    const displayPage = await displayContext.newPage();
    const colorPage = await colorContext.newPage();
    const displayErrors = collectPageErrors(displayPage);
    const colorErrors = collectPageErrors(colorPage);

    try {
      await displayPage.goto("/display/?test=1");
      await displayPage.waitForFunction(() => Boolean(window.__lc?.display));

      const oldJoinUrl = await readJoinUrl(displayPage);
      await colorPage.goto(`${oldJoinUrl}&test=1`);
      await expect(colorPage.getByTestId("canvas")).toBeVisible();
      await paintInsideFish(colorPage);
      await colorPage.getByTestId("send").click();
      await expect(colorPage.getByTestId("sent")).toBeVisible();

      await expect
        .poll(() => getDisplayCount(displayPage), { timeout: 15_000 })
        .toBe(1);

      // Prepare the old color page to send another fish to the old tank.
      await colorPage.getByRole("button", { name: "Color another" }).click();

      // Press N on display -> empties tank and rotates join URL.
      await displayPage.keyboard.press("n");
      const joinUrlEl = displayPage.getByTestId("join-url");
      await expect(joinUrlEl).not.toHaveText(oldJoinUrl);
      const newJoinUrl = await readJoinUrl(displayPage);
      const newSessionId = new URL(newJoinUrl).searchParams.get("s");
      expect(newSessionId).toBeTruthy();

      await expect
        .poll(() => getDisplayCount(displayPage), { timeout: 5_000 })
        .toBe(0);

      // Send a fish to the old tank: it must not appear on the display.
      await paintInsideFish(colorPage);
      await colorPage.getByTestId("send").click();
      await expect(colorPage.getByTestId("sent")).toBeVisible();

      // Trigger an immediate cloud poll on the display and wait for its API response.
      const pollResponsePromise = displayPage.waitForResponse(
        (res) =>
          res.request().method() === "GET" &&
          res.url().includes("/api/drawings") &&
          res.url().includes(`s=${newSessionId}`),
      );
      await displayPage.evaluate(() => {
        window.dispatchEvent(new Event("online"));
      });
      const pollResponse = await pollResponsePromise;
      expect(pollResponse.ok()).toBe(true);
      expect(await pollResponse.json()).toEqual({ drawings: [] });

      await displayPage.waitForTimeout(300);
      expect(await getDisplayCount(displayPage)).toBe(0);
    } finally {
      await displayContext.close();
      await colorContext.close();
    }

    expect(displayErrors).toEqual([]);
    expect(colorErrors).toEqual([]);
  },
);

test(
  "HTTP 500 from /api/drawings shows send-error, keeps paint, and retrying adds exactly one fish",
  { tag: "@show" },
  async ({ browser, baseURL }) => {
  test.setTimeout(45_000);

  const displayContext = await browser.newContext({ baseURL });
  const colorContext = await browser.newContext({ baseURL });
  const displayPage = await displayContext.newPage();
  const colorPage = await colorContext.newPage();
  const displayErrors = collectPageErrors(displayPage);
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

    const submittedIds: string[] = [];
    let shouldFail = true;

    await colorPage.route("**/api/drawings*", async (route) => {
      const request = route.request();
      if (request.method() === "POST") {
        const id = new URL(request.url()).searchParams.get("id");
        if (id) {
          submittedIds.push(id);
        }
        if (shouldFail) {
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ error: "server_error" }),
          });
          return;
        }
      }
      await route.continue();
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

    // Let /api/drawings succeed again and retry sending.
    shouldFail = false;
    await sendButton.click();

    await expect(sendError).toHaveCount(0);
    await expect(colorPage.getByTestId("sent")).toBeVisible();

    await expect
      .poll(() => getDisplayCount(displayPage), { timeout: 15_000 })
      .toBe(1);

    // Trigger another poll and verify count remains exactly 1.
    const nextPoll = displayPage.waitForResponse(
      (res) =>
        res.request().method() === "GET" &&
        res.url().includes("/api/drawings"),
    );
    await displayPage.evaluate(() => {
      window.dispatchEvent(new Event("online"));
    });
    await nextPoll;
    await displayPage.waitForTimeout(300);

    expect(await getDisplayCount(displayPage)).toBe(1);
    expect(submittedIds).toHaveLength(2);
    expect(submittedIds[0]).toBe(submittedIds[1]);
  } finally {
    await displayContext.close();
    await colorContext.close();
  }

  expect(displayErrors).toEqual([]);
  const unexpectedColorErrors = colorErrors.filter(
    (entry) => !/^console\.error: Failed to load resource:.*500/.test(entry),
  );
  expect(unexpectedColorErrors).toEqual([]);
});

test("a protected aquarium keeps the first drawing and displays drawing 101", async ({
  page,
  request,
}) => {
  const seed = await request.post("/__test/protected?count=100");
  const { sessionId, first } = await seed.json();
  await page.goto(`/color/?s=${sessionId}&test=1`);
  await expect(page.getByTestId("canvas")).toBeVisible();
  await paintInsideFish(page);
  const sent = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().includes("/api/drawings"),
  );
  await page.getByTestId("send").click();
  await expect(page.getByTestId("sent")).toBeVisible();
  const { id } = await (await sent).json();
  const stored = await request.get(`/__test/protected?s=${sessionId}`);
  const ids = await stored.json();
  expect(ids).toHaveLength(101);
  expect(ids[0]).toBe(first);
  expect(ids[100]).toBe(id);

  await page.goto(`/display/?s=${sessionId}&test=1`);
  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.ids()), {
      timeout: 15_000,
    })
    .toContain(id);
});

test("a full protected aquarium explains that the paint is still here", async ({
  context,
  request,
}) => {
  const seed = await request.post("/__test/protected?count=500");
  const { sessionId } = await seed.json();
  const color = await context.newPage();
  await color.goto(`/color/?s=${sessionId}&test=1`);
  await expect(color.getByTestId("canvas")).toBeVisible();
  await paintInsideFish(color);
  const before = await samplePaint(color, 520, 460);
  expect(before[3]).toBe(255);
  await color.getByTestId("send").click();
  const message = color.getByTestId("send-error");
  await expect(message).toBeVisible();
  await expect(message).toHaveText(
    "This aquarium is full. Your picture is still here.",
  );
  expect(await samplePaint(color, 520, 460)).toEqual(before);
  await expect(color.getByTestId("send")).toBeEnabled();
});
