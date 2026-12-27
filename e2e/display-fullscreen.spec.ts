import { expect, test } from "./fixtures";

test.skip(
  ({ browserName }) => browserName !== "chromium",
  "Desktop fullscreen",
);

test.describe("Touch settings", () => {
  test.use({ hasTouch: true });

  test("tapping the action enters and exits real fullscreen and closes settings", async ({
    page,
  }) => {
    await page.goto("/display/");
    const gear = page.getByTestId("settings-button");
    const menu = page.getByTestId("settings-menu");
    const fullscreen = menu.getByTestId("fullscreen");
    const isFullscreen = () =>
      page.evaluate(
        () => document.fullscreenElement === document.documentElement,
      );

    await expect(gear).toHaveCount(1);
    await page.touchscreen.tap(240, 240);
    await gear.tap();
    await expect(fullscreen).toHaveText("Full screen");
    await fullscreen.tap();
    await expect.poll(isFullscreen).toBe(true);
    await expect(menu).toBeHidden();

    await page.keyboard.press("s");
    await expect(fullscreen).toHaveText("Exit full screen");
    await fullscreen.tap();
    await expect
      .poll(() => page.evaluate(() => document.fullscreenElement === null))
      .toBe(true);
    await expect(menu).toBeHidden();

    await page.keyboard.press("s");
    await expect(fullscreen).toBeVisible();
    await expect(fullscreen).toHaveText("Full screen");
  });
});

test("the label follows the F shortcut and browser exit, and the remote can activate the action", async ({
  page,
}) => {
  await page.goto("/display/");
  const gear = page.getByTestId("settings-button");
  const menu = page.getByTestId("settings-menu");
  const fullscreen = menu.getByTestId("fullscreen");
  const isFullscreen = () =>
    page.evaluate(
      () => document.fullscreenElement === document.documentElement,
    );

  await expect(gear).toHaveCount(1);
  await page.keyboard.press("f");
  await expect.poll(isFullscreen).toBe(true);

  await page.keyboard.press("ArrowDown");
  await expect(gear).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(fullscreen).toBeVisible();
  await expect(fullscreen).toHaveText("Exit full screen");

  // This uses the same fullscreenchange event as leaving fullscreen with Esc.
  await page.evaluate(() => document.exitFullscreen());
  await expect(fullscreen).toHaveText("Full screen");

  await page.keyboard.press("ArrowUp");
  await expect(menu.getByTestId("clear-all-animals")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(fullscreen).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(fullscreen).not.toBeFocused();
  await page.keyboard.press("Tab");
  await expect(fullscreen).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(isFullscreen).toBe(true);
  await expect(menu).toBeHidden();
});

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
]) {
  test(`the fullscreen action fits above Clear all animals at ${viewport.width}×${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("/display/");
    const menu = page.getByTestId("settings-menu");
    const fullscreen = menu.getByTestId("fullscreen");
    await expect(menu).toHaveCount(1);
    await page.keyboard.press("s");
    await expect(fullscreen).toBeVisible();

    const buttons = menu.locator("button");
    await expect(buttons.last()).toHaveText("Clear all animals");
    await expect(
      menu.locator('button:has(+ [data-testid="clear-all-animals"])'),
    ).toHaveAttribute("data-testid", "fullscreen");

    const layout = await menu.evaluate((el) => {
      const button = el.querySelector('[data-testid="fullscreen"]');
      if (!button) {
        throw new Error("Missing fullscreen button");
      }
      const bounds = el.getBoundingClientRect();
      const action = button.getBoundingClientRect();
      const controls = Array.from(
        el.querySelectorAll("h2, label, .settings-label, input, button"),
      ).filter((control) => control !== button);
      return {
        scrolls:
          el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth,
        actionFits:
          action.top >= bounds.top &&
          action.left >= bounds.left &&
          action.bottom <= bounds.bottom &&
          action.right <= bounds.right,
        overlaps: controls.some((control) => {
          const rect = control.getBoundingClientRect();
          return (
            action.left < rect.right &&
            action.right > rect.left &&
            action.top < rect.bottom &&
            action.bottom > rect.top
          );
        }),
        buttonsAreAtLeast48px: Array.from(el.querySelectorAll("button")).every(
          (button) => button.getBoundingClientRect().height >= 48,
        ),
      };
    });

    expect(layout).toEqual({
      scrolls: false,
      actionFits: true,
      overlaps: false,
      buttonsAreAtLeast48px: true,
    });
  });
}
