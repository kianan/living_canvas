import { createHash, randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";

async function pretendGoogle(page: Page, cancel = false) {
  let challenge = "";
  await page.route("**/auth/v1/authorize?*", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    expect(params.get("provider")).toBe("google");
    expect(params.get("code_challenge_method")?.toLowerCase()).toBe("s256");
    challenge = params.get("code_challenge") ?? "";
    const back = new URL(params.get("redirect_to")!);
    expect(back.pathname).toBe("/display/");
    back.searchParams.set("state", "pretend");
    if (cancel) back.hash = "error=access_denied&error_description=cancelled";
    else back.searchParams.set("code", "pretend-code");
    await route.fulfill({ status: 302, headers: { location: back.href } });
  });
  await page.route("**/auth/v1/token?grant_type=pkce", async (route) => {
    const body = route.request().postDataJSON();
    expect(body.auth_code).toBe("pretend-code");
    expect(
      createHash("sha256").update(body.code_verifier).digest("base64url"),
    ).toBe(challenge);
    await route.fulfill({
      json: {
        access_token: "pretend-access-" + randomUUID(),
        refresh_token: "pretend-refresh",
        expires_in: 3600,
        token_type: "bearer",
        user: {
          id: randomUUID(),
          user_metadata: { full_name: "River Meadow" },
        },
      },
    });
  });
  await page.route("**/auth/v1/logout?scope=local", (route) =>
    route.fulfill({ status: 204 }),
  );
}

async function open(page: Page) {
  await page.goto("/display/");
  await expect(page.getByTestId("qr")).toHaveAttribute("src", /^data:image/);
  await page.keyboard.press("s");
  const button = page.getByRole("button", { name: "Sign in with Google" });
  await expect(button).toBeEnabled();
  expect(
    await button.evaluate((el) => el.getBoundingClientRect().height),
  ).toBeGreaterThanOrEqual(48);
  return button;
}

test("Google sign-in keeps the aquarium through reload and sign-out starts a guest tank", async ({
  page,
}) => {
  await pretendGoogle(page);
  const button = await open(page);
  const qr = page.getByTestId("qr");
  const image = await qr.getAttribute("src");
  const link = await page.getByTestId("qr-link").getAttribute("href");
  const id = new URL(link!).searchParams.get("s");
  const fish = randomUUID();
  const upload = await page.request.post(
    `/api/drawings?s=${id}&id=${fish}&t=fish-basic`,
    {
      headers: { "Content-Type": "image/png" },
      data: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
        "base64",
      ),
    },
  );
  expect(upload.status()).toBe(201);
  const listing = page.waitForResponse((res) =>
    res.url().includes("/api/drawings?s=" + id),
  );
  await button.click();
  const menu = page.getByTestId("settings-menu");
  await expect(menu).toContainText("River · Member");
  expect(
    (await (await listing).json()).drawings.map((d: { id: string }) => d.id),
  ).toEqual([fish]);
  await expect(page).toHaveURL(/\/display\/$/);
  await expect(qr).toHaveAttribute("src", image!);
  await page.reload();
  await page.keyboard.press("s");
  await expect(menu).toContainText("River · Member");
  await expect(qr).toHaveAttribute("src", image!);
  await page.getByRole("button", { name: "Sign out" }).click();
  await page
    .getByRole("button", { name: "Tap again: this aquarium leaves the screen" })
    .click();
  await expect(button).toBeEnabled();
  await expect(qr).not.toHaveAttribute("src", image!);
  expect(await page.evaluate(() => localStorage.getItem("lc.auth"))).toBeNull();
  await page.reload();
  await expect(qr).toHaveAttribute("src", /^data:image/);
  expect(await page.getByTestId("qr-link").getAttribute("href")).not.toBe(link);
});

test("signing out on a protected screen keeps its aquarium", async ({
  page,
}) => {
  await pretendGoogle(page);
  await (await open(page)).click();
  const menu = page.getByTestId("settings-menu");
  await expect(menu).toContainText("River · Member");
  const link = await page.getByTestId("qr-link").getAttribute("href");
  await page.getByTestId("protect").click();
  await expect(page.getByTestId("protect")).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("button", { name: "Sign in with Google" }),
  ).toBeEnabled();
  await expect(page.getByTestId("qr-link")).toHaveAttribute("href", link!);
  await page.reload();
  await expect(page.getByTestId("qr-link")).toHaveAttribute("href", link!);
});

test("cancelling Google leaves the aquarium and its controls working", async ({
  page,
}) => {
  await pretendGoogle(page, true);
  const button = await open(page);
  const link = await page.getByTestId("qr-link").getAttribute("href");
  await button.click();
  await expect(page.getByText("Couldn't sign in. Try again.")).toBeVisible();
  await expect(page).toHaveURL(/\/display\/$/);
  await expect(page.getByTestId("qr-link")).toHaveAttribute("href", link!);
  await page.keyboard.press("Escape");
  await page.keyboard.press("q");
  await page.keyboard.press("s");
  await expect(page.getByTestId("show-qr")).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await page.getByTestId("show-qr").click();
  await expect(page.getByTestId("qr-link")).toHaveAttribute("href", link!);
  await page.getByTestId("clear-all-animals").scrollIntoViewIfNeeded();
  await expect(page.getByTestId("clear-all-animals")).toBeInViewport();
});

test("coloring and a guest display defer sign-in scripts until settings open", async ({
  page,
}) => {
  // Disable conditional requests so shared modules have a body on both pages.
  await page.route("**/*.js", (route) => route.continue());
  const scripts: Promise<string>[] = [];
  page.on("response", (response) => {
    if (response.request().resourceType() === "script")
      scripts.push(response.text());
  });
  await page.goto("/color/?s=" + randomUUID());
  await expect(page.getByTestId("canvas")).toBeVisible();
  await Promise.all(scripts);
  await page.goto("/display/");
  await expect(page.getByTestId("qr")).toHaveAttribute("src", /^data:image/);
  expect(scripts.length).toBeGreaterThan(0);
  const signature = /signInWithOAuth|Sign in with Google|code_verifier/;
  expect((await Promise.all(scripts)).join("")).not.toMatch(signature);
  await page.keyboard.press("s");
  await expect(
    page.getByRole("button", { name: "Sign in with Google" }),
  ).toBeEnabled();
  expect((await Promise.all(scripts)).join("")).toMatch(signature);
});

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
  const account = menu.locator(".settings-account");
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

test("four aquariums fit in landscape settings without clipping the open row", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1180, height: 688 });
  await pretendGoogle(page);
  await (await open(page)).click();
  const menu = page.getByTestId("settings-menu");
  await expect(menu).toContainText("River · Member");
  // Keep the signed-in aquarium and add three more with the same response shape.
  await page.route("**/api/me", async (route) => {
    const response = await route.fetch();
    const account: { tanks: { id: string }[] } = await response.json();
    const [current] = account.tanks;
    const siblings = Array.from({ length: 3 }, () => ({
      ...current,
      id: randomUUID(),
    }));
    await route.fulfill({
      json: { ...account, tanks: [current, ...siblings] },
    });
  });
  await page.reload();
  await page.keyboard.press("s");
  await expect(menu).toContainText("River · Member");
  await menu.getByRole("button", { name: "My aquariums" }).click();
  const rows = menu.locator(".aquarium-list").getByRole("button");
  await expect(rows).toHaveCount(4);
  await expect(menu).toBeInViewport({ ratio: 1 });
  await expect(menu.getByTestId("clear-all-animals")).toBeInViewport({
    ratio: 1,
  });
  const current = rows.filter({ hasText: /open now/i });
  await expect(current).toBeVisible();
  expect(
    await current.evaluate((row) => row.scrollHeight <= row.clientHeight),
  ).toBe(true);
});
