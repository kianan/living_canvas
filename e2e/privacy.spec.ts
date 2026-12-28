import { expect, test } from "./fixtures";

test("families can find privacy, email the project and return home", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByText(
      "Children color a sea animal on a tablet. A moment later it swims across the big screen, with everybody else’s.",
    ),
  ).toBeVisible();
  await expect(
    page.getByText(
      "A grown-up can sign in with Google to link the big screen to their own account.",
    ),
  ).toBeVisible();
  await page.getByRole("link", { name: "Privacy" }).click();
  await expect(page).toHaveURL("/privacy/");
  await expect(page).toHaveTitle("Privacy policy — Living Canvas");
  const contact = page.locator("#contact");
  const address = await contact.innerText();
  expect(address).toMatch(/^\S+@\S+\.\S+$/);
  await expect(page.getByRole("link", { name: address })).toHaveAttribute(
    "href",
    "mailto:" + address,
  );
  await page.getByRole("link", { name: "Back to Living Canvas" }).click();
  await expect(page).toHaveURL("/");
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("the full privacy notice is readable", async ({ page }) => {
    await page.goto("/privacy/");
    await expect(page).toHaveTitle("Privacy policy — Living Canvas");
    for (const name of [
      "Privacy policy",
      "Google sign-in for grown-ups",
      "What we get from Google",
      "What we use it for",
      "Where it is stored",
      "Who we share it with",
      "Deleting your data",
      "Changes",
    ]) {
      await expect(
        page.getByRole("heading", { name, exact: true }),
      ).toBeVisible();
    }
    for (const text of [
      "This is the privacy policy for Living Canvas at canvas.kianan.dev.",
      "Living Canvas is a small family project. Children don’t need an account.",
      "Contact:",
      "We save drawings you send and any name you type on them so we can show them on the big screen.",
      "Everyone with the aquarium’s link or QR code can see them.",
      "Try a nickname instead of a real name.",
      "Only after a grown-up chooses “Sign in with Google” do we get their email address, name, profile picture address and Google account ID.",
      "We never get their password.",
      "We can’t access Gmail, Drive, contacts, calendar or anything else in their Google account.",
      "We use Google data only to sign the grown-up in, show their name or email in the big screen’s settings menu and find the aquariums they own.",
      "We never use it for advertising, building profiles or training AI.",
      "We send Google data over an encrypted connection and keep it in our database at Supabase until the grown-up asks us to delete it.",
      "The browser on the big screen keeps the grown-up signed in until they choose “Sign out” or their session is no longer valid.",
      "We don’t share Google data with anyone.",
      "We never sell it.",
      "Supabase (database and sign-in) and Vercel (website) process it for us only to run Living Canvas.",
      "Supabase stores drawings.",
      "your browser remembers your aquarium, settings and unfinished pictures.",
      "Drawings stay until they’re deleted.",
      "There’s no automatic daily deletion.",
      "Each aquarium keeps its newest 100 drawings.",
      "We delete older drawings to make room for new ones.",
      "To have us delete your drawings or your Living Canvas account and its Google data, write to our contact address.",
      "You can also remove Living Canvas from the apps with access to your Google account.",
      "This ends our access but doesn’t delete data we’ve already stored.",
      "Vercel Web Analytics to count visits without cookies and without sharing your aquarium’s link",
      "If we change how we use Google data, we’ll post the change on this page with a new date before it takes effect.",
      /Last changed: .*\d{4}/,
    ]) {
      await expect(page.getByText(text)).toBeVisible();
    }
    await expect(page.locator("#contact")).toHaveText(/\S+@\S+/);
    await expect(
      page.getByRole("link", { name: "contact address" }),
    ).toHaveAttribute("href", "#contact");
    const connections = page.getByRole("link", {
      name: "apps with access to your Google account",
    });
    await expect(connections).toBeVisible();
    await expect(connections).toHaveAttribute(
      "href",
      "https://myaccount.google.com/connections",
    );
    await expect(
      page.getByRole("link", { name: "Back to Living Canvas" }),
    ).toBeVisible();
  });
});

test("home and privacy fit a 390px phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/", "/privacy/"]) {
    await page.goto(path);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      path,
    ).toBeLessThanOrEqual(390);
  }
});

test("privacy loads no Three.js or sign-in code and makes no API calls", async ({
  page,
}) => {
  const apiCalls: string[] = [];
  const scripts: Promise<string>[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/"))
      apiCalls.push(request.url());
  });
  page.on("response", (response) => {
    if (
      response.request().resourceType() === "script" ||
      response.headers()["content-type"]?.includes("javascript")
    ) {
      scripts.push(response.text());
    }
  });
  await page.goto("/privacy/");
  // Vite hashes chunk names, so check the code inside each bundle.
  for (const source of await Promise.all(scripts)) {
    expect(source).not.toMatch(
      /WebGLRenderer|__THREE__|signInWithOAuth|GoTrueClient|auth\/v1/,
    );
  }
  expect(apiCalls).toEqual([]);
});
