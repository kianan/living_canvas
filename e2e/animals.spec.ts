import type { Page } from "@playwright/test";
import { collectPageErrors, expect, test } from "./fixtures";
import { patient } from "./patience";

const LAZY_SESSION_ID = "88888888-8888-4888-8888-888888888888";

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

test(
  "AC3: each new animal can be filled, sent, and arrives on the display with its own motion",
  { tag: "@show" },
  async ({ context, page: displayPage }) => {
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
