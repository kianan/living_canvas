import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("lc.test.showSignIn", "0"),
  );
});

async function seedAccount(page: Page) {
  await page.addInitScript((id) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem(
      "lc.auth",
      JSON.stringify({
        access_token: "pretend-access-" + id,
        refresh_token: "pretend-refresh",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        token_type: "bearer",
        user: { id, user_metadata: { full_name: "River Meadow" } },
      }),
    );
  }, randomUUID());
}

test("guest settings start with Aquarium name without requesting sign-in", async ({
  page,
}) => {
  const scripts: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "script") scripts.push(request.url());
  });
  await page.goto("/display/");
  await expect(page.getByTestId("qr")).toHaveAttribute("src", /^data:image/);
  await page.keyboard.press("s");
  const menu = page.getByTestId("settings-menu");
  await expect(menu.getByLabel("Aquarium name")).toBeVisible();
  await expect(
    menu.locator(".settings-menu-column").first().locator(":scope > *").first(),
  ).toHaveText("Aquarium name");
  await expect(menu.getByText("Account", { exact: true })).toBeHidden();
  await expect(menu.getByText("Sign in with Google")).toBeHidden();
  expect(scripts.length).toBeGreaterThan(0);
  expect(scripts.join("\n")).not.toMatch(/\/account[-.]/);
});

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
  await expect(menu.locator(".settings-account")).toBeHidden();
  await expect(menu.getByLabel("Aquarium name")).toBeVisible();
  await expect(menu.getByText("Sign in with Google")).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem("lc.auth"))).toBeNull();
});

test("a saved account can still sign out when the server's answer can't be read", async ({
  page,
}) => {
  await page.route("**/api/me", (route) => route.fulfill({ json: {} }));
  await seedAccount(page);
  await page.goto("/display/");
  await expect(page.getByTestId("qr")).toHaveAttribute("src", /^data:image/);
  await page.keyboard.press("s");
  const menu = page.getByTestId("settings-menu");
  await expect(menu.getByText("River", { exact: true })).toBeVisible();
  await expect(menu.getByRole("button", { name: "Sign out" })).toBeEnabled();
});
