import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const sessionId = "44444444-1111-4111-8111-333333333333";

test.beforeEach(async ({ page }) => {
  await page.goto(`/color/?s=${sessionId}&test=1`);
  await expect(page.getByTestId("change-fish")).toBeEnabled();
});

test("Surprise me closes Change fish and shows a different species", async ({
  page,
}) => {
  const title = page.getByTestId("species-title");
  await expect(title).toHaveText("Fish");
  await page.getByTestId("change-fish").click();
  const dialog = page.getByTestId("fish-chooser");
  const surprise = dialog.getByTestId("surprise-me");
  await expect(surprise).toHaveAccessibleName("Surprise me");
  await surprise.click();
  await expect(dialog).toHaveCount(0);
  await expect(title).toBeVisible();
  await expect(title).toHaveText(/\S/);
  await expect(title).not.toHaveText("Fish");
});

async function colorAndSend(page: Page) {
  const send = page.getByTestId("send");
  await expect(send).toBeDisabled();
  await page.getByTestId("canvas").click();
  await expect(send).toBeEnabled();
  await send.click();
  await expect(page.getByTestId("sent")).toBeVisible();
}

test("Color another lets a child color and send the surprise animal", async ({
  page,
}) => {
  await colorAndSend(page);
  await page.getByRole("button", { name: "Color another" }).click();
  // Choose the first alternative so the center tap always hits its body.
  await page.evaluate(() => {
    Math.random = () => 0;
  });
  await page.getByTestId("surprise-me").click();
  await expect(page.getByTestId("fish-chooser")).toHaveCount(0);
  await expect(page.getByTestId("species-title")).toHaveText("Pufferfish");
  await colorAndSend(page);
  const ids = await page.evaluate(async (session) => {
    const drawings = await window.__lc?.transport?.list(session);
    return drawings?.map((drawing) => drawing.templateId);
  }, sessionId);
  expect(ids?.sort()).toEqual(["fish-basic", "fish-puffer"]);
});
