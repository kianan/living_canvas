import { expect, test } from "./fixtures";

test("families can find privacy, email the project and return home", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByText(
      "Children color a sea animal on a tablet and watch it swim on the big screen with everyone else’s animals.",
    ),
  ).toBeVisible();
  await expect(
    page.getByText(/grown-up can sign in with Google to keep their aquarium/i),
  ).toBeVisible();
  await page.getByRole("link", { name: "Privacy" }).click();
  await expect(page).toHaveURL("/privacy/");
  await expect(page).toHaveTitle("Privacy — Living Canvas");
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
    for (const text of [
      "Living Canvas is a small family project. Children don’t need an account.",
      "Contact:",
      "We save drawings you send and any name you type on them so we can show them on the big screen.",
      "Everyone with the aquarium’s link or QR code can see them.",
      "Try a nickname instead of a real name.",
      "Google sign-in for grown-ups",
      "we store the email address, name and profile picture address Google sends us.",
      "We also keep track of which aquariums belong to that grown-up.",
      "We use Google data only to keep a grown-up’s aquariums together.",
      "We never sell it or use it for advertising.",
      "Supabase stores drawings and accounts. Vercel hosts the website.",
      "your browser remembers your aquarium, settings and unfinished pictures.",
      "Drawings and accounts stay until they’re deleted.",
      "There’s no automatic daily deletion.",
      "Each aquarium keeps its newest 100 drawings.",
      "We delete older drawings to make room for new ones.",
      "To have drawings or an account removed, write to our contact address.",
      "Vercel Web Analytics to count visits without cookies and without sharing your aquarium’s link",
      /Last changed: .*\d{4}/,
    ]) {
      await expect(page.getByText(text)).toBeVisible();
    }
    await expect(page.locator("#contact")).toHaveText(/\S+@\S+/);
    await expect(
      page.getByRole("link", { name: "contact address" }),
    ).toHaveAttribute("href", "#contact");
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
