import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Drawing } from "../src/shared/types";
import { expect, test } from "./fixtures";
import { patient } from "./patience";

const VALID_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";
const VALID_PNG_DATA_URL = `data:image/png;base64,${VALID_PNG_BASE64}`;

const themePath = fileURLToPath(
  new URL("../public/themes/aquarium/theme.json", import.meta.url),
);
const ALL_TEMPLATE_IDS = (
  JSON.parse(readFileSync(themePath, "utf8")) as {
    readonly templates: readonly string[];
  }
).templates;

function makeDrawing(
  id: string,
  options?: { readonly templateId?: string; readonly name?: string },
): Drawing {
  return {
    id,
    sessionId: "550e8400-e29b-41d4-a716-446655440000",
    templateId: options?.templateId ?? "fish-basic",
    imageUrl: VALID_PNG_DATA_URL,
    createdAt: "2026-12-23T00:00:00.000Z",
    ...(options?.name !== undefined ? { name: options.name } : {}),
  };
}

test("a named drawing arrives with its name", async ({ page }) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(
    () => Boolean(window.__lc?.display && window.__lc?.transport),
    undefined,
    { timeout: patient(10_000) },
  );

  const app = page.locator("#app");
  await expect(app).toHaveAttribute("data-session-id", /.+/);
  const sessionId = await app.getAttribute("data-session-id");
  if (!sessionId) {
    throw new Error("Expected #app[data-session-id]");
  }

  await page.evaluate(
    async ({ sid, b64 }) => {
      const transport = window.__lc?.transport;
      if (!transport) {
        throw new Error("window.__lc.transport is not registered");
      }
      const binary = atob(b64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: "image/png" });
      await transport.submit(sid, blob, {
        id: "core-named-1",
        templateId: "fish-basic",
        name: "Nemo",
      });
    },
    { sid: sessionId, b64: VALID_PNG_BASE64 },
  );

  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const pos = window.__lc?.display
            ?.positions()
            .find((p) => p.id === "core-named-1");
          return pos
            ? { name: pos.name ?? null, hasTag: Boolean(pos.nameTag) }
            : null;
        }),
      { timeout: patient(5_000) },
    )
    .toEqual({ name: "Nemo", hasTag: true });

  await page.evaluate(async (drawing) => {
    await window.__lc?.display?.addDrawing(drawing, { arrival: "instant" });
  }, makeDrawing("core-unnamed-1"));

  const unnamed = await page.evaluate(() => {
    const pos = window.__lc?.display
      ?.positions()
      .find((p) => p.id === "core-unnamed-1");
    return pos
      ? { name: pos.name ?? null, hasTag: Boolean(pos.nameTag) }
      : null;
  });
  expect(unnamed).toEqual({ name: null, hasTag: false });
});

test("L switches the look and back", async ({ page }) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  const initial = await page.evaluate(async (drawing) => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("window.__lc.display is not registered");
    }
    await display.addDrawing(drawing, { arrival: "instant" });
    return { look: display.look(), ids: display.ids() };
  }, makeDrawing("core-look-1"));

  expect(initial).toEqual({ look: "flat", ids: ["core-look-1"] });

  await page.keyboard.press("L");
  expect(
    await page.evaluate(() => ({
      look: window.__lc?.display?.look(),
      ids: window.__lc?.display?.ids(),
    })),
  ).toEqual({ look: "puffy", ids: ["core-look-1"] });

  await page.keyboard.press("l");
  expect(
    await page.evaluate(() => ({
      look: window.__lc?.display?.look(),
      ids: window.__lc?.display?.ids(),
    })),
  ).toEqual({ look: "flat", ids: ["core-look-1"] });

  await page.goto("/display/?test=1&look=puffy");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });
  expect(await page.evaluate(() => window.__lc?.display?.look())).toBe("puffy");
});

test("an animal of every template can be added without an error and clear() empties the tank", async ({
  page,
}) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display), undefined, {
    timeout: patient(10_000),
  });

  const drawings = ALL_TEMPLATE_IDS.map((templateId) =>
    makeDrawing(`core-${templateId}`, { templateId }),
  );

  const loaded = await page.evaluate(async (items) => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("window.__lc.display is not registered");
    }
    for (const item of items) {
      await display.addDrawing(item, { arrival: "instant" });
    }
    return {
      count: display.count(),
      ids: display.ids(),
    };
  }, drawings);

  expect(loaded.count).toBe(ALL_TEMPLATE_IDS.length);
  expect(loaded.ids).toEqual(drawings.map((d) => d.id));

  const cleared = await page.evaluate(() => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("window.__lc.display is not registered");
    }
    display.clear();
    return {
      count: display.count(),
      ids: display.ids(),
    };
  });

  expect(cleared).toEqual({ count: 0, ids: [] });
});

test("shows fallback message instead of crashing when WebGL is unavailable", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      configurable: true,
      writable: true,
      value(
        this: HTMLCanvasElement,
        contextId: string,
        options?: unknown,
      ): RenderingContext | null {
        if (
          contextId === "webgl2" ||
          contextId === "webgl" ||
          contextId === "experimental-webgl"
        ) {
          return null;
        }
        return Reflect.apply(originalGetContext, this, [
          contextId,
          options,
        ]) as RenderingContext | null;
      },
    });
  });

  await page.goto("/display/");

  await expect(page.getByTestId("webgl-fallback")).toBeVisible();
  await expect(page.getByTestId("webgl-fallback")).toHaveText(
    "This screen can't show the aquarium",
  );
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByTestId("theme-title")).toHaveText("Aquarium");
  await expect(page.getByTestId("qr")).toBeVisible();
});
