import { expect, test } from "@playwright/test";
import { collectPageErrors } from "./fixtures";

test("collects console.error and uncaught page errors", async ({ page }) => {
  await page.setContent("<!doctype html><html><body></body></html>");
  const errors = collectPageErrors(page);
  expect(errors).toEqual([]);

  await page.evaluate(() => {
    console.error("simulated console error");
    setTimeout(() => {
      throw new Error("simulated uncaught error");
    }, 0);
  });

  const hasError = (prefix: string, text: string): boolean =>
    errors.some((entry) => entry.startsWith(prefix) && entry.includes(text));

  await expect
    .poll(() => ({
      consoleError: hasError("console.error:", "simulated console error"),
      pageError: hasError("pageerror:", "simulated uncaught error"),
    }))
    .toEqual({ consoleError: true, pageError: true });
});
