import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "../api/drawings.js";
import { newId } from "../src/shared/id.js";

describe("api/drawings entry points when unconfigured", () => {
  const originalUrl = process.env.SUPABASE_URL;
  const originalKey = process.env.SUPABASE_SECRET_KEY;

  beforeEach(() => {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SECRET_KEY;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalUrl === undefined) {
      delete process.env.SUPABASE_URL;
    } else {
      process.env.SUPABASE_URL = originalUrl;
    }
    if (originalKey === undefined) {
      delete process.env.SUPABASE_SECRET_KEY;
    } else {
      process.env.SUPABASE_SECRET_KEY = originalKey;
    }
  });

  it("returns 503 not_configured with no variable name in the body for GET and POST", async () => {
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    const sessionId = newId();
    const getRes = await GET(
      new Request(`https://example.test/api/drawings?s=${sessionId}`, {
        method: "GET",
      }),
    );

    expect(getRes.status).toBe(503);
    expect(getRes.headers.get("cache-control")).toBe("no-store");
    const getText = await getRes.text();
    expect(JSON.parse(getText) as { error: string }).toEqual({
      error: "not_configured",
    });
    expect(getText).not.toContain("SUPABASE_URL");
    expect(getText).not.toContain("SUPABASE_SECRET_KEY");

    const postRes = await POST(
      new Request(
        `https://example.test/api/drawings?s=${sessionId}&id=${newId()}&t=fish-basic`,
        {
          method: "POST",
          headers: { "Content-Type": "image/png" },
          body: new Uint8Array([1, 2, 3]),
        },
      ),
    );

    expect(postRes.status).toBe(503);
    expect(postRes.headers.get("cache-control")).toBe("no-store");
    const postText = await postRes.text();
    expect(JSON.parse(postText) as { error: string }).toEqual({
      error: "not_configured",
    });
    expect(postText).not.toContain("SUPABASE_URL");
    expect(postText).not.toContain("SUPABASE_SECRET_KEY");

    expect(errorSpy).toHaveBeenCalledTimes(2);
    expect(String(errorSpy.mock.calls[0][0])).toContain("SUPABASE_URL");
  });

  it("logs only the missing variable name and never any configured value", async () => {
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    process.env.SUPABASE_URL = "https://example.supabase.co";

    const res1 = await GET(
      new Request(`https://example.test/api/drawings?s=${newId()}`, {
        method: "GET",
      }),
    );
    expect(res1.status).toBe(503);
    const body1 = await res1.text();
    expect(JSON.parse(body1) as { error: string }).toEqual({
      error: "not_configured",
    });
    expect(body1).not.toContain("SUPABASE_SECRET_KEY");
    expect(body1).not.toContain("https://example.supabase.co");
    expect(String(errorSpy.mock.calls[0][0])).toContain("SUPABASE_SECRET_KEY");
    expect(String(errorSpy.mock.calls[0][0])).not.toContain(
      "https://example.supabase.co",
    );

    delete process.env.SUPABASE_URL;
    const fakeSecret = "fake-secret-value-never-logged";
    process.env.SUPABASE_SECRET_KEY = fakeSecret;

    const res2 = await POST(
      new Request(
        `https://example.test/api/drawings?s=${newId()}&id=${newId()}&t=fish-basic`,
        { method: "POST" },
      ),
    );
    expect(res2.status).toBe(503);
    const body2 = await res2.text();
    expect(JSON.parse(body2) as { error: string }).toEqual({
      error: "not_configured",
    });
    expect(body2).not.toContain("SUPABASE_URL");
    expect(body2).not.toContain(fakeSecret);
    expect(String(errorSpy.mock.calls[1][0])).toContain("SUPABASE_URL");
    expect(String(errorSpy.mock.calls[1][0])).not.toContain(fakeSecret);
  });
});
