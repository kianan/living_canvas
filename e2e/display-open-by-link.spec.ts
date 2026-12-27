import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { patient } from "./patience";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const VALID_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";

const LINK_PROTECTED_MESSAGE_TEXT =
  "This screen is protected. Switch that off in Settings to open another aquarium.";

async function ready(page: Page): Promise<void> {
  await page.waitForFunction(
    () => Boolean(window.__lc?.display && window.__lc?.transport),
    undefined,
    { timeout: patient(10_000) },
  );
}

async function getSessionId(page: Page): Promise<string> {
  const app = page.locator("#app");
  await expect(app).toHaveAttribute("data-session-id", UUID_REGEX);
  const sessionId = await app.getAttribute("data-session-id");
  if (!sessionId) {
    throw new Error("Expected #app[data-session-id]");
  }
  return sessionId;
}

async function submitDrawing(
  page: Page,
  sessionId: string,
  id: string,
): Promise<void> {
  await page.evaluate(
    async ({ sid, b64, drawingId }) => {
      const transport = window.__lc?.transport;
      if (!transport) {
        throw new Error("window.__lc.transport is not registered");
      }
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      await transport.submit(sid, new Blob([bytes], { type: "image/png" }), {
        id: drawingId,
        templateId: "fish-basic",
      });
    },
    { sid: sessionId, b64: VALID_PNG_BASE64, drawingId: id },
  );
}

async function expectDisplayIds(
  page: Page,
  expected: readonly string[],
): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.ids() ?? []), {
      timeout: patient(5_000),
    })
    .toEqual(expected);
}

async function expectUrlHasNoSessionParamAndKeepsTest(
  page: Page,
): Promise<void> {
  const url = new URL(page.url());
  expect(url.searchParams.has("s")).toBe(false);
  expect(url.searchParams.get("test")).toBe("1");
}

async function openSecondScreenOnAnotherAquarium(
  context: BrowserContext,
  firstPage: Page,
): Promise<{ secondPage: Page; firstId: string; secondId: string }> {
  const firstId = await getSessionId(firstPage);

  const secondPage = await context.newPage();
  await secondPage.goto("/display/?test=1");
  await ready(secondPage);
  // The pages share localStorage, so this screen starts on the same
  // aquarium; press N to give it its own (B) before opening A's link.
  await secondPage.keyboard.press("n");
  const secondId = await getSessionId(secondPage);
  expect(secondId).not.toBe(firstId);

  return { secondPage, firstId, secondId };
}

test("opening a display by link shows that aquarium, strips s, and keeps test=1", async ({
  context,
  page,
}) => {
  await page.goto("/display/?test=1");
  await ready(page);

  const firstId = await getSessionId(page);
  await submitDrawing(page, firstId, "open-by-link-a-1");
  await expectDisplayIds(page, ["open-by-link-a-1"]);

  const { secondPage, firstId: aquariumA, secondId: aquariumB } =
    await openSecondScreenOnAnotherAquarium(context, page);
  expect(aquariumB).not.toBe(aquariumA);

  // In capitals, as somebody might type it.
  await secondPage.goto(`/display/?s=${aquariumA.toUpperCase()}&test=1`);
  await ready(secondPage);

  await expectDisplayIds(secondPage, ["open-by-link-a-1"]);
  await expect(secondPage.locator("#app")).toHaveAttribute(
    "data-session-id",
    aquariumA,
  );
  const origin = new URL(secondPage.url()).origin;
  await expect(secondPage.getByTestId("join-url")).toHaveText(
    `${origin}/color/?s=${aquariumA}`,
  );
  await expect(secondPage.getByTestId("qr")).toHaveAttribute(
    "src",
    /^data:image\/png;base64,/,
  );
  await expectUrlHasNoSessionParamAndKeepsTest(secondPage);
  expect(
    await secondPage.evaluate(() => window.localStorage.getItem("lc.sessionId")),
  ).toBe(aquariumA);

  await secondPage.close();
});

test("after opening by link, a reload still shows A and N plus a reload shows a new aquarium, not A", async ({
  context,
  page,
}) => {
  await page.goto("/display/?test=1");
  await ready(page);

  const firstId = await getSessionId(page);
  await submitDrawing(page, firstId, "open-by-link-reload-1");
  await expectDisplayIds(page, ["open-by-link-reload-1"]);

  const { secondPage, firstId: aquariumA } =
    await openSecondScreenOnAnotherAquarium(context, page);

  await secondPage.goto(`/display/?s=${aquariumA}&test=1`);
  await ready(secondPage);
  await expectDisplayIds(secondPage, ["open-by-link-reload-1"]);
  await expect(secondPage.locator("#app")).toHaveAttribute(
    "data-session-id",
    aquariumA,
  );

  // A reload does not bring the link back: it still shows A.
  await secondPage.reload();
  await ready(secondPage);
  await expect(secondPage.locator("#app")).toHaveAttribute(
    "data-session-id",
    aquariumA,
  );
  await expectDisplayIds(secondPage, ["open-by-link-reload-1"]);
  await expectUrlHasNoSessionParamAndKeepsTest(secondPage);

  // N starts a new aquarium, and a reload keeps that one, not A.
  await secondPage.keyboard.press("n");
  const newId = await getSessionId(secondPage);
  expect(newId).not.toBe(aquariumA);
  await expectDisplayIds(secondPage, []);

  await secondPage.reload();
  await ready(secondPage);
  await expect(secondPage.locator("#app")).toHaveAttribute(
    "data-session-id",
    newId,
  );
  await expectDisplayIds(secondPage, []);
  const origin = new URL(secondPage.url()).origin;
  await expect(secondPage.getByTestId("join-url")).toHaveText(
    `${origin}/color/?s=${newId}`,
  );
  await expectUrlHasNoSessionParamAndKeepsTest(secondPage);

  await secondPage.close();
});

test("a protected screen keeps its own aquarium when opened by another link", async ({
  context,
  page,
}) => {
  await page.goto("/display/?test=1");
  await ready(page);
  const aquariumA = await getSessionId(page);

  const secondPage = await context.newPage();
  await secondPage.goto("/display/?test=1");
  await ready(secondPage);
  await secondPage.keyboard.press("n");
  const aquariumB = await getSessionId(secondPage);
  expect(aquariumB).not.toBe(aquariumA);

  await secondPage.keyboard.press("s");
  await expect(secondPage.getByTestId("settings-menu")).toBeVisible();
  await secondPage.getByTestId("protect").click();
  await expect(secondPage.getByTestId("protect")).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await secondPage.keyboard.press("Escape");
  await expect(secondPage.getByTestId("settings-menu")).toBeHidden();

  await secondPage.goto(`/display/?s=${aquariumA}&test=1`, {
    waitUntil: "commit",
  });

  // Check the message first: it is shown for 5 seconds from page start,
  // before the (slower) 3D scene has necessarily finished loading.
  const protectedMessage = secondPage.getByTestId("protected-message");
  await expect(protectedMessage).toBeVisible();
  await expect(protectedMessage).toHaveText(LINK_PROTECTED_MESSAGE_TEXT);
  await expect(protectedMessage).toHaveAttribute("role", "status");

  await ready(secondPage);

  await expect(secondPage.locator("#app")).toHaveAttribute(
    "data-session-id",
    aquariumB,
  );
  const origin = new URL(secondPage.url()).origin;
  await expect(secondPage.getByTestId("join-url")).toHaveText(
    `${origin}/color/?s=${aquariumB}`,
  );
  await expectUrlHasNoSessionParamAndKeepsTest(secondPage);
  expect(
    await secondPage.evaluate(() => window.localStorage.getItem("lc.sessionId")),
  ).toBe(aquariumB);

  await secondPage.close();
});

test("a broken s shows this screen's own aquarium and cleans the address", async ({
  page,
}) => {
  await page.goto("/display/?test=1");
  await ready(page);
  const ownId = await getSessionId(page);

  await page.goto("/display/?s=not-an-id&test=1");
  await ready(page);

  await expect(page.locator("#app")).toHaveAttribute(
    "data-session-id",
    ownId,
  );
  const origin = new URL(page.url()).origin;
  await expect(page.getByTestId("join-url")).toHaveText(
    `${origin}/color/?s=${ownId}`,
  );
  await expectUrlHasNoSessionParamAndKeepsTest(page);
});
