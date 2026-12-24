import { PAGES } from "../src/shared/pages";
import { expect, test } from "./fixtures";

const SAMPLE_TANK_ID = "550e8400-e29b-41d4-a716-446655440000";

const ROUTES = [
  { path: "/", heading: "Living Canvas", hasThemeTitle: false },
  {
    path: `${PAGES.color.path}?s=${SAMPLE_TANK_ID}`,
    heading: PAGES.color.heading,
    hasThemeTitle: true,
  },
  {
    path: PAGES.display.path,
    heading: PAGES.display.heading,
    hasThemeTitle: true,
  },
] as const;

for (const route of ROUTES) {
  test(`${route.path} makes no /_vercel/ requests and logs no errors`, async ({
    page,
  }) => {
    const vercelRequests: string[] = [];

    page.on("request", (request) => {
      const url = request.url();
      let pathname = "";
      try {
        pathname = new URL(url).pathname;
      } catch {
        // Ignore non-standard request URLs.
      }
      if (pathname.startsWith("/_vercel/") || url.includes("/_vercel/")) {
        vercelRequests.push(url);
      }
    });

    const response = await page.goto(route.path, { waitUntil: "load" });
    expect(response?.ok()).toBe(true);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      route.heading,
    );
    if (route.hasThemeTitle) {
      await expect(page.getByTestId("theme-title")).toHaveText("Aquarium");
    }

    const vercelScriptSrcs = await page.evaluate(() =>
      Array.from(document.querySelectorAll("script"))
        .map((script) => script.getAttribute("src") ?? "")
        .filter((src) => src.includes("/_vercel/")),
    );

    expect(vercelRequests).toEqual([]);
    expect(vercelScriptSrcs).toEqual([]);
  });
}
