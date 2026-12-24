import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { collectPageErrors, expect, test } from "./fixtures";
import { patient } from "./patience";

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

async function readJoinUrl(displayPage: Page): Promise<string> {
  const joinUrlEl = displayPage.getByTestId("join-url");
  await expect(joinUrlEl).toHaveText(/\/color\/\?s=/);
  const joinUrl = (await joinUrlEl.textContent())?.trim();
  if (!joinUrl) {
    throw new Error("Expected join URL text on display page");
  }
  return joinUrl;
}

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

test(
  "AC5: a sea slug that changes direction is turned the other way; garden eels are never mirrored",
  { tag: "@show" },
  async ({ page }) => {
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

test(
  "AC6: with all 25 kinds on the display, L, resize, and clear all work and leave nothing behind",
  { tag: "@show" },
  async ({ page }) => {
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

test(
  "?motion=crawl and ?motion=sway overrides apply on the display",
  { tag: "@show" },
  async ({ page }) => {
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
