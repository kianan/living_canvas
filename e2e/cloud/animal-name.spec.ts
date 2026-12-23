import { collectPageErrors, expect, test } from "../fixtures";
import { patient } from "../patience";

// Valid 1x1 transparent PNG.
const MINIMAL_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

test('drawing submitted through the hook with the name "Zoë 🐢" is listed with it on another device', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(patient(45_000));

  const displayContext = await browser.newContext({ baseURL });
  const colorContext = await browser.newContext({ baseURL });
  const displayPage = await displayContext.newPage();
  const colorPage = await colorContext.newPage();
  const displayErrors = collectPageErrors(displayPage);
  const colorErrors = collectPageErrors(colorPage);

  try {
    await displayPage.goto("/display/?test=1");
    await displayPage.waitForFunction(() =>
      Boolean(window.__lc?.transport && window.__lc?.display),
    );

    const joinUrlEl = displayPage.getByTestId("join-url");
    await expect(joinUrlEl).toHaveText(/\/color\/\?s=/);
    const joinUrl = (await joinUrlEl.textContent())?.trim();
    if (!joinUrl) {
      throw new Error("Expected join URL text on display page");
    }
    const sessionId = new URL(joinUrl).searchParams.get("s");
    if (!sessionId) {
      throw new Error("Expected session id in join URL");
    }

    await colorPage.goto(`${joinUrl}&test=1`);
    await expect(colorPage.getByTestId("canvas")).toBeVisible();
    await colorPage.waitForFunction(() => Boolean(window.__lc?.transport));

    const submitted = await colorPage.evaluate(
      async ({ sid, pngBase64 }) => {
        const transport = window.__lc?.transport;
        if (!transport) {
          throw new Error("window.__lc.transport is not registered");
        }
        const binary = atob(pngBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        const png = new Blob([bytes], { type: "image/png" });
        return transport.submit(sid, png, {
          templateId: "fish-basic",
          name: "Zoë 🐢",
        });
      },
      { sid: sessionId, pngBase64: MINIMAL_PNG_BASE64 },
    );

    expect(submitted.name).toBe("Zoë 🐢");

    const listed = await displayPage.evaluate(async (sid) => {
      const transport = window.__lc?.transport;
      if (!transport) {
        throw new Error("window.__lc.transport is not registered");
      }
      return transport.list(sid);
    }, sessionId);

    expect(listed).toHaveLength(1);
    expect(listed[0].id).toBe(submitted.id);
    expect(listed[0].name).toBe("Zoë 🐢");
  } finally {
    await displayContext.close();
    await colorContext.close();
  }

  expect(displayErrors).toEqual([]);
  expect(colorErrors).toEqual([]);
});
