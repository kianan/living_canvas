import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const THEME_PATH = fileURLToPath(
  new URL("../public/themes/aquarium/theme.json", import.meta.url),
);

/** The test hooks the color page registers on `?test=1` (see src/shared/testHooks.ts). */
interface ColorTestHooks {
  readonly canvas?: { readonly ready: Promise<void> };
  readonly loadTemplate?: (templateId: string) => Promise<void>;
}

type HookWindow = Window & { __lc?: ColorTestHooks };

async function loadTemplate(page: Page, templateId: string): Promise<void> {
  await page.evaluate(async (id) => {
    await (window as HookWindow).__lc?.loadTemplate?.(id);
  }, templateId);
}

interface ThemeFile {
  readonly sentMessages: Record<string, string>;
}

async function readSentMessages(): Promise<Record<string, string>> {
  const theme = JSON.parse(await readFile(THEME_PATH, "utf8")) as ThemeFile;
  return theme.sentMessages;
}

async function openColorPage(page: Page): Promise<void> {
  await page.goto(`/color/?s=${randomUUID()}&test=1`);
  await expect(page.getByTestId("canvas")).toBeVisible();
  await expect(page.getByTestId("change-fish")).toBeEnabled();
  await page.evaluate(async () => {
    await (window as HookWindow).__lc?.canvas?.ready;
  });
}

/** Sweeps the brush over the visible part of the canvas; paint is clipped to the animal. */
async function scribble(page: Page): Promise<void> {
  const surface = page.getByTestId("canvas");
  await surface.scrollIntoViewIfNeeded();
  const box = await surface.boundingBox();
  const viewport = page.viewportSize();
  if (!box || !viewport) throw new Error("canvas or viewport not available");

  const left = Math.max(box.x, 0) + box.width * 0.1;
  const right = Math.min(box.x + box.width, viewport.width) - box.width * 0.1;
  const top = Math.max(box.y, 0) + box.height * 0.1;
  const bottom = Math.min(box.y + box.height, viewport.height) - box.height * 0.1;

  const rows = 9;
  for (let row = 0; row <= rows; row += 1) {
    const y = top + ((bottom - top) * row) / rows;
    await page.mouse.move(left, y);
    await page.mouse.down();
    await page.mouse.move(right, y, { steps: 8 });
    await page.mouse.up();
  }
}

async function colorAndSend(page: Page): Promise<void> {
  await scribble(page);
  const send = page.getByTestId("send");
  await expect(send).toBeEnabled();
  await send.click();
  await expect(page.getByTestId("sent")).toBeVisible();
}

async function waitForGoodbyeToFinish(page: Page): Promise<void> {
  await expect(page.getByTestId("goodbye")).toHaveCount(0, { timeout: 10_000 });
}

test("the sent message is the sentence of the animal that was sent", async ({
  page,
}) => {
  const sentMessages = await readSentMessages();
  await openColorPage(page);

  await loadTemplate(page, "crab");
  await colorAndSend(page);
  await expect(page.getByTestId("sent")).toHaveText(
    "Your crab is walking! 🦀",
  );
  expect(sentMessages["crab"]).toBe("Your crab is walking! 🦀");

  await page.getByRole("button", { name: "Color another" }).click();
  await page
    .getByTestId("fish-chooser")
    .getByRole("button", { name: "Garden eels" })
    .click();
  await colorAndSend(page);
  await expect(page.getByTestId("sent")).toHaveText(
    "Your garden eels are waving! 👋",
  );

  await page.getByRole("button", { name: "Color another" }).click();
  await page
    .getByTestId("fish-chooser")
    .getByRole("button", { name: "Fish 1", exact: true })
    .click();
  await colorAndSend(page);
  await expect(page.getByTestId("sent")).toHaveText(
    "Your fish is swimming! 🐟",
  );
});

const SCREENS = [
  { name: "phone", width: 390, height: 720 },
  { name: "iPad portrait", width: 834, height: 1194 },
  { name: "iPad landscape", width: 1194, height: 834 },
] as const;

for (const screen of SCREENS) {
  test(`the longest sentence fits its card on a ${screen.name}`, async ({
    page,
  }) => {
    const sentMessages = await readSentMessages();
    const [longestId, longest] = Object.entries(sentMessages).reduce((a, b) =>
      b[1].length > a[1].length ? b : a,
    );

    await page.setViewportSize({ width: screen.width, height: screen.height });
    await openColorPage(page);
    await loadTemplate(page, longestId);
    await colorAndSend(page);

    const message = page.getByTestId("sent");
    await expect(message).toHaveText(longest);
    await waitForGoodbyeToFinish(page);

    const button = page.getByRole("button", { name: "Color another" });
    await expect(button).toBeVisible();

    const fit = await message.evaluate((el) => {
      const card = el.closest(".sent-card");
      if (!(card instanceof HTMLElement)) return null;
      const m = el.getBoundingClientRect();
      const c = card.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      const text = range.getBoundingClientRect();
      return {
        messageScrollFits:
          el.scrollWidth <= el.clientWidth + 1 &&
          el.scrollHeight <= el.clientHeight + 1,
        textInsideMessage:
          text.left >= m.left - 1 &&
          text.right <= m.right + 1 &&
          text.top >= m.top - 1 &&
          text.bottom <= m.bottom + 1,
        messageInsideCard:
          m.left >= c.left - 1 &&
          m.right <= c.right + 1 &&
          m.top >= c.top - 1 &&
          m.bottom <= c.bottom + 1,
      };
    });
    expect(fit).toEqual({
      messageScrollFits: true,
      textInsideMessage: true,
      messageInsideCard: true,
    });

    const buttonBox = await button.boundingBox();
    const cardBox = await page.locator(".sent-card").boundingBox();
    const overlayBox = await page.locator(".sent-overlay").boundingBox();
    if (!buttonBox || !cardBox || !overlayBox) {
      throw new Error("sent card layout not available");
    }
    const inside = (
      inner: { x: number; y: number; width: number; height: number },
      outer: { x: number; y: number; width: number; height: number },
    ): boolean =>
      inner.x >= outer.x - 1 &&
      inner.y >= outer.y - 1 &&
      inner.x + inner.width <= outer.x + outer.width + 1 &&
      inner.y + inner.height <= outer.y + outer.height + 1;

    expect(inside(buttonBox, cardBox)).toBe(true);
    expect(inside(cardBox, overlayBox)).toBe(true);
    expect(
      inside(buttonBox, {
        x: 0,
        y: 0,
        width: screen.width,
        height: screen.height,
      }),
    ).toBe(true);
  });
}
