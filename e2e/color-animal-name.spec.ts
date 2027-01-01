import type { Page } from "@playwright/test";
import type { RgbaPixel } from "../src/color/canvas/ColoringCanvas";
import { collectPageErrors, expect, test } from "./fixtures";
import { patient } from "./patience";

const SESSION_AC2 = "81111111-1111-4111-8111-111111111111";
const SESSION_AC3_NEW = "82222222-2222-4222-8222-222222222222";
const SESSION_AC3_OLD = "83333333-3333-4333-8333-333333333333";
const SESSION_AC4 = "84444444-4444-4444-8444-444444444444";
const SESSION_AC5 = "85555555-5555-4555-8555-855555555555";
const SESSION_AC6 = "86666666-6666-4666-8666-866666666666";
const SESSION_BLOCKED_LS = "87777777-7777-4777-8777-877777777777";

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

async function paintInsideFish(page: Page): Promise<void> {
  await dispatchStroke(page, [
    { x: 420, y: 460 },
    { x: 520, y: 460 },
    { x: 620, y: 460 },
  ]);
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

async function readJoinUrl(displayPage: Page): Promise<string> {
  const joinUrlEl = displayPage.getByTestId("join-url");
  await expect(joinUrlEl).toHaveText(/\/color\/\?s=/);
  const joinUrl = (await joinUrlEl.textContent())?.trim();
  if (!joinUrl) {
    throw new Error("Expected join URL text on display page");
  }
  return joinUrl;
}

async function setAnimalName(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: "Name tag", exact: true }).click();
  const dialog = page.getByTestId("name-panel");
  await expect(dialog).toBeVisible();
  const input = page.getByTestId("name-input");
  await input.fill(name);
  await page.getByTestId("name-confirm").click();
  await expect(dialog).toHaveCount(0);
}

async function hasSavedDraftWithName(
  page: Page,
  sessionId: string,
  templateId: string,
  expectedName: string,
): Promise<boolean> {
  return page.evaluate(
    ({ sid, tid, name }) =>
      new Promise<boolean>((resolve) => {
        const req = indexedDB.open("living-canvas-drafts");
        req.onerror = () => resolve(false);
        req.onblocked = () => resolve(false);
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("drafts")) {
            db.close();
            resolve(false);
            return;
          }
          const tx = db.transaction("drafts", "readonly");
          const getReq = tx.objectStore("drafts").get(`${sid}:${tid}`);
          getReq.onsuccess = () => {
            const row = getReq.result as
              | { png?: unknown; name?: unknown }
              | undefined;
            const ok =
              row?.png instanceof ArrayBuffer &&
              row.png.byteLength > 0 &&
              row.name === name;
            db.close();
            resolve(ok);
          };
          getReq.onerror = () => {
            db.close();
            resolve(false);
          };
        };
      }),
    { sid: sessionId, tid: templateId, name: expectedName },
  );
}

test("AC1: naming an animal sends its name to the display and goodbye animation; unnamed sends none", async ({
  context,
  page: displayPage,
}) => {
  test.setTimeout(patient(45_000));
  const colorPage = await context.newPage();
  const colorErrors = collectPageErrors(colorPage);

  try {
    await displayPage.goto("/display/?test=1");
    await displayPage.waitForFunction(() =>
      Boolean(window.__lc?.display && window.__lc?.transport),
    );

    const joinUrl = await readJoinUrl(displayPage);
    const sessionId = new URL(joinUrl).searchParams.get("s");
    expect(sessionId).not.toBeNull();
    if (!sessionId) {
      return;
    }

    await colorPage.goto(`${joinUrl}&test=1`);
    await expect(colorPage.getByTestId("canvas")).toBeVisible();
    await colorPage.waitForFunction(() => Boolean(window.__lc?.canvas));
    await expect(
      colorPage.getByRole("button", { name: "Change fish" }),
    ).toBeEnabled();

    // Name tag is outside the toolbar and has accessible name "Name tag".
    await expect(
      colorPage
        .getByTestId("toolbar")
        .getByRole("button", { name: "Name tag" }),
    ).toHaveCount(0);
    const nameTagButton = colorPage.getByRole("button", {
      name: "Name tag",
      exact: true,
    });
    await expect(nameTagButton).toBeVisible();

    // Name the animal (including literal HTML chars to verify plain-text rendering).
    await setAnimalName(colorPage, " <b>Zoë</b> ");
    await expect(colorPage.getByTestId("name-tag-value")).toHaveText(
      "<b>Zoë</b>",
    );
    await expect(nameTagButton.locator("b")).toHaveCount(0);

    // Accessible name stays "Name tag" even when a name is shown.
    await expect(
      colorPage.getByRole("button", { name: "Name tag", exact: true }),
    ).toHaveCount(1);

    await paintInsideFish(colorPage);
    await colorPage.getByTestId("send").click();

    // "Your fish is swimming! 🐟" stays as it is; name swims under the animal in goodbye.
    const sentBanner = colorPage.getByTestId("sent");
    await expect(sentBanner).toBeVisible();
    await expect(sentBanner).toHaveText("Your fish is swimming! 🐟");

    const goodbyeName = colorPage.getByTestId("goodbye-name");
    await expect(goodbyeName).toBeVisible();
    await expect(goodbyeName).toHaveText("<b>Zoë</b>");
    await expect(goodbyeName.locator("b")).toHaveCount(0);

    const goodbyePositions = await colorPage.evaluate(() => {
      const fish = document.querySelector('[data-testid="goodbye-fish"]');
      const name = document.querySelector('[data-testid="goodbye-name"]');
      if (!fish || !name) {
        return null;
      }
      const f = fish.getBoundingClientRect();
      const n = name.getBoundingClientRect();
      return {
        fishCenterY: f.top + f.height / 2,
        nameCenterY: n.top + n.height / 2,
      };
    });
    expect(goodbyePositions).not.toBeNull();
    if (goodbyePositions) {
      expect(goodbyePositions.nameCenterY).toBeGreaterThan(
        goodbyePositions.fishCenterY,
      );
    }

    // Verify the drawing on the display page has that exact name.
    await expect
      .poll(
        () =>
          displayPage.evaluate(async (sid) => {
            const list = await window.__lc?.transport?.list(sid);
            return list?.map((d) => d.name) ?? [];
          }, sessionId),
        { timeout: patient(5_000) },
      )
      .toEqual(["<b>Zoë</b>"]);

    // Send a second animal without a name -> goodbye has no name and display drawing has none.
    await colorPage.getByRole("button", { name: "Color another" }).click();
    await colorPage.getByRole("button", { name: "Close" }).click();
    await expect(colorPage.getByTestId("name-tag-value")).toBeHidden();

    await paintInsideFish(colorPage);
    await colorPage.getByTestId("send").click();
    await expect(sentBanner).toBeVisible();
    await expect(colorPage.getByTestId("goodbye-name")).toHaveCount(0);

    await expect
      .poll(
        () =>
          displayPage.evaluate(async (sid) => {
            const list = await window.__lc?.transport?.list(sid);
            return list?.map((d) => ({
              hasName: "name" in d,
              name: d.name ?? null,
            }));
          }, sessionId),
        { timeout: patient(5_000) },
      )
      .toEqual([
        { hasName: true, name: "<b>Zoë</b>" },
        { hasName: false, name: null },
      ]);
  } finally {
    await colorPage.close();
  }

  expect(colorErrors).toEqual([]);
});

test("AC2: two animals keep separate names; after sending, name clears and stays in suggestions; removed suggestion stays away", async ({
  page,
}) => {
  await page.goto(`/color/?s=${SESSION_AC2}&test=1`);
  await expect(page.getByTestId("canvas")).toBeVisible();
  await page.waitForFunction(() => Boolean(window.__lc?.canvas));

  const changeFish = page.getByRole("button", { name: "Change fish" });
  await expect(changeFish).toBeEnabled();

  // Name Fish 1 "Mia".
  await setAnimalName(page, "Mia");
  await expect(page.getByTestId("name-tag-value")).toHaveText("Mia");

  // Switch to Fish 2 -> empty name, then name it "Leo".
  await changeFish.click();
  await page.getByRole("button", { name: "Fish 2" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByTestId("name-tag-value")).toBeHidden();

  await setAnimalName(page, "Leo");
  await expect(page.getByTestId("name-tag-value")).toHaveText("Leo");

  // Switch back to Fish 1 -> still "Mia".
  await changeFish.click();
  await page.getByRole("button", { name: "Fish 1" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByTestId("name-tag-value")).toHaveText("Mia");

  // Paint and send Fish 1.
  await paintInsideFish(page);
  await page.getByTestId("send").click();
  await expect(page.getByTestId("sent")).toBeVisible();

  await page.getByRole("button", { name: "Color another" }).click();
  await page.getByRole("button", { name: "Close" }).click();

  // Fish 1's name is now empty again.
  await expect(page.getByTestId("name-tag-value")).toBeHidden();

  // Fish 2 still keeps its separate name "Leo".
  await changeFish.click();
  await page.getByRole("button", { name: "Fish 2" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByTestId("name-tag-value")).toHaveText("Leo");

  // Switch back to Fish 1 and open Name tag: "Mia" is offered as a suggestion.
  await changeFish.click();
  await page.getByRole("button", { name: "Fish 1" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.getByRole("button", { name: "Name tag", exact: true }).click();
  const dialog = page.getByTestId("name-panel");
  await expect(dialog).toBeVisible();

  const miaSuggestion = dialog.getByRole("button", {
    name: "Mia",
    exact: true,
  });
  await expect(miaSuggestion).toBeVisible();
  const suggestionBox = await miaSuggestion.boundingBox();
  expect(suggestionBox).not.toBeNull();
  if (suggestionBox) {
    expect(suggestionBox.width).toBeGreaterThanOrEqual(56);
    expect(suggestionBox.height).toBeGreaterThanOrEqual(56);
  }

  // Tapping the suggestion applies "Mia" in one tap.
  await miaSuggestion.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId("name-tag-value")).toHaveText("Mia");

  // Reopen and remove "Mia" using its X button -> disappears immediately and stays away after reload.
  await page.getByRole("button", { name: "Name tag", exact: true }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Remove Mia", exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "Mia", exact: true }),
  ).toHaveCount(0);
  await dialog.getByTestId("name-cancel").click();

  await page.reload();
  await expect(page.getByTestId("canvas")).toBeVisible();
  await page.getByRole("button", { name: "Name tag", exact: true }).click();
  await expect(
    page.getByTestId("name-panel").getByRole("button", {
      name: "Mia",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    page.getByTestId("name-panel").getByRole("button", {
      name: "Leo",
      exact: true,
    }),
  ).toBeVisible();
});

test("AC3: refresh keeps name and paint, and a draft saved by the old version still loads", async ({
  page,
}) => {
  await page.goto(`/color/?s=${SESSION_AC3_NEW}&test=1`);
  await expect(page.getByTestId("canvas")).toBeVisible();
  await page.waitForFunction(() => Boolean(window.__lc?.canvas));

  await page.getByRole("button", { name: "Blue" }).click();
  await page.getByRole("button", { name: "Large brush" }).click();
  await paintInsideFish(page);
  await setAnimalName(page, "Coral");

  await expect
    .poll(() => hasSavedDraftWithName(page, SESSION_AC3_NEW, "fish-basic", "Coral"), {
      timeout: 5_000,
    })
    .toBe(true);

  await page.reload();
  await expect(page.getByTestId("canvas")).toBeVisible();
  await page.waitForFunction(() => Boolean(window.__lc?.canvas));

  expect(await samplePaint(page, 520, 460)).toEqual([59, 130, 246, 255]);
  await expect(page.getByTestId("name-tag-value")).toHaveText("Coral");
  await expect(page.getByTestId("send")).toBeEnabled();

  // Seed an old-version draft (without any `name` property) for a separate tank.
  await page.evaluate(async (oldSid) => {
    const offscreen = document.createElement("canvas");
    offscreen.width = 1024;
    offscreen.height = 1024;
    const ctx = offscreen.getContext("2d");
    if (!ctx) {
      throw new Error("Could not create offscreen context");
    }
    ctx.fillStyle = "#22c55e";
    ctx.fillRect(420, 420, 200, 120);

    const blob = await new Promise<Blob | null>((resolve) => {
      offscreen.toBlob((b) => resolve(b), "image/png");
    });
    if (!blob) {
      throw new Error("Failed to encode old draft PNG");
    }
    const pngBuffer = await blob.arrayBuffer();

    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open("living-canvas-drafts", 1);
      req.onerror = () => reject(req.error ?? new Error("IDB open failed"));
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(["drafts", "tanks"], "readwrite");
        tx.objectStore("drafts").put({
          key: `${oldSid}:fish-basic`,
          sessionId: oldSid,
          templateId: "fish-basic",
          drawingId: "99999999-9999-4999-8999-999999999999",
          png: pngBuffer,
          updatedAt: Date.now(),
        });
        tx.objectStore("tanks").put({
          sessionId: oldSid,
          templateId: "fish-basic",
          updatedAt: Date.now(),
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error("IDB write failed"));
        };
      };
    });
  }, SESSION_AC3_OLD);

  await page.goto(`/color/?s=${SESSION_AC3_OLD}&test=1`);
  await expect(page.getByTestId("canvas")).toBeVisible();
  await page.waitForFunction(() => Boolean(window.__lc?.canvas));

  expect(await samplePaint(page, 520, 460)).toEqual([34, 197, 94, 255]);
  await expect(page.getByTestId("send")).toBeEnabled();
  await expect(page.getByTestId("name-tag-value")).toBeHidden();
});

test("AC4: X and Escape change nothing, Enter confirms, no stroke draws while panel is open, and undo is unaffected", async ({
  page,
}) => {
  await page.goto(`/color/?s=${SESSION_AC4}&test=1`);
  await expect(page.getByTestId("canvas")).toBeVisible();
  await page.waitForFunction(() => Boolean(window.__lc?.canvas));

  const nameTagBtn = page.getByRole("button", {
    name: "Name tag",
    exact: true,
  });
  const undoButton = page.getByRole("button", { name: "Undo", exact: true });
  const redoButton = page.getByRole("button", {
    name: "Put back",
    exact: true,
  });

  // Paint two strokes so Undo has history.
  await dispatchStroke(page, [
    { x: 420, y: 440 },
    { x: 560, y: 440 },
  ]);
  await page.getByRole("button", { name: "Blue" }).click();
  await dispatchStroke(page, [
    { x: 420, y: 540 },
    { x: 560, y: 540 },
  ]);
  await expect(undoButton).toBeEnabled();

  // Open panel and check input attributes and font size >= 24px.
  await nameTagBtn.click();
  const dialog = page.getByTestId("name-panel");
  const input = page.getByTestId("name-input");
  await expect(dialog).toBeVisible();
  await expect(input).toHaveAttribute("autocomplete", "off");
  await expect(input).toHaveAttribute("data-lpignore", "true");
  await expect(input).toHaveAttribute("autocapitalize", "words");
  await expect(input).toHaveAttribute("spellcheck", "false");
  await expect(input).toHaveAttribute("enterkeyhint", "done");
  await expect(input).toHaveAttribute("maxlength", "12");

  const inputFontSize = await input.evaluate((el) =>
    Number.parseFloat(window.getComputedStyle(el).fontSize),
  );
  expect(inputFontSize).toBeGreaterThanOrEqual(24);

  // X changes nothing.
  await input.fill("Bubbles");
  await page.getByTestId("name-cancel").click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId("name-tag-value")).toBeHidden();

  // Escape changes nothing and returns focus.
  await nameTagBtn.click();
  await expect(dialog).toBeVisible();
  await input.fill("Bubbles");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId("name-tag-value")).toBeHidden();
  await expect(nameTagBtn).toBeFocused();

  // Enter confirms and cleans the name (including 12-char limit).
  await nameTagBtn.click();
  await expect(dialog).toBeVisible();
  await input.fill("  Bubbles  ");
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId("name-tag-value")).toHaveText("Bubbles");

  // No stroke is drawn while the panel is open, and Escape preserves "Bubbles".
  await nameTagBtn.click();
  await expect(dialog).toBeVisible();
  await dispatchStroke(page, [
    { x: 450, y: 610 },
    { x: 550, y: 610 },
  ]);
  expect(await samplePaint(page, 500, 610)).toEqual([0, 0, 0, 0]);
  await input.fill("Changed");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId("name-tag-value")).toHaveText("Bubbles");

  // Undo and Put back affect only paint strokes, never the name.
  await undoButton.click();
  expect(await samplePaint(page, 490, 540)).toEqual([0, 0, 0, 0]);
  expect(await samplePaint(page, 490, 440)).toEqual([239, 68, 68, 255]);
  await expect(page.getByTestId("name-tag-value")).toHaveText("Bubbles");

  await redoButton.click();
  expect(await samplePaint(page, 490, 540)).toEqual([59, 130, 246, 255]);
  await expect(page.getByTestId("name-tag-value")).toHaveText("Bubbles");
});

test('AC5: all five sizes fit with "WWWWWWWWWWWW", every button >= 56x56 and non-overlapping, drawing area <= 5% smaller', async ({
  page,
}) => {
  await page.goto(`/color/?s=${SESSION_AC5}&test=1`);
  await expect(page.getByTestId("canvas")).toBeVisible();

  const unnamedAreas = new Map<string, number>();
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({
      width: viewport.width,
      height: viewport.height,
    });
    const box = await page.getByTestId("canvas").boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      unnamedAreas.set(viewport.name, box.width * box.height);
    }
  }

  // Seed 4 suggestions ending with the longest possible 12-char name.
  await setAnimalName(page, "Mia");
  await setAnimalName(page, "Leo");
  await setAnimalName(page, "Zoë 🐢");
  await setAnimalName(page, "WWWWWWWWWWWW");

  await expect(page.getByTestId("name-tag-value")).toHaveText("WWWWWWWWWWWW");
  await expect(
    page.getByRole("button", { name: "Name tag", exact: true }),
  ).toHaveCount(1);

  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({
      width: viewport.width,
      height: viewport.height,
    });

    const overflow = await page.evaluate(() => ({
      docScrollWidth: document.documentElement.scrollWidth,
      docScrollHeight: document.documentElement.scrollHeight,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
    }));
    expect(
      overflow.docScrollWidth,
      `${viewport.name}: horizontal overflow`,
    ).toBeLessThanOrEqual(overflow.innerWidth);
    expect(
      overflow.docScrollHeight,
      `${viewport.name}: vertical overflow`,
    ).toBeLessThanOrEqual(overflow.innerHeight);

    const canvasBox = await page.getByTestId("canvas").boundingBox();
    expect(canvasBox, `${viewport.name}: canvas box`).not.toBeNull();
    if (!canvasBox) {
      continue;
    }
    expect(canvasBox.width).toBeGreaterThanOrEqual(300);
    expect(canvasBox.height).toBeGreaterThanOrEqual(300);

    const baselineArea = unnamedAreas.get(viewport.name) ?? 0;
    expect(
      canvasBox.width * canvasBox.height,
      `${viewport.name}: drawing area within 5% of baseline`,
    ).toBeGreaterThanOrEqual(baselineArea * 0.95);

    const buttons = page.getByRole("button");
    const count = await buttons.count();
    const boxes: Box[] = [];
    for (let i = 0; i < count; i += 1) {
      const btn = buttons.nth(i);
      const box = await btn.boundingBox();
      const label =
        (await btn.getAttribute("aria-label")) ??
        (await btn.textContent())?.trim() ??
        `button-${i}`;
      expect(box, `${viewport.name}: ${label} box`).not.toBeNull();
      if (!box) {
        continue;
      }
      expect(box.width, `${viewport.name}: ${label} width >= 56`).toBeGreaterThanOrEqual(56);
      expect(box.height, `${viewport.name}: ${label} height >= 56`).toBeGreaterThanOrEqual(56);
      expect(box.x, `${viewport.name}: ${label} left`).toBeGreaterThanOrEqual(0);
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
      expect(
        boxesOverlap(boxes[i], {
          label: "canvas",
          x: canvasBox.x,
          y: canvasBox.y,
          width: canvasBox.width,
          height: canvasBox.height,
        }),
        `${viewport.name}: "${boxes[i].label}" overlaps canvas`,
      ).toBe(false);
    }

    // Also open the panel (with 4 suggestions) and check every dialog button >= 56x56 & non-overlapping.
    await page.getByRole("button", { name: "Name tag", exact: true }).click();
    const dialog = page.getByTestId("name-panel");
    await expect(dialog).toBeVisible();

    const dialogButtons = dialog.getByRole("button");
    const dlgCount = await dialogButtons.count();
    expect(dlgCount).toBe(10); // Done, Cancel, 4 suggestion buttons, 4 remove buttons
    const dlgBoxes: Box[] = [];
    for (let i = 0; i < dlgCount; i += 1) {
      const btn = dialogButtons.nth(i);
      const box = await btn.boundingBox();
      const label =
        (await btn.getAttribute("aria-label")) ??
        (await btn.textContent())?.trim() ??
        `dlg-btn-${i}`;
      expect(box, `${viewport.name} panel: ${label} box`).not.toBeNull();
      if (!box) {
        continue;
      }
      expect(box.width, `${viewport.name} panel: ${label} width >= 56`).toBeGreaterThanOrEqual(56);
      expect(box.height, `${viewport.name} panel: ${label} height >= 56`).toBeGreaterThanOrEqual(56);
      expect(box.x, `${viewport.name} panel: ${label} left`).toBeGreaterThanOrEqual(0);
      expect(box.y, `${viewport.name} panel: ${label} top`).toBeGreaterThanOrEqual(0);
      expect(
        box.x + box.width,
        `${viewport.name} panel: ${label} right`,
      ).toBeLessThanOrEqual(viewport.width);
      expect(
        box.y + box.height,
        `${viewport.name} panel: ${label} bottom`,
      ).toBeLessThanOrEqual(viewport.height);
      dlgBoxes.push({
        label,
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
      });
    }

    for (let i = 0; i < dlgBoxes.length; i += 1) {
      for (let j = i + 1; j < dlgBoxes.length; j += 1) {
        expect(
          boxesOverlap(dlgBoxes[i], dlgBoxes[j]),
          `${viewport.name} panel: "${dlgBoxes[i].label}" overlaps "${dlgBoxes[j].label}"`,
        ).toBe(false);
      }
    }

    await dialog.getByTestId("name-cancel").click();
    await expect(dialog).toHaveCount(0);
  }
});

test("AC6: with a small visualViewport (keyboard open), the field and check mark stay visible", async ({
  page,
}) => {
  await page.setViewportSize({ width: 834, height: 1194 });
  await page.goto(`/color/?s=${SESSION_AC6}&test=1`);
  await expect(page.getByTestId("canvas")).toBeVisible();

  // Add 4 suggestions first (worst-case panel height).
  await setAnimalName(page, "Mia");
  await setAnimalName(page, "Leo");
  await setAnimalName(page, "Sam");
  await setAnimalName(page, "Kai");

  // Install a controllable mock visualViewport before opening the panel.
  await page.evaluate(() => {
    const target = new EventTarget();
    const state = {
      width: window.innerWidth,
      height: 240,
      offsetTop: 32,
      offsetLeft: 0,
      scale: 1,
    };
    Object.defineProperties(target, {
      width: {
        configurable: true,
        get: () => state.width,
      },
      height: {
        configurable: true,
        get: () => state.height,
      },
      offsetTop: {
        configurable: true,
        get: () => state.offsetTop,
      },
      offsetLeft: {
        configurable: true,
        get: () => state.offsetLeft,
      },
      scale: {
        configurable: true,
        get: () => state.scale,
      },
    });
    (
      window as unknown as {
        __setFakeVisualViewport?: (next: Partial<typeof state>) => void;
      }
    ).__setFakeVisualViewport = (next) => {
      Object.assign(state, next);
      target.dispatchEvent(new Event("resize"));
    };
    Object.defineProperty(window, "visualViewport", {
      configurable: true,
      get: () => target,
    });
  });

  await page.getByRole("button", { name: "Name tag", exact: true }).click();
  const dialog = page.getByTestId("name-panel");
  const input = page.getByTestId("name-input");
  const confirmBtn = page.getByTestId("name-confirm");

  await expect(dialog).toBeVisible();
  await expect(input).toBeVisible();
  await expect(confirmBtn).toBeVisible();

  const checkVisibleInside = async (
    top: number,
    height: number,
    width: number,
  ): Promise<void> => {
    const inputBox = await input.boundingBox();
    const confirmBox = await confirmBtn.boundingBox();
    expect(inputBox).not.toBeNull();
    expect(confirmBox).not.toBeNull();
    if (!inputBox || !confirmBox) {
      return;
    }
    expect(inputBox.y).toBeGreaterThanOrEqual(top);
    expect(inputBox.y + inputBox.height).toBeLessThanOrEqual(top + height);
    expect(inputBox.x).toBeGreaterThanOrEqual(0);
    expect(inputBox.x + inputBox.width).toBeLessThanOrEqual(width);

    expect(confirmBox.y).toBeGreaterThanOrEqual(top);
    expect(confirmBox.y + confirmBox.height).toBeLessThanOrEqual(top + height);
    expect(confirmBox.x).toBeGreaterThanOrEqual(0);
    expect(confirmBox.x + confirmBox.width).toBeLessThanOrEqual(width);
  };

  await checkVisibleInside(32, 240, 834);

  // Shrink visualViewport even further (e.g., landscape phone / tall keyboard) and confirm resize updates.
  await page.evaluate(() => {
    (
      window as unknown as {
        __setFakeVisualViewport?: (next: {
          width: number;
          height: number;
          offsetTop: number;
        }) => void;
      }
    ).__setFakeVisualViewport?.({
      width: 390,
      height: 180,
      offsetTop: 20,
    });
  });
  await checkVisibleInside(20, 180, 390);
});

test("naming and suggestions work cleanly when localStorage is blocked", async ({
  context,
}) => {
  const page = await context.newPage();
  const errors = collectPageErrors(page);

  try {
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        get() {
          throw new DOMException("localStorage blocked", "SecurityError");
        },
      });
    });

    await page.goto(`/color/?s=${SESSION_BLOCKED_LS}&test=1`);
    await expect(page.getByTestId("canvas")).toBeVisible();

    await setAnimalName(page, "Nemo");
    await expect(page.getByTestId("name-tag-value")).toHaveText("Nemo");

    await page.getByRole("button", { name: "Name tag", exact: true }).click();
    await expect(
      page.getByTestId("name-panel").getByRole("button", {
        name: "Nemo",
        exact: true,
      }),
    ).toBeVisible();
    await page.getByTestId("name-cancel").click();
  } finally {
    await page.close();
  }

  expect(errors).toEqual([]);
});
