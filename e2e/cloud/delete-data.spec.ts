import { randomUUID } from "node:crypto";
import { expect, test } from "../fixtures";

test("Protect blocks deletion and only DELETE clears the account and starts a guest aquarium", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1180, height: 688 });
  const id = randomUUID();
  const access_token = "pretend-access-" + id;
  const s = randomUUID();
  for (const tank of [s, randomUUID()]) {
    const registration = await page.request.post("/api/tank", {
      headers: { Authorization: "Bearer " + access_token },
      data: { s: tank, key: randomUUID() },
    });
    expect(await registration.json()).toEqual({ ok: true });
  }
  const protectedTank = await page.request.post("/__test/protected", {
    headers: { Authorization: "Bearer " + access_token },
  });
  const { sessionId } = await protectedTank.json();
  const old = "/api/drawings?s=" + s;
  const saved = await page.request.post(
    old + "&id=" + randomUUID() + "&t=fish-basic",
    {
      headers: { "Content-Type": "image/png" },
      data: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
        "base64",
      ),
    },
  );
  expect(saved.status()).toBe(201);
  await page.route("**/auth/v1/logout*", (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.goto("/");
  await page.evaluate(
    (session) => localStorage.setItem("lc.auth", JSON.stringify(session)),
    {
      access_token,
      refresh_token: "pretend-refresh",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: "bearer",
      user: { id, user_metadata: { given_name: "River" } },
    },
  );
  await page.goto("/display/?s=" + s);
  const link = page.getByTestId("qr-link");
  await expect(link).toHaveAttribute("href", new RegExp(s + "$"));
  await page.keyboard.press("s");
  await expect(page.getByText("Saved to your account")).toBeVisible();
  const menu = page.getByTestId("settings-menu");
  async function picture(name: string) {
    expect(
      await menu
        .locator(".settings-menu-columns")
        .evaluate((el) => el.scrollHeight - el.clientHeight),
    ).toBeLessThanOrEqual(1);
    await info.attach(name, {
      body: await page.screenshot(),
      contentType: "image/png",
    });
  }
  const remove = page.getByRole("button", {
    name: "Delete my data",
    exact: true,
  });
  await expect(menu.getByRole("link", { name: "Privacy" })).toHaveAttribute(
    "href",
    "/privacy/",
  );
  await picture("Account");
  const protect = page.getByTestId("protect");
  await protect.click();
  await expect(remove).toHaveCount(0);
  await expect(
    page.getByText("Turn Protect off first to delete data."),
  ).toBeVisible();
  await picture("Protected");
  await protect.click();
  await protect.click();
  await remove.click();
  const input = page.getByLabel("Type DELETE to confirm");
  await expect(
    page.getByText(
      "This deletes 2 aquariums with 1 drawing. It can't be undone.",
    ),
  ).toBeVisible();
  await expect(
    menu.getByRole("link", { name: "Write to us to remove them." }),
  ).toHaveAttribute("href", "/privacy/");
  await expect(
    menu.getByText(
      "1 protected aquarium stays, and is no longer in your account.",
    ),
  ).toBeVisible();
  await picture("Confirm");
  for (const value of ["", "delete", "DELETE ", "DELET", "DELETE!"]) {
    await input.fill(value);
    await expect(remove).toBeDisabled();
  }
  await page.getByRole("button", { name: "Cancel" }).click();
  expect((await (await page.request.get(old)).json()).drawings).toHaveLength(1);
  await remove.click();
  await input.fill("DELETE");
  await expect(remove).toBeEnabled();
  await picture("Ready");
  await remove.click();
  await expect(
    page.getByRole("button", { name: "Sign in with Google" }),
  ).toBeVisible();
  await expect(page.getByText("My aquariums")).toBeHidden();
  await expect(remove).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("lc.auth")))
    .toBeNull();
  await expect(link).toHaveAttribute("href", /\?s=.+/);
  await expect(link).not.toHaveAttribute("href", new RegExp(s + "$"));
  expect((await (await page.request.get(old)).json()).drawings).toEqual([]);
  const kept = await page.request.get("/__test/protected?s=" + sessionId);
  expect(await kept.json()).toHaveLength(100);
  await picture("Guest");

  const oldList = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      response.request().method() === "GET" &&
      url.pathname === "/api/drawings" &&
      url.searchParams.get("s") === s
    );
  });
  await page.goto("/display/?test=1&s=" + s);
  await expect(link).toHaveAttribute("href", new RegExp(s + "$"));
  expect(await (await oldList).json()).toEqual({ drawings: [] });
  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.count()))
    .toBe(0);
});
