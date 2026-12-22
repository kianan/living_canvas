import { newId } from "../../src/shared/id";
import { expect, test } from "../fixtures";

interface CapturedScript {
  readonly url: string;
  readonly ok: boolean;
  readonly textPromise: Promise<string>;
}

const SUPABASE_CLIENT_SIGNATURES = [
  "SupabaseClient",
  "RealtimeClient",
  "GoTrueClient",
  "PostgrestClient",
  "supabaseUrl is required",
  "supabaseKey is required",
  "/realtime/v1",
  "/auth/v1",
  "/rest/v1",
];

test("scripts loaded by /color/ do not contain the Supabase client", async ({
  page,
}) => {
  const capturedScripts: CapturedScript[] = [];

  page.on("response", (response) => {
    const resourceType = response.request().resourceType();
    const contentType = response.headers()["content-type"] ?? "";
    const isScript =
      resourceType === "script" ||
      contentType.includes("javascript") ||
      response.url().endsWith(".js");

    if (isScript) {
      capturedScripts.push({
        url: response.url(),
        ok: response.ok(),
        textPromise: response.ok() ? response.text() : Promise.resolve(""),
      });
    }
  });

  const sessionId = newId();
  await page.goto(`/color/?s=${sessionId}&test=1`);
  await expect(page.getByTestId("canvas")).toBeVisible();
  await page.waitForFunction(() => Boolean(window.__lc?.canvas));
  await page.waitForLoadState("networkidle");

  expect(capturedScripts.length).toBeGreaterThan(0);

  for (const script of capturedScripts) {
    expect(script.ok, `Failed to load script ${script.url}`).toBe(true);
    expect(
      script.url.toLowerCase(),
      `Unexpected Supabase script URL loaded by /color/: ${script.url}`,
    ).not.toContain("supabase");

    const body = await script.textPromise;
    for (const signature of SUPABASE_CLIENT_SIGNATURES) {
      expect(
        body,
        `Script ${script.url} loaded by /color/ contained Supabase client marker "${signature}"`,
      ).not.toContain(signature);
    }
  }
});
