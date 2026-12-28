import { expect, test } from "./fixtures";

test.use({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
test("deletion and retained data are readable on a phone without JavaScript", async ({
  page,
}) => {
  await page.goto("/privacy/");
  await expect(
    page.getByText(
      "In Settings under Account, “Delete my data” removes your Living Canvas account and its aquariums and drawings, but keeps your Google sign-in details and leaves protected aquariums and their drawings without an owner.",
    ),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});
