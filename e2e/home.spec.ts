import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

test("start links lead to the instructions and the aquarium", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: "How to start" }).click();
  await expect(
    page.getByRole("heading", { name: "Scan the code" }),
  ).toBeInViewport();
  await page.getByRole("link", { name: "Open the aquarium" }).click();
  await expect(page).toHaveURL("/display/");
});

for (const width of [390, 820, 1280]) {
  test(`at ${width}px the keyboard scrolls the places independently`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    const strip = page.getByRole("region", { name: "The eight places" });
    await strip.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        strip
          .locator("img")
          .first()
          .evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBeGreaterThan(0);
    await strip.press("ArrowRight");
    await expect
      .poll(() => strip.evaluate((row) => row.scrollLeft))
      .toBeGreaterThan(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  });
}

test.describe("touch", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("a swipe moves just the places", async ({ page, browserName }) => {
    // Playwright exposes native touch drags through Chromium's protocol.
    test.skip(browserName !== "chromium", "Requires CDP touch input");
    await page.goto("/");
    const strip = page.getByRole("region", { name: "The eight places" });
    await strip.scrollIntoViewIfNeeded();
    const y = await strip.evaluate(
      (row) => row.getBoundingClientRect().top + 80,
    );
    const session = await page.context().newCDPSession(page);
    for (const x of [330, 270, 210, 150, 90, 30]) {
      await session.send("Input.dispatchTouchEvent", {
        type: x === 330 ? "touchStart" : "touchMove",
        touchPoints: [{ x, y }],
      });
    }
    await session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect
      .poll(() => strip.evaluate((row) => row.scrollLeft))
      .toBeGreaterThan(0);
    expect(await page.evaluate(() => window.scrollX)).toBe(0);
  });
});

test.describe("static home page", () => {
  test.use({ javaScriptEnabled: false, reducedMotion: "reduce" });
  test("all copy is readable without scripts and reduced motion stops the scene", async ({
    page,
  }) => {
    await page.goto("/");
    const copy = [
      "Living Canvas",
      "Color a fish.",
      "Watch it swim.",
      "Children color a sea animal on a tablet. A moment later it swims across the big screen, with everybody else’s.",
      "Open the aquarium",
      "How to start",
      "On a TV, a projector or a laptop. A square code appears in the corner.",
      "Scan the code",
      "Point the tablet’s camera at it. The coloring page opens, with nothing to install.",
      "Color and send",
      "Pick one of 25 sea animals, color it, add a name if you like, and send it off to swim.",
      "Eight places to swim",
      "Change the place at any time. The animals keep swimming.",
      "Coral reef",
      "Sunken ship",
      "Icy sea",
      "Outer space",
      "Candy sea",
      "Fish bowl",
      "Sunset",
      "Blue lagoon",
      "For grown-ups",
      "No account for children",
      "They scan and color. That’s all.",
      "Only people with the link",
      "Everyone who has your code or link can see the drawings and add new ones. Nobody else can find them.",
      "Signing in is optional",
      "A grown-up can sign in with Google to link the big screen to their own account.",
      "No advertising",
      "Living Canvas is a small family project.",
      "Privacy",
    ];
    for (const text of copy) {
      await expect(page.getByText(text).first()).toBeVisible();
    }
    await expect(page.getByRole("link")).toHaveText([
      "Open the aquarium",
      "How to start",
      "Support me on Ko-fi",
      "Write to me",
      "Privacy",
    ]);
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  });
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  test("support follows For grown-ups and precedes the footer", async ({
    page,
  }) => {
    await page.goto("/");
    const support = page.locator("section#support");
    await expect(
      page.locator("section:has(> h2:text-is('For grown-ups')) + #support"),
    ).toBeVisible();
    await expect(
      page.locator("main:has(> #support:last-child) + footer"),
    ).toBeVisible();
    await expect(support.getByRole("heading")).toHaveText(
      "Like it? Buy me a coffee.",
    );
    await expect(support.locator("p")).toHaveText([
      "Living Canvas is free and made by one parent. If your kids love it, you can help keep it running.",
      "Using Living Canvas at your school, café or venue? Write to me and let’s work something out.",
    ]);
    const link = support.getByRole("link", { name: "Support me on Ko-fi" });
    await expect(link).toHaveAttribute("href", "https://ko-fi.com/kianan");
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    await expect(
      support.getByRole("link", { name: "Write to me" }),
    ).toHaveAttribute(
      "href",
      "mailto:kianan@gmail.com?subject=Living%20Canvas%20at%20our%20place",
    );
    for (const width of [390, 820, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(link).toBeVisible();
      expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  });

  test("initial phone requests stay on the same origin and avoid /api/", async ({
    page,
  }) => {
    // Without JavaScript, browsers ignore loading="lazy" to prevent scroll
    // tracking, so the initial load size limit only applies with scripts on.
    await checkLocalRequests(page);
  });
});

for (const path of ["/color/", "/display/", "/privacy/"]) {
  test(`${path} has no Ko-fi link`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('a[href*="ko-fi.com" i]')).toHaveCount(0);
  });
}

test("initial home requests stay local and within 300 kB", async ({ page }) => {
  await checkInitialRequests(page);
});

test("initial load stays within 300 kB when the places are visible on a portrait screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1080, height: 1920 });
  await checkInitialRequests(page);
});

async function checkInitialRequests(page: Page) {
  const sizes: Promise<number>[] = [];
  page.on("response", (response) =>
    sizes.push(response.body().then((body) => body.length)),
  );
  await checkLocalRequests(page);
  expect(
    (await Promise.all(sizes)).reduce((sum, size) => sum + size, 0),
  ).toBeLessThanOrEqual(300_000);
}

async function checkLocalRequests(page: Page) {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto("/", { waitUntil: "networkidle" });
  for (const url of requests) {
    expect(new URL(url).origin).toBe(new URL(page.url()).origin);
    expect(new URL(url).pathname).not.toMatch(/^\/api\//);
  }
}
