import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { collectPageErrors, expect, test } from "./fixtures";
import { patient } from "./patience";

const CHOOSER_SESSION_ID = "91111111-1111-4111-8111-111111111111";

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
  readonly tagName: string;
  readonly fillPoint: CanvasPoint;
}

const VIEWPORTS: readonly ViewportSpec[] = [
  { name: "iPad Pro landscape", width: 1194, height: 834 },
  { name: "iPad Pro portrait", width: 834, height: 1194 },
  { name: "small iPad landscape", width: 1080, height: 700 },
  { name: "small iPad portrait", width: 810, height: 960 },
  { name: "phone portrait", width: 390, height: 720 },
];

const ALL_CARD_LABELS: readonly string[] = [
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

const SEVEN_NEW_ANIMALS: readonly NewAnimalCase[] = [
  {
    card: "Clownfish",
    templateId: "clownfish",
    motion: "swim",
    color: "Orange",
    tagName: "Nemo",
    fillPoint: { x: 560, y: 512 },
  },
  {
    card: "Boxfish",
    templateId: "boxfish",
    motion: "swim",
    color: "Yellow",
    tagName: "Cubey",
    fillPoint: { x: 526, y: 382 },
  },
  {
    card: "Bumphead parrotfish",
    templateId: "parrotfish",
    motion: "swim",
    color: "Teal",
    tagName: "Bumpy",
    fillPoint: { x: 550, y: 512 },
  },
  {
    card: "Giant cuttlefish",
    templateId: "cuttlefish",
    motion: "paddle",
    color: "Purple",
    tagName: "Cuttle",
    fillPoint: { x: 355, y: 455 },
  },
  {
    card: "Leaf sheep",
    templateId: "leaf-sheep",
    motion: "crawl",
    color: "Green",
    tagName: "Leafy",
    fillPoint: { x: 450, y: 620 },
  },
  {
    card: "Sea bunny",
    templateId: "sea-bunny",
    motion: "crawl",
    color: "Pink",
    tagName: "Bunny",
    fillPoint: { x: 516, y: 496 },
  },
  {
    card: "Garden eels",
    templateId: "garden-eels",
    motion: "sway",
    color: "Blue",
    tagName: "Eels",
    fillPoint: { x: 512, y: 830 },
  },
];

const themePath = fileURLToPath(
  new URL("../public/themes/aquarium/theme.json", import.meta.url),
);
const ALL_TEMPLATE_IDS = (
  JSON.parse(readFileSync(themePath, "utf8")) as {
    readonly templates: readonly string[];
  }
).templates;

const TINY_PNG_DATA_URL =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">' +
      '<rect x="16" y="16" width="96" height="96" rx="24" fill="#38bdf8" stroke="#0f172a" stroke-width="6"/>' +
      "</svg>",
  );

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

async function assertChooserLayoutAtAllViewports(
  page: Page,
  modeLabel: string,
): Promise<void> {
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
      `${modeLabel} ${viewport.name}: doc horizontal overflow`,
    ).toBeLessThanOrEqual(overflow.innerWidth);
    expect(
      overflow.docScrollHeight,
      `${modeLabel} ${viewport.name}: doc vertical overflow`,
    ).toBeLessThanOrEqual(overflow.innerHeight);
    expect(
      overflow.panelOverflowX,
      `${modeLabel} ${viewport.name}: panel horizontal overflow`,
    ).toBeLessThanOrEqual(0);
    expect(
      overflow.panelOverflowY,
      `${modeLabel} ${viewport.name}: panel vertical overflow`,
    ).toBeLessThanOrEqual(0);
    expect(
      overflow.gridOverflowX,
      `${modeLabel} ${viewport.name}: grid horizontal overflow`,
    ).toBeLessThanOrEqual(0);
    expect(
      overflow.gridOverflowY,
      `${modeLabel} ${viewport.name}: grid vertical overflow`,
    ).toBeLessThanOrEqual(0);

    const minSize = viewport.name === "phone portrait" ? 56 : 88;
    const cardBoxes: Box[] = [];
    for (const label of ALL_CARD_LABELS) {
      const card = dialog.getByRole("button", { name: label });
      await expect(card).toBeVisible();
      const box = await card.boundingBox();
      expect(box, `${modeLabel} ${viewport.name}: ${label} box`).not.toBeNull();
      if (!box) {
        continue;
      }
      expect(
        box.width,
        `${modeLabel} ${viewport.name}: ${label} width >= ${minSize}`,
      ).toBeGreaterThanOrEqual(minSize);
      expect(
        box.height,
        `${modeLabel} ${viewport.name}: ${label} height >= ${minSize}`,
      ).toBeGreaterThanOrEqual(minSize);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);

      cardBoxes.push({
        label,
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
      });
    }

    expect(cardBoxes).toHaveLength(25);

    for (let row = 0; row < 5; row += 1) {
      const r0 = cardBoxes[row * 5];
      for (let col = 1; col < 5; col += 1) {
        const prev = cardBoxes[row * 5 + col - 1];
        const curr = cardBoxes[row * 5 + col];
        expect(Math.abs(curr.y - r0.y)).toBeLessThanOrEqual(2);
        expect(prev.x).toBeLessThan(curr.x);
      }
    }

    const closeBox = await dialog
      .getByRole("button", { name: "Close" })
      .boundingBox();
    expect(closeBox).not.toBeNull();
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
          `${modeLabel} ${viewport.name}: "${allBoxes[i].label}" overlaps "${allBoxes[j].label}"`,
        ).toBe(false);
      }
    }
  }
}

test("AC3: chooser with 25 cards fits all five P3-01 sizes without overlap or overflow, both modal and after sending", async ({
  page,
}) => {
  await page.goto(`/color/?s=${CHOOSER_SESSION_ID}&test=1`);
  await expect(page.getByTestId("canvas")).toBeVisible();

  const changeFishButton = page.getByRole("button", { name: "Change fish" });
  await expect(changeFishButton).toBeEnabled();
  await changeFishButton.click();

  await assertChooserLayoutAtAllViewports(page, "modal");

  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Paint and send, then open the after-send chooser and verify all five viewports.
  await page.setViewportSize({ width: 1194, height: 834 });
  await dispatchCanvasStroke(page, [
    { x: 420, y: 460 },
    { x: 540, y: 460 },
    { x: 640, y: 460 },
  ]);
  await page.getByTestId("send").click();
  await expect(page.getByTestId("sent")).toBeVisible();
  await page.getByRole("button", { name: "Color another" }).click();

  await assertChooserLayoutAtAllViewports(page, "after-send");
});

test("AC4: each of the seven new animals can be filled, named, sent, and arrives with the right motion and a visible name tag", async ({
  context,
  page: displayPage,
}) => {
  test.setTimeout(patient(90_000));

  const colorPage = await context.newPage();
  const colorErrors = collectPageErrors(colorPage);

  try {
    await displayPage.setViewportSize({ width: 1280, height: 720 });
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

    const seenIds = new Set<string>();
    const arrived: Array<{
      readonly id: string;
      readonly templateId: string;
      readonly motion: string;
      readonly tagName: string;
    }> = [];

    for (let i = 0; i < SEVEN_NEW_ANIMALS.length; i += 1) {
      const animal = SEVEN_NEW_ANIMALS[i];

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

      await colorPage.getByTestId("name-tag").click();
      await colorPage.getByTestId("name-input").fill(animal.tagName);
      await colorPage.getByTestId("name-confirm").click();
      await expect(colorPage.getByTestId("name-tag-value")).toHaveText(
        animal.tagName,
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
      expect(added.name).toBe(animal.tagName);
      arrived.push({
        id: added.id,
        templateId: animal.templateId,
        motion: animal.motion,
        tagName: animal.tagName,
      });
    }

    // Confirm every new animal reaches swimming phase with a visible name tag.
    await expect
      .poll(
        () =>
          displayPage.evaluate((entries) => {
            const current = window.__lc?.display?.positions() ?? [];
            const byId = new Map(current.map((p) => [p.id, p]));
            return entries.every((entry) => {
              const pos = byId.get(entry.id);
              return (
                pos?.phase === "swimming" &&
                pos.name === entry.tagName &&
                pos.nameTag?.visible === true &&
                (pos.nameTag?.opacity ?? 0) > 0.5
              );
            });
          }, arrived),
        { timeout: patient(25_000), intervals: [150] },
      )
      .toBe(true);
  } finally {
    await colorPage.close();
  }

  expect(colorErrors).toEqual([]);
});

test("AC5: a sea slug that changes direction is turned the other way; garden eels are never mirrored", async ({
  page,
}) => {
  test.setTimeout(patient(40_000));

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const slugStart = await page.evaluate(async (imgUrl) => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("Display test hook unavailable");
    }
    const now = new Date().toISOString();
    // Spawn leaf-sheep just inside the left edge heading left so it reverses quickly.
    await display.addDrawing(
      {
        id: "slug-turn-test",
        sessionId: "00000000-0000-4000-8000-000000000001",
        templateId: "leaf-sheep",
        imageUrl: imgUrl,
        createdAt: now,
      },
      {
        x: -8.45,
        z: -2,
        heading: -1,
        speed: 0.35,
        arrival: "instant",
      },
    );
    // Read at once: on a slow machine the slug may have turned before the eels are loaded.
    const slug = display.positions().find((p) => p.id === "slug-turn-test");
    // Spawn garden eels inside the QR area (triggers duck + leftward glide) and mid-tank.
    await display.addDrawing(
      {
        id: "eels-qr-test",
        sessionId: "00000000-0000-4000-8000-000000000001",
        templateId: "garden-eels",
        imageUrl: imgUrl,
        createdAt: now,
      },
      {
        x: 4.8,
        z: 1.5,
        arrival: "instant",
      },
    );
    await display.addDrawing(
      {
        id: "eels-mid-test",
        sessionId: "00000000-0000-4000-8000-000000000001",
        templateId: "garden-eels",
        imageUrl: imgUrl,
        createdAt: now,
      },
      {
        x: -1.5,
        z: -1.0,
        arrival: "instant",
      },
    );
    return slug;
  }, TINY_PNG_DATA_URL);

  expect(slugStart?.motion).toBe("crawl");
  expect(slugStart?.heading).toBe(-1);
  expect(slugStart?.turn ?? 0).toBeLessThan(-0.9);

  // Wait for the sea slug to hit the left wall, reverse to heading +1, and turn around.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const all = window.__lc?.display?.positions() ?? [];
          const slug = all.find((p) => p.id === "slug-turn-test");
          const eelsQr = all.find((p) => p.id === "eels-qr-test");
          const eelsMid = all.find((p) => p.id === "eels-mid-test");
          return {
            slugHeading: slug?.heading ?? 0,
            slugTurn: slug?.turn ?? 0,
            eelsQrTurn: eelsQr?.turn ?? 0,
            eelsMidTurn: eelsMid?.turn ?? 0,
          };
        }),
      { timeout: patient(15_000), intervals: [100] },
    )
    .toMatchObject({
      slugHeading: 1,
      eelsQrTurn: 1,
      eelsMidTurn: 1,
    });

  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const all = window.__lc?.display?.positions() ?? [];
          const slug = all.find((p) => p.id === "slug-turn-test");
          return slug?.turn ?? -1;
        }),
      { timeout: patient(10_000), intervals: [100] },
    )
    .toBeGreaterThan(0.9);

  // Verify the garden eels moved away from the QR card and stayed unmirrored (turn === 1).
  const eelsCheck = await page.evaluate(() => {
    const all = window.__lc?.display?.positions() ?? [];
    const eelsQr = all.find((p) => p.id === "eels-qr-test");
    const eelsMid = all.find((p) => p.id === "eels-mid-test");
    return {
      eelsQrTurn: eelsQr?.turn,
      eelsMidTurn: eelsMid?.turn,
      eelsQrX: eelsQr?.x ?? 99,
      eelsQrMotion: eelsQr?.motion,
    };
  });
  expect(eelsCheck.eelsQrMotion).toBe("sway");
  expect(eelsCheck.eelsQrTurn).toBe(1);
  expect(eelsCheck.eelsMidTurn).toBe(1);
  expect(eelsCheck.eelsQrX).toBeLessThan(4.5);
});

test("AC6: with all 25 kinds on the display, L, resize, and clear all work and leave nothing behind", async ({
  page,
}) => {
  test.setTimeout(patient(60_000));

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const baselineInfo = await page.evaluate(
    () => window.__lc?.display?.rendererInfo(),
  );
  expect(baselineInfo).toBeDefined();

  await page.evaluate(
    async ({ templateIds, imgUrl }) => {
      const display = window.__lc?.display;
      if (!display) {
        throw new Error("Display test hook unavailable");
      }
      const now = new Date().toISOString();
      for (let i = 0; i < templateIds.length; i += 1) {
        const templateId = templateIds[i];
        await display.addDrawing(
          {
            id: `all-25-${templateId}`,
            sessionId: "00000000-0000-4000-8000-000000000002",
            templateId,
            imageUrl: imgUrl,
            createdAt: now,
            ...(i % 2 === 0 ? { name: `Pet ${i + 1}` } : {}),
          },
          { arrival: "instant" },
        );
      }
    },
    { templateIds: ALL_TEMPLATE_IDS, imgUrl: TINY_PNG_DATA_URL },
  );

  expect(
    await page.evaluate(() => window.__lc?.display?.count() ?? -1),
  ).toBe(25);

  // Toggle look with L twice (covers both flat and puffy looks with all 25 animals).
  const initialLook = await page.evaluate(() => window.__lc?.display?.look());
  await page.keyboard.press("l");
  const toggledLook = await page.evaluate(() => window.__lc?.display?.look());
  expect(toggledLook).not.toBe(initialLook);

  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );

  await page.keyboard.press("l");
  expect(await page.evaluate(() => window.__lc?.display?.look())).toBe(
    initialLook,
  );

  // Resize viewport and confirm all 25 animals remain active with finite positions.
  await page.setViewportSize({ width: 834, height: 1194 });
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await page.setViewportSize({ width: 1280, height: 720 });

  const afterResize = await page.evaluate(
    () => window.__lc?.display?.positions() ?? [],
  );
  expect(afterResize).toHaveLength(25);
  for (const pos of afterResize) {
    expect(Number.isFinite(pos.x)).toBe(true);
    expect(Number.isFinite(pos.y)).toBe(true);
    expect(Number.isFinite(pos.z)).toBe(true);
  }

  // Open Settings with S and Clear all animals (confirm tap).
  await page.keyboard.press("s");
  const clearBtn = page.getByTestId("clear-all-animals");
  await expect(clearBtn).toBeVisible();
  await clearBtn.click();
  await expect(clearBtn).toHaveText("Tap again to clear");
  await clearBtn.click();

  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.count() ?? -1), {
      timeout: patient(10_000),
      intervals: [100],
    })
    .toBe(0);

  // Wait for all leaving animations to finish and verify GPU memory returns to baseline.
  await expect
    .poll(
      () => page.evaluate(() => window.__lc?.display?.rendererInfo()),
      { timeout: patient(15_000), intervals: [150] },
    )
    .toEqual(baselineInfo);
});

test("?motion=crawl and ?motion=sway overrides apply on the display", async ({
  page,
}) => {
  for (const motion of ["crawl", "sway"] as const) {
    await page.goto(`/display/?test=1&motion=${motion}`);
    await page.waitForFunction(() => Boolean(window.__lc?.display));

    await page.evaluate(
      async ({ imgUrl, kind }) => {
        await window.__lc?.display?.addDrawing(
          {
            id: `override-${kind}`,
            sessionId: "00000000-0000-4000-8000-000000000003",
            templateId: "fish-basic",
            imageUrl: imgUrl,
            createdAt: new Date().toISOString(),
          },
          { arrival: "instant" },
        );
      },
      { imgUrl: TINY_PNG_DATA_URL, kind: motion },
    );

    const positions = await page.evaluate(
      () => window.__lc?.display?.positions() ?? [],
    );
    expect(positions).toHaveLength(1);
    expect(positions[0]?.motion).toBe(motion);
  }
});
