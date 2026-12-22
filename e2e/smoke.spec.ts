import { PAGES } from "../src/shared/pages";
import { expect, test } from "./fixtures";

const ROUTES = [
  { path: "/", heading: "Living Canvas" },
  { path: PAGES.color.path, heading: PAGES.color.heading },
  { path: PAGES.display.path, heading: PAGES.display.heading },
] as const;

for (const route of ROUTES) {
  test(`${route.path} loads and shows its heading`, async ({ page }) => {
    const response = await page.goto(route.path);
    expect(response?.ok()).toBe(true);
    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toHaveText(route.heading);
  });
}
