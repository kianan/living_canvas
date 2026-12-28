import type { Page } from "@playwright/test";
import type { Drawing } from "../src/shared/types";
import { expect, test } from "./fixtures";
import { patient } from "./patience";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface NamedRect {
  readonly name: string;
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

interface ScreenBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

type FlashWindow = Window & {
  __lcQrFlashSeen?: boolean;
};

type TraceWindow = Window & {
  __lcCornerTrace?: Array<{
    readonly x: number;
    readonly y: number;
    readonly z: number;
  }>;
  __lcCornerTraceActive?: boolean;
};

function rectsOverlap(a: ScreenBox, b: ScreenBox): boolean {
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

async function createSolidFishDataUrl(
  page: Page,
  color = "#f97316",
  size = 128,
): Promise<string> {
  return page.evaluate(
    ({ fill, dim }) => {
      const canvas = document.createElement("canvas");
      canvas.width = dim;
      canvas.height = dim;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("2D context unavailable");
      }
      ctx.clearRect(0, 0, dim, dim);
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.ellipse(
        dim * 0.5,
        dim * 0.5,
        dim * 0.4,
        dim * 0.28,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      return canvas.toDataURL("image/png");
    },
    { fill: color, dim: size },
  );
}

function makeDrawing(
  id: string,
  imageUrl: string,
  options?: { readonly templateId?: string; readonly name?: string },
): Drawing {
  return {
    id,
    sessionId: "550e8400-e29b-41d4-a716-446655440000",
    templateId: options?.templateId ?? "fish-basic",
    imageUrl,
    createdAt: "2026-12-23T00:00:00.000Z",
    ...(options?.name !== undefined ? { name: options.name } : {}),
  };
}

test("AC2: switch and Q hide and show the card, stay hidden after reload (without flashing) and N, and show the current tank when brought back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  const qrCard = page.locator(".qr-card");
  const qr = page.getByTestId("qr");
  const qrLink = page.getByTestId("qr-link");
  const joinUrl = page.getByTestId("join-url");
  const showQrSwitch = page.getByTestId("show-qr");

  const firstSessionId = await getSessionId(page);
  const origin = new URL(page.url()).origin;
  const firstExpectedUrl = `${origin}/color/?s=${firstSessionId}`;

  await expect(qrCard).toBeVisible();
  await expect(qr).toBeVisible();
  await expect(qr).toHaveAttribute("src", /^data:image\/png;base64,/);
  await expect(joinUrl).toBeVisible();
  await expect(joinUrl).toHaveText(firstExpectedUrl);
  const firstQrSrc = (await qr.getAttribute("src")) ?? "";

  // Open menu and verify the Show QR code switch exists, is >= 44 px, on by default,
  // and sits between "Aquarium name" and "Animals stay".
  await page.keyboard.press("s");
  await expect(page.getByTestId("settings-menu")).toBeVisible();
  await expect(
    page.getByRole("switch", { name: "Show QR code" }),
  ).toBeVisible();
  await expect(showQrSwitch).toHaveAttribute("role", "switch");
  await expect(showQrSwitch).toHaveAttribute("aria-checked", "true");

  const orderCheck = await page.evaluate(() => {
    const nameEl = document.querySelector<HTMLElement>(
      '[data-testid="aquarium-name-input"]',
    );
    const switchEl = document.querySelector<HTMLElement>(
      '[data-testid="show-qr"]',
    );
    const stayEl = document.querySelector<HTMLElement>(
      '[data-testid="animals-stay-group"]',
    );
    if (!nameEl || !switchEl || !stayEl) {
      return null;
    }
    const nameRect = nameEl.getBoundingClientRect();
    const switchRect = switchEl.getBoundingClientRect();
    const stayRect = stayEl.getBoundingClientRect();
    return {
      switchHeight: switchRect.height,
      belowName: switchRect.top >= nameRect.bottom - 1,
      aboveStay: switchRect.bottom <= stayRect.top + 1,
    };
  });
  expect(orderCheck).not.toBeNull();
  expect(orderCheck?.switchHeight ?? 0).toBeGreaterThanOrEqual(44);
  expect(orderCheck?.belowName).toBe(true);
  expect(orderCheck?.aboveStay).toBe(true);

  // Switch OFF hides the entire card.
  await showQrSwitch.click();
  await expect(showQrSwitch).toHaveAttribute("aria-checked", "false");
  await expect(qrCard).toBeHidden({ timeout: patient(3_000) });
  await expect(qr).toBeHidden();
  await expect(joinUrl).toBeHidden();
  await expect(qrCard).toHaveCSS("opacity", "0");
  await expect(qrCard).toHaveCSS("visibility", "hidden");
  await expect(qrCard).toHaveCSS("pointer-events", "none");

  const hiddenAttrs = await qrCard.evaluate((el) => ({
    ariaHidden: el.getAttribute("aria-hidden"),
    inert: (el as HTMLElement).inert,
  }));
  expect(hiddenAttrs).toEqual({
    ariaHidden: "true",
    inert: true,
  });

  // Switch ON brings the card back.
  await showQrSwitch.click();
  await expect(showQrSwitch).toHaveAttribute("aria-checked", "true");
  await expect(qrCard).toBeVisible({ timeout: patient(3_000) });
  await expect(qr).toBeVisible();
  await expect(joinUrl).toBeVisible();

  // Close menu and toggle with Q while the menu is closed.
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-menu")).toBeHidden();

  await page.keyboard.press("q");
  await expect(qrCard).toBeHidden({ timeout: patient(3_000) });

  // Switch in the menu stays in sync with Q.
  await page.keyboard.press("s");
  await expect(showQrSwitch).toHaveAttribute("aria-checked", "false");
  await page.keyboard.press("Escape");

  // Reload: card must stay hidden and must not flash up while loading.
  await page.addInitScript(() => {
    const win = window as FlashWindow;
    win.__lcQrFlashSeen = false;
    const checkCard = (): void => {
      const el = document.querySelector<HTMLElement>(".qr-card");
      if (!el) {
        return;
      }
      const style = getComputedStyle(el);
      if (style.opacity !== "0" || style.visibility !== "hidden") {
        win.__lcQrFlashSeen = true;
      }
    };
    const observer = new MutationObserver(() => {
      checkCard();
    });
    observer.observe(document, { childList: true, subtree: true });
    document.addEventListener("DOMContentLoaded", checkCard);
    window.addEventListener("load", () => {
      checkCard();
      observer.disconnect();
    });
  });

  await page.reload();
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  expect(
    await page.evaluate(() => (window as FlashWindow).__lcQrFlashSeen),
  ).toBe(false);
  await expect(qrCard).toBeHidden();
  await expect(qr).toBeHidden();
  await expect(joinUrl).toBeHidden();

  // Pressing N starts a new tank while keeping the card hidden, and keeps URL/QR up to date.
  await page.keyboard.press("n");
  await expect(page.locator("#app")).not.toHaveAttribute(
    "data-session-id",
    firstSessionId,
  );
  const secondSessionId = await getSessionId(page);
  const secondExpectedUrl = `${origin}/color/?s=${secondSessionId}`;

  await expect(qrCard).toBeHidden();
  await expect(joinUrl).toHaveText(secondExpectedUrl);
  await expect(joinUrl).toHaveAttribute("href", secondExpectedUrl);
  await expect(qrLink).toHaveAttribute("href", secondExpectedUrl);
  await expect(qr).not.toHaveAttribute("src", firstQrSrc);
  await expect(qr).toHaveAttribute("src", /^data:image\/png;base64,/);

  // Showing the card again with Q reveals the current tank's address and QR code.
  await page.keyboard.press("Q");
  await expect(qrCard).toBeVisible({ timeout: patient(3_000) });
  await expect(qr).toBeVisible();
  await expect(joinUrl).toBeVisible();
  await expect(joinUrl).toHaveText(secondExpectedUrl);
  await expect(joinUrl).toHaveAttribute("href", secondExpectedUrl);
  await expect(qrLink).toHaveAttribute("href", secondExpectedUrl);
});

test(
  "AC3: typing Queen as the aquarium name does not hide the card",
  { tag: "@show" },
  async ({ page }) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  const h1 = page.getByRole("heading", { level: 1 });
  const qrCard = page.locator(".qr-card");
  const nameInput = page.getByTestId("aquarium-name-input");
  const showQrSwitch = page.getByTestId("show-qr");

  await expect(qrCard).toBeVisible();

  await page.keyboard.press("s");
  await expect(page.getByTestId("settings-menu")).toBeVisible();
  await nameInput.click();
  await page.keyboard.type("Queen");

  await expect(h1).toHaveText("Queen");
  await expect(showQrSwitch).toHaveAttribute("aria-checked", "true");
  await expect(qrCard).toBeVisible();

  await page.keyboard.type(" q");
  await expect(h1).toHaveText("Queen q");
  await expect(showQrSwitch).toHaveAttribute("aria-checked", "true");

  // Wait past the 0.3 s fade duration to confirm the card stayed fully visible.
  await page.waitForTimeout(400);
  await expect(qrCard).toBeVisible();
  const cardOpacity = await qrCard.evaluate((el) => getComputedStyle(el).opacity);
  expect(cardOpacity).toBe("1");
});

test("AC4: a drawing sent while the card is hidden arrives", async ({
  page,
}) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  const sessionId = await getSessionId(page);
  const qrCard = page.locator(".qr-card");
  const fishUrl = await createSolidFishDataUrl(page, "#22c55e", 64);
  const pngBase64 = fishUrl.slice("data:image/png;base64,".length);

  await page.keyboard.press("q");
  await expect(qrCard).toBeHidden({ timeout: patient(3_000) });

  await page.evaluate(
    async ({ sid, b64 }) => {
      const transport = window.__lc?.transport;
      if (!transport) {
        throw new Error("window.__lc.transport is not registered");
      }
      const binary = atob(b64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: "image/png" });
      await transport.submit(sid, blob, {
        id: "hidden-qr-arrival-1",
        templateId: "fish-basic",
        name: "Finn",
      });
    },
    { sid: sessionId, b64: pngBase64 },
  );

  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.ids() ?? []), {
      timeout: patient(5_000),
    })
    .toEqual(["hidden-qr-arrival-1"]);

  await expect(qrCard).toBeHidden();
});

test(
  "AC5: hidden card link cannot be reached with Tab; an animal and its name can use the corner and leave smoothly when the card returns",
  { tag: "@show" },
  async ({ page }) => {
  test.setTimeout(patient(45_000));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  const qrCard = page.locator(".qr-card");
  await expect(qrCard).toBeVisible();

  const qrBox = await qrCard.evaluate((el): ScreenBox => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  });
  expect(qrBox.right - qrBox.left).toBeGreaterThan(100);
  expect(qrBox.bottom - qrBox.top).toBeGreaterThan(100);

  // Hide the QR card with Q.
  await page.keyboard.press("q");
  await expect(qrCard).toBeHidden({ timeout: patient(3_000) });

  // Pressing Tab repeatedly must never land focus inside the hidden QR card.
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press("Tab");
    const focusedInsideQr = await page.evaluate(() => {
      const active = document.activeElement;
      return active instanceof Element && active.closest(".qr-card") !== null;
    });
    expect(focusedInsideQr).toBe(false);
  }

  // Spawn a named animal directly in the bottom-right corner where the QR card was.
  const fishUrl = await createSolidFishDataUrl(page, "#f97316", 128);
  await page.evaluate(
    async ({ drawing, box }) => {
      const display = window.__lc?.display;
      if (!display) {
        throw new Error("window.__lc.display is not registered");
      }
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const z = 1.4;
      const pxPerUnit =
        vh / (2 * (10 - z) * Math.tan((50 * Math.PI) / 360));
      const targetScreenX = box.left + (box.right - box.left) * 0.25;
      const targetScreenY = box.top + 55;
      const x = (targetScreenX - vw * 0.5) / pxPerUnit;
      const y = (vh * 0.5 - targetScreenY) / pxPerUnit;

      await display.addDrawing(drawing, {
        x,
        y,
        z,
        heading: 1,
        speed: 0.7,
        bobAmplitude: 0.06,
        arrival: "instant",
      });
    },
    {
      drawing: makeDrawing("corner-fish", fishUrl, { name: "Corner" }),
      box: qrBox,
    },
  );

  // Let a few frames run while hidden: both animal and name tag stay inside the former QR corner.
  await page.waitForTimeout(300);
  const whileHidden = await page.evaluate(() => {
    const pos = window.__lc?.display
      ?.positions()
      .find((p) => p.id === "corner-fish");
    return pos ?? null;
  });

  expect(whileHidden).not.toBeNull();
  expect(whileHidden?.z ?? -10).toBeGreaterThanOrEqual(-1.0);
  if (!whileHidden || !whileHidden.nameTag) {
    throw new Error("Expected corner-fish with a nameTag while QR is hidden");
  }
  const animalBoxHidden: ScreenBox = {
    left: whileHidden.screenX - whileHidden.screenWidth / 2,
    top: whileHidden.screenY - whileHidden.screenHeight / 2,
    right: whileHidden.screenX + whileHidden.screenWidth / 2,
    bottom: whileHidden.screenY + whileHidden.screenHeight / 2,
  };
  const tagBoxHidden: ScreenBox = {
    left: whileHidden.nameTag.x - whileHidden.nameTag.width / 2,
    top: whileHidden.nameTag.y - whileHidden.nameTag.height / 2,
    right: whileHidden.nameTag.x + whileHidden.nameTag.width / 2,
    bottom: whileHidden.nameTag.y + whileHidden.nameTag.height / 2,
  };
  expect(rectsOverlap(animalBoxHidden, qrBox)).toBe(true);
  expect(whileHidden.nameTag.visible).toBe(true);
  expect(rectsOverlap(tagBoxHidden, qrBox)).toBe(true);

  // Record every animation frame as the QR card comes back to confirm no sudden jump.
  await page.evaluate(() => {
    const win = window as TraceWindow;
    win.__lcCornerTrace = [];
    win.__lcCornerTraceActive = true;
    const sample = (): void => {
      if (!win.__lcCornerTraceActive) {
        return;
      }
      const pos = window.__lc?.display
        ?.positions()
        .find((p) => p.id === "corner-fish");
      if (pos) {
        win.__lcCornerTrace?.push({ x: pos.x, y: pos.y, z: pos.z });
      }
      window.requestAnimationFrame(sample);
    };
    window.requestAnimationFrame(sample);
  });

  // Bring the QR card back with Q.
  await page.keyboard.press("q");
  await expect(qrCard).toBeVisible({ timeout: patient(3_000) });

  // Animal leaves the front QR area and its name tag no longer overlaps the QR card.
  await expect
    .poll(
      async () => {
        const pos = await page.evaluate(() =>
          window.__lc?.display
            ?.positions()
            .find((p) => p.id === "corner-fish"),
        );
        if (!pos) {
          return false;
        }
        const animalBox: ScreenBox = {
          left: pos.screenX - pos.screenWidth / 2,
          top: pos.screenY - pos.screenHeight / 2,
          right: pos.screenX + pos.screenWidth / 2,
          bottom: pos.screenY + pos.screenHeight / 2,
        };
        const animalCleared = pos.z < -1.0 || !rectsOverlap(animalBox, qrBox);
        const tag = pos.nameTag;
        const tagCleared =
          !tag ||
          !tag.visible ||
          !rectsOverlap(
            {
              left: tag.x - tag.width / 2,
              top: tag.y - tag.height / 2,
              right: tag.x + tag.width / 2,
              bottom: tag.y + tag.height / 2,
            },
            qrBox,
          );
        return animalCleared && tagCleared;
      },
      { timeout: patient(6_000), intervals: [80] },
    )
    .toBe(true);

  const trace = await page.evaluate(() => {
    const win = window as TraceWindow;
    win.__lcCornerTraceActive = false;
    return win.__lcCornerTrace ?? [];
  });
  expect(trace.length).toBeGreaterThan(2);
  for (let i = 1; i < trace.length; i += 1) {
    const prev = trace[i - 1];
    const curr = trace[i];
    const stepDist = Math.hypot(
      curr.x - prev.x,
      curr.y - prev.y,
      curr.z - prev.z,
    );
    expect(stepDist).toBeLessThan(1.0);
  }
});

test("AC6: nothing in the menu is cut off or scrolled, and nothing overlaps at 1280x720 and 1024x768 with card shown and hidden", async ({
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

    for (const cardShown of [true, false]) {
      const label = `${vp.width}x${vp.height} (${cardShown ? "QR shown" : "QR hidden"})`;
      if (cardShown) {
        await expect(page.locator(".qr-card")).toBeVisible();
      } else {
        await page.getByTestId("show-qr").click();
        await expect(page.locator(".qr-card")).toBeHidden({
          timeout: patient(3_000),
        });
      }

      const layout = await page.evaluate(
        ({ controlIds, includeQr }) => {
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
          if (includeQr) {
            overlaySpecs.push({ name: "qr-card", selector: ".qr-card" });
          }

          const overlays: NamedRect[] = overlaySpecs.map(
            ({ name, selector }) => {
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
            },
          );

          return {
            scrollHeight: menuEl.scrollHeight,
            clientHeight: menuEl.clientHeight,
            menuRect,
            controls,
            overlays,
          };
        },
        { controlIds: [...menuControlTestIds], includeQr: cardShown },
      );

      // Menu fits without vertical scrolling.
      expect(
        layout.scrollHeight,
        `${label}: menu fits without scrolling`,
      ).toBeLessThanOrEqual(layout.clientHeight + 1);

      // Every control is >= 44 px tall, completely inside the menu and viewport, and non-overlapping.
      for (const ctrl of layout.controls) {
        expect(ctrl.width, `${label} ${ctrl.name} width`).toBeGreaterThan(0);
        expect(
          ctrl.height,
          `${label} ${ctrl.name} height >= 44`,
        ).toBeGreaterThanOrEqual(44);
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

      // Every visible overlay stays inside the viewport and does not overlap any other overlay.
      for (const rect of layout.overlays) {
        expect(rect.left, `${label} ${rect.name} left`).toBeGreaterThanOrEqual(
          0,
        );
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

    await page.evaluate(() => {
      window.localStorage.clear();
    });
  }
});

test("hides and shows at once under prefers-reduced-motion and works when localStorage is blocked", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("Storage blocked", "SecurityError");
      },
    });
  });

  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  const qrCard = page.locator(".qr-card");
  await expect(qrCard).toBeVisible();

  await page.keyboard.press("q");
  const immediateHidden = await qrCard.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      opacity: style.opacity,
      visibility: style.visibility,
      transitionDuration: style.transitionDuration,
    };
  });
  expect(immediateHidden).toEqual({
    opacity: "0",
    visibility: "hidden",
    transitionDuration: "0s",
  });

  await page.keyboard.press("q");
  const immediateShown = await qrCard.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      opacity: style.opacity,
      visibility: style.visibility,
    };
  });
  expect(immediateShown).toEqual({
    opacity: "1",
    visibility: "visible",
  });
});
