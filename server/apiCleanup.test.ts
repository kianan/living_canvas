import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../api/cleanup.js";
import type { CleanupStorageClient } from "./cleanup.js";
import {
  createCleanupHandler,
  isAuthorizedCronRequest,
  timingSafeSecretEqual,
} from "./cleanupHandler.js";

const { createClientMock } = vi.hoisted(() => ({
  createClientMock: vi.fn((): { storage: CleanupStorageClient } => {
    throw new Error("createClientMock was not configured for this test");
  }),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: createClientMock,
}));

const CLEANUP_URL = "https://example.test/api/cleanup";
const VALID_SECRET = "0123456789abcdef0123456789abcdef";
const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SERVER_DIR, "..");

function createSpyStorage(options?: {
  failTank?: boolean;
  oldFiles?: string[];
}): {
  storage: CleanupStorageClient;
  fromCalls: number;
  removeCalls: string[][];
} {
  let fromCalls = 0;
  const removeCalls: string[][] = [];
  const oldFiles = options?.oldFiles ?? ["old.png"];

  const storage: CleanupStorageClient = {
    from() {
      fromCalls += 1;
      return {
        async list(prefix = "") {
          if (prefix === "") {
            return {
              data: [{ name: "tank-1", id: null, created_at: null }],
              error: null,
            };
          }
          if (options?.failTank) {
            return { data: null, error: { message: "tank list error" } };
          }
          return {
            data: oldFiles.map((name) => ({
              name,
              created_at: "2020-01-01T00:00:00.000Z",
            })),
            error: null,
          };
        },
        async remove(paths: string[]) {
          removeCalls.push([...paths]);
          return { data: paths, error: null };
        },
      };
    },
  };

  return {
    storage,
    get fromCalls() {
      return fromCalls;
    },
    removeCalls,
  };
}

describe("timingSafeSecretEqual and isAuthorizedCronRequest", () => {
  it("compares equal and unequal secrets including different lengths without throwing", () => {
    expect(timingSafeSecretEqual(VALID_SECRET, VALID_SECRET)).toBe(true);
    expect(timingSafeSecretEqual("short", VALID_SECRET)).toBe(false);
    expect(timingSafeSecretEqual(`${VALID_SECRET}extra`, VALID_SECRET)).toBe(
      false,
    );
    expect(timingSafeSecretEqual("", VALID_SECRET)).toBe(false);
    expect(
      timingSafeSecretEqual(
        `${VALID_SECRET.slice(0, -1)}X`,
        VALID_SECRET,
      ),
    ).toBe(false);
  });

  it("accepts a 16-character secret and rejects a 15-character secret", () => {
    const secret16 = "1234567890123456";
    const secret15 = "123456789012345";

    expect(
      isAuthorizedCronRequest(
        new Request(CLEANUP_URL, {
          headers: { Authorization: `Bearer ${secret16}` },
        }),
        secret16,
      ),
    ).toBe(true);

    expect(
      isAuthorizedCronRequest(
        new Request(CLEANUP_URL, {
          headers: { Authorization: `Bearer ${secret15}` },
        }),
        secret15,
      ),
    ).toBe(false);
  });
});

describe("createCleanupHandler", () => {
  it("returns 401 with Cache-Control: no-store and never touches storage for missing, wrong, unset, or short secrets", async () => {
    let getStorageCalls = 0;
    const spy = createSpyStorage();
    let currentSecret: string | undefined = VALID_SECRET;

    const handler = createCleanupHandler({
      getSecret: () => currentSecret,
      getStorage: () => {
        getStorageCalls += 1;
        return spy.storage;
      },
    });

    const unauthorizedCases: Array<{
      label: string;
      secret: string | undefined;
      authorization?: string;
    }> = [
      { label: "no header", secret: VALID_SECRET },
      {
        label: "wrong secret same length",
        secret: VALID_SECRET,
        authorization: `Bearer ${"x".repeat(VALID_SECRET.length)}`,
      },
      {
        label: "wrong secret shorter",
        secret: VALID_SECRET,
        authorization: "Bearer too-short",
      },
      {
        label: "wrong secret longer",
        secret: VALID_SECRET,
        authorization: `Bearer ${VALID_SECRET}-extra`,
      },
      {
        label: "wrong auth scheme",
        secret: VALID_SECRET,
        authorization: `Basic ${VALID_SECRET}`,
      },
      {
        label: "empty bearer token",
        secret: VALID_SECRET,
        authorization: "Bearer ",
      },
      {
        label: "unset CRON_SECRET",
        secret: undefined,
        authorization: `Bearer ${VALID_SECRET}`,
      },
      {
        label: "empty CRON_SECRET",
        secret: "",
        authorization: `Bearer ${VALID_SECRET}`,
      },
      {
        label: "whitespace-only CRON_SECRET",
        secret: "                ",
        authorization: `Bearer ${VALID_SECRET}`,
      },
      {
        label: "short CRON_SECRET (15 chars) even when header matches",
        secret: "123456789012345",
        authorization: "Bearer 123456789012345",
      },
    ];

    for (const testCase of unauthorizedCases) {
      currentSecret = testCase.secret;
      const headers = new Headers();
      if (testCase.authorization !== undefined) {
        headers.set("Authorization", testCase.authorization);
      }

      const res = await handler(new Request(CLEANUP_URL, { headers }));
      expect(res.status, testCase.label).toBe(401);
      expect(res.headers.get("cache-control"), testCase.label).toBe("no-store");
      const text = await res.text();
      expect(text, testCase.label).not.toContain(VALID_SECRET);
      expect(JSON.parse(text) as { error: string }, testCase.label).toEqual({
        error: "unauthorized",
      });
    }

    expect(getStorageCalls).toBe(0);
    expect(spy.fromCalls).toBe(0);
  });

  it("returns 200 with counts when authorized and cleanup succeeds", async () => {
    const spy = createSpyStorage({ oldFiles: ["a.png", "b.png"] });
    const handler = createCleanupHandler({
      getSecret: () => VALID_SECRET,
      getStorage: () => spy.storage,
    });

    const res = await handler(
      new Request(CLEANUP_URL, {
        headers: { Authorization: `Bearer ${VALID_SECRET}` },
      }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(
      (await res.json()) as { tanks: number; deleted: number; failed: number },
    ).toEqual({
      tanks: 1,
      deleted: 2,
      failed: 0,
    });
    expect(spy.fromCalls).toBe(1);
    expect(spy.removeCalls).toEqual([["tank-1/a.png", "tank-1/b.png"]]);
  });

  it("returns 500 with counts when failed > 0", async () => {
    const spy = createSpyStorage({ failTank: true });
    const handler = createCleanupHandler({
      getSecret: () => VALID_SECRET,
      getStorage: () => spy.storage,
    });

    const res = await handler(
      new Request(CLEANUP_URL, {
        headers: { Authorization: `Bearer ${VALID_SECRET}` },
      }),
    );

    expect(res.status).toBe(500);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(
      (await res.json()) as { tanks: number; deleted: number; failed: number },
    ).toEqual({
      tanks: 1,
      deleted: 0,
      failed: 1,
    });
  });
});

describe("api/cleanup GET entry point", () => {
  const originalCronSecret = process.env.CRON_SECRET;
  const originalSupabaseUrl = process.env.SUPABASE_URL;
  const originalSupabaseKey = process.env.SUPABASE_SECRET_KEY;

  beforeEach(() => {
    delete process.env.CRON_SECRET;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SECRET_KEY;
    createClientMock.mockReset();
    createClientMock.mockImplementation(() => {
      throw new Error("createClient should not be called");
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalCronSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = originalCronSecret;
    }
    if (originalSupabaseUrl === undefined) {
      delete process.env.SUPABASE_URL;
    } else {
      process.env.SUPABASE_URL = originalSupabaseUrl;
    }
    if (originalSupabaseKey === undefined) {
      delete process.env.SUPABASE_SECRET_KEY;
    } else {
      process.env.SUPABASE_SECRET_KEY = originalSupabaseKey;
    }
  });

  it("returns 401 without touching Supabase when header is missing, secret is wrong, unset, or short", async () => {
    // Unset CRON_SECRET
    const resUnset = await GET(
      new Request(CLEANUP_URL, {
        headers: { Authorization: `Bearer ${VALID_SECRET}` },
      }),
    );
    expect(resUnset.status).toBe(401);
    expect(resUnset.headers.get("cache-control")).toBe("no-store");

    // Short CRON_SECRET
    process.env.CRON_SECRET = "too-short-15chr";
    const resShort = await GET(
      new Request(CLEANUP_URL, {
        headers: { Authorization: "Bearer too-short-15chr" },
      }),
    );
    expect(resShort.status).toBe(401);
    expect(resShort.headers.get("cache-control")).toBe("no-store");

    // Valid CRON_SECRET, missing header
    process.env.CRON_SECRET = VALID_SECRET;
    const resNoHeader = await GET(new Request(CLEANUP_URL));
    expect(resNoHeader.status).toBe(401);
    expect(resNoHeader.headers.get("cache-control")).toBe("no-store");

    // Valid CRON_SECRET, wrong header
    const resWrong = await GET(
      new Request(CLEANUP_URL, {
        headers: { Authorization: "Bearer wrong-secret" },
      }),
    );
    expect(resWrong.status).toBe(401);
    expect(resWrong.headers.get("cache-control")).toBe("no-store");

    expect(createClientMock).not.toHaveBeenCalled();
  });

  it("returns 200 with counts when authorized and configured with a fake Supabase storage", async () => {
    process.env.CRON_SECRET = VALID_SECRET;
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SECRET_KEY = "fake-supabase-secret-key";

    const spy = createSpyStorage({ oldFiles: ["old-1.png"] });
    createClientMock.mockReturnValue({ storage: spy.storage });

    const res = await GET(
      new Request(CLEANUP_URL, {
        headers: { Authorization: `Bearer ${VALID_SECRET}` },
      }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(
      (await res.json()) as { tanks: number; deleted: number; failed: number },
    ).toEqual({
      tanks: 1,
      deleted: 1,
      failed: 0,
    });
    expect(createClientMock).toHaveBeenCalledTimes(1);
    expect(spy.fromCalls).toBe(1);
  });

  it("returns 500 with counts when authorized and a tank fails", async () => {
    process.env.CRON_SECRET = VALID_SECRET;
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SECRET_KEY = "fake-supabase-secret-key";

    const spy = createSpyStorage({ failTank: true });
    createClientMock.mockReturnValue({ storage: spy.storage });

    const res = await GET(
      new Request(CLEANUP_URL, {
        headers: { Authorization: `Bearer ${VALID_SECRET}` },
      }),
    );

    expect(res.status).toBe(500);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(
      (await res.json()) as { tanks: number; deleted: number; failed: number },
    ).toEqual({
      tanks: 1,
      deleted: 0,
      failed: 1,
    });
  });

  it("returns 503 not_configured without leaking variable names when Supabase env is missing", async () => {
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    process.env.CRON_SECRET = VALID_SECRET;

    const res = await GET(
      new Request(CLEANUP_URL, {
        headers: { Authorization: `Bearer ${VALID_SECRET}` },
      }),
    );

    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const text = await res.text();
    expect(JSON.parse(text) as { error: string }).toEqual({
      error: "not_configured",
    });
    expect(text).not.toContain("SUPABASE_URL");
    expect(text).not.toContain("SUPABASE_SECRET_KEY");
    expect(text).not.toContain(VALID_SECRET);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(String(errorSpy.mock.calls[0][0])).toContain("SUPABASE_URL");
  });
});

describe("vercel.json cron configuration", () => {
  it("defines exactly one daily cron whose path matches a file in api/", () => {
    const vercelJsonPath = path.join(ROOT_DIR, "vercel.json");
    const raw = fs.readFileSync(vercelJsonPath, "utf8");
    const config = JSON.parse(raw) as {
      crons?: Array<{ path?: unknown; schedule?: unknown }>;
    };

    expect(Array.isArray(config.crons)).toBe(true);
    expect(config.crons).toHaveLength(1);

    const cron = config.crons?.[0];
    expect(cron).toBeDefined();
    expect(typeof cron?.schedule).toBe("string");
    expect(typeof cron?.path).toBe("string");

    const schedule = cron?.schedule as string;
    const fields = schedule.trim().split(/\s+/);
    expect(fields).toHaveLength(5);

    const [minute, hour, dayOfMonth, month, dayOfWeek] = fields;
    expect(minute).toMatch(/^\d+$/);
    expect(Number(minute)).toBeGreaterThanOrEqual(0);
    expect(Number(minute)).toBeLessThanOrEqual(59);
    expect(hour).toMatch(/^\d+$/);
    expect(Number(hour)).toBeGreaterThanOrEqual(0);
    expect(Number(hour)).toBeLessThanOrEqual(23);
    expect(dayOfMonth).toBe("*");
    expect(month).toBe("*");
    expect(dayOfWeek).toBe("*");
    expect(schedule).toBe("0 19 * * *");

    const cronPath = cron?.path as string;
    expect(cronPath.startsWith("/api/")).toBe(true);
    const relativeApiPath = cronPath.split("?", 1)[0].replace(/^\/+/, "");
    const matchingFiles = [
      path.join(ROOT_DIR, `${relativeApiPath}.ts`),
      path.join(ROOT_DIR, `${relativeApiPath}.js`),
      path.join(ROOT_DIR, `${relativeApiPath}.mjs`),
    ];
    expect(
      matchingFiles.some(
        (candidate) =>
          fs.existsSync(candidate) && fs.statSync(candidate).isFile(),
      ),
    ).toBe(true);
  });
});
