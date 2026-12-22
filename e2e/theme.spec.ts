import { PAGES } from "../src/shared/pages";
import { expect, test } from "./fixtures";

const APP_PAGES = [PAGES.color, PAGES.display] as const;

for (const appPage of APP_PAGES) {
  test(`${appPage.path} shows "Aquarium" in theme-title`, async ({ page }) => {
    const response = await page.goto(appPage.path);
    expect(response?.ok()).toBe(true);
    await expect(page.getByTestId("theme-title")).toHaveText("Aquarium");
  });

  test(`${appPage.path} shows fallback message when theme manifest is missing templates`, async ({
    page,
  }) => {
    await page.route("**/themes/aquarium/theme.json", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          name: "aquarium",
          title: "Aquarium",
          background: {
            top: "#1b7fbd",
            bottom: "#08294d",
          },
          maxOnScreen: 30,
          motion: "swim",
        }),
      });
    });

    const response = await page.goto(appPage.path);
    expect(response?.ok()).toBe(true);
    await expect(page.getByTestId("theme-title")).toHaveText(
      "Could not load the theme",
    );
  });
}
