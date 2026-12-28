import { afterEach, describe, expect, it, vi } from "vitest";
import { newId } from "../id";
import { isValidSessionId } from "../session";
import { getTransport } from "../transport";
import type { Drawing } from "../types";
import {
  CloudTransport,
  CloudTransportError,
  type FetchLike,
  type SupabaseModuleLike,
} from "./cloud";
import type { LiveSignalChannel, LiveSignalClient } from "./liveSignal";

class FakeDocument extends EventTarget {
  visibilityState: DocumentVisibilityState = "visible";
}

class FakeWindow extends EventTarget {}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushAsync(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await Promise.resolve();
  }
  await vi.advanceTimersByTimeAsync(0);
}

function makePngBlob(bytes: readonly number[] = [0x89, 0x50, 0x4e, 0x47]): Blob {
  return new Blob([new Uint8Array(bytes)], { type: "image/png" });
}

function makeDrawing(
  sessionId: string,
  overrides: Partial<Drawing> = {},
): Drawing {
  return {
    id: overrides.id ?? newId(),
    sessionId,
    templateId: overrides.templateId ?? "fish-basic",
    imageUrl:
      overrides.imageUrl ?? "https://example.supabase.co/signed/drawing.png",
    createdAt: overrides.createdAt ?? "2026-12-22T12:00:00.000Z",
    ...(overrides.name !== undefined ? { name: overrides.name } : {}),
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

describe("getTransport with cloud mode", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns one shared CloudTransport instance when VITE_TRANSPORT is "cloud"', () => {
    vi.stubEnv("VITE_TRANSPORT", "cloud");

    const first = getTransport();
    const second = getTransport();

    expect(first).toBeInstanceOf(CloudTransport);
    expect(second).toBe(first);
  });

  it("still throws for unknown VITE_TRANSPORT values", () => {
    vi.stubEnv("VITE_TRANSPORT", "other-unknown");

    expect(() => getTransport()).toThrow(/other-unknown/);
  });
});

describe("CloudTransport", () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  describe("submit", () => {
    it("POSTs PNG bytes to /api/drawings with generated id, sends cleaned name as n, and returns validated drawing", async () => {
      const sessionId = newId();
      const pngBytes = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2];
      const png = makePngBlob(pngBytes);

      let capturedUrl = "";
      let capturedInit: RequestInit | undefined;

      const fakeFetch = vi.fn<FetchLike>(async (input, init) => {
        capturedUrl = input;
        capturedInit = init;
        const parsed = new URL(capturedUrl, "https://example.test");
        const id = parsed.searchParams.get("id") ?? "";
        const n = parsed.searchParams.get("n") ?? undefined;
        return jsonResponse(
          makeDrawing(sessionId, { id, templateId: "fish-basic", name: n }),
          201,
        );
      });

      const transport = new CloudTransport({ fetch: fakeFetch });
      const result = await transport.submit(sessionId, png, {
        templateId: "fish-basic",
        name: "Nemo",
      });

      expect(fakeFetch).toHaveBeenCalledTimes(1);
      const parsedUrl = new URL(capturedUrl, "https://example.test");
      expect(parsedUrl.pathname).toBe("/api/drawings");
      expect(parsedUrl.searchParams.get("s")).toBe(sessionId);
      expect(parsedUrl.searchParams.get("t")).toBe("fish-basic");
      expect(parsedUrl.searchParams.get("n")).toBe("Nemo");
      expect(parsedUrl.searchParams.has("name")).toBe(false);

      const generatedId = parsedUrl.searchParams.get("id") ?? "";
      expect(isValidSessionId(generatedId)).toBe(true);
      expect(result.id).toBe(generatedId);
      expect(result.sessionId).toBe(sessionId);
      expect(result.name).toBe("Nemo");

      expect(capturedInit?.method).toBe("POST");
      const headers = new Headers(capturedInit?.headers);
      expect(headers.get("content-type")).toBe("image/png");
      expect(capturedInit?.body).toBe(png);
      expect(capturedInit?.body).toBeInstanceOf(Blob);
      const bodyBlob = capturedInit?.body as Blob;
      const sentBytes = new Uint8Array(await bodyBlob.arrayBuffer());
      expect(Array.from(sentBytes)).toEqual(pngBytes);
    });

    it("cleans meta.name before sending n and omits n when empty after cleaning", async () => {
      const sessionId = newId();
      const capturedUrls: string[] = [];

      const fakeFetch = vi.fn<FetchLike>(async (input) => {
        capturedUrls.push(input);
        const parsed = new URL(input, "https://example.test");
        const id = parsed.searchParams.get("id") ?? "";
        const n = parsed.searchParams.get("n") ?? undefined;
        return jsonResponse(
          makeDrawing(sessionId, { id, templateId: "fish-basic", name: n }),
          201,
        );
      });

      const transport = new CloudTransport({ fetch: fakeFetch });

      const named = await transport.submit(sessionId, makePngBlob(), {
        templateId: "fish-basic",
        name: "  Zoe\u0308   🐢 \u202E ",
      });
      expect(named.name).toBe("Zoë 🐢");

      await transport.submit(sessionId, makePngBlob(), {
        templateId: "fish-basic",
      });
      await transport.submit(sessionId, makePngBlob(), {
        templateId: "fish-basic",
        name: "   \t\n  ",
      });
      await transport.submit(sessionId, makePngBlob(), {
        templateId: "fish-basic",
        name: "\u200B\u202E\u0000",
      });

      expect(capturedUrls).toHaveLength(4);
      expect(
        new URL(capturedUrls[0], "https://example.test").searchParams.get("n"),
      ).toBe("Zoë 🐢");
      expect(
        new URL(capturedUrls[1], "https://example.test").searchParams.has("n"),
      ).toBe(false);
      expect(
        new URL(capturedUrls[2], "https://example.test").searchParams.has("n"),
      ).toBe(false);
      expect(
        new URL(capturedUrls[3], "https://example.test").searchParams.has("n"),
      ).toBe(false);
    });

    it("uses meta.id when provided", async () => {
      const sessionId = newId();
      const drawingId = newId();

      const fakeFetch = vi.fn<FetchLike>(async (input) => {
        const parsed = new URL(input, "https://example.test");
        expect(parsed.searchParams.get("id")).toBe(drawingId);
        return jsonResponse(makeDrawing(sessionId, { id: drawingId }), 201);
      });

      const transport = new CloudTransport({ fetch: fakeFetch });
      const result = await transport.submit(sessionId, makePngBlob(), {
        id: drawingId,
        templateId: "fish-basic",
      });

      expect(result.id).toBe(drawingId);
      expect(fakeFetch).toHaveBeenCalledTimes(1);
    });

    it("rejects with CloudTransportError holding status and error code on non-2xx and does not retry", async () => {
      const sessionId = newId();
      const fakeFetch = vi.fn<FetchLike>(async () =>
        jsonResponse({ error: "tank_full" }, 409),
      );

      const transport = new CloudTransport({ fetch: fakeFetch });

      let caught: unknown;
      try {
        await transport.submit(sessionId, makePngBlob(), {
          templateId: "fish-basic",
        });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(CloudTransportError);
      const error = caught as CloudTransportError;
      expect(error.status).toBe(409);
      expect(error.code).toBe("tank_full");
      expect(fakeFetch).toHaveBeenCalledTimes(1);
    });

    it("rejects with CloudTransportError holding status and fallback code when non-2xx body is not JSON", async () => {
      const sessionId = newId();
      const fakeFetch = vi.fn<FetchLike>(
        async () => new Response("Internal Server Error", { status: 500 }),
      );

      const transport = new CloudTransport({ fetch: fakeFetch });

      let caught: unknown;
      try {
        await transport.submit(sessionId, makePngBlob(), {
          templateId: "fish-basic",
        });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(CloudTransportError);
      const error = caught as CloudTransportError;
      expect(error.status).toBe(500);
      expect(error.code.length).toBeGreaterThan(0);
      expect(fakeFetch).toHaveBeenCalledTimes(1);
    });

    it("aborts and rejects after 20 s without retrying", async () => {
      vi.useFakeTimers();

      const sessionId = newId();
      let capturedSignal: AbortSignal | undefined;

      const fakeFetch = vi.fn<FetchLike>((_input, init) => {
        capturedSignal = init?.signal ?? undefined;
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      });

      const transport = new CloudTransport({ fetch: fakeFetch });
      const submitPromise = transport.submit(sessionId, makePngBlob(), {
        templateId: "fish-basic",
      });

      let caught: unknown = null;
      const settled = submitPromise.then(
        () => {
          throw new Error("Expected submit to reject after 20 s");
        },
        (err: unknown) => {
          caught = err;
        },
      );

      await vi.advanceTimersByTimeAsync(19_999);
      expect(caught).toBeNull();
      expect(capturedSignal?.aborted).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      await settled;

      expect(caught).toBeInstanceOf(Error);
      expect(capturedSignal?.aborted).toBe(true);
      expect(fakeFetch).toHaveBeenCalledTimes(1);
    });

    it("still rejects after 20 s even if fetch ignores AbortSignal", async () => {
      vi.useFakeTimers();

      const sessionId = newId();
      const fakeFetch = vi.fn<FetchLike>(
        () => new Promise<Response>(() => {}),
      );

      const transport = new CloudTransport({ fetch: fakeFetch });
      const submitPromise = transport.submit(sessionId, makePngBlob(), {
        templateId: "fish-basic",
      });

      let caught: unknown = null;
      const settled = submitPromise.then(
        () => {
          throw new Error("Expected submit to time out");
        },
        (err: unknown) => {
          caught = err;
        },
      );

      await vi.advanceTimersByTimeAsync(20_000);
      await settled;

      expect(caught).toBeInstanceOf(Error);
      expect(fakeFetch).toHaveBeenCalledTimes(1);
    });

    it("rejects invalid session ids without calling fetch", async () => {
      const fakeFetch = vi.fn<FetchLike>();
      const transport = new CloudTransport({ fetch: fakeFetch });

      await expect(
        transport.submit("not-a-uuid", makePngBlob(), {
          templateId: "fish-basic",
        }),
      ).rejects.toThrow();
      expect(fakeFetch).not.toHaveBeenCalled();
    });
  });

  describe("list", () => {
    it("GETs /api/drawings?s=... and returns validated drawings oldest first", async () => {
      const sessionId = newId();
      const older = makeDrawing(sessionId, {
        createdAt: "2026-12-22T12:00:01.000Z",
      });
      const newer = makeDrawing(sessionId, {
        createdAt: "2026-12-22T12:00:02.000Z",
      });

      let capturedUrl = "";
      let capturedMethod: string | undefined;

      const fakeFetch = vi.fn<FetchLike>(async (input, init) => {
        capturedUrl = input;
        capturedMethod = init?.method;
        return jsonResponse({ drawings: [newer, older] });
      });

      const transport = new CloudTransport({ fetch: fakeFetch });
      const listed = await transport.list(sessionId);

      const parsed = new URL(capturedUrl, "https://example.test");
      expect(parsed.pathname).toBe("/api/drawings");
      expect(parsed.searchParams.get("s")).toBe(sessionId);
      expect(capturedMethod).toBe("GET");
      expect(listed).toEqual([older, newer]);
    });

    it("validates list response with zod and rejects malformed payloads or non-2xx responses", async () => {
      const sessionId = newId();

      const invalidPayloads: unknown[] = [
        null,
        [],
        {},
        { drawings: "not-an-array" },
        { drawings: [{ id: 123 }] },
        {
          drawings: [
            {
              id: "",
              sessionId,
              templateId: "fish-basic",
              imageUrl: "https://example.supabase.co/a.png",
              createdAt: "2026-12-22T12:00:00.000Z",
            },
          ],
        },
        {
          drawings: [
            {
              id: newId(),
              sessionId,
              templateId: "fish-basic",
              createdAt: "2026-12-22T12:00:00.000Z",
            },
          ],
        },
      ];

      for (const payload of invalidPayloads) {
        const fakeFetch = vi.fn<FetchLike>(async () =>
          jsonResponse(payload, 200),
        );
        const transport = new CloudTransport({ fetch: fakeFetch });
        await expect(transport.list(sessionId)).rejects.toThrow();
      }

      const htmlFetch = vi.fn<FetchLike>(
        async () => new Response("<html>not json</html>", { status: 200 }),
      );
      await expect(
        new CloudTransport({ fetch: htmlFetch }).list(sessionId),
      ).rejects.toThrow();

      const errorFetch = vi.fn<FetchLike>(async () =>
        jsonResponse({ error: "storage_error" }, 502),
      );
      let caught: unknown;
      try {
        await new CloudTransport({ fetch: errorFetch }).list(sessionId);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(CloudTransportError);
      expect((caught as CloudTransportError).status).toBe(502);
      expect((caught as CloudTransportError).code).toBe("storage_error");
    });

    it("rejects invalid session ids without calling fetch", async () => {
      const fakeFetch = vi.fn<FetchLike>();
      const transport = new CloudTransport({ fetch: fakeFetch });

      await expect(transport.list("bad-id")).rejects.toThrow();
      expect(fakeFetch).not.toHaveBeenCalled();
    });
  });

  describe("subscribe", () => {
    it("leaves newly exposed history for reload while delivering new arrivals", async () => {
      vi.useFakeTimers();
      const id = newId();
      const older = makeDrawing(id, { createdAt: "2026-12-22T12:00:01.000Z" });
      const known = makeDrawing(id, { createdAt: "2026-12-22T12:00:02.000Z" });
      const arrival = makeDrawing(id, { createdAt: "2026-12-22T12:00:03.000Z" });
      let drawings = [known];
      const transport = new CloudTransport({
        fetch: async () => jsonResponse({ drawings }),
        document: new FakeDocument(),
        window: new FakeWindow(),
      });
      const delivered: Drawing[] = [];
      cleanups.push(transport.subscribe(id, (d) => delivered.push(d)));
      await transport.list(id);
      drawings = [older, known, arrival];
      await vi.advanceTimersByTimeAsync(10_000);
      expect(delivered).toEqual([arrival]);
      expect(await transport.list(id)).toEqual(drawings);
    });

    it("polls every 10 s and delivers each id once in oldest-first order", async () => {
      vi.useFakeTimers();

      const sessionId = newId();
      const d1 = makeDrawing(sessionId, {
        createdAt: "2026-12-22T12:00:01.000Z",
      });
      const d2 = makeDrawing(sessionId, {
        createdAt: "2026-12-22T12:00:02.000Z",
      });
      const d3 = makeDrawing(sessionId, {
        createdAt: "2026-12-22T12:00:03.000Z",
      });

      const responses: Drawing[][] = [
        [d2, d1],
        [d1, d2, d3],
        [d1, d2, d3],
      ];
      let callIndex = 0;

      const fakeFetch = vi.fn<FetchLike>(async () => {
        const drawings = responses[Math.min(callIndex, responses.length - 1)];
        callIndex += 1;
        return jsonResponse({ drawings });
      });

      const transport = new CloudTransport({
        fetch: fakeFetch,
        document: new FakeDocument(),
        window: new FakeWindow(),
      });

      const delivered: Drawing[] = [];
      const unsub = transport.subscribe(sessionId, (d) => {
        delivered.push(d);
      });
      cleanups.push(unsub);

      expect(fakeFetch).toHaveBeenCalledTimes(0);

      await vi.advanceTimersByTimeAsync(10_000);
      expect(fakeFetch).toHaveBeenCalledTimes(1);
      expect(delivered.map((d) => d.id)).toEqual([d1.id, d2.id]);

      await vi.advanceTimersByTimeAsync(10_000);
      expect(fakeFetch).toHaveBeenCalledTimes(2);
      expect(delivered.map((d) => d.id)).toEqual([d1.id, d2.id, d3.id]);

      await vi.advanceTimersByTimeAsync(10_000);
      expect(fakeFetch).toHaveBeenCalledTimes(3);
      expect(delivered.map((d) => d.id)).toEqual([d1.id, d2.id, d3.id]);
    });

    it("does not redeliver ids returned by list() for open or subsequent subscriptions", async () => {
      vi.useFakeTimers();

      const sessionId = newId();
      const d1 = makeDrawing(sessionId, {
        createdAt: "2026-12-22T12:00:01.000Z",
      });
      const d2 = makeDrawing(sessionId, {
        createdAt: "2026-12-22T12:00:02.000Z",
      });
      const d3 = makeDrawing(sessionId, {
        createdAt: "2026-12-22T12:00:03.000Z",
      });

      let serverDrawings: Drawing[] = [d1, d2];
      const fakeFetch = vi.fn<FetchLike>(async () =>
        jsonResponse({ drawings: serverDrawings }),
      );

      const transport = new CloudTransport({
        fetch: fakeFetch,
        document: new FakeDocument(),
        window: new FakeWindow(),
      });

      // Open subscription first (matches DisplayTankSync.connect order).
      const deliveredOpen: Drawing[] = [];
      const unsubOpen = transport.subscribe(sessionId, (d) => {
        deliveredOpen.push(d);
      });
      cleanups.push(unsubOpen);

      const listed = await transport.list(sessionId);
      expect(listed.map((d) => d.id)).toEqual([d1.id, d2.id]);

      // Subscription opened after list() must also skip listed ids.
      const deliveredAfter: Drawing[] = [];
      const unsubAfter = transport.subscribe(sessionId, (d) => {
        deliveredAfter.push(d);
      });
      cleanups.push(unsubAfter);

      // Next poll includes old ids plus one new drawing.
      serverDrawings = [d1, d2, d3];
      await vi.advanceTimersByTimeAsync(10_000);

      expect(deliveredOpen.map((d) => d.id)).toEqual([d3.id]);
      expect(deliveredAfter.map((d) => d.id)).toEqual([d3.id]);
    });

    it("coalesces overlapping triggers into a single follow-up request with never two requests at once", async () => {
      vi.useFakeTimers();

      const sessionId = newId();
      const d1 = makeDrawing(sessionId, {
        createdAt: "2026-12-22T12:00:01.000Z",
      });
      const d2 = makeDrawing(sessionId, {
        createdAt: "2026-12-22T12:00:02.000Z",
      });

      const doc = new FakeDocument();
      const win = new FakeWindow();

      const deferreds: Array<Deferred<Response>> = [];
      let inFlight = 0;
      let maxInFlight = 0;

      const fakeFetch = vi.fn<FetchLike>(() => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        const deferred = createDeferred<Response>();
        deferreds.push(deferred);
        return deferred.promise.finally(() => {
          inFlight -= 1;
        });
      });

      const transport = new CloudTransport({
        fetch: fakeFetch,
        document: doc,
        window: win,
      });

      const delivered: Drawing[] = [];
      const unsub = transport.subscribe(sessionId, (d) => {
        delivered.push(d);
      });
      cleanups.push(unsub);

      // Start first request via checkNow.
      transport.checkNow(sessionId);
      expect(fakeFetch).toHaveBeenCalledTimes(1);
      expect(inFlight).toBe(1);

      // Fire multiple overlapping triggers while the first request is still running.
      transport.checkNow(sessionId);
      win.dispatchEvent(new Event("online"));
      doc.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(10_000);

      // Still only 1 request has been started.
      expect(fakeFetch).toHaveBeenCalledTimes(1);
      expect(maxInFlight).toBe(1);

      // Resolve the first request: triggers exactly one follow-up request.
      deferreds[0].resolve(jsonResponse({ drawings: [d1] }));
      await flushAsync();
      expect(fakeFetch).toHaveBeenCalledTimes(2);
      expect(delivered.map((d) => d.id)).toEqual([d1.id]);
      expect(maxInFlight).toBe(1);

      // Resolve the follow-up request: no third request starts.
      deferreds[1].resolve(jsonResponse({ drawings: [d1, d2] }));
      await flushAsync();
      expect(delivered.map((d) => d.id)).toEqual([d1.id, d2.id]);
      expect(fakeFetch).toHaveBeenCalledTimes(2);
      expect(maxInFlight).toBe(1);
    });

    it("does not poll while hidden and polls when becoming visible or coming back online", async () => {
      vi.useFakeTimers();

      const sessionId = newId();
      const d1 = makeDrawing(sessionId, {
        createdAt: "2026-12-22T12:00:01.000Z",
      });
      const d2 = makeDrawing(sessionId, {
        createdAt: "2026-12-22T12:00:02.000Z",
      });

      const doc = new FakeDocument();
      doc.visibilityState = "hidden";
      const win = new FakeWindow();

      let currentDrawings: Drawing[] = [d1];
      const fakeFetch = vi.fn<FetchLike>(async () =>
        jsonResponse({ drawings: currentDrawings }),
      );

      const transport = new CloudTransport({
        fetch: fakeFetch,
        document: doc,
        window: win,
      });

      const delivered: Drawing[] = [];
      const unsub = transport.subscribe(sessionId, (d) => {
        delivered.push(d);
      });
      cleanups.push(unsub);

      // Timers, online, visibilitychange while hidden do not poll.
      await vi.advanceTimersByTimeAsync(30_000);
      win.dispatchEvent(new Event("online"));
      doc.dispatchEvent(new Event("visibilitychange"));
      expect(fakeFetch).toHaveBeenCalledTimes(0);

      // Becoming visible triggers an immediate check.
      doc.visibilityState = "visible";
      doc.dispatchEvent(new Event("visibilitychange"));
      await flushAsync();
      expect(delivered.map((d) => d.id)).toEqual([d1.id]);
      expect(fakeFetch).toHaveBeenCalledTimes(1);

      // Coming back online while visible triggers an immediate check.
      currentDrawings = [d1, d2];
      win.dispatchEvent(new Event("online"));
      await flushAsync();
      expect(delivered.map((d) => d.id)).toEqual([d1.id, d2.id]);
      expect(fakeFetch).toHaveBeenCalledTimes(2);
    });

    it("ignores a failed poll and recovers on the next check", async () => {
      vi.useFakeTimers();

      const sessionId = newId();
      const d1 = makeDrawing(sessionId, {
        createdAt: "2026-12-22T12:00:01.000Z",
      });

      let attempt = 0;
      const fakeFetch = vi.fn<FetchLike>(async () => {
        attempt += 1;
        if (attempt === 1) {
          throw new Error("network down");
        }
        if (attempt === 2) {
          return jsonResponse({ error: "storage_error" }, 502);
        }
        return jsonResponse({ drawings: [d1] });
      });

      const transport = new CloudTransport({
        fetch: fakeFetch,
        document: new FakeDocument(),
        window: new FakeWindow(),
      });

      const delivered: Drawing[] = [];
      const unsub = transport.subscribe(sessionId, (d) => {
        delivered.push(d);
      });
      cleanups.push(unsub);

      await vi.advanceTimersByTimeAsync(10_000);
      expect(fakeFetch).toHaveBeenCalledTimes(1);
      expect(delivered).toEqual([]);

      await vi.advanceTimersByTimeAsync(10_000);
      expect(fakeFetch).toHaveBeenCalledTimes(2);
      expect(delivered).toEqual([]);

      await vi.advanceTimersByTimeAsync(10_000);
      expect(fakeFetch).toHaveBeenCalledTimes(3);
      expect(delivered.map((d) => d.id)).toEqual([d1.id]);
    });

    it("stops timers, listeners, and aborts in-flight request on unsubscribe, delivering nothing after", async () => {
      vi.useFakeTimers();

      const sessionId = newId();
      const d1 = makeDrawing(sessionId, {
        createdAt: "2026-12-22T12:00:01.000Z",
      });

      const doc = new FakeDocument();
      const win = new FakeWindow();
      const removeDocSpy = vi.spyOn(doc, "removeEventListener");
      const removeWinSpy = vi.spyOn(win, "removeEventListener");

      const deferred = createDeferred<Response>();
      let capturedSignal: AbortSignal | undefined;

      const fakeFetch = vi.fn<FetchLike>((_input, init) => {
        capturedSignal = init?.signal ?? undefined;
        return deferred.promise;
      });

      const transport = new CloudTransport({
        fetch: fakeFetch,
        document: doc,
        window: win,
      });

      const delivered: Drawing[] = [];
      const unsub = transport.subscribe(sessionId, (d) => {
        delivered.push(d);
      });

      // Kick off a request and queue an overlapping trigger too.
      await vi.advanceTimersByTimeAsync(10_000);
      expect(fakeFetch).toHaveBeenCalledTimes(1);
      transport.checkNow(sessionId);

      // Unsubscribe while the request is still in flight.
      unsub();

      expect(capturedSignal?.aborted).toBe(true);
      expect(removeDocSpy).toHaveBeenCalledTimes(1);
      expect(removeWinSpy).toHaveBeenCalledTimes(1);

      // Even if the in-flight promise resolves afterward, nothing is delivered and no retry runs.
      deferred.resolve(jsonResponse({ drawings: [d1] }));
      await flushAsync();
      expect(delivered).toEqual([]);
      expect(fakeFetch).toHaveBeenCalledTimes(1);

      // Timers, events, and checkNow do nothing after unsubscribe.
      await vi.advanceTimersByTimeAsync(60_000);
      doc.dispatchEvent(new Event("visibilitychange"));
      win.dispatchEvent(new Event("online"));
      transport.checkNow(sessionId);
      expect(fakeFetch).toHaveBeenCalledTimes(1);
      expect(delivered).toEqual([]);
    });

    it("throws synchronously for invalid session ids", () => {
      const transport = new CloudTransport();
      expect(() =>
        transport.subscribe("invalid-session", () => {
          // noop
        }),
      ).toThrow();
    });
  });

  describe("list timeout", () => {
    it("aborts and rejects list() after 15 s when fetch never resolves", async () => {
      vi.useFakeTimers();

      const sessionId = newId();
      let capturedSignal: AbortSignal | undefined;

      const fakeFetch = vi.fn<FetchLike>((_input, init) => {
        capturedSignal = init?.signal ?? undefined;
        return new Promise<Response>(() => {
          // Never resolves.
        });
      });

      const transport = new CloudTransport({ fetch: fakeFetch });
      const listPromise = transport.list(sessionId);

      let caught: unknown = null;
      const settled = listPromise.then(
        () => {
          throw new Error("Expected list() to time out after 15 s");
        },
        (err: unknown) => {
          caught = err;
        },
      );

      await vi.advanceTimersByTimeAsync(14_999);
      expect(caught).toBeNull();
      expect(capturedSignal?.aborted).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      await settled;

      expect(caught).toBeInstanceOf(Error);
      expect(capturedSignal?.aborted).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("aborts and rejects list() after 15 s when response body never completes", async () => {
      vi.useFakeTimers();

      const sessionId = newId();
      let capturedSignal: AbortSignal | undefined;

      const fakeFetch = vi.fn<FetchLike>(async (_input, init) => {
        capturedSignal = init?.signal ?? undefined;
        return new Response(
          new ReadableStream({
            start() {
              // Simulate Wi-Fi drop mid-body: never enqueue or close.
            },
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json; charset=utf-8" },
          },
        );
      });

      const transport = new CloudTransport({ fetch: fakeFetch });
      const listPromise = transport.list(sessionId);

      let caught: unknown = null;
      const settled = listPromise.then(
        () => {
          throw new Error("Expected hanging body in list() to time out");
        },
        (err: unknown) => {
          caught = err;
        },
      );

      await vi.advanceTimersByTimeAsync(14_999);
      expect(caught).toBeNull();
      expect(capturedSignal?.aborted).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      await settled;

      expect(caught).toBeInstanceOf(Error);
      expect(capturedSignal?.aborted).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("aborts a hanging check after 15 s and allows the next check to deliver new drawings", async () => {
      vi.useFakeTimers();

      const sessionId = newId();
      const d1 = makeDrawing(sessionId, {
        createdAt: "2026-12-22T12:00:01.000Z",
      });

      let attempt = 0;
      let firstSignal: AbortSignal | undefined;

      const fakeFetch = vi.fn<FetchLike>((_input, init) => {
        attempt += 1;
        if (attempt === 1) {
          firstSignal = init?.signal ?? undefined;
          return new Promise<Response>(() => {
            // Never resolves.
          });
        }
        return Promise.resolve(jsonResponse({ drawings: [d1] }));
      });

      const transport = new CloudTransport({
        fetch: fakeFetch,
        document: new FakeDocument(),
        window: new FakeWindow(),
      });

      const delivered: Drawing[] = [];
      const unsub = transport.subscribe(sessionId, (d) => {
        delivered.push(d);
      });
      cleanups.push(unsub);

      // Poll #1 starts at 10 s and hangs.
      await vi.advanceTimersByTimeAsync(10_000);
      expect(fakeFetch).toHaveBeenCalledTimes(1);
      expect(firstSignal?.aborted).toBe(false);

      // At 24.999 s (14.999 s into poll #1), poll #1 is still in flight
      // (poll #2 at 20 s was coalesced as pending).
      await vi.advanceTimersByTimeAsync(14_999);
      expect(fakeFetch).toHaveBeenCalledTimes(1);
      expect(firstSignal?.aborted).toBe(false);
      expect(delivered).toEqual([]);

      // At 25 s (15 s after poll #1 started), poll #1 aborts and the queued next check delivers d1.
      await vi.advanceTimersByTimeAsync(1);
      await flushAsync();

      expect(firstSignal?.aborted).toBe(true);
      expect(fakeFetch).toHaveBeenCalledTimes(2);
      expect(delivered.map((d) => d.id)).toEqual([d1.id]);
    });

    it("aborts a check whose response body hangs after 15 s and delivers on the next check", async () => {
      vi.useFakeTimers();

      const sessionId = newId();
      const d1 = makeDrawing(sessionId, {
        createdAt: "2026-12-22T12:00:01.000Z",
      });

      let attempt = 0;
      let firstSignal: AbortSignal | undefined;

      const fakeFetch = vi.fn<FetchLike>(async (_input, init) => {
        attempt += 1;
        if (attempt === 1) {
          firstSignal = init?.signal ?? undefined;
          return new Response(
            new ReadableStream({
              start() {
                // Body never completes.
              },
            }),
            {
              status: 200,
              headers: { "Content-Type": "application/json; charset=utf-8" },
            },
          );
        }
        return jsonResponse({ drawings: [d1] });
      });

      const transport = new CloudTransport({
        fetch: fakeFetch,
        document: new FakeDocument(),
        window: new FakeWindow(),
      });

      const delivered: Drawing[] = [];
      const unsub = transport.subscribe(sessionId, (d) => {
        delivered.push(d);
      });
      cleanups.push(unsub);

      // Start check via checkNow at t = 0 with body hanging.
      transport.checkNow(sessionId);
      await flushAsync();
      expect(fakeFetch).toHaveBeenCalledTimes(1);
      expect(firstSignal?.aborted).toBe(false);

      await vi.advanceTimersByTimeAsync(14_999);
      expect(firstSignal?.aborted).toBe(false);
      expect(delivered).toEqual([]);

      await vi.advanceTimersByTimeAsync(1);
      await flushAsync();
      expect(firstSignal?.aborted).toBe(true);
      expect(fakeFetch).toHaveBeenCalledTimes(2);
      expect(delivered.map((d) => d.id)).toEqual([d1.id]);
    });
  });

  describe("live signal integration", () => {
    interface FakeLiveChannel extends LiveSignalChannel {
      readonly name: string;
      emitMessage(payload?: unknown): void;
      emitStatus(status: string): void;
    }

    function createFakeSupabaseModule(): {
      module: SupabaseModuleLike;
      channels: FakeLiveChannel[];
      removedChannels: FakeLiveChannel[];
      createClientSpy: ReturnType<
        typeof vi.fn<(url: string, key: string) => LiveSignalClient>
      >;
    } {
      const channels: FakeLiveChannel[] = [];
      const removedChannels: FakeLiveChannel[] = [];

      const createClientSpy = vi.fn<
        (url: string, key: string) => LiveSignalClient
      >(() => ({
        channel(name: string): LiveSignalChannel {
          let onMsg: ((payload?: unknown) => void) | null = null;
          let onStatus: ((status: string) => void) | null = null;

          const ch: FakeLiveChannel = {
            name,
            on(_type, _filter, callback) {
              onMsg = callback as (payload?: unknown) => void;
              return ch;
            },
            subscribe(callback) {
              onStatus = callback ?? null;
              return ch;
            },
            unsubscribe() {
              removedChannels.push(ch);
              return Promise.resolve("ok");
            },
            emitMessage(payload?: unknown) {
              onMsg?.(payload);
            },
            emitStatus(status: string) {
              onStatus?.(status);
            },
          };

          channels.push(ch);
          return ch;
        },
        removeChannel(ch: LiveSignalChannel) {
          removedChannels.push(ch as FakeLiveChannel);
          return Promise.resolve("ok");
        },
      }));

      return {
        module: { createClient: createClientSpy },
        channels,
        removedChannels,
        createClientSpy,
      };
    }

    it("does not load Supabase when env vars are missing or incomplete", async () => {
      vi.useFakeTimers();

      const sessionId = newId();
      const fakeFetch = vi.fn<FetchLike>(async () =>
        jsonResponse({ drawings: [] }),
      );
      const loadSupabase = vi.fn<() => Promise<SupabaseModuleLike>>();

      // Neither var set.
      vi.stubEnv("VITE_SUPABASE_URL", "");
      vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "");

      const transport = new CloudTransport({
        fetch: fakeFetch,
        document: new FakeDocument(),
        window: new FakeWindow(),
        loadSupabase,
      });

      const unsub1 = transport.subscribe(sessionId, () => undefined);
      cleanups.push(unsub1);
      await flushAsync();
      expect(loadSupabase).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(10_000);
      expect(fakeFetch).toHaveBeenCalledTimes(1);
      unsub1();

      // Only URL set, no key.
      vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
      vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "");

      const unsub2 = transport.subscribe(sessionId, () => undefined);
      cleanups.push(unsub2);
      await flushAsync();
      expect(loadSupabase).not.toHaveBeenCalled();
      unsub2();
    });

    it("polls every 10 s when disconnected, every 60 s when connected, reacts to broadcast messages, and cleans up on unsubscribe", async () => {
      vi.useFakeTimers();

      vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
      vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fake_key");

      const sessionId = newId();
      const d1 = makeDrawing(sessionId, {
        createdAt: "2026-12-22T12:00:01.000Z",
      });
      const d2 = makeDrawing(sessionId, {
        createdAt: "2026-12-22T12:00:02.000Z",
      });

      let currentDrawings: Drawing[] = [];
      const fakeFetch = vi.fn<FetchLike>(async () =>
        jsonResponse({ drawings: currentDrawings }),
      );

      const fakeSupabase = createFakeSupabaseModule();
      const loadSupabase = vi.fn(async () => fakeSupabase.module);

      const transport = new CloudTransport({
        fetch: fakeFetch,
        document: new FakeDocument(),
        window: new FakeWindow(),
        loadSupabase,
      });

      const delivered: Drawing[] = [];
      const unsub = transport.subscribe(sessionId, (d) => {
        delivered.push(d);
      });
      cleanups.push(unsub);

      await flushAsync();
      expect(loadSupabase).toHaveBeenCalledTimes(1);
      expect(fakeSupabase.createClientSpy).toHaveBeenCalledWith(
        "https://example.supabase.co",
        "sb_publishable_fake_key",
      );
      expect(fakeSupabase.channels).toHaveLength(1);
      expect(fakeSupabase.channels[0].name).toBe(
        `tank:${sessionId.toLowerCase()}`,
      );

      // Disconnected: polls every 10 s.
      await vi.advanceTimersByTimeAsync(10_000);
      expect(fakeFetch).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(fakeFetch).toHaveBeenCalledTimes(2);

      // Connected: triggers an immediate check and switches poll interval to 60 s.
      currentDrawings = [d1];
      fakeSupabase.channels[0].emitStatus("SUBSCRIBED");
      await flushAsync();
      expect(fakeFetch).toHaveBeenCalledTimes(3);
      expect(delivered.map((d) => d.id)).toEqual([d1.id]);

      // Advance past 1 s throttle, then receive a broadcast message -> immediate check.
      await vi.advanceTimersByTimeAsync(1_000);
      currentDrawings = [d1, d2];
      fakeSupabase.channels[0].emitMessage({ hostile: "<script>" });
      await flushAsync();
      expect(fakeFetch).toHaveBeenCalledTimes(4);
      expect(delivered.map((d) => d.id)).toEqual([d1.id, d2.id]);

      // Connected interval is 60 s from the time it connected (1 s already elapsed -> 58.999 s left).
      await vi.advanceTimersByTimeAsync(58_999);
      expect(fakeFetch).toHaveBeenCalledTimes(4);

      await vi.advanceTimersByTimeAsync(1);
      expect(fakeFetch).toHaveBeenCalledTimes(5);

      await vi.advanceTimersByTimeAsync(60_000);
      expect(fakeFetch).toHaveBeenCalledTimes(6);

      // Disconnected again: switches back to 10 s polling.
      fakeSupabase.channels[0].emitStatus("CLOSED");
      await vi.advanceTimersByTimeAsync(9_999);
      expect(fakeFetch).toHaveBeenCalledTimes(6);
      // Note: liveSignal reconnected after 5 s creating channel #2 (not subscribed yet).
      expect(fakeSupabase.channels).toHaveLength(2);

      await vi.advanceTimersByTimeAsync(1);
      expect(fakeFetch).toHaveBeenCalledTimes(7);

      // Unsubscribe closes active channel and clears all timers.
      unsub();
      expect(fakeSupabase.removedChannels).toHaveLength(2);
      expect(vi.getTimerCount()).toBe(0);

      await vi.advanceTimersByTimeAsync(120_000);
      expect(fakeFetch).toHaveBeenCalledTimes(7);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("leaves no open connection or timers when unsubscribing before the dynamic import finishes", async () => {
      vi.useFakeTimers();

      vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
      vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fake_key");

      const sessionId = newId();
      const fakeFetch = vi.fn<FetchLike>(async () =>
        jsonResponse({ drawings: [] }),
      );
      const importDeferred = createDeferred<SupabaseModuleLike>();
      const fakeSupabase = createFakeSupabaseModule();
      const loadSupabase = vi.fn(() => importDeferred.promise);

      const transport = new CloudTransport({
        fetch: fakeFetch,
        document: new FakeDocument(),
        window: new FakeWindow(),
        loadSupabase,
      });

      const unsub = transport.subscribe(sessionId, () => undefined);
      expect(loadSupabase).toHaveBeenCalledTimes(1);

      // Unsubscribe before the dynamic import resolves.
      unsub();
      expect(vi.getTimerCount()).toBe(0);

      // Resolve the import afterwards -> no client or channel should be created.
      importDeferred.resolve(fakeSupabase.module);
      await flushAsync();

      expect(fakeSupabase.createClientSpy).not.toHaveBeenCalled();
      expect(fakeSupabase.channels).toHaveLength(0);
      expect(vi.getTimerCount()).toBe(0);

      await vi.advanceTimersByTimeAsync(60_000);
      expect(fakeFetch).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    });

    it("continues 10 s polling when dynamic import fails", async () => {
      vi.useFakeTimers();

      const consoleErrorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);

      vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
      vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fake_key");

      const sessionId = newId();
      const d1 = makeDrawing(sessionId, {
        createdAt: "2026-12-22T12:00:01.000Z",
      });
      const fakeFetch = vi.fn<FetchLike>(async () =>
        jsonResponse({ drawings: [d1] }),
      );
      const loadSupabase = vi.fn(async () => {
        throw new Error("chunk load failed");
      });

      const transport = new CloudTransport({
        fetch: fakeFetch,
        document: new FakeDocument(),
        window: new FakeWindow(),
        loadSupabase,
      });

      const delivered: Drawing[] = [];
      const unsub = transport.subscribe(sessionId, (d) => {
        delivered.push(d);
      });
      cleanups.push(unsub);

      await flushAsync();
      expect(loadSupabase).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(10_000);
      expect(fakeFetch).toHaveBeenCalledTimes(1);
      expect(delivered.map((d) => d.id)).toEqual([d1.id]);
      expect(consoleErrorSpy).not.toHaveBeenCalled();

      consoleErrorSpy.mockRestore();
    });
  });
});
