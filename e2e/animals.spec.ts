import type { Page } from "@playwright/test";
import { collectPageErrors, expect, test } from "./fixtures";
import { patient } from "./patience";

const CHOOSER_SESSION_ID = "77777777-7777-4777-8777-777777777777";
const LAZY_SESSION_ID = "88888888-8888-4888-8888-888888888888";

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

interface CanvasPoint {
  readonly x: number;
  readonly y: number;
}

interface NewAnimalCase {
  readonly card: string;
  readonly templateId: string;
  readonly motion: string;
  readonly color: string;
  readonly fillPoint: CanvasPoint;
}

const VIEWPORTS: readonly ViewportSpec[] = [
  { name: "iPad Pro landscape", width: 1194, height: 834 },
  { name: "iPad Pro portrait", width: 834, height: 1194 },
  { name: "small iPad landscape", width: 1080, height: 700 },
  { name: "small iPad portrait", width: 810, height: 960 },
  { name: "phone portrait", width: 390, height: 720 },
];

const NEW_ANIMALS: readonly NewAnimalCase[] = [
  {
    card: "Fish 5",
    templateId: "turtle",
    motion: "paddle",
    color: "Green",
    fillPoint: { x: 425, y: 470 },
  },
  {
    card: "Fish 6",
    templateId: "jellyfish",
    motion: "pulse",
    color: "Purple",
    fillPoint: { x: 512, y: 360 },
  },
  {
    card: "Fish 7",
    templateId: "octopus",
    motion: "jet",
    color: "Pink",
    fillPoint: { x: 512, y: 240 },
  },
  {
    card: "Fish 8",
    templateId: "seahorse",
    motion: "bob",
    color: "Yellow",
    fillPoint: { x: 540, y: 496 },
  },
  {
    card: "Fish 9",
    templateId: "crab",
    motion: "walk",
    color: "Orange",
    fillPoint: { x: 512, y: 480 },
  },
];

function boxesOverlap(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

async function dispatchCanvasTap(
  page: Page,
  point: CanvasPoint,
): Promise<void> {
  await page.evaluate((pt) => {
    const target = document.querySelector<HTMLElement>(
      '[data-testid="canvas"]',
    );
    if (!target) {
      throw new Error("Canvas element not found");
    }
    const rect = target.getBoundingClientRect();
    const clientX = rect.left + (pt.x / 1024) * rect.width;
    const clientY = rect.top + (pt.y / 1024) * rect.height;

    target.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerId: 1,
        pointerType: "touch",
        isPrimary: true,
        button: 0,
        buttons: 1,
        bubbles: true,
        cancelable: true,
        clientX,
        clientY,
      }),
    );
    target.dispatchEvent(
      new PointerEvent("pointerup", {
        pointerId: 1,
        pointerType: "touch",
        isPrimary: true,
        button: 0,
        buttons: 0,
        bubbles: true,
        cancelable: true,
        clientX,
        clientY,
      }),
    );
  }, point);
}

async function dispatchCanvasStroke(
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

async function readJoinUrl(displayPage: Page): Promise<string> {
  const joinUrlEl = displayPage.getByTestId("join-url");
  await expect(joinUrlEl).toHaveText(/\/color\/\?s=/);
  const joinUrl = (await joinUrlEl.textContent())?.trim();
  if (!joinUrl) {
    throw new Error("Expected join URL text on display page");
  }
  return joinUrl;
}

const CHOOSER_CARD_LABELS: readonly string[] = [
  "Fish 1",
  "Fish 2",
  "Fish 3",
  "Fish 4",
  "Fish 5",
  "Fish 6",
  "Fish 7",
  "Fish 8",
  "Fish 9",
  "Clownfish",
  "Boxfish",
  "Bumphead parrotfish",
  "Giant cuttlefish",
  "Leaf sheep",
  "Sea bunny",
  "Garden eels",
  "Blue whale",
  "Whale shark",
  "Hammerhead shark",
  "Manta ray",
  "Dolphin",
  "Giant jellyfish",
  "Blacktip reef shark",
  "Mola mola",
  "Tuna",
];

test("AC2: chooser shows twenty-five cards in a 5x5 grid (>= 88x88 px on iPad, >= 56x56 px on phone), fully visible and non-overlapping at all five P3-01 sizes", async ({
  page,
}) => {
  await page.goto(`/color/?s=${CHOOSER_SESSION_ID}&test=1`);
  await expect(page.getByTestId("canvas")).toBeVisible();

  const changeFishButton = page.getByRole("button", { name: "Change fish" });
  await expect(changeFishButton).toBeEnabled();
  await changeFishButton.click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();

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
      overflow.panelOverflowX,
      `${viewport.name}: panel horizontal overflow`,
    ).toBeLessThanOrEqual(0);
    expect(
      overflow.panelOverflowY,
      `${viewport.name}: panel vertical overflow`,
    ).toBeLessThanOrEqual(0);
    expect(
      overflow.gridOverflowX,
      `${viewport.name}: grid horizontal overflow`,
    ).toBeLessThanOrEqual(0);
    expect(
      overflow.gridOverflowY,
      `${viewport.name}: grid vertical overflow`,
    ).toBeLessThanOrEqual(0);

    const minCardSize = viewport.name === "phone portrait" ? 56 : 88;
    const cardBoxes: Box[] = [];
    for (const label of CHOOSER_CARD_LABELS) {
      const card = dialog.getByRole("button", { name: label });
      await expect(card).toBeVisible();
      const box = await card.boundingBox();
      expect(box, `${viewport.name}: ${label} box`).not.toBeNull();
      if (!box) {
        continue;
      }
      expect(
        box.width,
        `${viewport.name}: ${label} width >= ${minCardSize}`,
      ).toBeGreaterThanOrEqual(minCardSize);
      expect(
        box.height,
        `${viewport.name}: ${label} height >= ${minCardSize}`,
      ).toBeGreaterThanOrEqual(minCardSize);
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

      cardBoxes.push({
        label,
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
      });
    }

    expect(cardBoxes).toHaveLength(25);

    // Verify 5x5 layout: five rows of five cards each.
    for (let row = 0; row < 5; row += 1) {
      const r0 = cardBoxes[row * 5];
      const r1 = cardBoxes[row * 5 + 1];
      const r2 = cardBoxes[row * 5 + 2];
      const r3 = cardBoxes[row * 5 + 3];
      const r4 = cardBoxes[row * 5 + 4];
      expect(Math.abs(r1.y - r0.y)).toBeLessThanOrEqual(2);
      expect(Math.abs(r2.y - r0.y)).toBeLessThanOrEqual(2);
      expect(Math.abs(r3.y - r0.y)).toBeLessThanOrEqual(2);
      expect(Math.abs(r4.y - r0.y)).toBeLessThanOrEqual(2);
      expect(r0.x).toBeLessThan(r1.x);
      expect(r1.x).toBeLessThan(r2.x);
      expect(r2.x).toBeLessThan(r3.x);
      expect(r3.x).toBeLessThan(r4.x);
    }
    for (let col = 0; col < 5; col += 1) {
      const c0 = cardBoxes[col];
      const c1 = cardBoxes[col + 5];
      const c2 = cardBoxes[col + 10];
      const c3 = cardBoxes[col + 15];
      const c4 = cardBoxes[col + 20];
      expect(Math.abs(c1.x - c0.x)).toBeLessThanOrEqual(2);
      expect(Math.abs(c2.x - c0.x)).toBeLessThanOrEqual(2);
      expect(Math.abs(c3.x - c0.x)).toBeLessThanOrEqual(2);
      expect(Math.abs(c4.x - c0.x)).toBeLessThanOrEqual(2);
      expect(c0.y).toBeLessThan(c1.y);
      expect(c1.y).toBeLessThan(c2.y);
      expect(c2.y).toBeLessThan(c3.y);
      expect(c3.y).toBeLessThan(c4.y);
    }

    const closeBox = await dialog
      .getByRole("button", { name: "Close" })
      .boundingBox();
    expect(closeBox, `${viewport.name}: Close box`).not.toBeNull();
    const allBoxes: Box[] = closeBox
      ? [
          {
            label: "Close",
            x: closeBox.x,
            y: closeBox.y,
            width: closeBox.width,
            height: closeBox.height,
          },
          ...cardBoxes,
        ]
      : cardBoxes;

    for (let i = 0; i < allBoxes.length; i += 1) {
      for (let j = i + 1; j < allBoxes.length; j += 1) {
        expect(
          boxesOverlap(allBoxes[i], allBoxes[j]),
          `${viewport.name}: "${allBoxes[i].label}" overlaps "${allBoxes[j].label}"`,
        ).toBe(false);
      }
    }
  }
});

test("AC3: each new animal can be filled, sent, and arrives on the display with its own motion", async ({
  context,
  page: displayPage,
}) => {
  test.setTimeout(patient(60_000));

  const colorPage = await context.newPage();
  const colorErrors = collectPageErrors(colorPage);

  try {
    await displayPage.goto("/display/?test=1");
    await displayPage.waitForFunction(() => Boolean(window.__lc?.display));
    expect(
      await displayPage.evaluate(() => window.__lc?.display?.count() ?? -1),
    ).toBe(0);

    const joinUrl = await readJoinUrl(displayPage);
    await colorPage.goto(`${joinUrl}&test=1`);
    await expect(colorPage.getByTestId("canvas")).toBeVisible();
    await colorPage.waitForFunction(() => Boolean(window.__lc?.canvas));

    const changeFishButton = colorPage.getByRole("button", {
      name: "Change fish",
    });
    await expect(changeFishButton).toBeEnabled();

    const arrived: Array<{
      readonly id: string;
      readonly templateId: string;
      readonly motion: string;
    }> = [];
    const seenIds = new Set<string>();

    for (let i = 0; i < NEW_ANIMALS.length; i += 1) {
      const animal = NEW_ANIMALS[i];

      if (i === 0) {
        await changeFishButton.click();
      } else {
        await colorPage.getByRole("button", { name: "Color another" }).click();
      }

      const dialog = colorPage.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: animal.card }).click();
      await expect(dialog).toHaveCount(0);

      await colorPage.waitForFunction(
        () => (window.__lc?.canvas?.regionCount() ?? 0) >= 5,
      );

      await colorPage.getByRole("button", { name: "Fill" }).click();
      await colorPage.getByRole("button", { name: animal.color }).click();
      await dispatchCanvasTap(colorPage, animal.fillPoint);

      const sendButton = colorPage.getByTestId("send");
      await expect(sendButton).toBeEnabled();
      await sendButton.click();
      await expect(colorPage.getByTestId("sent")).toBeVisible();

      const expectedCount = i + 1;
      await expect
        .poll(
          () =>
            displayPage.evaluate(() => window.__lc?.display?.count() ?? -1),
          { timeout: patient(10_000), intervals: [100] },
        )
        .toBe(expectedCount);

      const positions = await displayPage.evaluate(
        () => window.__lc?.display?.positions() ?? [],
      );
      const added = positions.find((pos) => !seenIds.has(pos.id));
      expect(
        added,
        `Expected new display entry for ${animal.templateId}`,
      ).toBeDefined();
      if (!added) {
        continue;
      }
      seenIds.add(added.id);
      expect(added.motion).toBe(animal.motion);
      arrived.push({
        id: added.id,
        templateId: animal.templateId,
        motion: animal.motion,
      });
    }

    // Wait for all five new animals to finish their arrival show and enter swimming.
    await expect
      .poll(
        () =>
          displayPage.evaluate((entries) => {
            const current = window.__lc?.display?.positions() ?? [];
            const byId = new Map(current.map((p) => [p.id, p]));
            return entries.every(
              (entry) => byId.get(entry.id)?.phase === "swimming",
            );
          }, arrived),
        { timeout: patient(20_000), intervals: [150] },
      )
      .toBe(true);

    // Snapshot positions in swimming phase and confirm every animal actively moves.
    const swimStarts = await displayPage.evaluate((entries) => {
      const current = window.__lc?.display?.positions() ?? [];
      const byId = new Map(current.map((p) => [p.id, p]));
      return entries.map((entry) => {
        const pos = byId.get(entry.id);
        return {
          id: entry.id,
          startX: pos?.x ?? 0,
          startY: pos?.y ?? 0,
        };
      });
    }, arrived);

    await expect
      .poll(
        () =>
          displayPage.evaluate((entries) => {
            const current = window.__lc?.display?.positions() ?? [];
            const byId = new Map(current.map((p) => [p.id, p]));
            return entries.every((entry) => {
              const pos = byId.get(entry.id);
              if (!pos) {
                return false;
              }
              return (
                Math.hypot(pos.x - entry.startX, pos.y - entry.startY) > 0.05
              );
            });
          }, swimStarts),
        { timeout: patient(10_000), intervals: [100] },
      )
      .toBe(true);
  } finally {
    await colorPage.close();
  }

  expect(colorErrors).toEqual([]);
});

test("AC4: coloring page is usable immediately while the other twenty-four templates load in the background", async ({
  page,
}) => {
  let releaseOthers!: () => void;
  const othersGate = new Promise<void>((resolve) => {
    releaseOthers = resolve;
  });
  const pendingUrls: string[] = [];

  try {
    await page.route(
      /\/themes\/aquarium\/templates\/(?!fish-basic\.svg$)[^/]+\.svg$/,
      async (route) => {
        pendingUrls.push(route.request().url());
        await othersGate;
        await route.continue();
      },
    );

    await page.goto(`/color/?s=${LAZY_SESSION_ID}&test=1`);

    // First template is ready and paintable while the remaining twenty-four are still in flight.
    await expect(page.getByTestId("canvas")).toBeVisible();
    const changeFishButton = page.getByRole("button", { name: "Change fish" });
    await expect(changeFishButton).toBeVisible();
    await expect(changeFishButton).toBeDisabled();

    await dispatchCanvasStroke(page, [
      { x: 420, y: 460 },
      { x: 520, y: 460 },
      { x: 600, y: 460 },
    ]);
    await expect(page.getByTestId("send")).toBeEnabled();

    await expect.poll(() => pendingUrls.length).toBe(24);

    // Once background templates finish loading, all twenty-five cards appear in the chooser
    // (the first nine keep "Fish 1".."Fish 9" and the newer animals use their names).
    releaseOthers();
    await expect(changeFishButton).toBeEnabled();
    await changeFishButton.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: /^Fish \d+$/ })).toHaveCount(
      9,
    );
  } finally {
    releaseOthers();
  }
});
