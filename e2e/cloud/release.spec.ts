import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { collectPageErrors, expect, test } from "../fixtures";
import { patient } from "../patience";

function makeValidPngBuffer(): Buffer {
  // Minimal valid 1x1 PNG (67 bytes).
  return Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
    "base64",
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

async function uploadToPretendServer(
  page: Page,
  sessionId: string,
  id: string,
): Promise<void> {
  const params = new URLSearchParams({
    s: sessionId,
    id,
    t: "fish-basic",
  });
  const res = await page.request.post(`/api/drawings?${params.toString()}`, {
    headers: { "Content-Type": "image/png" },
    data: makeValidPngBuffer(),
  });
  expect(res.status()).toBe(201);
}

async function waitForRegularPoll(
  page: Page,
  sessionId: string,
): Promise<{ drawings: Array<{ id: string }> }> {
  const response = await page.waitForResponse(
    (res) =>
      res.request().method() === "GET" &&
      res.url().includes("/api/drawings") &&
      res.url().includes(`s=${sessionId}`),
    { timeout: patient(15_000) },
  );
  expect(response.ok()).toBe(true);
  return (await response.json()) as { drawings: Array<{ id: string }> };
}

test(
  "AC4 (cloud): 5-minute release removes oldest one by one, newer stays, and regular polls + reload do not bring released ones back",
  { tag: "@show" },
  async ({ browser, baseURL }) => {
  test.setTimeout(patient(90_000));

  const displayContext = await browser.newContext({ baseURL });
  const displayPage = await displayContext.newPage();
  const displayErrors = collectPageErrors(displayPage);

  try {
    await displayPage.goto("/display/?test=1");
    await displayPage.waitForFunction(
      () => Boolean(window.__lc?.display),
      undefined,
      { timeout: patient(10_000) },
    );

    const sessionId = await getSessionId(displayPage);

    // Select 5 minutes in the settings menu.
    await displayPage.keyboard.press("s");
    await displayPage.getByTestId("animals-stay-5").click();
    await expect(displayPage.getByTestId("animals-stay-5")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await displayPage.keyboard.press("Escape");

    const id1 = randomUUID();
    const id2 = randomUUID();
    const id3 = randomUUID();

    // Send two drawings to the pretend server and wait for the display's regular poll.
    await uploadToPretendServer(displayPage, sessionId, id1);
    await uploadToPretendServer(displayPage, sessionId, id2);

    await expect
      .poll(
        () => displayPage.evaluate(() => window.__lc?.display?.ids() ?? []),
        { timeout: patient(15_000) },
      )
      .toEqual([id1, id2]);

    const afterFirstTwoMs = await displayPage.evaluate(() => Date.now());

    // Advance clock 3 minutes, then send a newer third drawing.
    await displayPage.evaluate((ms) => {
      window.__lc?.display?.setClock(ms);
    }, afterFirstTwoMs + 3 * 60_000);

    await uploadToPretendServer(displayPage, sessionId, id3);
    await expect
      .poll(
        () => displayPage.evaluate(() => window.__lc?.display?.ids() ?? []),
        { timeout: patient(15_000) },
      )
      .toEqual([id1, id2, id3]);

    // Move clock to 5 min 30 s after the first two (2 min 30 s after id3).
    const firstLeftAt = Date.now();
    await displayPage.evaluate((ms) => {
      window.__lc?.display?.setClock(ms);
    }, afterFirstTwoMs + 5 * 60_000 + 30_000);

    // Oldest leaves first; second waits ~2 s.
    await expect
      .poll(
        () => displayPage.evaluate(() => window.__lc?.display?.ids() ?? []),
        { timeout: patient(2_000), intervals: [50] },
      )
      .toEqual([id2, id3]);

    await expect
      .poll(
        () => displayPage.evaluate(() => window.__lc?.display?.ids() ?? []),
        { timeout: patient(6_000), intervals: [100] },
      )
      .toEqual([id3]);

    expect(Date.now() - firstLeftAt).toBeGreaterThanOrEqual(1_500);

    // Wait for a regular check from the pretend server: server still has all 3,
    // but the display must not bring id1 or id2 back.
    const pollPayload = await waitForRegularPoll(displayPage, sessionId);
    expect(pollPayload.drawings.map((d) => d.id)).toEqual([id1, id2, id3]);

    await displayPage.waitForTimeout(400);
    expect(
      await displayPage.evaluate(() => window.__lc?.display?.ids() ?? []),
    ).toEqual([id3]);

    // Reload display: only id3 appears, even after another regular check.
    await displayPage.reload();
    await displayPage.waitForFunction(
      () => Boolean(window.__lc?.display),
      undefined,
      { timeout: patient(10_000) },
    );
    await expect
      .poll(
        () => displayPage.evaluate(() => window.__lc?.display?.ids() ?? []),
        { timeout: patient(10_000) },
      )
      .toEqual([id3]);

    const afterReloadPoll = await waitForRegularPoll(displayPage, sessionId);
    expect(afterReloadPoll.drawings.map((d) => d.id)).toEqual([id1, id2, id3]);

    await displayPage.waitForTimeout(400);
    expect(
      await displayPage.evaluate(() => window.__lc?.display?.ids() ?? []),
    ).toEqual([id3]);
  } finally {
    await displayContext.close();
  }

  expect(displayErrors).toEqual([]);
});

test(
  "AC4 (cloud): clear all needs two presses, keeps QR, survives regular checks, shows a new drawing, and reload shows only that one",
  { tag: "@show" },
  async ({ browser, baseURL }) => {
  test.setTimeout(patient(90_000));

  const displayContext = await browser.newContext({ baseURL });
  const displayPage = await displayContext.newPage();
  const displayErrors = collectPageErrors(displayPage);

  try {
    await displayPage.goto("/display/?test=1");
    await displayPage.waitForFunction(
      () => Boolean(window.__lc?.display),
      undefined,
      { timeout: patient(10_000) },
    );

    const sessionId = await getSessionId(displayPage);
    const joinUrlEl = displayPage.getByTestId("join-url");
    const qrEl = displayPage.getByTestId("qr");
    await expect(qrEl).toHaveAttribute("src", /^data:image\/png;base64,/);

    const initialJoinUrl = (await joinUrlEl.textContent())?.trim() ?? "";
    const initialQrSrc = (await qrEl.getAttribute("src")) ?? "";

    const id1 = randomUUID();
    const id2 = randomUUID();
    const id3 = randomUUID();

    await uploadToPretendServer(displayPage, sessionId, id1);
    await uploadToPretendServer(displayPage, sessionId, id2);

    await expect
      .poll(
        () => displayPage.evaluate(() => window.__lc?.display?.ids() ?? []),
        { timeout: patient(15_000) },
      )
      .toEqual([id1, id2]);

    await displayPage.keyboard.press("s");
    const clearButton = displayPage.getByTestId("clear-all-animals");
    await expect(clearButton).toHaveText("Clear all animals");

    // One press and 5 seconds: nothing happens.
    await clearButton.click();
    await expect(clearButton).toHaveText("Tap again to clear");
    await displayPage.waitForTimeout(5_000);
    await expect(clearButton).toHaveText("Clear all animals");
    expect(
      await displayPage.evaluate(() => window.__lc?.display?.ids() ?? []),
    ).toEqual([id1, id2]);

    // Two presses clears all animals and keeps QR & tank unchanged.
    await clearButton.click();
    await expect(clearButton).toHaveText("Tap again to clear");
    await clearButton.click();

    expect(
      await displayPage.evaluate(() => window.__lc?.display?.count() ?? -1),
    ).toBe(0);
    await expect(displayPage.locator("#app")).toHaveAttribute(
      "data-session-id",
      sessionId,
    );
    await expect(joinUrlEl).toHaveText(initialJoinUrl);
    await expect(qrEl).toHaveAttribute("src", initialQrSrc);

    // A regular check for new drawings does not re-add the cleared animals.
    const pollAfterClear = await waitForRegularPoll(displayPage, sessionId);
    expect(pollAfterClear.drawings.map((d) => d.id)).toEqual([id1, id2]);
    await displayPage.waitForTimeout(400);
    expect(
      await displayPage.evaluate(() => window.__lc?.display?.count() ?? -1),
    ).toBe(0);

    // Sending a new drawing to the same tank makes it appear on the next regular check.
    await uploadToPretendServer(displayPage, sessionId, id3);
    await expect
      .poll(
        () => displayPage.evaluate(() => window.__lc?.display?.ids() ?? []),
        { timeout: patient(15_000) },
      )
      .toEqual([id3]);

    // Reloading shows only the new drawing, and a regular check keeps only that one.
    await displayPage.reload();
    await displayPage.waitForFunction(
      () => Boolean(window.__lc?.display),
      undefined,
      { timeout: patient(10_000) },
    );
    await expect
      .poll(
        () => displayPage.evaluate(() => window.__lc?.display?.ids() ?? []),
        { timeout: patient(10_000) },
      )
      .toEqual([id3]);

    const pollAfterReload = await waitForRegularPoll(displayPage, sessionId);
    expect(pollAfterReload.drawings.map((d) => d.id)).toEqual([id1, id2, id3]);
    await displayPage.waitForTimeout(400);
    expect(
      await displayPage.evaluate(() => window.__lc?.display?.ids() ?? []),
    ).toEqual([id3]);
  } finally {
    await displayContext.close();
  }

  expect(displayErrors).toEqual([]);
});
