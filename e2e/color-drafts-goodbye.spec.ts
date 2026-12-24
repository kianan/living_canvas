import type { Page } from "@playwright/test";
import type { RgbaPixel } from "../src/color/canvas/ColoringCanvas";
import type { DrawingMeta } from "../src/shared/transport";
import type { Drawing } from "../src/shared/types";
import { collectPageErrors, expect, test } from "./fixtures";

const SESSION_AC2 = "71111111-1111-4111-8111-111111111111";
const SESSION_AC3 = "72222222-2222-4222-8222-222222222222";
const SESSION_AC4_A = "73333333-3333-4333-8333-333333333333";
const SESSION_AC4_B = "74444444-4444-4444-8444-444444444444";
const SESSION_AC6_A = "75555555-5555-4555-8555-555555555555";
const SESSION_AC6_B = "76666666-6666-4666-8666-666666666666";
const SESSION_AC6_C = "77777777-7777-4777-8777-777777777777";

interface CanvasPoint {
  readonly x: number;
  readonly y: number;
}

interface UrlTrackWindow extends Window {
  __createdUrls?: string[];
  __revokedUrls?: string[];
}

interface DelayedSubmitWindow extends Window {
  __delayedSubmittedIds?: string[];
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

async function samplePaperAlpha(
  page: Page,
  x: number,
  y: number,
): Promise<number> {
  return page.evaluate(
    ({ px, py }) => {
      const canvas = window.__lc?.canvas;
      const ctx = canvas?.paperCanvas.getContext("2d");
      if (!canvas || !ctx) {
        throw new Error("Canvas paper context unavailable");
      }
      return ctx.getImageData(px, py, 1, 1).data[3];
    },
    { px: x, py: y },
  );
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

async function hasSavedDraft(
  page: Page,
  sessionId: string,
  templateId: string,
): Promise<boolean> {
  return page.evaluate(
    ({ sid, tid }) =>
      new Promise<boolean>((resolve) => {
        const req = indexedDB.open("living-canvas-drafts");
        req.onerror = () => resolve(false);
        req.onblocked = () => resolve(false);
        req.onsuccess = () => {
          const db = req.result;
          if (
            !db.objectStoreNames.contains("drafts") ||
            !db.objectStoreNames.contains("tanks")
          ) {
            db.close();
            resolve(false);
            return;
          }
          let hasDraftBytes = false;
          let hasActiveTemplate = false;
          const tx = db.transaction(["drafts", "tanks"], "readonly");
          const draftReq = tx.objectStore("drafts").get(`${sid}:${tid}`);
          draftReq.onsuccess = () => {
            const row = draftReq.result as { png?: unknown } | undefined;
            hasDraftBytes =
              row?.png instanceof ArrayBuffer && row.png.byteLength > 0;
          };
          const tankReq = tx.objectStore("tanks").get(sid);
          tankReq.onsuccess = () => {
            const row = tankReq.result as { templateId?: unknown } | undefined;
            hasActiveTemplate = row?.templateId === tid;
          };
          tx.oncomplete = () => {
            db.close();
            resolve(hasDraftBytes && hasActiveTemplate);
          };
          tx.onerror = () => {
            db.close();
            resolve(false);
          };
          tx.onabort = () => {
            db.close();
            resolve(false);
          };
        };
      }),
    { sid: sessionId, tid: templateId },
  );
}

async function installObjectUrlSpy(page: Page): Promise<void> {
  await page.evaluate(() => {
    const win = window as UrlTrackWindow;
    win.__createdUrls = [];
    win.__revokedUrls = [];
    const origCreate = URL.createObjectURL.bind(URL);
    const origRevoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = ((
      ...args: Parameters<typeof URL.createObjectURL>
    ): string => {
      const url = origCreate(...args);
      win.__createdUrls?.push(url);
      return url;
    }) as typeof URL.createObjectURL;
    URL.revokeObjectURL = (url: string): void => {
      win.__revokedUrls?.push(url);
      origRevoke(url);
    };
  });
}

test("AC2: paint, wait, reload keeps sampled paint with Send enabled and Undo empty", async ({
  page,
}) => {
  await page.goto(`/color/?s=${SESSION_AC2}&test=1`);
  await expect(page.getByTestId("canvas")).toBeVisible();
  await page.waitForFunction(() => Boolean(window.__lc?.canvas));

  await page.getByRole("button", { name: "Blue" }).click();
  await page.getByRole("button", { name: "Large brush" }).click();
  await dispatchStroke(page, [
    { x: 420, y: 460 },
    { x: 520, y: 460 },
    { x: 620, y: 460 },
  ]);

  const paintedBefore = await samplePaint(page, 520, 460);
  expect(paintedBefore).toEqual([59, 130, 246, 255]);
  await expect(page.getByTestId("send")).toBeEnabled();
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeEnabled();

  // Wait for the 1s debounced save to finish persisting the draft to IndexedDB.
  await expect
    .poll(() => hasSavedDraft(page, SESSION_AC2, "fish-basic"), {
      timeout: 5_000,
    })
    .toBe(true);

  await page.reload();
  await expect(page.getByTestId("canvas")).toBeVisible();
  await page.waitForFunction(() => Boolean(window.__lc?.canvas));

  expect(await samplePaint(page, 520, 460)).toEqual(paintedBefore);
  expect(await samplePaint(page, 30, 30)).toEqual([0, 0, 0, 0]);
  await expect(page.getByTestId("send")).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Undo", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Put back", exact: true }),
  ).toBeDisabled();
  expect(await page.evaluate(() => window.__lc?.canvas?.canUndo())).toBe(false);
});

test("AC3: paint fish 2, reload reopens fish 2 with its paint", async ({
  page,
}) => {
  await page.goto(`/color/?s=${SESSION_AC3}&test=1`);
  await expect(page.getByTestId("canvas")).toBeVisible();
  await page.waitForFunction(() => Boolean(window.__lc?.canvas));

  // On fish-basic, (380, 320) is outside the silhouette; on fish-puffer it is inside.
  expect(await samplePaperAlpha(page, 380, 320)).toBe(0);

  const changeFishButton = page.getByRole("button", { name: "Change fish" });
  await expect(changeFishButton).toBeEnabled();
  await changeFishButton.click();
  await page.getByRole("button", { name: "Fish 2" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  expect(await samplePaperAlpha(page, 380, 320)).toBe(255);

  await page.getByRole("button", { name: "Green" }).click();
  await page.getByRole("button", { name: "Large brush" }).click();
  await dispatchStroke(page, [
    { x: 450, y: 480 },
    { x: 560, y: 480 },
    { x: 660, y: 480 },
  ]);

  const paintedBefore = await samplePaint(page, 560, 480);
  expect(paintedBefore).toEqual([34, 197, 94, 255]);

  await expect
    .poll(() => hasSavedDraft(page, SESSION_AC3, "fish-puffer"), {
      timeout: 5_000,
    })
    .toBe(true);

  await page.reload();
  await expect(page.getByTestId("canvas")).toBeVisible();
  await page.waitForFunction(() => Boolean(window.__lc?.canvas));

  // Fish 2 (fish-puffer) is open with its Green paint restored.
  expect(await samplePaperAlpha(page, 380, 320)).toBe(255);
  expect(await samplePaint(page, 560, 480)).toEqual(paintedBefore);
  await expect(page.getByTestId("send")).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Undo", exact: true }),
  ).toBeDisabled();

  await expect(changeFishButton).toBeEnabled();
  await changeFishButton.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Fish 2" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(dialog.getByRole("button", { name: "Fish 1" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

test("AC4: send then reload is empty, and another tank id starts empty", async ({
  page,
}) => {
  await page.goto(`/color/?s=${SESSION_AC4_A}&test=1`);
  await expect(page.getByTestId("canvas")).toBeVisible();
  await page.waitForFunction(() => Boolean(window.__lc?.canvas));

  await dispatchStroke(page, [
    { x: 420, y: 460 },
    { x: 520, y: 460 },
    { x: 620, y: 460 },
  ]);
  await expect
    .poll(() => hasSavedDraft(page, SESSION_AC4_A, "fish-basic"), {
      timeout: 5_000,
    })
    .toBe(true);

  await page.getByTestId("send").click();
  await expect(page.getByTestId("sent")).toBeVisible();

  await page.reload();
  await expect(page.getByTestId("canvas")).toBeVisible();
  await page.waitForFunction(() => Boolean(window.__lc?.canvas));

  expect(await page.evaluate(() => window.__lc?.canvas?.isEmpty())).toBe(true);
  expect(await samplePaint(page, 520, 460)).toEqual([0, 0, 0, 0]);
  await expect(page.getByTestId("send")).toBeDisabled();

  // Save a draft in tank A, then open tank B: tank B must start empty.
  await dispatchStroke(page, [
    { x: 420, y: 460 },
    { x: 520, y: 460 },
    { x: 620, y: 460 },
  ]);
  await expect
    .poll(() => hasSavedDraft(page, SESSION_AC4_A, "fish-basic"), {
      timeout: 5_000,
    })
    .toBe(true);

  await page.goto(`/color/?s=${SESSION_AC4_B}&test=1`);
  await expect(page.getByTestId("canvas")).toBeVisible();
  await page.waitForFunction(() => Boolean(window.__lc?.canvas));

  expect(await page.evaluate(() => window.__lc?.canvas?.isEmpty())).toBe(true);
  expect(await samplePaint(page, 520, 460)).toEqual([0, 0, 0, 0]);
  await expect(page.getByTestId("send")).toBeDisabled();
});

test(
  "AC5: send reaches display before reload drops the response, and sending again yields one fish total",
  { tag: "@show" },
  async ({ context, page: displayPage }) => {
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

    await dispatchStroke(colorPage, [
      { x: 420, y: 460 },
      { x: 520, y: 460 },
      { x: 620, y: 460 },
    ]);

    // Let submit deliver to the display right away, but delay the returned answer.
    await colorPage.evaluate(() => {
      const transport = window.__lc?.transport;
      if (!transport) {
        throw new Error("window.__lc.transport is not registered");
      }
      const win = window as DelayedSubmitWindow;
      win.__delayedSubmittedIds = [];
      const origSubmit = transport.submit.bind(transport);
      transport.submit = async (
        sessionId: string,
        png: Blob,
        meta: DrawingMeta,
      ): Promise<Drawing> => {
        if (meta.id) {
          win.__delayedSubmittedIds?.push(meta.id);
        }
        const delivered = await origSubmit(sessionId, png, meta);
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 10_000);
        });
        return delivered;
      };
    });

    await colorPage.getByTestId("send").click();

    // Wait until the display has received the fish while colorPage still waits for the answer.
    await expect
      .poll(() => getDisplayCount(displayPage), { timeout: 5_000 })
      .toBe(1);
    await expect(colorPage.getByTestId("sent")).toHaveCount(0);

    // Reload before the delayed answer resolves.
    await colorPage.reload();
    await expect(colorPage.getByTestId("canvas")).toBeVisible();
    await colorPage.waitForFunction(() => Boolean(window.__lc?.canvas));

    // Restored paint and Send button are ready; sending again reuses the drawing id.
    expect(await samplePaint(colorPage, 520, 460)).toEqual([239, 68, 68, 255]);
    const sendButton = colorPage.getByTestId("send");
    await expect(sendButton).toBeEnabled();
    await sendButton.click();

    await expect(colorPage.getByTestId("sent")).toBeVisible();
    await displayPage.waitForTimeout(500);
    expect(await getDisplayCount(displayPage)).toBe(1);

    const sessionId = new URL(joinUrl).searchParams.get("s");
    expect(sessionId).not.toBeNull();
    const storedCount = await colorPage.evaluate(async (sid) => {
      const transport = window.__lc?.transport;
      if (!transport || !sid) {
        throw new Error("Missing transport or session id");
      }
      const list = await transport.list(sid);
      return list.length;
    }, sessionId);
    expect(storedCount).toBe(1);
  } finally {
    await colorPage.close();
  }

  expect(colorErrors).toEqual([]);
});

test(
  "AC6: goodbye picture appears after sending, is gone after 4s, Color another works during it, and reduced motion does not move",
  { tag: "@show" },
  async ({ page }) => {
  // Part 1: goodbye appears after sending, animates, is gone within 4s, and revokes its Object URL.
  await page.goto(`/color/?s=${SESSION_AC6_A}&test=1`);
  await expect(page.getByTestId("canvas")).toBeVisible();
  await page.waitForFunction(() => Boolean(window.__lc?.canvas));
  await installObjectUrlSpy(page);

  await dispatchStroke(page, [
    { x: 420, y: 460 },
    { x: 520, y: 460 },
    { x: 620, y: 460 },
  ]);
  await page.getByTestId("send").click();

  const sentBanner = page.getByTestId("sent");
  const goodbyeStage = page.getByTestId("goodbye");
  const goodbyeFish = page.getByTestId("goodbye-fish");

  await expect(sentBanner).toBeVisible();
  await expect(goodbyeFish).toBeVisible();
  const goodbyeSrc = await goodbyeFish.getAttribute("src");
  expect(goodbyeSrc?.startsWith("blob:")).toBe(true);

  await expect(goodbyeStage).toHaveCount(0, { timeout: 4_000 });
  await expect(sentBanner).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Color another" }),
  ).toBeVisible();

  const revokedAfterFinish = await page.evaluate(
    () => (window as UrlTrackWindow).__revokedUrls ?? [],
  );
  expect(revokedAfterFinish).toContain(goodbyeSrc);

  // Part 2: "Color another" works during the goodbye animation and ends it immediately.
  await page.goto(`/color/?s=${SESSION_AC6_B}&test=1`);
  await expect(page.getByTestId("canvas")).toBeVisible();
  await page.waitForFunction(() => Boolean(window.__lc?.canvas));
  await installObjectUrlSpy(page);

  await dispatchStroke(page, [
    { x: 420, y: 460 },
    { x: 520, y: 460 },
    { x: 620, y: 460 },
  ]);
  await page.getByTestId("send").click();

  await expect(goodbyeFish).toBeVisible();
  const earlySrc = await goodbyeFish.getAttribute("src");
  await page.getByRole("button", { name: "Color another" }).click();

  await expect(goodbyeStage).toHaveCount(0);
  await expect(sentBanner).toHaveCount(0);
  await expect(page.getByTestId("fish-chooser")).toBeVisible();

  const revokedAfterEarlyEnd = await page.evaluate(
    () => (window as UrlTrackWindow).__revokedUrls ?? [],
  );
  expect(revokedAfterEarlyEnd).toContain(earlySrc);

  // Part 3: with prefers-reduced-motion: reduce, nothing moves and it is gone after 4s.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/color/?s=${SESSION_AC6_C}&test=1`);
  await expect(page.getByTestId("canvas")).toBeVisible();
  await page.waitForFunction(() => Boolean(window.__lc?.canvas));

  await dispatchStroke(page, [
    { x: 420, y: 460 },
    { x: 520, y: 460 },
    { x: 620, y: 460 },
  ]);
  await page.getByTestId("send").click();

  await expect(sentBanner).toBeVisible();
  await expect(goodbyeFish).toBeVisible();

  const motionState = await page.evaluate(() => {
    const stage = document.querySelector<HTMLElement>(
      '[data-testid="goodbye"]',
    );
    const track = stage?.querySelector<HTMLElement>(".goodbye-fish-track");
    const fish = stage?.querySelector<HTMLElement>('[data-testid="goodbye-fish"]');
    const bubbles = Array.from(
      stage?.querySelectorAll<HTMLElement>(".goodbye-bubble") ?? [],
    );
    const activeAnimations =
      stage && typeof stage.getAnimations === "function"
        ? stage.getAnimations({ subtree: true }).length
        : -1;
    return {
      trackAnim: track ? getComputedStyle(track).animationName : "",
      fishAnim: fish ? getComputedStyle(fish).animationName : "",
      bubbleAnims: bubbles.map((b) => getComputedStyle(b).animationName),
      activeAnimations,
    };
  });
  expect(motionState.trackAnim).toBe("none");
  expect(motionState.fishAnim).toBe("none");
  expect(motionState.bubbleAnims.length).toBeGreaterThan(0);
  for (const name of motionState.bubbleAnims) {
    expect(name).toBe("none");
  }
  expect(motionState.activeAnimations).toBe(0);

  const boxBefore = await goodbyeFish.boundingBox();
  expect(boxBefore).not.toBeNull();
  await page.waitForTimeout(500);
  const boxAfter = await goodbyeFish.boundingBox();
  expect(boxAfter).toEqual(boxBefore);

  await expect(goodbyeStage).toHaveCount(0, { timeout: 4_000 });
  await expect(sentBanner).toBeVisible();
});
