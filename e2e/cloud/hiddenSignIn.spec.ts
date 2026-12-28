import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";

async function seedAccount(page: Page) {
  await page.addInitScript((id) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem(
      "lc.auth",
      JSON.stringify({
        access_token: "pretend-access",
        refresh_token: "pretend-refresh",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        token_type: "bearer",
        user: { id, user_metadata: { full_name: "River Meadow" } },
      }),
    );
  }, randomUUID());
}

test("guest settings offer Google sign-in for grown-ups", async ({ page }) => {
  const scripts: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "script") scripts.push(request.url());
  });
  await page.goto("/display/");
  await expect(page.getByTestId("qr")).toHaveAttribute("src", /^data:image/);
  expect(scripts.length).toBeGreaterThan(0);
  expect(scripts.join("\n")).not.toMatch(/\/account[-.]/);
  await page.keyboard.press("s");
  const menu = page.getByTestId("settings-menu");
  await expect(menu.getByLabel("Aquarium name")).toBeVisible();
  const account = menu.locator(":scope > :visible").nth(1);
  await expect(account.getByRole("heading", { name: "Account" })).toBeVisible();
  await expect(
    account.getByText("For grown-ups. Children don't need an account.", {
      exact: true,
    }),
  ).toBeVisible();
  const button = account.getByRole("button", { name: "Sign in with Google" });
  await expect(button).toBeVisible();
  await page.route("**/auth/v1/authorize?*", (route) =>
    route.fulfill({ contentType: "text/html", body: "Google" }),
  );
  await button.click();
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === "/auth/v1/authorize" &&
      url.searchParams.get("provider") === "google",
  );
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
  { width: 1280, height: 720 },
]) {
  test(`guest settings fit and both ends are reachable at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("/display/");
    await expect(page.getByTestId("qr")).toHaveAttribute("src", /^data:image/);
    await page.keyboard.press("s");
    const menu = page.getByTestId("settings-menu");
    const button = menu.getByRole("button", { name: "Sign in with Google" });
    await expect(button).toBeEnabled();
    await expect(menu).toBeInViewport({ ratio: 1 });
    const fits = await menu.evaluate((el) => el.scrollWidth <= el.clientWidth);
    expect(fits).toBe(true);
    const clear = menu.getByTestId("clear-all-animals");
    await clear.scrollIntoViewIfNeeded();
    await expect(clear).toBeInViewport({ ratio: 1 });
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport({ ratio: 1 });
  });
}

test("a saved account survives reload and disappears on sign-out", async ({
  page,
}) => {
  await page.route("**/auth/v1/logout?scope=local", (route) =>
    route.fulfill({ status: 204 }),
  );
  await seedAccount(page);

  const menu = page.getByTestId("settings-menu");
  const signOut = menu.getByRole("button", { name: "Sign out" });
  await page.goto("/display/");
  for (const reload of [false, true]) {
    if (reload) await page.reload();
    await expect(page.getByTestId("qr")).toHaveAttribute("src", /^data:image/);
    await page.keyboard.press("s");
    await expect(menu.getByText("River · Member")).toBeVisible();
    await expect(signOut).toBeEnabled();
  }
  await signOut.click();
  await menu
    .getByRole("button", { name: "Tap again: this aquarium leaves the screen" })
    .click();
  await expect(menu.locator(".settings-account")).toBeVisible();
  await expect(menu.getByLabel("Aquarium name")).toBeVisible();
  await expect(
    menu.getByRole("button", { name: "Sign in with Google" }),
  ).toBeEnabled();
  expect(await page.evaluate(() => localStorage.getItem("lc.auth"))).toBeNull();
});

test("a saved account can still sign out when the server's answer can't be read", async ({
  page,
}) => {
  await page.route("**/api/me", (route) => route.fulfill({ json: {} }));
  await seedAccount(page);
  await page.goto("/display/");
  await expect(page.getByTestId("qr")).toHaveAttribute("src", /^data:image/);
  expect(scripts.length).toBeGreaterThan(0);
  expect(scripts.join("\n")).not.toMatch(/\/account[-.]/);
  await page.keyboard.press("s");
  const menu = page.getByTestId("settings-menu");
  await expect(menu.getByText("River", { exact: true })).toBeVisible();
  await expect(menu.getByRole("button", { name: "Sign out" })).toBeEnabled();
});
