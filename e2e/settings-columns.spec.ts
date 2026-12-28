import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function openDisplay(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto("/display/?test=1");
  await expect(page.getByTestId("qr")).toHaveAttribute("src", /^data:image/);
}

async function openSettings(page: Page, width: number, height: number) {
  await openDisplay(page, width, height);
  await page.keyboard.press("s");
  const menu = page.getByTestId("settings-menu");
  await expect(menu).toBeVisible();
  return menu;
}

async function box(locator: Locator) {
  const bounds = await locator.boundingBox();
  if (!bounds) throw new Error(`Missing bounds for ${locator}`);
  return {
    ...bounds,
    right: bounds.x + bounds.width,
    bottom: bounds.y + bounds.height,
  };
}

for (const [width, height] of [
  [1180, 688],
  [1024, 768],
  [1280, 720],
] as const) {
  test(`guest settings are centered in two columns at ${width}x${height}`, async ({
    page,
  }) => {
    const menu = await openSettings(page, width, height);
    const bounds = await box(menu);
    await expect(menu).toBeInViewport({ ratio: 1 });
    expect(Math.abs(bounds.x - (width - bounds.right))).toBeLessThanOrEqual(2);
    expect(Math.abs(bounds.y - (height - bounds.bottom))).toBeLessThanOrEqual(2);

    const controls = menu.locator(
      "button:visible, input:visible, select:visible",
    );
    await expect(menu.getByTestId("show-qr")).toBeInViewport({ ratio: 1 });
    for (const control of await controls.all()) {
      await expect(control).toBeInViewport({ ratio: 1 });
    }
    const name = await box(menu.getByTestId("aquarium-name-input"));
    const clear = await box(menu.getByTestId("clear-all-animals"));
    expect(name.right).toBeLessThan(clear.x);

    const left = await box(menu.locator(".settings-menu-column").first());
    const protect = await box(menu.getByTestId("protect"));
    expect(left.right - protect.right).toBeGreaterThanOrEqual(16);
  });
}

for (const [width, height] of [
  [1180, 688],
  [820, 1050],
  [390, 760],
] as const) {
  test(`close button has equal top and right margins at ${width}x${height}`, async ({
    page,
  }) => {
    const menu = await openSettings(page, width, height);
    const bounds = await box(menu);
    const close = await box(menu.getByTestId("settings-close"));
    const top = close.y - bounds.y;
    const right = bounds.right - close.right;
    expect(Math.abs(top - right)).toBeLessThanOrEqual(1);
  });
}

for (const [width, height] of [
  [390, 760],
  [844, 390],
] as const) {
  test(`title and close button stay in view at ${width}x${height}`, async ({
    page,
  }) => {
    const menu = await openSettings(page, width, height);
    const clear = menu.getByTestId("clear-all-animals");
    await clear.scrollIntoViewIfNeeded();
    await expect(clear).toBeInViewport({ ratio: 1 });
    await expect(menu.locator(".settings-menu-title")).toBeInViewport({
      ratio: 1,
    });
    await expect(menu.getByTestId("settings-close")).toBeInViewport({ ratio: 1 });
    await page.getByTestId("settings-close").click();
    await expect(menu).toBeHidden();
  });
}

test("phone settings stack without sideways scrolling", async ({ page }) => {
  const menu = await openSettings(page, 390, 760);
  const columns = menu.locator(".settings-menu-column");
  const first = await box(columns.first());
  const second = await box(columns.last());
  expect(second.y).toBeGreaterThanOrEqual(first.bottom);
  expect(second.x).toBe(first.x);
  for (const area of [menu, menu.locator(".settings-menu-columns")]) {
    expect(
      await area.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
  }
});

test("Down from close visits the left column before the right", async ({ page }) => {
  const menu = await openSettings(page, 1180, 688);
  await menu.getByTestId("settings-close").focus();
  const columns = menu.locator(".settings-menu-column");
  for (const column of [columns.first(), columns.last()]) {
    const controls = column.locator(
      "button:enabled:visible, input:enabled:visible, select:enabled:visible",
    );
    expect(await controls.count()).toBeGreaterThan(0);
    for (const control of await controls.all()) {
      await page.keyboard.press("ArrowDown");
      await expect(control).toBeFocused();
    }
  }
});

test("Escape, close and outside click return focus to settings", async ({ page }) => {
  await openDisplay(page, 1180, 688);
  const menu = page.getByTestId("settings-menu");
  const gear = page.getByTestId("settings-button");
  await page.mouse.move(100, 100);
  await gear.focus();
  await expect(gear).toBeFocused();
  await page.keyboard.press("s");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(gear).toBeFocused();

  await page.keyboard.press("s");
  await menu.getByTestId("settings-close").click();
  await expect(menu).toBeHidden();
  await expect(gear).toBeFocused();

  await page.keyboard.press("s");
  await expect(menu).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(menu).toBeHidden();
  await expect(gear).toBeFocused();
});

test.describe("guest settings with Account", () => {
  // Only the cloud build includes Account. Use Playwright's fake API server.
  test.use({ baseURL: "http://localhost:4274" });

  for (const [width, height] of [
    [390, 760],
    [390, 600],
    [844, 390],
    [1180, 688],
  ] as const) {
    test(`guest controls and labels do not overlap at ${width}x${height}`, async ({
      page,
    }) => {
      const menu = await openSettings(page, width, height);
      await expect(
        menu.getByRole("heading", { name: "Account" }),
      ).toBeVisible();
      await expect(
        menu.getByRole("button", { name: "Sign in with Google" }),
      ).toBeEnabled();

      const area = menu.locator(".settings-menu-columns");
      for (const end of ["top", "bottom"] as const) {
        await area.evaluate((el, edge) => {
          el.scrollTop = edge === "top" ? 0 : el.scrollHeight;
        }, end);
        const overlaps = await menu.evaluate((root) => {
          const area = root.querySelector(".settings-menu-columns")!;
          const clip = area.getBoundingClientRect();
          // Account is an h3 with settings-label. Clip scrolling items only,
          // since the header and close button stay above the scroll area.
          const items = Array.from(
            root.querySelectorAll<HTMLElement>(
              "button, input, .settings-label, .settings-menu-title",
            ),
          ).map((el) => {
            const rect = el.getBoundingClientRect();
            const scrolling = area.contains(el);
            return {
              name: el.dataset.testid ?? el.textContent,
              left: rect.left,
              right: rect.right,
              top: scrolling ? Math.max(rect.top, clip.top) : rect.top,
              bottom: scrolling
                ? Math.min(rect.bottom, clip.bottom)
                : rect.bottom,
            };
          });
          const collisions: string[] = [];
          for (const [index, a] of items.entries()) {
            for (const b of items.slice(index + 1)) {
              if (
                Math.max(a.left, b.left) < Math.min(a.right, b.right) &&
                Math.max(a.top, b.top) < Math.min(a.bottom, b.bottom)
              ) {
                collisions.push(`${a.name} overlaps ${b.name}`);
              }
            }
          }
          return collisions;
        });
        expect.soft(overlaps, end).toEqual([]);
      }

      const clear = menu.getByTestId("clear-all-animals");
      if (width === 390 || width === 844) {
        const columns = menu.locator(".settings-menu-column");
        await expect(columns).toHaveCount(2);
        for (const column of await columns.all()) {
          const overflow = await column.evaluate(
            (el) => el.scrollHeight - el.clientHeight,
          );
          expect(overflow).toBeLessThanOrEqual(0);
        }
        const remaining = await area.evaluate(
          (el) => el.scrollHeight - el.clientHeight - el.scrollTop,
        );
        expect(Math.abs(remaining)).toBeLessThanOrEqual(1);
        await expect(clear).toBeInViewport({ ratio: 1 });
      } else {
        const hour = await box(menu.getByTestId("animals-stay-60"));
        expect(
          Math.abs((await box(clear)).bottom - hour.bottom),
        ).toBeLessThanOrEqual(2);
      }
    });
  }
});
