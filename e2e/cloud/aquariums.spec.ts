import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { patient } from "../patience";
import { expect, test } from "../fixtures";

function session(id: string) {
  return {
    access_token: "pretend-access-" + id,
    refresh_token: "pretend-refresh",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: "bearer",
    user: { id, user_metadata: { full_name: "River Meadow" } },
  };
}

async function signIn(page: Page, id: string) {
  await page.route("**/auth/v1/authorize?*", (route) => {
    const back = new URL(route.request().url()).searchParams.get("redirect_to");
    return route.fulfill({
      status: 302,
      headers: { location: back + "?code=pretend" },
    });
  });
  await page.route("**/auth/v1/token?grant_type=pkce", (route) =>
    route.fulfill({ json: session(id) }),
  );
  await page.keyboard.press("s");
  await page.getByRole("button", { name: "Sign in with Google" }).click();
  await expect(page.getByText("River · Member")).toBeVisible();
}

async function list(page: Page) {
  await page.getByRole("button", { name: "My aquariums" }).click();
  return page.getByRole("group", { name: "My aquariums" }).getByRole("button");
}

async function send(page: Page, link: string) {
  const id = randomUUID();
  const response = await page.request.post(
    "/api/drawings" + new URL(link).search + "&id=" + id + "&t=fish-basic",
    {
      headers: { "Content-Type": "image/png" },
      data: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
        "base64",
      ),
    },
  );
  expect(response.status()).toBe(201);
  return id;
}

test("claimed aquariums reopen with their own animals and QR, and Protect blocks switching", async ({
  page,
  browser,
}) => {
  test.setTimeout(patient(45000));
  const account = randomUUID();
  await page.goto("/display/");
  const qr = page.getByTestId("qr");
  const link = page.getByTestId("qr-link");
  await expect(qr).toHaveAttribute("src", /^data:image/);
  const original = (await link.getAttribute("href"))!;
  const image = (await qr.getAttribute("src"))!;
  const fish = await send(page, original);
  await signIn(page, account);
  await expect(page.getByText("Saved to your account")).toBeVisible();
  const rows = await list(page);
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("1 drawing\nopen now", {
    useInnerText: true,
  });
  await page.goto("/display/?test=1");
  await expect(qr).toHaveAttribute("src", image);
  await page.keyboard.press("s");
  await expect(page.getByText("Saved to your account")).toBeVisible();
  await page.keyboard.press("n");
  await expect(link).not.toHaveAttribute("href", original);
  const second = (await link.getAttribute("href"))!;
  await expect(page.getByText("Saved to your account")).toBeVisible();
  await list(page);
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("0 drawings\nopen now", {
    useInnerText: true,
  });
  const protect = page.getByTestId("protect");
  await protect.click();
  await expect(
    page.getByText("Turn off Protect this aquarium first."),
  ).toBeVisible();
  await expect(rows.last()).toBeDisabled();
  await expect(link).toHaveAttribute("href", second);
  await protect.click();
  await protect.click();
  await rows.last().click();
  await expect(qr).toHaveAttribute("src", image);
  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.ids()))
    .toEqual([fish]);

  const other = await browser.newPage();
  try {
    await other.addInitScript(
      (data) => localStorage.setItem("lc.auth", JSON.stringify(data)),
      session(account),
    );
    await other.goto(new URL("/display/?test=1", original).href);
    await expect(other.getByTestId("qr")).toHaveAttribute("src", /^data:image/);
    await other.keyboard.press("s");
    await (await list(other)).filter({ hasText: "1 drawing" }).click();
    await expect(other.getByTestId("qr")).toHaveAttribute("src", image);
    await expect
      .poll(() => other.evaluate(() => window.__lc?.display?.ids()))
      .toEqual([fish]);
    const added = await send(page, (await link.getAttribute("href"))!);
    await expect
      .poll(() => page.evaluate(() => window.__lc?.display?.ids()), {
        timeout: patient(20000),
      })
      .toContain(added);
    const elsewhere = await page.request.get(
      "/api/drawings" + new URL(second).search,
    );
    expect((await elsewhere.json()).drawings).toEqual([]);
  } finally {
    await other.close();
  }
});

test("another account with just the link cannot save the aquarium", async ({
  page,
}) => {
  const s = randomUUID();
  const result = await page.request.post("/api/tank", {
    headers: { Authorization: "Bearer pretend-access-" + randomUUID() },
    data: { s, key: randomUUID() },
  });
  expect(await result.json()).toEqual({ ok: true });
  await page.goto("/display/?s=" + s);
  await expect(page.getByTestId("qr")).toHaveAttribute("src", /^data:image/);
  await signIn(page, randomUUID());
  await expect(
    page.getByText("This aquarium isn't in your account"),
  ).toBeVisible();
  await expect(page.getByTestId("qr-link")).toHaveAttribute(
    "href",
    new RegExp(s + "$"),
  );
  await list(page);
  await expect(page.getByText("No saved aquariums yet.")).toBeVisible();
});

test("sign-in saves the aquarium visible in this tab when another tab started a new one", async ({
  page,
}) => {
  await page.goto("/display/");
  const link = page.getByTestId("qr-link");
  await expect(link).toHaveAttribute("href", /\?s=.+/);
  const original = (await link.getAttribute("href"))!;
  const other = await page.context().newPage();
  try {
    await other.goto("/display/");
    const otherLink = other.getByTestId("qr-link");
    await expect(otherLink).toHaveAttribute("href", original);
    await other.keyboard.press("n");
    await expect(otherLink).not.toHaveAttribute("href", original);
  } finally {
    await other.close();
  }
  await expect(link).toHaveAttribute("href", original);
  await signIn(page, randomUUID());
  await expect(page.getByText("Saved to your account")).toBeVisible();
  await expect(link).toHaveAttribute("href", original);
  const rows = await list(page);
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("open now");
});

test("a drawing in an unregistered aquarium stays unclaimed after sign-in", async ({
  page,
}) => {
  const s = randomUUID();
  const account = randomUUID();
  const fish = await send(page, "https://example.invalid/color/?s=" + s);
  await page.goto("/display/?s=" + s);
  await expect(page.getByTestId("qr")).toHaveAttribute("src", /^data:image/);
  await signIn(page, account);
  await expect(
    page.getByText("This aquarium isn't in your account"),
  ).toBeVisible();
  const result = await page.request.post("/api/tank", {
    headers: { Authorization: "Bearer pretend-access-" + account },
    data: { s, key: randomUUID() },
  });
  expect(result.status()).toBe(200);
  expect(await result.json()).toEqual({ ok: false });
  const rows = await list(page);
  await expect(page.getByText("No saved aquariums yet.")).toBeVisible();
  await expect(rows).toHaveCount(0);
  const saved = await page.request.get("/api/drawings?s=" + s);
  expect((await saved.json()).drawings).toEqual([
    expect.objectContaining({ id: fish }),
  ]);
});

test("same-day aquariums show distinct local start times", async ({ page }) => {
  await page.goto("/display/");
  const link = page.getByTestId("qr-link");
  await expect(link).toHaveAttribute("href", /\?s=.+/);
  const current = new URL((await link.getAttribute("href"))!).searchParams.get(
    "s",
  )!;
  await signIn(page, randomUUID());
  await expect(page.getByText("Saved to your account")).toBeVisible();
  const starts = await page.evaluate(() =>
    [15, 9].map((hour) => {
      const date = new Date(2026, 5, 10, hour, 30);
      return {
        iso: date.toISOString(),
        label: date.toLocaleString(undefined, {
          dateStyle: "medium",
          timeStyle: "short",
        }),
      };
    }),
  );
  await page.route("**/api/me", (route) =>
    route.fulfill({
      json: {
        plan: "member",
        canChoose: false,
        maxChoice: 10,
        tanks: starts.map(({ iso }, index) => ({
          id: index === 0 ? current : randomUUID(),
          createdAt: iso,
          lastUsedAt: starts[0].iso,
          animals: null,
          count: 2,
        })),
      },
    }),
  );
  const rows = await list(page);
  await expect(rows).toHaveText(
    [
      starts[0].label + " · 2 drawings\nopen now",
      starts[1].label + " · 2 drawings",
    ],
    { useInnerText: true },
  );
  await expect(rows.first()).toHaveText(/2 drawings\nopen now$/, {
    useInnerText: true,
  });
});

async function setGuestLimit(page: Page, id: string, max: number) {
  const result = await page.request.post(`/__test/limits?s=${id}&max=${max}`);
  expect(result.ok()).toBe(true);
}

async function expectAnimals(page: Page, ids: string[]) {
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect
    .poll(() => page.evaluate(() => window.__lc?.display?.ids()), {
      timeout: patient(15000),
    })
    .toEqual(ids);
}

test("the sixth replaces the oldest, and signing in restores stored animals on reload", async ({
  page,
}) => {
  test.setTimeout(patient(60000));
  const id = randomUUID();
  await setGuestLimit(page, id, 5);
  await page.addInitScript((s) => {
    if (!localStorage.getItem("lc.sessionId")) {
      localStorage.setItem("lc.sessionId", s);
      localStorage.setItem(
        "lc.tankKey." + s,
        JSON.stringify({ key: crypto.randomUUID(), retry: true }),
      );
    }
  }, id);
  const url = "/display/?test=1";
  await page.goto(url);
  const link = new URL("/color/?s=" + id, page.url()).href;
  await page.keyboard.press("s");
  await expect(page.getByText(/0 of 5 animals/)).toBeVisible();
  const ids: string[] = [];
  for (let i = 0; i < 5; i++) ids.push(await send(page, link));
  await expectAnimals(page, ids);
  await expect(
    page.getByText(/5 of 5 animals. The oldest makes room./),
  ).toBeVisible();
  await expect(page.getByText(/Sign in for 10/)).toBeVisible();
  ids.push(await send(page, link));
  await expectAnimals(page, ids.slice(1));
  await page.reload();
  await expectAnimals(page, ids.slice(1));
  await signIn(page, randomUUID());
  await expect(page.getByText("Saved to your account")).toBeVisible();
  await expect(page.getByText(/of 10 animals/)).toBeVisible();
  for (let i = 0; i < 4; i++) ids.push(await send(page, link));
  await page.goto(url);
  await expectAnimals(page, ids);
});

test("limits off keeps twelve animals on screen", async ({ page }) => {
  const id = randomUUID();
  await page.request.post("/api/tank", { data: { s: id, key: randomUUID() } });
  await page.goto("/display/?test=1&s=" + id);
  const link = new URL("/color/?s=" + id, page.url()).href;
  const ids: string[] = [];
  for (let i = 0; i < 12; i++) ids.push(await send(page, link));
  await expectAnimals(page, ids);
  await page.keyboard.press("s");
  await expect(page.getByText(/The oldest makes room/)).toHaveCount(0);
});

test("a running display picks up seven guest places at the ten-minute check", async ({
  page,
}) => {
  const id = randomUUID();
  await page.request.post("/api/tank", { data: { s: id, key: randomUUID() } });
  await setGuestLimit(page, id, 5);
  await page.clock.install();
  await page.goto("/display/?test=1&s=" + id);
  await page.keyboard.press("s");
  await expect(page.getByText(/0 of 5 animals/)).toBeVisible();
  await setGuestLimit(page, id, 7);
  await page.clock.fastForward(600000);
  await expect(page.getByText(/0 of 7 animals/)).toBeVisible();
  const link = new URL("/color/?s=" + id, page.url()).href;
  const ids: string[] = [];
  for (let i = 0; i < 7; i++) ids.push(await send(page, link));
  await expectAnimals(page, ids);
});

async function hold(
  page: Page,
  pattern: string,
  reply?: ReturnType<typeof session>,
) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const requested = page.waitForRequest(pattern);
  await page.route(pattern, async (route) => {
    await gate;
    if (reply) await route.fulfill({ json: reply });
    else await route.continue();
  });
  return async () => {
    const request = await requested;
    release();
    await (await request.response())!.finished();
  };
}

async function settings(page: Page, saved?: ReturnType<typeof session>) {
  if (saved) {
    await page.addInitScript(
      (data) => localStorage.setItem("lc.auth", JSON.stringify(data)),
      saved,
    );
  }
  await page.goto("/display/");
  await expect(page.getByTestId("qr")).toHaveAttribute("src", /^data:image/);
  await page.keyboard.press("s");
  return page.locator(".settings-account");
}

test("saved account shows its name before the plan without guest or failure flashes", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const forbidden = /Sign in with Google|Couldn't sign in/;
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of [...record.addedNodes, ...record.removedNodes]) {
          if (forbidden.test(node.textContent ?? ""))
            sessionStorage.setItem("accountFlash", node.textContent!);
        }
      }
    }).observe(document, { childList: true, subtree: true });
  });
  const release = await hold(page, "**/api/me");
  const account = await settings(page, session(randomUUID()));
  const name = account.getByText("River", { exact: true });
  await expect(name).toBeVisible();
  const line = await name.elementHandle();
  await expect(account.getByRole("button", { name: "Sign out" })).toBeEnabled();
  await release();
  await expect(
    account.getByText("River · Member", { exact: true }),
  ).toBeVisible();
  expect(await line.textContent()).toBe("River · Member");
  expect(
    await page.evaluate(() => sessionStorage.getItem("accountFlash")),
  ).toBeNull();
});

test("expired account shows only the spinner until token refresh finishes", async ({
  page,
}) => {
  const saved = session(randomUUID());
  const release = await hold(
    page,
    "**/auth/v1/token?grant_type=refresh_token",
    saved,
  );
  const account = await settings(page, {
    ...saved,
    expires_at: saved.expires_at - 7200,
  });
  const spinner = account.getByRole("status", {
    name: "Checking your account",
  });
  await expect(spinner).toBeVisible();
  await expect(account.getByRole("button")).toHaveCount(0);
  await release();
  await expect(account.getByText(/^River/)).toBeVisible();
  await expect(account.getByRole("button", { name: "Sign out" })).toBeEnabled();
  await expect(spinner).toHaveCount(0);
});

for (const reducedMotion of ["reduce", "no-preference"] as const) {
  test(`guest sees account progress while the script loads (motion: ${reducedMotion})`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion });
    const release = await hold(page, "**/account-*.js");
    const account = await settings(page);
    const spinner = account.getByRole("status", {
      name: "Checking your account",
    });
    await expect(spinner).toBeVisible();
    await expect(
      account.getByRole("heading", { name: "Account" }),
    ).toBeVisible();
    if (reducedMotion === "reduce") {
      await expect(account.getByText("Checking…")).toBeVisible();
      expect(
        await account.evaluate(
          (el) => el.getAnimations({ subtree: true }).length,
        ),
      ).toBe(0);
    } else {
      await expect(spinner).toHaveCSS("width", "24px");
    }
    await release();
    await expect(
      account.getByRole("button", { name: "Sign in with Google" }),
    ).toBeEnabled();
    await expect(spinner).toHaveCount(0);
  });
}

test("a late plan cannot restore a signed-out account", async ({ page }) => {
  await page.route("**/auth/v1/logout?scope=local", (route) =>
    route.fulfill({ status: 204 }),
  );
  const release = await hold(page, "**/api/me");
  const account = await settings(page, session(randomUUID()));
  await account.getByRole("button", { name: "Sign out" }).click();
  await account.getByRole("button", { name: /Tap again/ }).click();
  const guest = account.getByRole("button", { name: "Sign in with Google" });
  await expect(guest).toBeEnabled();
  await release();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await expect(guest).toBeEnabled();
  await expect(account).not.toContainText(/River|Member|Sign out/);
});

test("account buttons stay in place while the plan and aquarium load", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1180, height: 688 });
  const plan = await hold(page, "**/api/me");
  const tank = await hold(page, "**/api/tank");
  const account = await settings(page, session(randomUUID()));
  const toggle = account.getByRole("button", { name: "My aquariums" });
  const buttons = [
    account.getByRole("button", { name: "Sign out" }),
    toggle,
    page.getByTestId("clear-all-animals"),
  ];
  const positions = () =>
    Promise.all(
      buttons.map((button) =>
        button.evaluate((el) => {
          const { x, y } = el.getBoundingClientRect();
          return [x, y];
        }),
      ),
    );
  await expect(account.getByText("Checking this aquarium…")).toBeVisible();
  await expect(toggle).toBeDisabled();
  const initial = await positions();
  async function checkPositions() {
    const current = await positions();
    current
      .flat()
      .forEach((value, i) =>
        expect(Math.abs(value - initial.flat()[i])).toBeLessThanOrEqual(2),
      );
  }
  await plan();
  await expect(account.getByText("River · Member")).toBeVisible();
  await checkPositions();
  await tank();
  await expect(toggle).toBeEnabled();
  await expect(account.getByText("Saved to your account")).toBeVisible();
  await checkPositions();
});

test("account buttons stay in place when the plan follows an email address", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1180, height: 688 });
  const release = await hold(page, "**/api/me");
  const email = "alexandra.montgomery.williams@example.com";
  const saved = session(randomUUID());
  const user = { id: saved.user.id, email, user_metadata: { full_name: "" } };
  const account = await settings(page, { ...saved, user });
  await expect(account.getByText(email, { exact: true })).toBeVisible();
  const buttons = [
    account.getByRole("button", { name: "Sign out" }),
    account.getByRole("button", { name: "My aquariums" }),
    page.getByTestId("clear-all-animals"),
  ];
  await expect(buttons[1]).toBeEnabled();
  const positions = () =>
    Promise.all(
      buttons.map((button) =>
        button.evaluate((el) => el.getBoundingClientRect().y),
      ),
    );
  const before = await positions();
  await release();
  await expect(account.getByText(email + " · Member")).toBeVisible();
  const after = await positions();
  for (const [i, y] of after.entries()) {
    expect.soft(Math.abs(y - before[i])).toBeLessThanOrEqual(2);
  }
});
