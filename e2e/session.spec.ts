import { expect, test } from "./fixtures";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

test("reloading /display/ keeps data-session-id", async ({ page }) => {
  await page.goto("/display/");

  const app = page.locator("#app");
  await expect(app).toHaveAttribute("data-session-id", UUID_REGEX);
  const firstId = await app.getAttribute("data-session-id");
  if (!firstId) {
    throw new Error("Expected #app to have a data-session-id attribute");
  }

  await page.reload();

  await expect(app).toHaveAttribute("data-session-id", firstId);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Aquarium");
  await expect(page.getByTestId("theme-title")).toHaveText("Aquarium");
});

test("pressing N changes data-session-id, join URL, and QR src", async ({
  page,
}) => {
  await page.goto("/display/");

  const app = page.locator("#app");
  const joinUrl = page.getByTestId("join-url");
  const qr = page.getByTestId("qr");

  await expect(app).toHaveAttribute("data-session-id", UUID_REGEX);
  await expect(qr).toHaveAttribute("src", /^data:image\/png;base64,/);
  await expect(qr).toHaveAttribute("alt", /.+/);

  const initialId = await app.getAttribute("data-session-id");
  const initialJoinUrl = await joinUrl.textContent();
  const initialQrSrc = await qr.getAttribute("src");
  if (!initialId || !initialJoinUrl || !initialQrSrc) {
    throw new Error("Expected initial session ID, join URL, and QR src");
  }

  // Modifier keys and key repeat must not start a new tank.
  await page.keyboard.press("Shift+N");
  await page.evaluate(() => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "n", repeat: true }),
    );
  });
  await expect(app).toHaveAttribute("data-session-id", initialId);

  await page.keyboard.press("n");

  await expect(app).not.toHaveAttribute("data-session-id", initialId);
  await expect(app).toHaveAttribute("data-session-id", UUID_REGEX);
  const nextId = await app.getAttribute("data-session-id");
  if (!nextId) {
    throw new Error("Expected #app to have a new data-session-id attribute");
  }
  const origin = new URL(page.url()).origin;
  await expect(joinUrl).toHaveText(`${origin}/color/?s=${nextId}`);
  await expect(joinUrl).not.toHaveText(initialJoinUrl);
  await expect(qr).toHaveAttribute("src", /^data:image\/png;base64,/);
  await expect(qr).not.toHaveAttribute("src", initialQrSrc);
});

test("join URL matches <origin>/color/?s=<sessionId> and opens without scan message", async ({
  page,
}) => {
  await page.goto("/display/");

  const app = page.locator("#app");
  const joinUrl = page.getByTestId("join-url");

  await expect(app).toHaveAttribute("data-session-id", UUID_REGEX);
  const sessionId = await app.getAttribute("data-session-id");
  if (!sessionId) {
    throw new Error("Expected #app to have a data-session-id attribute");
  }

  const origin = new URL(page.url()).origin;
  const expectedUrl = `${origin}/color/?s=${sessionId}`;
  await expect(joinUrl).toHaveText(expectedUrl);

  const response = await page.goto(expectedUrl);
  expect(response?.ok()).toBe(true);
  await expect(page.getByTestId("scan-message")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Color your fish",
  );
  await expect(page.getByTestId("theme-title")).toHaveText("Aquarium");
});

for (const path of ["/color/", "/color/?s=abc"]) {
  test(`${path} shows the scan message`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.ok()).toBe(true);
    await expect(page.getByTestId("scan-message")).toBeVisible();
    await expect(page.getByTestId("scan-message")).toHaveText(
      "Scan the QR code on the big screen to start",
    );
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Color your fish",
    );
    await expect(page.getByTestId("theme-title")).toHaveText("Aquarium");
  });
}
