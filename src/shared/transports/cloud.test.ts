import { afterEach, describe, expect, it, vi } from "vitest";
import { newId } from "../id";
import { isValidSessionId } from "../session";
import { getTransport } from "../transport";
import type { Drawing } from "../types";
import {
  CloudTransport,
  CloudTransportError,
  type FetchLike,
} from "./cloud";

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
    it("POSTs PNG bytes to /api/drawings with generated id, does not send name, and returns validated drawing", async () => {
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
        return jsonResponse(
          makeDrawing(sessionId, { id, templateId: "fish-basic" }),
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
      expect(parsedUrl.searchParams.has("name")).toBe(false);

      const generatedId = parsedUrl.searchParams.get("id") ?? "";
      expect(isValidSessionId(generatedId)).toBe(true);
      expect(result.id).toBe(generatedId);
      expect(result.sessionId).toBe(sessionId);

      expect(capturedInit?.method).toBe("POST");
      const headers = new Headers(capturedInit?.headers);
      expect(headers.get("content-type")).toBe("image/png");
      expect(capturedInit?.body).toBe(png);
      expect(capturedInit?.body).toBeInstanceOf(Blob);
      const bodyBlob = capturedInit?.body as Blob;
      const sentBytes = new Uint8Array(await bodyBlob.arrayBuffer());
      expect(Array.from(sentBytes)).toEqual(pngBytes);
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
});
