import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { patient } from "./patience";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const VALID_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";

const PROTECTED_MESSAGE_TEXT =
  "This aquarium is protected. You can change that in Settings.";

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

async function getSessionId(page: Page): Promise<string> {
  const app = page.locator("#app");
  await expect(app).toHaveAttribute("data-session-id", UUID_REGEX);
  const sessionId = await app.getAttribute("data-session-id");
  if (!sessionId) {
    throw new Error("Expected #app[data-session-id]");
  }
  return sessionId;
}

async function openMenu(page: Page): Promise<void> {
  await page.keyboard.press("s");
  await expect(page.getByTestId("settings-menu")).toBeVisible();
}

async function ready(page: Page): Promise<void> {
  await page.waitForFunction(
    () => Boolean(window.__lc?.display && window.__lc?.transport),
    undefined,
    { timeout: patient(10_000) },
  );
}

async function submitDrawing(
  page: Page,
  sessionId: string,
  id: string,
): Promise<void> {
  await page.evaluate(
    async ({ sid, b64, drawingId }) => {
      const transport = window.__lc?.transport;
      if (!transport) {
        throw new Error("window.__lc.transport is not registered");
      }
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      await transport.submit(sid, new Blob([bytes], { type: "image/png" }), {
        id: drawingId,
        templateId: "fish-basic",
      });
    },
    { sid: sessionId, b64: VALID_PNG_BASE64, drawingId: id },
  );
}

test("protecting blocks N and clear, shows the message, and stays after a reload", async ({
  page,
}) => {
  await page.goto("/display/?test=1");
  await ready(page);

  const sessionId = await getSessionId(page);
  const protectSwitch = page.getByTestId("protect");
  const clearButton = page.getByTestId("clear-all-animals");
  const protectedMessage = page.getByTestId("protected-message");

  await openMenu(page);

  // The switch sits directly under "Show QR code" and is off by default.
  await expect(
    page.getByRole("switch", { name: "Protect this aquarium" }),
  ).toBeVisible();
  await expect(protectSwitch).toHaveAttribute("role", "switch");
  await expect(protectSwitch).toHaveAttribute("aria-checked", "false");
  await expect(clearButton).toBeEnabled();
  await expect(clearButton).toHaveText("Clear all animals");

  const order = await page.evaluate(() => {
    const showQrEl = document.querySelector<HTMLElement>(
      '[data-testid="show-qr"]',
    );
    const protectEl = document.querySelector<HTMLElement>(
      '[data-testid="protect"]',
    );
    const stayEl = document.querySelector<HTMLElement>(
      '[data-testid="animals-stay-group"]',
    );
    if (!showQrEl || !protectEl || !stayEl) {
      return null;
    }
    const showQrRect = showQrEl.getBoundingClientRect();
    const protectRect = protectEl.getBoundingClientRect();
    const stayRect = stayEl.getBoundingClientRect();
    return {
      protectHeight: protectRect.height,
      belowShowQr: protectRect.top >= showQrRect.bottom - 1,
      aboveStay: protectRect.bottom <= stayRect.top + 1,
    };
  });
  expect(order).not.toBeNull();
  expect(order?.protectHeight ?? 0).toBeGreaterThanOrEqual(48);
  expect(order?.belowShowQr).toBe(true);
  expect(order?.aboveStay).toBe(true);

  // One tap turns protection on.
  await protectSwitch.click();
  await expect(protectSwitch).toHaveAttribute("aria-checked", "true");
  await expect(
    await page.evaluate(() =>
      JSON.parse(window.localStorage.getItem("lc.protect") ?? "null"),
    ),
  ).toEqual({ protect: true });

  // Clear is disabled and keeps its name.
  await expect(clearButton).toBeDisabled();
  await expect(clearButton).toHaveText("Clear all animals");

  // N starts no new tank and shows the message.
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-menu")).toBeHidden();
  await page.keyboard.press("n");
  await expect(page.locator("#app")).toHaveAttribute(
    "data-session-id",
    sessionId,
  );
  await expect(protectedMessage).toBeVisible();
  await expect(protectedMessage).toHaveAttribute("role", "status");
  await expect(protectedMessage).toHaveText(PROTECTED_MESSAGE_TEXT);

  // The message goes away again on its own.
  await expect(protectedMessage).toBeHidden({ timeout: patient(6_000) });

  // Both protections still hold after a reload.
  await page.reload();
  await ready(page);
  await expect(page.locator("#app")).toHaveAttribute(
    "data-session-id",
    sessionId,
  );
  await openMenu(page);
  await expect(protectSwitch).toHaveAttribute("aria-checked", "true");
  await expect(clearButton).toBeDisabled();
  await expect(clearButton).toHaveText("Clear all animals");
  await page.keyboard.press("Escape");
  await page.keyboard.press("n");
  await expect(page.locator("#app")).toHaveAttribute(
    "data-session-id",
    sessionId,
  );
  await expect(protectedMessage).toBeVisible();
  await expect(protectedMessage).toHaveText(PROTECTED_MESSAGE_TEXT);
});

test("one tap keeps protection, two taps end it, and then N starts a new tank", async ({
  page,
}) => {
  await page.goto("/display/?test=1");
  await ready(page);

  const sessionId = await getSessionId(page);
  const protectSwitch = page.getByTestId("protect");
  const clearButton = page.getByTestId("clear-all-animals");

  await openMenu(page);
  await protectSwitch.click();
  await expect(protectSwitch).toHaveAttribute("aria-checked", "true");

  // The first tap to turn protection off only asks for confirmation.
  await protectSwitch.click();
  await expect(protectSwitch).toContainText("Tap again to unprotect");
  await expect(protectSwitch).toHaveAttribute("aria-checked", "true");
  await expect(clearButton).toBeDisabled();
  await expect(clearButton).toHaveText("Clear all animals");

  // The second tap ends the protection.
  await protectSwitch.click();
  await expect(protectSwitch).toHaveAttribute("aria-checked", "false");
  await expect(protectSwitch).toHaveText("Protect this aquarium");
  await expect(clearButton).toBeEnabled();
  await expect(clearButton).toHaveText("Clear all animals");

  // Now N starts a new tank again.
  await page.keyboard.press("Escape");
  await page.keyboard.press("n");
  await expect(page.locator("#app")).not.toHaveAttribute(
    "data-session-id",
    sessionId,
  );
  await expect(page.locator("#app")).toHaveAttribute(
    "data-session-id",
    UUID_REGEX,
  );
});

test("the unprotect confirmation expires and protection stays on until two taps", async ({
  page,
}) => {
  await page.goto("/display/?test=1");
  await ready(page);

  const sessionId = await getSessionId(page);
  const protectSwitch = page.getByTestId("protect");

  await openMenu(page);
  await protectSwitch.click();
  await expect(protectSwitch).toHaveAttribute("aria-checked", "true");

  await protectSwitch.click();
  await expect(protectSwitch).toContainText("Tap again to unprotect");
  await expect(protectSwitch).toHaveAttribute("aria-checked", "true");

  // Wait for the label to revert on its own; protection must still be on.
  await expect(protectSwitch).toHaveText("Protect this aquarium", {
    timeout: patient(6_000),
  });
  await expect(protectSwitch).toHaveAttribute("aria-checked", "true");

  // Two fresh taps still end the protection.
  await protectSwitch.click();
  await expect(protectSwitch).toContainText("Tap again to unprotect");
  await protectSwitch.click();
  await expect(protectSwitch).toHaveAttribute("aria-checked", "false");

  await page.keyboard.press("Escape");
  await page.keyboard.press("n");
  await expect(page.locator("#app")).not.toHaveAttribute(
    "data-session-id",
    sessionId,
  );
});

test("a drawing sent to a protected aquarium arrives", async ({ page }) => {
  await page.goto("/display/?test=1");
  await ready(page);

  const sessionId = await getSessionId(page);
  await openMenu(page);
  await page.getByTestId("protect").click();
  await expect(page.getByTestId("protect")).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-menu")).toBeHidden();

  await submitDrawing(page, sessionId, "protected-arrival-1");

  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.ids() ?? []), {
      timeout: patient(5_000),
    })
    .toEqual(["protected-arrival-1"]);
});

test("Protect turns off a half-finished Clear without clearing", async ({
  page,
}) => {
  await page.goto("/display/?test=1");
  await ready(page);

  const sessionId = await getSessionId(page);
  await submitDrawing(page, sessionId, "protect-cancel-1");
  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.ids() ?? []), {
      timeout: patient(5_000),
    })
    .toEqual(["protect-cancel-1"]);

  await openMenu(page);
  const clearButton = page.getByTestId("clear-all-animals");
  await expect(clearButton).toHaveText("Clear all animals");
  await expect(clearButton).toBeEnabled();

  // One press arms the confirmation.
  await clearButton.click();
  await expect(clearButton).toHaveText("Tap again to clear");

  // Turning on Protect cancels the unfinished clear: the button keeps its
  // name, stays disabled, and the animal is still there.
  await page.getByTestId("protect").click();
  await expect(page.getByTestId("protect")).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(clearButton).toHaveText("Clear all animals");
  await expect(clearButton).toBeDisabled();
  expect(
    await page.evaluate(() => window.__lc?.display?.ids() ?? []),
  ).toEqual(["protect-cancel-1"]);
});

test("the whole menu is visible without scrolling and nothing overlaps at 1280x720 and 1024x768", async ({
  page,
}) => {
  const viewports = [
    { width: 1280, height: 720 },
    { width: 1024, height: 768 },
  ] as const;

  const menuControlTestIds = [
    "settings-close",
    "aquarium-name-input",
    "show-qr",
    "protect",
    "animals-stay-full",
    "animals-stay-5",
    "animals-stay-15",
    "animals-stay-30",
    "animals-stay-60",
    "clear-all-animals",
  ] as const;

  for (const vp of viewports) {
    await page.setViewportSize(vp);
    await page.goto("/display/?test=1&stats=1");
    await ready(page);

    await openMenu(page);
    await page
      .getByTestId("aquarium-name-input")
      .fill("Captain Nemo's Tropical Lagoon");
    await page.mouse.move(240, 240);
    await expect(page.getByTestId("settings-button")).toBeVisible();
    await expect(page.getByTestId("stats-panel")).toBeVisible();
    await expect(page.getByTestId("qr")).toBeVisible();

    const layout = await page.evaluate((controlIds) => {
      const menuEl = document.querySelector<HTMLElement>(
        '[data-testid="settings-menu"]',
      );
      if (!menuEl) {
        throw new Error("Missing settings-menu");
      }
      const menuRectRaw = menuEl.getBoundingClientRect();
      const menuRect: NamedRect = {
        name: "settings-menu",
        left: menuRectRaw.left,
        top: menuRectRaw.top,
        right: menuRectRaw.right,
        bottom: menuRectRaw.bottom,
        width: menuRectRaw.width,
        height: menuRectRaw.height,
      };

      const controls: NamedRect[] = controlIds.map((id) => {
        const el = document.querySelector<HTMLElement>(
          `[data-testid="${id}"]`,
        );
        if (!el) {
          throw new Error(`Missing control: ${id}`);
        }
        const r = el.getBoundingClientRect();
        return {
          name: id,
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        };
      });

      const overlaySpecs: Array<{ name: string; selector: string }> = [
        { name: "h1", selector: "h1" },
        { name: "theme-title", selector: '[data-testid="theme-title"]' },
        { name: "qr-card", selector: ".qr-card" },
        { name: "stats-panel", selector: '[data-testid="stats-panel"]' },
        {
          name: "settings-button",
          selector: '[data-testid="settings-button"]',
        },
        {
          name: "settings-menu",
          selector: '[data-testid="settings-menu"]',
        },
      ];

      const overlays: NamedRect[] = overlaySpecs.map(({ name, selector }) => {
        const el = document.querySelector<HTMLElement>(selector);
        if (!el) {
          throw new Error(`Missing overlay: ${name}`);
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

      const protectRect = controls.find((c) => c.name === "protect");
      const showQrRect = controls.find((c) => c.name === "show-qr");
      return {
        scrollHeight: menuEl.scrollHeight,
        clientHeight: menuEl.clientHeight,
        menuRect,
        controls,
        overlays,
        protectBelowShowQr:
          protectRect !== undefined &&
          showQrRect !== undefined &&
          protectRect.top >= showQrRect.bottom - 1,
      };
    }, [...menuControlTestIds]);

    const label = `${vp.width}x${vp.height}`;
    expect(layout.protectBelowShowQr, `${label}: protect under Show QR`).toBe(
      true,
    );
    expect(
      layout.scrollHeight,
      `${label}: menu fits without scrolling`,
    ).toBeLessThanOrEqual(layout.clientHeight + 1);

    for (const ctrl of layout.controls) {
      expect(ctrl.width, `${label} ${ctrl.name} width`).toBeGreaterThan(0);
      // Switches, the name field, and Clear are 48 px high by design;
      // the close button and stay options use the existing 44 px minimum.
      const minHeight = ["protect", "show-qr"].includes(ctrl.name)
        ? 48
        : 44;
      expect(
        ctrl.height,
        `${label} ${ctrl.name} height >= ${minHeight}`,
      ).toBeGreaterThanOrEqual(minHeight);
      expect(
        ctrl.left,
        `${label} ${ctrl.name} left inside menu`,
      ).toBeGreaterThanOrEqual(layout.menuRect.left - 1);
      expect(
        ctrl.right,
        `${label} ${ctrl.name} right inside menu`,
      ).toBeLessThanOrEqual(layout.menuRect.right + 1);
      expect(
        ctrl.top,
        `${label} ${ctrl.name} top inside menu`,
      ).toBeGreaterThanOrEqual(layout.menuRect.top - 1);
      expect(
        ctrl.bottom,
        `${label} ${ctrl.name} bottom inside menu`,
      ).toBeLessThanOrEqual(layout.menuRect.bottom + 1);
    }

    for (let i = 0; i < layout.controls.length; i += 1) {
      for (let j = i + 1; j < layout.controls.length; j += 1) {
        const a = layout.controls[i];
        const b = layout.controls[j];
        expect(
          rectsOverlap(a, b),
          `${label}: menu control ${a.name} overlaps ${b.name}`,
        ).toBe(false);
      }
    }

    for (const rect of layout.overlays) {
      expect(rect.left, `${label} ${rect.name} left`).toBeGreaterThanOrEqual(0);
      expect(rect.top, `${label} ${rect.name} top`).toBeGreaterThanOrEqual(0);
      expect(rect.right, `${label} ${rect.name} right`).toBeLessThanOrEqual(
        vp.width,
      );
      expect(rect.bottom, `${label} ${rect.name} bottom`).toBeLessThanOrEqual(
        vp.height,
      );
    }

    for (let i = 0; i < layout.overlays.length; i += 1) {
      for (let j = i + 1; j < layout.overlays.length; j += 1) {
        const a = layout.overlays[i];
        const b = layout.overlays[j];
        // The centered menu lies on top of the other overlays.
        if (a.name === "settings-menu" || b.name === "settings-menu") {
          continue;
        }
        expect(
          rectsOverlap(a, b),
          `${label}: overlay ${a.name} overlaps ${b.name}`,
        ).toBe(false);
      }
    }
  }
});
