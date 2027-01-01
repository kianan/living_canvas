import type { Drawing } from "../src/shared/types";
import { expect, test } from "./fixtures";
import { patient } from "./patience";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const VALID_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";

function makeDrawing(id: string): Drawing {
  return {
    id,
    sessionId: "550e8400-e29b-41d4-a716-446655440000",
    templateId: "fish-basic",
    imageUrl: VALID_PNG_DATA_URL,
    createdAt: "2026-12-23T00:00:00.000Z",
  };
}

interface NamedRect {
  readonly name: string;
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

function rectsOverlap(a: NamedRect, b: NamedRect): boolean {
  return (
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  );
}

test("AC1: clicking the address and QR code opens the tank's coloring page in a new tab and follows N", async ({
  context,
  page,
}) => {
  await page.goto("/display/");

  const app = page.locator("#app");
  const joinUrl = page.getByTestId("join-url");
  const qrLink = page.getByTestId("qr-link");
  const qr = page.getByTestId("qr");

  await expect(app).toHaveAttribute("data-session-id", UUID_REGEX);
  const firstId = await app.getAttribute("data-session-id");
  if (!firstId) {
    throw new Error("Expected initial data-session-id");
  }

  const origin = new URL(page.url()).origin;
  const firstExpectedUrl = `${origin}/color/?s=${firstId}`;

  await expect(joinUrl).toHaveText(firstExpectedUrl);
  await expect(joinUrl).toHaveAttribute("href", firstExpectedUrl);
  await expect(joinUrl).toHaveAttribute("target", "_blank");
  await expect(joinUrl).toHaveAttribute("rel", "noopener");
  await expect(qrLink).toHaveAttribute("href", firstExpectedUrl);
  await expect(qrLink).toHaveAttribute("target", "_blank");
  await expect(qrLink).toHaveAttribute("rel", "noopener");
  await expect(qr).toHaveAttribute("src", /^data:image\/png;base64,/);

  // Clicking the address opens this tank's coloring page in a new tab.
  const [urlPopup] = await Promise.all([
    context.waitForEvent("page"),
    joinUrl.click(),
  ]);
  await urlPopup.waitForLoadState("domcontentloaded");
  expect(urlPopup.url()).toBe(firstExpectedUrl);
  await expect(urlPopup.getByTestId("scan-message")).toHaveCount(0);
  await expect(urlPopup.getByTestId("canvas")).toBeVisible();
  await urlPopup.close();

  // Clicking the QR picture opens the same coloring page in a new tab.
  const [qrPopup] = await Promise.all([
    context.waitForEvent("page"),
    qr.click(),
  ]);
  await qrPopup.waitForLoadState("domcontentloaded");
  expect(qrPopup.url()).toBe(firstExpectedUrl);
  await expect(qrPopup.getByTestId("scan-message")).toHaveCount(0);
  await qrPopup.close();

  // Pressing N updates both links to the new tank.
  await page.keyboard.press("n");
  await expect(app).not.toHaveAttribute("data-session-id", firstId);
  await expect(app).toHaveAttribute("data-session-id", UUID_REGEX);

  const secondId = await app.getAttribute("data-session-id");
  if (!secondId) {
    throw new Error("Expected second data-session-id");
  }
  const secondExpectedUrl = `${origin}/color/?s=${secondId}`;

  await expect(joinUrl).toHaveText(secondExpectedUrl);
  await expect(joinUrl).toHaveAttribute("href", secondExpectedUrl);
  await expect(qrLink).toHaveAttribute("href", secondExpectedUrl);

  const [nextUrlPopup] = await Promise.all([
    context.waitForEvent("page"),
    joinUrl.click(),
  ]);
  await nextUrlPopup.waitForLoadState("domcontentloaded");
  expect(nextUrlPopup.url()).toBe(secondExpectedUrl);
  await expect(nextUrlPopup.getByTestId("scan-message")).toHaveCount(0);
  await nextUrlPopup.close();

  const [nextQrPopup] = await Promise.all([
    context.waitForEvent("page"),
    qr.click(),
  ]);
  await nextQrPopup.waitForLoadState("domcontentloaded");
  expect(nextQrPopup.url()).toBe(secondExpectedUrl);
  await expect(nextQrPopup.getByTestId("scan-message")).toHaveCount(0);
  await nextQrPopup.close();
});

test(
  "AC2: gear starts hidden, appears on mouse move and disappears ~3 s later, stays while menu is open, and appears on tap",
  { tag: "@show" },
  async ({ page }) => {
  test.setTimeout(patient(45_000));
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  const gear = page.getByTestId("settings-button");
  const menu = page.getByTestId("settings-menu");

  // Gear isn't visible at first and cannot be tapped.
  await expect(gear).toBeHidden();
  const initialStyle = await gear.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      visibility: style.visibility,
      pointerEvents: style.pointerEvents,
    };
  });
  expect(initialStyle).toEqual({
    visibility: "hidden",
    pointerEvents: "none",
  });

  // Mouse movement reveals the 48 px Settings gear button.
  await page.mouse.move(240, 240);
  const shownAt = Date.now();
  await expect(gear).toBeVisible();
  await expect(page.getByRole("button", { name: "Settings" })).toBeVisible();

  const gearBox = await gear.boundingBox();
  expect(gearBox).not.toBeNull();
  expect(Math.round(gearBox?.width ?? 0)).toBe(48);
  expect(Math.round(gearBox?.height ?? 0)).toBe(48);

  // Without movement, it disappears about 3 s later.
  await expect(gear).toBeHidden({ timeout: patient(6_000) });
  expect(Date.now() - shownAt).toBeGreaterThanOrEqual(2_500);

  // Move mouse, open menu, and confirm gear stays visible longer than 3 s while menu is open.
  await page.mouse.move(260, 260);
  await expect(gear).toBeVisible();
  await gear.click();
  await expect(menu).toBeVisible();

  await page.waitForTimeout(3_500);
  await expect(menu).toBeVisible();
  await expect(gear).toBeVisible();

  // Close menu, wait for gear to hide again, then tap on the aquarium to reveal it.
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(gear).toBeHidden({ timeout: patient(6_000) });

  await page.evaluate(() => {
    const canvas = document.querySelector<HTMLElement>(
      '[data-testid="aquarium-canvas"]',
    );
    if (!canvas) {
      throw new Error("Expected aquarium canvas");
    }
    canvas.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        pointerType: "touch",
        clientX: 200,
        clientY: 200,
      }),
    );
  });

  await expect(gear).toBeVisible();
  await expect(gear).toBeHidden({ timeout: patient(6_000) });
});

test("AC3: open and close with button, S, Escape, click outside, and X; focus returns and aquarium keeps moving", async ({
  page,
}) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  const gear = page.getByTestId("settings-button");
  const menu = page.getByTestId("settings-menu");
  const closeButton = page.getByTestId("settings-close");
  const nameInput = page.getByTestId("aquarium-name-input");
  const joinUrl = page.getByTestId("join-url");

  // Add a fish so we can verify the aquarium keeps moving behind the open menu.
  const initialX = await page.evaluate(async (drawing) => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("window.__lc.display is not registered");
    }
    await display.addDrawing(drawing);
    const pos = display.positions()[0];
    if (!pos) {
      throw new Error("Expected fish position");
    }
    return pos.x;
  }, makeDrawing("menu-mover-1"));

  // 1. Open and close with the gear button.
  await page.mouse.move(240, 240);
  await expect(gear).toBeVisible();
  await gear.click();
  await expect(menu).toBeVisible();
  await expect(menu.locator(":focus")).toHaveCount(1);

  // Fish keeps swimming while the menu is open.
  await expect
    .poll(
      () =>
        page.evaluate(() => window.__lc?.display?.positions()[0]?.x ?? null),
      { timeout: patient(5_000) },
    )
    .not.toBe(initialX);

  await gear.click();
  await expect(menu).toBeHidden();
  await expect(gear).toBeFocused();

  // 2. Open and close with S; focus moves in and returns to previous element.
  await joinUrl.focus();
  await expect(joinUrl).toBeFocused();
  await page.keyboard.press("s");
  await expect(menu).toBeVisible();
  await expect(menu.locator(":focus")).toHaveCount(1);
  await page.keyboard.press("S");
  await expect(menu).toBeHidden();
  await expect(joinUrl).toBeFocused();

  // 3. Close with Escape (even while focus is inside the text field); focus returns.
  await page.keyboard.press("s");
  await expect(menu).toBeVisible();
  await nameInput.focus();
  await expect(nameInput).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(joinUrl).toBeFocused();

  // 4. Close with a click outside; focus returns.
  await page.mouse.move(240, 240);
  await expect(gear).toBeVisible();
  await gear.click();
  await expect(menu).toBeVisible();
  await expect(menu.locator(":focus")).toHaveCount(1);
  // The centered menu keeps a 16 px margin, so (8, 8) is outside it
  // at every viewport size.
  await page.mouse.click(8, 8);
  await expect(menu).toBeHidden();
  await expect(gear).toBeFocused();

  // 5. Close with the X button; focus returns.
  await gear.click();
  await expect(menu).toBeVisible();
  await expect(menu.locator(":focus")).toHaveCount(1);
  await closeButton.click();
  await expect(menu).toBeHidden();
  await expect(gear).toBeFocused();
});

test("AC4: typing Nemo's Lagoon FNLS updates title without triggering shortcuts, persists across reload and N, and clears back to Aquarium", async ({
  page,
}) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  const app = page.locator("#app");
  const h1 = page.getByRole("heading", { level: 1 });
  const themeTitle = page.getByTestId("theme-title");
  const menu = page.getByTestId("settings-menu");
  const nameInput = page.getByTestId("aquarium-name-input");

  await expect(app).toHaveAttribute("data-session-id", UUID_REGEX);
  const initialSessionId = await app.getAttribute("data-session-id");
  if (!initialSessionId) {
    throw new Error("Expected initial data-session-id");
  }
  expect(await page.evaluate(() => window.__lc?.display?.look())).toBe("flat");

  await expect(h1).toHaveText("Aquarium");
  await expect(themeTitle).toHaveText("Aquarium");

  // Open settings and type into the aquarium name field using real keystrokes.
  await page.keyboard.press("s");
  await expect(menu).toBeVisible();
  await expect(nameInput).toHaveAttribute("autocomplete", "off");
  await expect(nameInput).toHaveAttribute("data-lpignore", "true");
  await nameInput.click();
  await page.keyboard.type("Nemo's Lagoon FNLS");

  // Shortcuts F, N, L, S did not fire while typing.
  await expect(menu).toBeVisible();
  await expect(app).toHaveAttribute("data-session-id", initialSessionId);
  expect(await page.evaluate(() => window.__lc?.display?.look())).toBe("flat");
  await expect(h1).toHaveText("Nemo's Lagoon FNLS");
  await expect(themeTitle).toHaveText("Aquarium");

  // Reloading keeps the custom aquarium name.
  await page.reload();
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });
  await expect(h1).toHaveText("Nemo's Lagoon FNLS");
  await expect(themeTitle).toHaveText("Aquarium");

  // Starting a new tank with N keeps the custom aquarium name.
  await page.keyboard.press("n");
  await expect(app).not.toHaveAttribute("data-session-id", initialSessionId);
  await expect(h1).toHaveText("Nemo's Lagoon FNLS");
  await expect(themeTitle).toHaveText("Aquarium");

  // Emptying the name field brings "Aquarium" back immediately and after reload.
  await page.keyboard.press("s");
  await expect(menu).toBeVisible();
  await expect(nameInput).toHaveValue("Nemo's Lagoon FNLS");
  await nameInput.fill("");
  await expect(h1).toHaveText("Aquarium");
  await expect(themeTitle).toHaveText("Aquarium");

  await page.reload();
  await expect(h1).toHaveText("Aquarium");
  await expect(themeTitle).toHaveText("Aquarium");
});

test("AC5: <b>x</b> as an aquarium name is shown literally", async ({ page }) => {
  await page.goto("/display/");

  const h1 = page.getByRole("heading", { level: 1 });
  const nameInput = page.getByTestId("aquarium-name-input");

  await page.keyboard.press("s");
  await nameInput.fill("<b>x</b>");

  await expect(h1).toHaveText("<b>x</b>");
  await expect(h1.locator("b")).toHaveCount(0);

  await page.reload();
  await expect(h1).toHaveText("<b>x</b>");
  await expect(h1.locator("b")).toHaveCount(0);
});

test("display and settings work without error when localStorage is blocked", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("Storage blocked", "SecurityError");
      },
    });
  });

  await page.goto("/display/");

  const h1 = page.getByRole("heading", { level: 1 });
  await expect(h1).toHaveText("Aquarium");

  await page.keyboard.press("s");
  await expect(page.getByTestId("settings-menu")).toBeVisible();
  await page.getByTestId("aquarium-name-input").fill("Blocked Storage Reef");
  await expect(h1).toHaveText("Blocked Storage Reef");
});

test("AC7: nothing overlaps at 1920x1080, 1280x720, and 1024x768 with ?stats=1 and open menu", async ({
  page,
}) => {
  const viewports = [
    { width: 1920, height: 1080 },
    { width: 1280, height: 720 },
    { width: 1024, height: 768 },
  ] as const;

  for (const vp of viewports) {
    await page.setViewportSize(vp);
    await page.goto("/display/?test=1&stats=1");
    await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
      timeout: patient(10_000),
    });

    await page.keyboard.press("s");
    await expect(page.getByTestId("settings-menu")).toBeVisible();
    await page
      .getByTestId("aquarium-name-input")
      .fill("Captain Nemo's Tropical Lagoon");
    await page.mouse.move(240, 240);

    await expect(page.getByTestId("settings-button")).toBeVisible();
    await expect(page.getByTestId("stats-panel")).toBeVisible();
    await expect(page.getByTestId("qr")).toBeVisible();

    const layout = await page.evaluate(() => {
      const items: Array<{ name: string; selector: string }> = [
        { name: "h1", selector: "h1" },
        { name: "theme-title", selector: '[data-testid="theme-title"]' },
        { name: "qr-card", selector: ".qr-card" },
        { name: "stats-panel", selector: '[data-testid="stats-panel"]' },
        {
          name: "settings-button",
          selector: '[data-testid="settings-button"]',
        },
        { name: "settings-menu", selector: '[data-testid="settings-menu"]' },
      ];

      const rects: NamedRect[] = items.map(({ name, selector }) => {
        const el = document.querySelector<HTMLElement>(selector);
        if (!el) {
          throw new Error(`Missing element: ${name}`);
        }
        const r = el.getBoundingClientRect();
        return {
          name,
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        };
      });

      const closeEl = document.querySelector<HTMLElement>(
        '[data-testid="settings-close"]',
      );
      const inputEl = document.querySelector<HTMLElement>(
        '[data-testid="aquarium-name-input"]',
      );

      return {
        rects,
        closeHeight: closeEl?.getBoundingClientRect().height ?? 0,
        inputHeight: inputEl?.getBoundingClientRect().height ?? 0,
      };
    });

    // Controls inside the settings menu are at least 44 px tall.
    expect(
      layout.closeHeight,
      `${vp.width}x${vp.height} close button height`,
    ).toBeGreaterThanOrEqual(44);
    expect(
      layout.inputHeight,
      `${vp.width}x${vp.height} aquarium name input height`,
    ).toBeGreaterThanOrEqual(44);

    // Every UI overlay stays inside the viewport.
    for (const rect of layout.rects) {
      expect(rect.width, `${vp.width}x${vp.height} ${rect.name}`).toBeGreaterThan(
        0,
      );
      expect(
        rect.height,
        `${vp.width}x${vp.height} ${rect.name}`,
      ).toBeGreaterThan(0);
      expect(
        rect.left,
        `${vp.width}x${vp.height} ${rect.name} left`,
      ).toBeGreaterThanOrEqual(0);
      expect(
        rect.top,
        `${vp.width}x${vp.height} ${rect.name} top`,
      ).toBeGreaterThanOrEqual(0);
      expect(
        rect.right,
        `${vp.width}x${vp.height} ${rect.name} right`,
      ).toBeLessThanOrEqual(vp.width);
      expect(
        rect.bottom,
        `${vp.width}x${vp.height} ${rect.name} bottom`,
      ).toBeLessThanOrEqual(vp.height);
    }

    // No pair of overlays overlaps, except pairs involving the centered
    // settings menu, which lies on top of the other overlays.
    for (let i = 0; i < layout.rects.length; i += 1) {
      for (let j = i + 1; j < layout.rects.length; j += 1) {
        const a = layout.rects[i];
        const b = layout.rects[j];
        if (a.name === "settings-menu" || b.name === "settings-menu") {
          continue;
        }
        expect(
          rectsOverlap(a, b),
          `${vp.width}x${vp.height}: ${a.name} overlaps ${b.name}`,
        ).toBe(false);
      }
    }
  }
});
