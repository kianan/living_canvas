import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { membershipThemeSchema } from "../../src/shared/types";
import { expect, test } from "../fixtures";

const { templates, unlockOrder } = membershipThemeSchema.parse(
  JSON.parse(readFileSync("public/themes/aquarium/theme.json", "utf8")),
);
const sizes = [
  [1194, 834],
  [834, 1194],
  [1080, 700],
  [810, 960],
  [390, 720],
];

for (const [plan, count] of [
  ["guest", 10],
  ["member", 15],
  ["protected", 25],
] as const) {
  test(`${plan} chooser shows exactly ${count} available animals in theme order`, async ({
    page,
    request,
  }) => {
    let s: string = randomUUID();
    if (plan === "protected") {
      const result = await request.post("/__test/protected");
      s = (await result.json()).sessionId;
    } else {
      const result = await request.post("/api/tank", {
        data: { s, key: randomUUID() },
        headers:
          plan === "member"
            ? { Authorization: "Bearer pretend-access-" + randomUUID() }
            : {},
      });
      expect(result.ok()).toBe(true);
    }
    expect((await request.post(`/__test/limits?s=${s}&max=5`)).ok()).toBe(true);
    await page.goto("/color/?s=" + s);
    await page.getByTestId("change-fish").click();
    const cards = page.locator(".fish-card");
    await expect(cards).toHaveCount(count);
    expect(
      await cards.evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute("data-template-id")),
      ),
    ).toEqual(
      templates.filter((id) => unlockOrder.slice(0, count).includes(id)),
    );
    if (plan === "protected") return;
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      const fits = await page.getByTestId("fish-chooser").evaluate((dialog) => {
        const grid = dialog.querySelector(".fish-chooser-grid")!;
        const style = getComputedStyle(grid);
        const boxes = Array.from(dialog.querySelectorAll("button"), (button) =>
          button.getBoundingClientRect(),
        );
        return (
          style.gridTemplateColumns.split(" ").length === 4 &&
          style.gridTemplateRows.split(" ").length === 4 &&
          boxes.every(
            (a, i) =>
              a.width > 0 &&
              a.height > 0 &&
              a.left >= 0 &&
              a.top >= 0 &&
              a.right <= innerWidth &&
              a.bottom <= innerHeight &&
              boxes
                .slice(i + 1)
                .every(
                  (b) =>
                    a.right <= b.left ||
                    b.right <= a.left ||
                    a.bottom <= b.top ||
                    b.bottom <= a.top,
                ),
          )
        );
      });
      expect(fits, `${width} × ${height}`).toBe(true);
    }
  });
}

test("paint immediately while the plan stalls, then offer guest cards at three seconds", async ({
  page,
}) => {
  const now = new Date("2026-01-01T12:00:00Z");
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 60000));
  await page.route("**/api/tank?*", () => {
    /* deliberately unanswered */
  });
  const pending = page.waitForRequest("**/api/tank?*");
  await page.goto("/color/?s=" + randomUUID());
  await pending;
  await page.getByTestId("canvas").click();
  await expect(page.getByTestId("send")).toBeEnabled();
  await page.clock.fastForward(2999);
  await expect(page.getByTestId("change-fish")).toBeDisabled();
  await page.clock.fastForward(1);
  await page.getByTestId("change-fish").click();
  const cards = page.locator(".fish-card");
  await expect(cards).toHaveCount(10);
  expect(
    await cards.evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("data-template-id")),
    ),
  ).toEqual(templates.filter((id) => unlockOrder.slice(0, 10).includes(id)));
  await expect(
    page.locator('[data-template-id="fish-basic"] .fish-card-paint'),
  ).toBeVisible();
});

test("a downgrade hides a cached draft and a later upgrade restores its paint", async ({
  page,
  request,
}) => {
  const s = randomUUID();
  const data = { s, key: randomUUID() };
  expect((await request.post("/api/tank", { data })).ok()).toBe(true);
  await page.goto("/color/?s=" + s);
  const change = page.getByTestId("change-fish");
  const angel = page.locator('[data-template-id="fish-angel"]');
  await change.click();
  await angel.click();
  await page.getByTestId("canvas").click();
  await expect(page.getByTestId("send")).toBeEnabled();
  await change.click();
  await page.locator('[data-template-id="fish-basic"]').click();
  await change.click();
  await angel.click();
  await expect(page.getByTestId("send")).toBeEnabled();
  expect((await request.post(`/__test/limits?s=${s}&max=5`)).ok()).toBe(true);
  await page.reload();
  await change.click();
  await expect(angel).toHaveCount(0);
  await expect(page.locator('[data-template-id="fish-basic"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(
    (
      await request.post("/api/tank", {
        data,
        headers: { Authorization: "Bearer pretend-access-" + randomUUID() },
      })
    ).ok(),
  ).toBe(true);
  await page.reload();
  await change.click();
  await angel.click();
  await expect(page.getByTestId("send")).toBeEnabled();
});

test("a type refused at send time explains the change and keeps the paint", async ({
  context,
  request,
}) => {
  const s = randomUUID();
  const data = { s, key: randomUUID() };
  expect((await request.post("/api/tank", { data })).ok()).toBe(true);
  const color = await context.newPage();
  await color.goto("/color/?s=" + s + "&test=1");
  await color.getByTestId("change-fish").click();
  await color.locator('[data-template-id="fish-angel"]').click();
  await color.getByTestId("canvas").click();
  const paint = () =>
    color.evaluate(() => window.__lc!.canvas!.exportPaintPreviewDataUrl());
  const before = await paint();
  expect(before).toBeTruthy();

  expect((await request.post(`/__test/limits?s=${s}&max=5`)).ok()).toBe(true);
  const response = color.waitForResponse("**/api/drawings?*");
  await color.getByTestId("send").click();
  expect((await response).status()).toBe(403);
  const message = color.getByTestId("send-error");
  await expect(message).toBeVisible();
  await expect(message).toHaveText(
    "This animal can't swim here. Pick another one.",
  );
  expect(await paint()).toEqual(before);
  await expect(color.getByTestId("change-fish")).toBeEnabled();
});

test("a protected tuna keeps its paint and all 25 choices when the plan times out", async ({
  page,
  request,
}) => {
  const { sessionId } = await (await request.post("/__test/protected")).json();
  await page.goto("/color/?s=" + sessionId + "&test=1");
  const change = page.getByTestId("change-fish");
  const tuna = page.locator('[data-template-id="tuna"]');
  await change.click();
  await tuna.click();
  await expect(page.getByTestId("species-title")).toHaveText("Tuna");
  await page.getByTestId("canvas").click();
  await expect(page.getByTestId("send")).toBeEnabled();
  const paint = () =>
    page.evaluate(() => window.__lc!.canvas!.exportPaintPreviewDataUrl());
  const before = await paint();
  expect(before).toBeTruthy();
  // Let autosave finish on the real clock before controlling the plan timeout.
  await expect
    .poll(() =>
      page.evaluate(
        (id: string) =>
          new Promise<boolean>((resolve, reject) => {
            const open = indexedDB.open("living-canvas-drafts");
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
              const db = open.result;
              const draft = db
                .transaction("drafts")
                .objectStore("drafts")
                .get(id + ":tuna");
              draft.onerror = () => reject(draft.error);
              draft.onsuccess = () =>
                resolve(draft.result?.png?.byteLength > 0);
              db.close();
            };
          }),
        sessionId,
      ),
    )
    .toBe(true);

  const now = new Date();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 60000));
  await page.route("**/api/tank?*", () => {
    /* deliberately unanswered */
  });
  const pending = page.waitForRequest("**/api/tank?*");
  await page.reload();
  await pending;
  await page.clock.fastForward(3000);
  await expect(change).toBeEnabled();
  await expect(page.getByTestId("species-title")).toHaveText("Tuna");
  expect(await paint()).toEqual(before);
  await change.click();
  await expect(page.locator(".fish-card")).toHaveCount(25);
  await expect(tuna).toHaveAttribute("aria-pressed", "true");
});
