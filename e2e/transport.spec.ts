import type { Drawing } from "../src/shared/types";
import { collectPageErrors, expect, test } from "./fixtures";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface TestDisplayWindow extends Window {
  __testOnDrawing?: (drawing: Drawing) => Promise<void>;
  __testUnsubscribe?: () => void;
}

test("submitting on /color/ through the hook reaches /display/ subscriber and persists across reload", async ({
  context,
  page: displayPage,
}) => {
  const colorPage = await context.newPage();
  const colorErrors = collectPageErrors(colorPage);

  try {
    await displayPage.goto("/display/?test=1");

    const app = displayPage.locator("#app");
    await expect(app).toHaveAttribute("data-session-id", UUID_REGEX);
    await expect(displayPage.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(displayPage.getByTestId("theme-title")).toHaveText("Aquarium");

    const sessionId = await app.getAttribute("data-session-id");
    if (!sessionId) {
      throw new Error("Expected #app to have a data-session-id attribute");
    }

    let resolveReceived: ((drawing: Drawing) => void) | null = null;
    const receivedPromise = new Promise<Drawing>((resolve) => {
      resolveReceived = resolve;
    });

    await displayPage.exposeFunction("__testOnDrawing", (drawing: Drawing) => {
      resolveReceived?.(drawing);
    });

    await displayPage.evaluate((sid) => {
      const transport = window.__lc?.transport;
      if (!transport) {
        throw new Error(
          "window.__lc.transport is not registered on /display/?test=1",
        );
      }
      const win = window as TestDisplayWindow;
      win.__testUnsubscribe = transport.subscribe(sid, (drawing) => {
        void win.__testOnDrawing?.(drawing);
      });
    }, sessionId);

    await colorPage.goto(`/color/?s=${sessionId}&test=1`);
    await expect(colorPage.getByTestId("canvas")).toBeVisible();

    const pngBytes = [
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02, 0x03, 0x04,
    ];

    const submitted = await colorPage.evaluate(
      async ({ sid, bytes }) => {
        const transport = window.__lc?.transport;
        if (!transport) {
          throw new Error(
            "window.__lc.transport is not registered on /color/?test=1",
          );
        }
        const blob = new Blob([new Uint8Array(bytes)], { type: "image/png" });
        return transport.submit(sid, blob, {
          templateId: "fish-basic",
          name: "Bubbles",
        });
      },
      { sid: sessionId, bytes: pngBytes },
    );

    const received = await receivedPromise;
    expect(received).toEqual(submitted);
    expect(received.sessionId).toBe(sessionId);
    expect(received.templateId).toBe("fish-basic");
    expect(received.name).toBe("Bubbles");
    expect(received.imageUrl).toMatch(/^data:image\/png;base64,/);

    const base64 = received.imageUrl.slice("data:image/png;base64,".length);
    expect(Array.from(Buffer.from(base64, "base64"))).toEqual(pngBytes);

    await displayPage.reload();
    await expect(app).toHaveAttribute("data-session-id", sessionId);
    await expect(displayPage.getByTestId("theme-title")).toHaveText("Aquarium");

    const listedAfterReload = await displayPage.evaluate(async (sid) => {
      const transport = window.__lc?.transport;
      if (!transport) {
        throw new Error(
          "window.__lc.transport is not registered after reloading /display/?test=1",
        );
      }
      return transport.list(sid);
    }, sessionId);

    expect(listedAfterReload).toEqual([submitted]);
  } finally {
    await colorPage.close();
  }

  expect(colorErrors).toEqual([]);
});

test("transport test hook is only exposed when test=1 is present", async ({
  page,
}) => {
  await page.goto("/display/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByTestId("theme-title")).toHaveText("Aquarium");
  expect(await page.evaluate(() => window.__lc !== undefined)).toBe(false);

  await page.goto("/color/?test=1");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByTestId("theme-title")).toHaveText("Aquarium");
  await expect(page.getByTestId("scan-message")).toBeVisible();
  expect(
    await page.evaluate(() => window.__lc?.transport !== undefined),
  ).toBe(true);
});
