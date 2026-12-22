import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { inspectPng } from "../server/png.js";
import {
  buildSamplePng,
  extractH1,
  parseTargetUrl,
  REQUEST_TIMEOUT_MS,
  runCli,
  USAGE,
  type FetchLike,
} from "./liveChecks.mjs";

const BASE_URL = "https://example.test";
const SIGNED_URL_ORIGIN = "https://example.supabase.co";
const SECRET_SIGNED_TOKEN = "SIGNED_TOKEN_CANARY_987654321";
const SECRET_HEADER_VALUE = "HEADER_SECRET_CANARY_123456789";
const CHECK_LIVE_SCRIPT = fileURLToPath(
  new URL("./check-live.mjs", import.meta.url),
);

interface FakeDrawing {
  id: string;
  sessionId: string;
  templateId: string;
  bytes: Uint8Array;
  signedUrl: string;
}

interface FakeSiteOverrides {
  pageStatus?: Partial<Record<string, number>>;
  pageHtml?: Partial<Record<string, string>>;
  themeResponse?: () => Response;
  firstUploadStatus?: number;
  retryUploadStatus?: number;
  listResponse?: (sessionId: string, stored: FakeDrawing[]) => Response;
  imageResponse?: (drawing: FakeDrawing) => Response | Promise<Response>;
  textUploadStatus?: number;
  otherTankDrawings?: Array<{ id: string; imageUrl: string }>;
  cleanupStatus?: number;
}

interface RecordedRequest {
  url: string;
  method: string;
  hasSignal: boolean;
}

async function bodyToBytes(
  body: BodyInit | null | undefined,
): Promise<Uint8Array> {
  if (body === null || body === undefined) {
    return new Uint8Array(0);
  }
  if (body instanceof Uint8Array) {
    return new Uint8Array(body);
  }
  if (typeof body === "string") {
    return new TextEncoder().encode(body);
  }
  const response = new Response(body);
  return new Uint8Array(await response.arrayBuffer());
}

function sensitiveHeaders(contentType: string): HeadersInit {
  return {
    "Content-Type": contentType,
    "X-Debug-Secret": SECRET_HEADER_VALUE,
    "Set-Cookie": `session=${SECRET_HEADER_VALUE}`,
  };
}

function createFakeSite(overrides: FakeSiteOverrides = {}): {
  fetch: FetchLike;
  requests: RecordedRequest[];
  validUploads: Array<{ sessionId: string; id: string; templateId: string }>;
  textUploads: number;
  signedUrls: string[];
} {
  const tanks = new Map<string, Map<string, FakeDrawing>>();
  const signedMap = new Map<string, FakeDrawing>();
  const requests: RecordedRequest[] = [];
  const validUploads: Array<{
    sessionId: string;
    id: string;
    templateId: string;
  }> = [];
  const signedUrls: string[] = [];
  let textUploads = 0;

  const defaultPages: Record<string, string> = {
    "/": "<!doctype html><html><body><h1>Living Canvas</h1></body></html>",
    "/color/":
      "<!doctype html><html><body><h1>Color your fish</h1></body></html>",
    "/display/": "<!doctype html><html><body><h1>Aquarium</h1></body></html>",
  };

  const fetch: FetchLike = async (input, init) => {
    const method = (init?.method ?? "GET").toUpperCase();
    requests.push({
      url: input,
      method,
      hasSignal: init?.signal instanceof AbortSignal,
    });

    const signedDrawing = signedMap.get(input);
    if (signedDrawing !== undefined) {
      if (overrides.imageResponse) {
        return overrides.imageResponse(signedDrawing);
      }
      return new Response(new Uint8Array(signedDrawing.bytes), {
        status: 200,
        headers: sensitiveHeaders("image/png"),
      });
    }

    const parsed = new URL(input);

    if (method === "GET" && parsed.pathname in defaultPages) {
      const status = overrides.pageStatus?.[parsed.pathname] ?? 200;
      const html =
        overrides.pageHtml?.[parsed.pathname] ?? defaultPages[parsed.pathname];
      return new Response(html, {
        status,
        headers: sensitiveHeaders("text/html; charset=utf-8"),
      });
    }

    if (method === "GET" && parsed.pathname === "/themes/aquarium/theme.json") {
      if (overrides.themeResponse) {
        return overrides.themeResponse();
      }
      return new Response(
        JSON.stringify({
          name: "aquarium",
          title: "Aquarium",
          background: { top: "#1b7fbd", bottom: "#08294d" },
          maxOnScreen: 30,
          motion: "swim",
          templates: ["fish-basic"],
        }),
        {
          status: 200,
          headers: sensitiveHeaders("application/json; charset=utf-8"),
        },
      );
    }

    if (method === "POST" && parsed.pathname === "/api/drawings") {
      const sessionId = parsed.searchParams.get("s") ?? "";
      const id = parsed.searchParams.get("id") ?? "";
      const templateId = parsed.searchParams.get("t") ?? "";
      const contentType = new Headers(init?.headers).get("content-type") ?? "";
      const bytes = await bodyToBytes(init?.body);

      if (!contentType.toLowerCase().startsWith("image/png")) {
        return new Response(JSON.stringify({ error: "unsupported_media" }), {
          status: 415,
          headers: sensitiveHeaders("application/json"),
        });
      }

      if (inspectPng(bytes) === null) {
        textUploads += 1;
        const status = overrides.textUploadStatus ?? 400;
        return new Response(JSON.stringify({ error: "invalid_png" }), {
          status,
          headers: sensitiveHeaders("application/json"),
        });
      }

      validUploads.push({ sessionId, id, templateId });
      let tank = tanks.get(sessionId);
      if (!tank) {
        tank = new Map<string, FakeDrawing>();
        tanks.set(sessionId, tank);
      }

      const existing = tank.get(id);
      if (existing) {
        const status = overrides.retryUploadStatus ?? 200;
        return new Response(
          JSON.stringify({
            id: existing.id,
            sessionId: existing.sessionId,
            templateId: existing.templateId,
            imageUrl: existing.signedUrl,
            createdAt: "2026-12-22T00:00:00.000Z",
          }),
          {
            status,
            headers: sensitiveHeaders("application/json"),
          },
        );
      }

      const signedUrl = `${SIGNED_URL_ORIGIN}/storage/v1/object/sign/tanks/${sessionId}/${id}.png?token=${SECRET_SIGNED_TOKEN}`;
      signedUrls.push(signedUrl);
      const drawing: FakeDrawing = {
        id,
        sessionId,
        templateId,
        bytes,
        signedUrl,
      };
      tank.set(id, drawing);
      signedMap.set(signedUrl, drawing);

      const status = overrides.firstUploadStatus ?? 201;
      return new Response(
        JSON.stringify({
          id: drawing.id,
          sessionId: drawing.sessionId,
          templateId: drawing.templateId,
          imageUrl: drawing.signedUrl,
          createdAt: "2026-12-22T00:00:00.000Z",
        }),
        {
          status,
          headers: sensitiveHeaders("application/json"),
        },
      );
    }

    if (method === "GET" && parsed.pathname === "/api/drawings") {
      const sessionId = parsed.searchParams.get("s") ?? "";
      const stored = Array.from(tanks.get(sessionId)?.values() ?? []);

      if (stored.length === 0 && overrides.otherTankDrawings !== undefined) {
        return new Response(
          JSON.stringify({ drawings: overrides.otherTankDrawings }),
          {
            status: 200,
            headers: sensitiveHeaders("application/json"),
          },
        );
      }

      if (overrides.listResponse) {
        return overrides.listResponse(sessionId, stored);
      }

      return new Response(
        JSON.stringify({
          drawings: stored.map((d) => ({
            id: d.id,
            sessionId: d.sessionId,
            templateId: d.templateId,
            imageUrl: d.signedUrl,
            createdAt: "2026-12-22T00:00:00.000Z",
          })),
        }),
        {
          status: 200,
          headers: sensitiveHeaders("application/json"),
        },
      );
    }

    if (method === "GET" && parsed.pathname === "/api/cleanup") {
      const status = overrides.cleanupStatus ?? 401;
      return new Response(JSON.stringify({ error: "unauthorized" }), {
        status,
        headers: sensitiveHeaders("application/json"),
      });
    }

    return new Response("not found", {
      status: 404,
      headers: sensitiveHeaders("text/plain"),
    });
  };

  return {
    fetch,
    requests,
    validUploads,
    get textUploads() {
      return textUploads;
    },
    signedUrls,
  };
}

async function runWithSite(
  site: ReturnType<typeof createFakeSite>,
  url = BASE_URL,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<{ exitCode: 0 | 1; stdout: string[]; stderr: string[] }> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const exitCode = await runCli([url], {
    fetch: site.fetch,
    stdout: (line) => stdout.push(line),
    stderr: (line) => stderr.push(line),
    timeoutMs,
  });
  return { exitCode, stdout, stderr };
}

function assertOnlyLineFailed(stdout: string[], failedIndex: number): void {
  expect(stdout).toHaveLength(6);
  for (let i = 0; i < 6; i += 1) {
    if (i === failedIndex) {
      expect(stdout[i].startsWith("❌ ")).toBe(true);
    } else {
      expect(stdout[i].startsWith("✅ ")).toBe(true);
    }
  }
}

describe("liveChecks", () => {
  it("builds a valid 1x1 PNG sample", () => {
    const png = buildSamplePng();
    expect(inspectPng(png)).toEqual({ width: 1, height: 1 });
    expect(png.byteLength).toBeGreaterThan(24);
  });

  it("extracts h1 text cleanly", () => {
    expect(extractH1("<h1>Living Canvas</h1>")).toBe("Living Canvas");
    expect(extractH1('<h1 class="x"> Color \n your fish </h1>')).toBe(
      "Color your fish",
    );
    expect(extractH1("<p>No heading</p>")).toBeNull();
  });

  it("validates target URLs and requires https unless host is localhost", () => {
    expect(parseTargetUrl("")).toEqual({ ok: false, error: USAGE });
    expect(parseTargetUrl("https://example.test/")).toEqual({
      ok: true,
      baseUrl: "https://example.test",
    });
    expect(parseTargetUrl("http://localhost:5173/")).toEqual({
      ok: true,
      baseUrl: "http://localhost:5173",
    });

    const plainHttp = parseTargetUrl("http://example.test");
    expect(plainHttp.ok).toBe(false);
    if (!plainHttp.ok) {
      expect(plainHttp.error).toContain("https://");
    }

    const withCreds = parseTargetUrl("https://user:pass@example.test");
    expect(withCreds.ok).toBe(false);
  });

  it("passes all 6 checks with exit code 0, sends only one test drawing, and never prints headers or signed URLs", async () => {
    const site = createFakeSite();
    const { exitCode, stdout, stderr } = await runWithSite(site);

    expect(exitCode).toBe(0);
    expect(stderr).toEqual([]);
    expect(stdout).toHaveLength(6);
    for (const line of stdout) {
      expect(line.startsWith("✅ ")).toBe(true);
    }

    // Every request gets an AbortSignal for the 15 s timeout.
    expect(REQUEST_TIMEOUT_MS).toBe(15_000);
    expect(site.requests.length).toBeGreaterThan(0);
    for (const req of site.requests) {
      expect(req.hasSignal).toBe(true);
    }

    // Only one test drawing is sent (same tankId and drawingId posted twice: 201 then 200).
    expect(site.validUploads).toHaveLength(2);
    expect(site.validUploads[0].sessionId).toBe(site.validUploads[1].sessionId);
    expect(site.validUploads[0].id).toBe(site.validUploads[1].id);
    expect(site.textUploads).toBe(1);
    expect(site.signedUrls).toHaveLength(1);

    // Output never prints headers or signed URLs.
    const combinedOutput = [...stdout, ...stderr].join("\n");
    expect(combinedOutput).not.toContain(SECRET_SIGNED_TOKEN);
    expect(combinedOutput).not.toContain(SECRET_HEADER_VALUE);
    expect(combinedOutput).not.toContain(SIGNED_URL_ORIGIN);
    expect(combinedOutput).not.toContain("X-Debug-Secret");
    expect(combinedOutput).not.toContain("Set-Cookie");
  });

  it("fails only check 1 when a page has wrong status or wrong h1", async () => {
    const badStatus = createFakeSite({ pageStatus: { "/color/": 500 } });
    const res1 = await runWithSite(badStatus);
    expect(res1.exitCode).toBe(1);
    assertOnlyLineFailed(res1.stdout, 0);

    const badH1 = createFakeSite({
      pageHtml: { "/display/": "<html><body><h1>Wrong</h1></body></html>" },
    });
    const res2 = await runWithSite(badH1);
    expect(res2.exitCode).toBe(1);
    assertOnlyLineFailed(res2.stdout, 0);
  });

  it("fails only check 2 when the theme file is not valid JSON", async () => {
    const htmlTheme = createFakeSite({
      themeResponse: () =>
        new Response("<html>not json</html>", {
          status: 200,
          headers: sensitiveHeaders("text/html"),
        }),
    });
    const res1 = await runWithSite(htmlTheme);
    expect(res1.exitCode).toBe(1);
    assertOnlyLineFailed(res1.stdout, 1);

    const invalidJsonTheme = createFakeSite({
      themeResponse: () =>
        new Response("{broken", {
          status: 200,
          headers: sensitiveHeaders("application/json"),
        }),
    });
    const res2 = await runWithSite(invalidJsonTheme);
    expect(res2.exitCode).toBe(1);
    assertOnlyLineFailed(res2.stdout, 1);
  });

  it("fails only check 3 when duplicate upload does not return 200 or initial upload does not return 201", async () => {
    const badRetry = createFakeSite({ retryUploadStatus: 201 });
    const res1 = await runWithSite(badRetry);
    expect(res1.exitCode).toBe(1);
    assertOnlyLineFailed(res1.stdout, 2);

    const badInitial = createFakeSite({ firstUploadStatus: 500 });
    const res2 = await runWithSite(badInitial);
    expect(res2.exitCode).toBe(1);
    assertOnlyLineFailed(res2.stdout, 2);
  });

  it("fails only check 4 when list is wrong or downloaded image bytes differ, without leaking signed URLs", async () => {
    const wrongBytes = createFakeSite({
      imageResponse: () =>
        new Response(new Uint8Array([1, 2, 3, 4]), {
          status: 200,
          headers: sensitiveHeaders("image/png"),
        }),
    });
    const res1 = await runWithSite(wrongBytes);
    expect(res1.exitCode).toBe(1);
    assertOnlyLineFailed(res1.stdout, 3);

    const throwingDownload = createFakeSite({
      imageResponse: (drawing) => {
        throw new Error(`Failed fetching ${drawing.signedUrl}`);
      },
    });
    const res2 = await runWithSite(throwingDownload);
    expect(res2.exitCode).toBe(1);
    assertOnlyLineFailed(res2.stdout, 3);

    const leakedCheck = [...res2.stdout, ...res2.stderr].join("\n");
    expect(leakedCheck).not.toContain(SECRET_SIGNED_TOKEN);
    expect(leakedCheck).not.toContain(SIGNED_URL_ORIGIN);
    expect(leakedCheck).not.toContain(SECRET_HEADER_VALUE);

    const wrongCount = createFakeSite({
      listResponse: () =>
        new Response(JSON.stringify({ drawings: [] }), {
          status: 200,
          headers: sensitiveHeaders("application/json"),
        }),
    });
    const res3 = await runWithSite(wrongCount);
    expect(res3.exitCode).toBe(1);
    assertOnlyLineFailed(res3.stdout, 3);
  });

  it("fails only check 5 when text upload is not rejected with 400 or other tank is not empty", async () => {
    const textAccepted = createFakeSite({ textUploadStatus: 201 });
    const res1 = await runWithSite(textAccepted);
    expect(res1.exitCode).toBe(1);
    assertOnlyLineFailed(res1.stdout, 4);

    const otherNotEmpty = createFakeSite({
      otherTankDrawings: [
        {
          id: "00000000-0000-4000-8000-000000000001",
          imageUrl: `${SIGNED_URL_ORIGIN}/other.png?token=${SECRET_SIGNED_TOKEN}`,
        },
      ],
    });
    const res2 = await runWithSite(otherNotEmpty);
    expect(res2.exitCode).toBe(1);
    assertOnlyLineFailed(res2.stdout, 4);
  });

  it("fails only check 6 when /api/cleanup does not answer 401", async () => {
    const cleanupOpen = createFakeSite({ cleanupStatus: 200 });
    const { exitCode, stdout } = await runWithSite(cleanupOpen);
    expect(exitCode).toBe(1);
    assertOnlyLineFailed(stdout, 5);
  });

  it("aborts and fails a check when a request exceeds the timeout", async () => {
    let observedSignal: AbortSignal | undefined;
    const site = createFakeSite();
    const slowCleanupFetch: FetchLike = (input, init) => {
      if (input.endsWith("/api/cleanup")) {
        observedSignal = init?.signal ?? undefined;
        return new Promise<Response>(() => {
          // Never resolves, forcing timeout.
        });
      }
      return site.fetch(input, init);
    };

    const stdout: string[] = [];
    const exitCode = await runCli([BASE_URL], {
      fetch: slowCleanupFetch,
      stdout: (line) => stdout.push(line),
      stderr: () => undefined,
      timeoutMs: 25,
    });

    expect(exitCode).toBe(1);
    assertOnlyLineFailed(stdout, 5);
    expect(stdout[5]).toContain("timed out");
    expect(observedSignal?.aborted).toBe(true);
  });

  it("prints usage and exits with 1 when invoked without a link or with plain http", () => {
    const noArgs = spawnSync(process.execPath, [CHECK_LIVE_SCRIPT], {
      encoding: "utf8",
    });
    expect(noArgs.status).toBe(1);
    expect(`${noArgs.stdout}${noArgs.stderr}`).toContain(USAGE);

    const plainHttp = spawnSync(
      process.execPath,
      [CHECK_LIVE_SCRIPT, "http://example.test"],
      { encoding: "utf8" },
    );
    expect(plainHttp.status).toBe(1);
    expect(`${plainHttp.stdout}${plainHttp.stderr}`).toContain("https://");
  });
});
