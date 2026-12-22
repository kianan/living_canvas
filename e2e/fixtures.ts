import { expect, test as base, type Page } from "@playwright/test";

export function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];

  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(`console.error: ${message.text()}`);
    }
  });

  page.on("pageerror", (error) => {
    errors.push(`pageerror: ${error.message || String(error)}`);
  });

  return errors;
}

export const test = base.extend({
  page: async ({ page }, use) => {
    const errors = collectPageErrors(page);
    await use(page);
    const details = errors.join("\n");
    expect(errors, `Unexpected page errors:\n${details}`).toEqual([]);
  },
});

export { expect };
