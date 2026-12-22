import type { Page } from "@playwright/test";
import type { DrawingMeta } from "../src/shared/transport";
import type { Drawing } from "../src/shared/types";
import { collectPageErrors, expect, test } from "./fixtures";

const VALID_SESSION_ID = "11111111-1111-4111-8111-111111111111";
const AC1_SESSION_ID = "44444444-4444-4444-8444-444444444444";
const AC3_SESSION_ID = "55555555-5555-4555-8555-555555555555";
const AC5_SESSION_ID = "66666666-6666-4666-8666-666666666666";
const TEST_COLOR_URL = `/color/?s=${VALID_SESSION_ID}&test=1`;

interface CanvasPoint {
  readonly x: number;
  readonly y: number;
}

interface ViewportSpec {
  readonly name: string;
  readonly width: number;
  readonly height: number;
}

interface Box {
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface RetryTestWindow extends Window {
  __origSubmit?: (
    sessionId: string,
    png: Blob,
    meta: DrawingMeta,
  ) => Promise<Drawing>;
  __submittedIds?: string[];
}

const VIEWPORTS: readonly ViewportSpec[] = [
  { name: "iPad Pro landscape", width: 1194, height: 834 },
  { name: "iPad Pro portrait", width: 834, height: 1194 },
  { name: "small iPad landscape", width: 1080, height: 700 },
  { name: "small iPad portrait", width: 810, height: 960 },
  { name: "phone portrait", width: 390, height: 720 },
];

function boxesOverlap(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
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

async function readCardPaintColorCount(
  page: Page,
  cardLabel: string,
  channel: "red" | "blue" | "green",
): Promise<number> {
  return page.evaluate(
    async ({ label, targetChannel }) => {
      const card = document.querySelector<HTMLElement>(
        `[data-testid="fish-chooser"] button[aria-label="${label}"]`,
      );
      if (!card) {
        throw new Error(`Chooser card "${label}" not found`);
      }
      const paintImg = card.querySelector<HTMLImageElement>(
        "img.fish-card-paint",
      );
      if (!paintImg) {
        return 0;
      }
      if (!paintImg.complete) {
        await new Promise<void>((resolve, reject) => {
          paintImg.addEventListener("load", () => resolve(), { once: true });
          paintImg.addEventListener(
            "error",
            () => reject(new Error("Card paint preview failed to load")),
            { once: true },
          );
        });
      }

      const canvas = document.createElement("canvas");
      canvas.width = paintImg.naturalWidth || 256;
      canvas.height = paintImg.naturalHeight || 256;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("Could not create decode canvas context");
      }
      ctx.drawImage(paintImg, 0, 0, canvas.width, canvas.height);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;

      let matches = 0;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const a = data[i + 3];
        if (a < 200) {
          continue;
        }
        if (targetChannel === "red" && r > 180 && g < 110 && b < 110) {
          matches += 1;
        } else if (targetChannel === "blue" && b > 180 && r < 110) {
          matches += 1;
        } else if (targetChannel === "green" && g > 150 && r < 100 && b < 130) {
          matches += 1;
        }
      }
      return matches;
    },
    { label: cardLabel, targetChannel: channel },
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

test("AC1: chooser shows four cards, choosing third changes silhouette, and sending stores its template id", async ({
  page,
}) => {
  await page.goto(`/color/?s=${AC1_SESSION_ID}&test=1`);
  await expect(page.getByTestId("canvas")).toBeVisible();

  const changeFishButton = page.getByRole("button", { name: "Change fish" });
  await expect(changeFishButton).toBeVisible();
  await expect(changeFishButton).toBeEnabled();
  await expect(changeFishButton.locator("svg")).toHaveCount(1);

  // Confirm "Change fish" is near the canvas, not inside the toolbar.
  await expect(
    page.getByTestId("toolbar").getByRole("button", { name: "Change fish" }),
  ).toHaveCount(0);

  // On fish-basic, the upper tall-fin point (400, 160) is outside the silhouette.
  expect(await samplePaperAlpha(page, 400, 160)).toBe(0);

  await changeFishButton.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();

  const fish1 = dialog.getByRole("button", { name: "Fish 1" });
  const fish2 = dialog.getByRole("button", { name: "Fish 2" });
  const fish3 = dialog.getByRole("button", { name: "Fish 3" });
  const fish4 = dialog.getByRole("button", { name: "Fish 4" });
  await expect(fish1).toBeVisible();
  await expect(fish2).toBeVisible();
  await expect(fish3).toBeVisible();
  await expect(fish4).toBeVisible();
  await expect(fish1).toHaveAttribute("aria-pressed", "true");
  await expect(fish3).toHaveAttribute("aria-pressed", "false");

  // Choose the third fish (fish-angel).
  await fish3.click();
  await expect(dialog).toHaveCount(0);

  // On fish-angel, the tall dorsal fin point (400, 160) is inside the silhouette.
  expect(await samplePaperAlpha(page, 400, 160)).toBe(255);

  // Paint and send -> stored drawing has templateId "fish-angel".
  await dispatchStroke(page, [
    { x: 460, y: 500 },
    { x: 540, y: 500 },
    { x: 600, y: 500 },
  ]);
  const sendButton = page.getByTestId("send");
  await expect(sendButton).toBeEnabled();
  await sendButton.click();
  await expect(page.getByTestId("sent")).toBeVisible();

  const storedTemplateIds = await page.evaluate(async (sessionId) => {
    const transport = window.__lc?.transport;
    if (!transport) {
      throw new Error("window.__lc.transport is not registered");
    }
    const drawings = await transport.list(sessionId);
    return drawings.map((d) => d.templateId);
  }, AC1_SESSION_ID);

  expect(storedTemplateIds).toContain("fish-angel");
});

test("AC2: painting fish 1, switching to fish 2, painting, and switching back keeps fish 1 exact and shows both colors on cards", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  // Paint fish 1 with Red + Large brush.
  await page.getByRole("button", { name: "Large brush" }).click();
  await dispatchStroke(page, [
    { x: 420, y: 460 },
    { x: 520, y: 460 },
    { x: 640, y: 460 },
  ]);

  // Snapshot every byte of fish 1's paint layer.
  const snapshotLength = await page.evaluate(() => {
    const canvas = window.__lc?.canvas;
    const ctx = canvas?.paintCanvas.getContext("2d");
    if (!canvas || !ctx) {
      throw new Error("Canvas paint context unavailable");
    }
    const copy = new Uint8ClampedArray(
      ctx.getImageData(0, 0, 1024, 1024).data,
    );
    (
      window as unknown as { __lcFish1Paint?: Uint8ClampedArray }
    ).__lcFish1Paint = copy;
    return copy.length;
  });
  expect(snapshotLength).toBe(1024 * 1024 * 4);

  // Switch to fish 2: starts empty and undo history starts fresh.
  const changeFishButton = page.getByRole("button", { name: "Change fish" });
  await changeFishButton.click();
  await page.getByRole("button", { name: "Fish 2" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  await expect(page.getByTestId("send")).toBeDisabled();

  // Paint fish 2 with Blue.
  await page.getByRole("button", { name: "Blue" }).click();
  await dispatchStroke(page, [
    { x: 450, y: 480 },
    { x: 560, y: 480 },
    { x: 660, y: 480 },
  ]);
  await expect(page.getByTestId("send")).toBeEnabled();

  // Open chooser: Fish 1 card shows Red, Fish 2 card shows Blue, Fish 3/4 are unpainted.
  await changeFishButton.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Fish 2" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  expect(await readCardPaintColorCount(page, "Fish 1", "red")).toBeGreaterThan(
    50,
  );
  expect(await readCardPaintColorCount(page, "Fish 2", "blue")).toBeGreaterThan(
    50,
  );
  expect(await readCardPaintColorCount(page, "Fish 3", "red")).toBe(0);
  expect(await readCardPaintColorCount(page, "Fish 4", "blue")).toBe(0);

  // Switch back to fish 1: its paint must be pixel-for-pixel identical.
  await dialog.getByRole("button", { name: "Fish 1" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  await expect(page.getByTestId("send")).toBeEnabled();

  const mismatches = await page.evaluate(() => {
    const canvas = window.__lc?.canvas;
    const ctx = canvas?.paintCanvas.getContext("2d");
    const before = (
      window as unknown as { __lcFish1Paint?: Uint8ClampedArray }
    ).__lcFish1Paint;
    if (!canvas || !ctx || !before) {
      throw new Error("Missing canvas or fish 1 snapshot");
    }
    const after = ctx.getImageData(0, 0, 1024, 1024).data;
    let diff = 0;
    for (let i = 0; i < before.length; i += 1) {
      if (before[i] !== after[i]) {
        diff += 1;
      }
    }
    return diff;
  });
  expect(mismatches).toBe(0);
});

test("AC3: Color another opens chooser on empty canvas, closing keeps same empty fish, and other fish keep their paint", async ({
  page,
}) => {
  await page.goto(`/color/?s=${AC3_SESSION_ID}&test=1`);
  await expect(page.getByTestId("canvas")).toBeVisible();

  // Paint fish 1 with Red.
  await page.getByRole("button", { name: "Large brush" }).click();
  await dispatchStroke(page, [
    { x: 420, y: 460 },
    { x: 600, y: 460 },
  ]);

  // Switch to fish 3 (fish-angel), paint with Green, and send.
  const changeFishButton = page.getByRole("button", { name: "Change fish" });
  await changeFishButton.click();
  await page.getByRole("button", { name: "Fish 3" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.getByRole("button", { name: "Green" }).click();
  await dispatchStroke(page, [
    { x: 460, y: 500 },
    { x: 600, y: 500 },
  ]);

  await page.getByTestId("send").click();
  await expect(page.getByTestId("sent")).toBeVisible();

  // Click "Color another" -> chooser opens; fish 3 is now empty, fish 1 still has Red.
  await page.getByRole("button", { name: "Color another" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Fish 3" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(await readCardPaintColorCount(page, "Fish 1", "red")).toBeGreaterThan(
    50,
  );
  expect(await readCardPaintColorCount(page, "Fish 3", "green")).toBe(0);

  // Closing the chooser leaves an empty fish of the same kind (fish-angel).
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
  expect(await samplePaperAlpha(page, 400, 160)).toBe(255);
  expect(await page.evaluate(() => window.__lc?.canvas?.isEmpty())).toBe(true);
  await expect(page.getByTestId("send")).toBeDisabled();

  // Switching back to fish 1 confirms its Red paint was preserved.
  await changeFishButton.click();
  await page.getByRole("button", { name: "Fish 1" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await page.evaluate(() => window.__lc?.canvas?.isEmpty())).toBe(false);
  expect(
    await page.evaluate(() => window.__lc?.canvas?.samplePaint(500, 460)),
  ).toEqual([239, 68, 68, 255]);
});

test("AC4: failed send, change fish, change back, retry keeps drawing id and adds exactly one fish to display", async ({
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

    await dispatchStroke(colorPage, [
      { x: 420, y: 460 },
      { x: 520, y: 460 },
      { x: 620, y: 460 },
    ]);

    // Make the first send fail while recording its drawing id.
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
    await expect(colorPage.getByTestId("send-error")).toBeVisible();
    expect(await getDisplayCount(displayPage)).toBe(0);

    // Change to fish 2, then back to fish 1.
    const changeFishButton = colorPage.getByRole("button", {
      name: "Change fish",
    });
    await changeFishButton.click();
    await colorPage.getByRole("button", { name: "Fish 2" }).click();
    await expect(colorPage.getByRole("dialog")).toHaveCount(0);
    await expect(colorPage.getByTestId("send-error")).toHaveCount(0);

    await changeFishButton.click();
    await colorPage.getByRole("button", { name: "Fish 1" }).click();
    await expect(colorPage.getByRole("dialog")).toHaveCount(0);
    await expect(sendButton).toBeEnabled();

    // Restore submit and retry sending fish 1.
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

test("AC5: one template answering 404 warns and leaves three working cards; only one template hides the button", async ({
  context,
}) => {
  const page = await context.newPage();
  const errors = collectPageErrors(page);
  const warnings: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "warning") {
      warnings.push(msg.text());
    }
  });

  try {
    await page.route("**/themes/aquarium/templates/fish-puffer.svg", (route) =>
      route.fulfill({
        status: 404,
        contentType: "text/plain",
        body: "Not found",
      }),
    );

    await page.goto(`/color/?s=${AC5_SESSION_ID}&test=1`);
    await expect(page.getByTestId("canvas")).toBeVisible();

    const changeFishButton = page.getByRole("button", { name: "Change fish" });
    await expect(changeFishButton).toBeEnabled();
    await changeFishButton.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: /^Fish \d+$/ })).toHaveCount(
      3,
    );
    await expect(dialog.getByRole("button", { name: "Fish 1" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Fish 2" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Fish 3" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Fish 4" })).toHaveCount(0);

    expect(warnings.some((w) => w.includes("fish-puffer"))).toBe(true);

    // Choose Fish 2 (fish-angel), paint, and verify the page works cleanly.
    await dialog.getByRole("button", { name: "Fish 2" }).click();
    await expect(dialog).toHaveCount(0);
    expect(await samplePaperAlpha(page, 400, 160)).toBe(255);
    await dispatchStroke(page, [
      { x: 460, y: 500 },
      { x: 580, y: 500 },
    ]);
    await expect(page.getByTestId("send")).toBeEnabled();
  } finally {
    await page.close();
  }

  const unexpectedErrors = errors.filter(
    (entry) => !/^console\.error: Failed to load resource:.*404/.test(entry),
  );
  expect(unexpectedErrors).toEqual([]);

  // When all other templates fail to load (only 1 template left), there is no button.
  const singlePage = await context.newPage();
  const singleErrors = collectPageErrors(singlePage);
  try {
    await singlePage.route(
      /\/themes\/aquarium\/templates\/fish-(?:puffer|angel|shark)\.svg$/,
      (route) =>
        route.fulfill({
          status: 404,
          contentType: "text/plain",
          body: "Not found",
        }),
    );

    await singlePage.goto(TEST_COLOR_URL);
    await expect(singlePage.getByTestId("canvas")).toBeVisible();
    await expect(
      singlePage.getByRole("button", { name: "Change fish" }),
    ).toHaveCount(0);
  } finally {
    await singlePage.close();
  }

  const unexpectedSingleErrors = singleErrors.filter(
    (entry) => !/^console\.error: Failed to load resource:.*404/.test(entry),
  );
  expect(unexpectedSingleErrors).toEqual([]);
});

test("AC6: modal dialog blocks background, Escape closes and returns focus, and fits all five P3-01 sizes without overflow", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  const changeFishButton = page.getByRole("button", { name: "Change fish" });
  await expect(changeFishButton).toBeEnabled();
  await changeFishButton.click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("aria-modal", "true");

  // Focus moved into the dialog and the page behind is inert and cannot be painted.
  const modalState = await page.evaluate(() => {
    const dlg = document.querySelector('[data-testid="fish-chooser"]');
    const appEl = document.querySelector<HTMLElement>("#app");
    return {
      focusInsideDialog: Boolean(dlg && dlg.contains(document.activeElement)),
      appInert: Boolean(appEl?.inert),
      canvasEnabled: Boolean(window.__lc?.canvas?.isEnabled()),
    };
  });
  expect(modalState.focusInsideDialog).toBe(true);
  expect(modalState.appInert).toBe(true);
  expect(modalState.canvasEnabled).toBe(false);

  // Check no overflow, >= 56x56 buttons, all inside viewport, and no overlap at all 5 P3-01 sizes.
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({
      width: viewport.width,
      height: viewport.height,
    });

    const overflow = await page.evaluate(() => {
      const dlg = document.querySelector<HTMLElement>(
        '[data-testid="fish-chooser"]',
      );
      const panel = dlg?.querySelector<HTMLElement>(".fish-chooser-panel");
      const grid = dlg?.querySelector<HTMLElement>(".fish-chooser-grid");
      return {
        docScrollWidth: document.documentElement.scrollWidth,
        docScrollHeight: document.documentElement.scrollHeight,
        bodyScrollWidth: document.body.scrollWidth,
        bodyScrollHeight: document.body.scrollHeight,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        panelOverflowX: panel ? panel.scrollWidth - panel.clientWidth : 999,
        panelOverflowY: panel ? panel.scrollHeight - panel.clientHeight : 999,
        gridOverflowX: grid ? grid.scrollWidth - grid.clientWidth : 999,
        gridOverflowY: grid ? grid.scrollHeight - grid.clientHeight : 999,
      };
    });

    expect(
      overflow.docScrollWidth,
      `${viewport.name}: doc horizontal overflow`,
    ).toBeLessThanOrEqual(overflow.innerWidth);
    expect(
      overflow.docScrollHeight,
      `${viewport.name}: doc vertical overflow`,
    ).toBeLessThanOrEqual(overflow.innerHeight);
    expect(
      overflow.bodyScrollWidth,
      `${viewport.name}: body horizontal overflow`,
    ).toBeLessThanOrEqual(overflow.innerWidth);
    expect(
      overflow.bodyScrollHeight,
      `${viewport.name}: body vertical overflow`,
    ).toBeLessThanOrEqual(overflow.innerHeight);
    expect(
      overflow.panelOverflowX,
      `${viewport.name}: chooser panel horizontal overflow`,
    ).toBeLessThanOrEqual(0);
    expect(
      overflow.panelOverflowY,
      `${viewport.name}: chooser panel vertical overflow`,
    ).toBeLessThanOrEqual(0);
    expect(
      overflow.gridOverflowX,
      `${viewport.name}: chooser grid horizontal overflow`,
    ).toBeLessThanOrEqual(0);
    expect(
      overflow.gridOverflowY,
      `${viewport.name}: chooser grid vertical overflow`,
    ).toBeLessThanOrEqual(0);

    const dialogButtons = dialog.getByRole("button");
    await expect(dialogButtons).toHaveCount(5); // Close + 4 fish cards

    const boxes: Box[] = [];
    for (let i = 0; i < 5; i += 1) {
      const btn = dialogButtons.nth(i);
      const box = await btn.boundingBox();
      const label = (await btn.getAttribute("aria-label")) ?? `btn-${i}`;
      expect(box, `${viewport.name}: ${label} box`).not.toBeNull();
      if (!box) {
        continue;
      }
      expect(
        box.width,
        `${viewport.name}: ${label} width >= 56`,
      ).toBeGreaterThanOrEqual(56);
      expect(
        box.height,
        `${viewport.name}: ${label} height >= 56`,
      ).toBeGreaterThanOrEqual(56);
      expect(box.x, `${viewport.name}: ${label} left`).toBeGreaterThanOrEqual(
        0,
      );
      expect(box.y, `${viewport.name}: ${label} top`).toBeGreaterThanOrEqual(0);
      expect(
        box.x + box.width,
        `${viewport.name}: ${label} right`,
      ).toBeLessThanOrEqual(viewport.width);
      expect(
        box.y + box.height,
        `${viewport.name}: ${label} bottom`,
      ).toBeLessThanOrEqual(viewport.height);

      boxes.push({
        label,
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
      });
    }

    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        expect(
          boxesOverlap(boxes[i], boxes[j]),
          `${viewport.name}: "${boxes[i].label}" overlaps "${boxes[j].label}"`,
        ).toBe(false);
      }
    }
  }

  // Pressing Escape closes the chooser and returns focus to "Change fish".
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(changeFishButton).toBeFocused();
});
