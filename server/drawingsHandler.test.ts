import { createMemoryMembershipStore } from "./membershipStore.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { newId } from "../src/shared/id.js";
import type { Drawing } from "../src/shared/types.js";
import { createDrawingsHandler } from "./drawingsHandler.js";
import { createSupabaseStore, type SupabaseStorageBucket } from "./supabaseStore.js";
import { createMemoryStore } from "./memoryStore.js";
import type { DrawingStore, Notifier } from "./types.js";

const BASE_URL = "https://example.test/api/drawings";
const TWO_MB = 2 * 1024 * 1024;

type StreamingRequestInit = RequestInit & { duplex: "half" };

function makePng(
  width: number,
  height: number,
  totalBytes = 67,
): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(Math.max(33, totalBytes));
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13, false);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  bytes.set([8, 6, 0, 0, 0], 24);
  return bytes;
}

function makePostRequest(options: {
  sessionId?: string;
  id?: string;
  templateId?: string;
  contentType?: string | null;
  contentLength?: string;
  body?: BodyInit | null;
}): Request {
  const params = new URLSearchParams();
  if (options.sessionId !== undefined) {
    params.set("s", options.sessionId);
  }
  if (options.id !== undefined) {
    params.set("id", options.id);
  }
  if (options.templateId !== undefined) {
    params.set("t", options.templateId);
  }

  const headers = new Headers();
  if (options.contentType !== null) {
    headers.set("Content-Type", options.contentType ?? "image/png");
  }
  if (options.contentLength !== undefined) {
    headers.set("Content-Length", options.contentLength);
  }

  const url = `${BASE_URL}?${params.toString()}`;
  const body = options.body === undefined ? makePng(64, 64) : options.body;

  if (body instanceof ReadableStream) {
    const init: StreamingRequestInit = {
      method: "POST",
      headers,
      body,
      duplex: "half",
    };
    return new Request(url, init);
  }

  return new Request(url, {
    method: "POST",
    headers,
    body,
  });
}

function makeChunkedPngStream(
  width: number,
  height: number,
  totalBytes: number,
  chunkSize = 64 * 1024,
): ReadableStream<Uint8Array<ArrayBuffer>> {
  const header = makePng(width, height, 33);
  let sent = 0;

  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      if (sent >= totalBytes) {
        controller.close();
        return;
      }
      const nextSize = Math.min(chunkSize, totalBytes - sent);
      const chunk = new Uint8Array(nextSize);
      if (sent === 0) {
        chunk.set(header.subarray(0, Math.min(header.length, nextSize)), 0);
      }
      sent += nextSize;
      controller.enqueue(chunk);
    },
  });
}

function createSpyNotifier(): {
  notifier: Notifier;
  calls: Array<{ sessionId: string; id: string }>;
} {
  const calls: Array<{ sessionId: string; id: string }> = [];
  return {
    calls,
    notifier: {
      async drawingAdded(sessionId: string, id: string): Promise<void> {
        calls.push({ sessionId, id });
      },
    },
  };
}

function expectStandardHeaders(response: Response): void {
  expect(response.headers.get("cache-control")).toBe("no-store");
  response.headers.forEach((value, key) => {
    expect(typeof value).toBe("string");
    expect(key.toLowerCase().startsWith("access-control-")).toBe(false);
  });
}

describe("createDrawingsHandler", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe("method and header rules", () => {
    it("returns 405 with Allow header, no-store, and no CORS headers for unsupported methods", async () => {
      const store = createMemoryStore();
      const { notifier } = createSpyNotifier();
      const handler = createDrawingsHandler({ store, notifier });

      for (const method of ["PUT", "DELETE", "PATCH", "OPTIONS"]) {
        const res = await handler(new Request(BASE_URL, { method }));
        expect(res.status).toBe(405);
        expectStandardHeaders(res);
        const allow = res.headers.get("allow") ?? "";
        expect(allow).toContain("GET");
        expect(allow).toContain("POST");
        const body = (await res.json()) as { error: string };
        expect(typeof body.error).toBe("string");
        expect(body.error.length).toBeGreaterThan(0);
      }
    });
  });

  describe("query parameter validation", () => {
    it("rejects GET with missing or invalid session id", async () => {
      const store = createMemoryStore();
      const { notifier } = createSpyNotifier();
      const handler = createDrawingsHandler({ store, notifier });

      for (const url of [
        BASE_URL,
        `${BASE_URL}?s=not-a-uuid`,
        `${BASE_URL}?s=../etc/passwd`,
      ]) {
        const res = await handler(new Request(url, { method: "GET" }));
        expect(res.status).toBe(400);
        expectStandardHeaders(res);
        const body = (await res.json()) as { error: string };
        expect(body.error).toBeTruthy();
      }
    });

    it("rejects POST with missing or invalid s, id, or t (including t=../x and t > 40 chars)", async () => {
      const store = createMemoryStore();
      const { notifier } = createSpyNotifier();
      const handler = createDrawingsHandler({ store, notifier });
      const validSession = newId();
      const validId = newId();

      const invalidCases = [
        { sessionId: undefined, id: validId, templateId: "fish-basic" },
        { sessionId: "bad-session", id: validId, templateId: "fish-basic" },
        { sessionId: validSession, id: undefined, templateId: "fish-basic" },
        { sessionId: validSession, id: "bad-id", templateId: "fish-basic" },
        { sessionId: validSession, id: validId, templateId: undefined },
        { sessionId: validSession, id: validId, templateId: "" },
        { sessionId: validSession, id: validId, templateId: "../x" },
        { sessionId: validSession, id: validId, templateId: "FishBasic" },
        { sessionId: validSession, id: validId, templateId: "fish_basic" },
        { sessionId: validSession, id: validId, templateId: "a".repeat(41) },
      ];

      for (const params of invalidCases) {
        const res = await handler(makePostRequest(params));
        expect(res.status).toBe(400);
        expectStandardHeaders(res);
        const body = (await res.json()) as { error: string };
        expect(body.error).toBeTruthy();
      }

      // Boundary: 40-character valid template id succeeds.
      const okRes = await handler(
        makePostRequest({
          sessionId: validSession,
          id: validId,
          templateId: "a".repeat(40),
        }),
      );
      expect(okRes.status).toBe(201);
      expectStandardHeaders(okRes);
    });
  });

  describe("content type, size, and PNG validation", () => {
    it("returns 415 when Content-Type is missing or not image/png", async () => {
      const store = createMemoryStore();
      const { notifier } = createSpyNotifier();
      const handler = createDrawingsHandler({ store, notifier });
      const sessionId = newId();

      for (const contentType of [
        null,
        "text/plain",
        "image/jpeg",
        "application/octet-stream",
        "image/png+xml",
      ]) {
        const res = await handler(
          makePostRequest({
            sessionId,
            id: newId(),
            templateId: "fish-basic",
            contentType,
          }),
        );
        expect(res.status).toBe(415);
        expectStandardHeaders(res);
        const body = (await res.json()) as { error: string };
        expect(body.error).toBeTruthy();
      }
    });

    it("returns 413 for bodies over 2 MB, including missing or lying Content-Length", async () => {
      const store = createMemoryStore();
      const { notifier } = createSpyNotifier();
      const handler = createDrawingsHandler({ store, notifier });
      const sessionId = newId();

      // 1. Accurate Content-Length > 2 MB
      const overExact = await handler(
        makePostRequest({
          sessionId,
          id: newId(),
          templateId: "fish-basic",
          contentLength: String(TWO_MB + 1),
          body: makePng(64, 64, TWO_MB + 1),
        }),
      );
      expect(overExact.status).toBe(413);
      expectStandardHeaders(overExact);

      // 2. Missing Content-Length (streamed body > 2 MB)
      const missingLength = await handler(
        makePostRequest({
          sessionId,
          id: newId(),
          templateId: "fish-basic",
          body: makeChunkedPngStream(64, 64, TWO_MB + 1),
        }),
      );
      expect(missingLength.status).toBe(413);
      expectStandardHeaders(missingLength);

      // 3. Content-Length lying small (claims 100 bytes, actually > 2 MB)
      const lyingSmall = await handler(
        makePostRequest({
          sessionId,
          id: newId(),
          templateId: "fish-basic",
          contentLength: "100",
          body: makeChunkedPngStream(64, 64, TWO_MB + 1),
        }),
      );
      expect(lyingSmall.status).toBe(413);
      expectStandardHeaders(lyingSmall);

      // 4. Content-Length lying large (claims 5 MB on a tiny body)
      const lyingLarge = await handler(
        makePostRequest({
          sessionId,
          id: newId(),
          templateId: "fish-basic",
          contentLength: String(5 * 1024 * 1024),
          body: makePng(64, 64),
        }),
      );
      expect(lyingLarge.status).toBe(413);
      expectStandardHeaders(lyingLarge);

      // Boundary: exactly 2 MB succeeds.
      const exactTwoMb = await handler(
        makePostRequest({
          sessionId,
          id: newId(),
          templateId: "fish-basic",
          body: makePng(64, 64, TWO_MB),
        }),
      );
      expect(exactTwoMb.status).toBe(201);
      expectStandardHeaders(exactTwoMb);
    });

    it("returns 400 for a text file sent as image/png, empty body, 0-side PNG, or 5000x5000 PNG", async () => {
      const store = createMemoryStore();
      const { notifier } = createSpyNotifier();
      const handler = createDrawingsHandler({ store, notifier });
      const sessionId = newId();

      const badBodies: Array<BodyInit | null> = [
        new TextEncoder().encode("not a png at all, just text"),
        new Uint8Array(0),
        null,
        makePng(0, 100),
        makePng(100, 0),
        makePng(5000, 5000),
        makePng(2049, 10),
        makePng(10, 2049),
      ];

      for (const body of badBodies) {
        const res = await handler(
          makePostRequest({
            sessionId,
            id: newId(),
            templateId: "fish-basic",
            contentType: "image/png",
            body,
          }),
        );
        expect(res.status).toBe(400);
        expectStandardHeaders(res);
        const json = (await res.json()) as { error: string };
        expect(json.error).toBeTruthy();
      }

      // Boundary: 2048x2048 succeeds.
      const maxValid = await handler(
        makePostRequest({
          sessionId,
          id: newId(),
          templateId: "fish-basic",
          body: makePng(2048, 2048),
        }),
      );
      expect(maxValid.status).toBe(201);
      expectStandardHeaders(maxValid);
    });
  });

  describe("idempotency and notifications", () => {
    it("returns 201 then 200 for the same id, storing one drawing and sending one notification", async () => {
      const store = createMemoryStore();
      const { notifier, calls } = createSpyNotifier();
      const handler = createDrawingsHandler({ store, notifier });
      const sessionId = newId();
      const drawingId = newId();

      const firstRes = await handler(
        makePostRequest({
          sessionId,
          id: drawingId,
          templateId: "fish-basic",
          body: makePng(128, 96),
        }),
      );
      expect(firstRes.status).toBe(201);
      expectStandardHeaders(firstRes);
      const firstDrawing = (await firstRes.json()) as Drawing;
      expect(firstDrawing.id).toBe(drawingId);
      expect(firstDrawing.sessionId).toBe(sessionId);
      expect(firstDrawing.templateId).toBe("fish-basic");
      expect(firstDrawing.imageUrl.startsWith("data:image/png;base64,")).toBe(
        true,
      );
      expect(new Date(firstDrawing.createdAt).toISOString()).toBe(
        firstDrawing.createdAt,
      );

      const secondRes = await handler(
        makePostRequest({
          sessionId,
          id: drawingId,
          templateId: "fish-basic",
          body: makePng(256, 256),
        }),
      );
      expect(secondRes.status).toBe(200);
      expectStandardHeaders(secondRes);
      const secondDrawing = (await secondRes.json()) as Drawing;
      expect(secondDrawing).toEqual(firstDrawing);

      expect(await store.count(sessionId)).toBe(1);
      expect(calls).toEqual([{ sessionId, id: drawingId }]);
    });

    it("still returns 201 when the notifier rejects or throws synchronously", async () => {
      const sessionId = newId();

      const rejectingStore = createMemoryStore();
      const rejectingHandler = createDrawingsHandler({
        store: rejectingStore,
        notifier: {
          async drawingAdded(): Promise<void> {
            throw new Error("realtime down");
          },
        },
      });

      const res1 = await rejectingHandler(
        makePostRequest({
          sessionId,
          id: newId(),
          templateId: "fish-basic",
        }),
      );
      expect(res1.status).toBe(201);
      expectStandardHeaders(res1);

      const throwingStore = createMemoryStore();
      const throwingHandler = createDrawingsHandler({
        store: throwingStore,
        notifier: {
          drawingAdded(): Promise<void> {
            throw new Error("sync boom");
          },
        },
      });

      const res2 = await throwingHandler(
        makePostRequest({
          sessionId,
          id: newId(),
          templateId: "fish-basic",
        }),
      );
      expect(res2.status).toBe(201);
      expectStandardHeaders(res2);
    });

    it("still returns 201 after 3 s when the notifier never resolves", async () => {
      vi.useFakeTimers();

      const store = createMemoryStore();
      const calls: Array<{ sessionId: string; id: string }> = [];
      const handler = createDrawingsHandler({
        store,
        notifier: {
          drawingAdded(sessionId: string, id: string): Promise<void> {
            calls.push({ sessionId, id });
            return new Promise<void>(() => {});
          },
        },
      });
      const sessionId = newId();
      const drawingId = newId();

      const responsePromise = handler(
        makePostRequest({
          sessionId,
          id: drawingId,
          templateId: "fish-basic",
        }),
      );

      let settled = false;
      void responsePromise.then(() => {
        settled = true;
      });

      await vi.advanceTimersByTimeAsync(2999);
      expect(settled).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      const res = await responsePromise;
      expect(settled).toBe(true);
      expect(res.status).toBe(201);
      expectStandardHeaders(res);
      expect(calls).toEqual([{ sessionId, id: drawingId }]);
    });
  });

  describe("full tank cap and GET listing", () => {
    it("makes room for drawing 101 by deleting the oldest, deletes nothing on retry of a stored one, and GET returns newest 60 oldest first", async () => {
      const store = createMemoryStore();
      const removeOldestSpy = vi.spyOn(store, "removeOldest");
      const { notifier, calls } = createSpyNotifier();
      const handler = createDrawingsHandler({
        store,
        notifier,
        readProtection: async () => [{ protected: false }],
      });
      const sessionId = newId();
      const storedIds: string[] = [];
      const png = makePng(32, 32);

      for (let i = 0; i < 100; i += 1) {
        const id = newId();
        storedIds.push(id);
        await store.save({
          id,
          sessionId,
          templateId: "fish-basic",
          png,
        });
      }

      // Retry of the oldest stored drawing (index 0) succeeds with 200 and deletes nothing.
      const retryOldestRes = await handler(
        makePostRequest({
          sessionId,
          id: storedIds[0],
          templateId: "fish-basic",
          body: png,
        }),
      );
      expect(retryOldestRes.status).toBe(200);
      expectStandardHeaders(retryOldestRes);
      const retried = (await retryOldestRes.json()) as Drawing;
      expect(retried.id).toBe(storedIds[0]);
      expect(retried.sessionId).toBe(sessionId);
      expect(retried.imageUrl.startsWith("data:image/png;base64,")).toBe(true);
      expect(await store.count(sessionId)).toBe(100);
      expect(removeOldestSpy).not.toHaveBeenCalled();
      expect(calls).toHaveLength(0);

      // Drawing number 101 is accepted and the oldest (index 0) is gone.
      const id101 = newId();
      const overflowRes = await handler(
        makePostRequest({
          sessionId,
          id: id101,
          templateId: "fish-basic",
          body: png,
        }),
      );
      expect(overflowRes.status).toBe(201);
      expectStandardHeaders(overflowRes);
      const saved101 = (await overflowRes.json()) as Drawing;
      expect(saved101.id).toBe(id101);
      expect(saved101.sessionId).toBe(sessionId);
      expect(await store.count(sessionId)).toBe(100);
      expect(removeOldestSpy).toHaveBeenCalledTimes(1);
      expect(removeOldestSpy).toHaveBeenCalledWith(sessionId, 99);
      expect(calls).toEqual([{ sessionId, id: id101 }]);

      const allAfter101 = await store.list(sessionId, 100);
      expect(allAfter101.map((d) => d.id)).not.toContain(storedIds[0]);
      expect(allAfter101[0].id).toBe(storedIds[1]);
      expect(allAfter101[allAfter101.length - 1].id).toBe(id101);

      // GET returns an empty list for an unknown/empty session.
      const emptyGetRes = await handler(
        new Request(`${BASE_URL}?s=${encodeURIComponent(newId())}`, {
          method: "GET",
        }),
      );
      expect(emptyGetRes.status).toBe(200);
      expectStandardHeaders(emptyGetRes);
      expect((await emptyGetRes.json()) as { drawings: Drawing[] }).toEqual({
        drawings: [],
      });

      // GET returns the newest 60 drawings, oldest first (indices 41..99 plus id101).
      const getRes = await handler(
        new Request(`${BASE_URL}?s=${encodeURIComponent(sessionId)}`, {
          method: "GET",
        }),
      );
      expect(getRes.status).toBe(200);
      expectStandardHeaders(getRes);
      const listed = (await getRes.json()) as { drawings: Drawing[] };
      expect(listed.drawings).toHaveLength(60);
      expect(listed.drawings.map((d) => d.id)).toEqual([
        ...storedIds.slice(41),
        id101,
      ]);
    });

    it("returns 409 tank_full without leaking errors if deleting the oldest fails", async () => {
      const baseStore = createMemoryStore();
      const sessionId = newId();
      const png = makePng(32, 32);

      for (let i = 0; i < 100; i += 1) {
        await baseStore.save({
          id: newId(),
          sessionId,
          templateId: "fish-basic",
          png,
        });
      }

      const secretRemoveError = "SECRET_DELETE_KEY_XYZ987";
      const saveSpy = vi.fn(baseStore.save.bind(baseStore));
      const failingRemoveStore: DrawingStore = {
        save: saveSpy,
        list: baseStore.list.bind(baseStore),
        count: baseStore.count.bind(baseStore),
        async removeOldest() {
          throw new Error(secretRemoveError);
        },
      };

      const { notifier, calls } = createSpyNotifier();
      const handler = createDrawingsHandler({
        store: failingRemoveStore,
        readProtection: async () => [{ protected: false }],
        notifier,
      });

      const res = await handler(
        makePostRequest({
          sessionId,
          id: newId(),
          templateId: "fish-basic",
          body: png,
        }),
      );

      expect(res.status).toBe(409);
      expectStandardHeaders(res);
      const text = await res.text();
      expect(text).not.toContain(secretRemoveError);
      expect(JSON.parse(text) as { error: string }).toEqual({
        error: "tank_full",
      });
      expect(saveSpy).not.toHaveBeenCalled();
      expect(calls).toHaveLength(0);
      expect(await baseStore.count(sessionId)).toBe(100);
    });
  });

  describe("store error handling", () => {
    it("returns 502 storage_error without leaking the thrown store error message", async () => {
      const secretSaveMessage = "SECRET_STORAGE_KEY_ABC123_SAVE";
      const secretCountMessage = "SECRET_STORAGE_KEY_DEF456_COUNT";
      const secretListMessage = "SECRET_STORAGE_KEY_GHI789_LIST";
      const { notifier } = createSpyNotifier();
      const sessionId = newId();

      const failingSaveStore: DrawingStore = {
        async save() {
          throw new Error(secretSaveMessage);
        },
        async list() {
          return [];
        },
        async count() {
          return 0;
        },
        async removeOldest() {
          return 0;
        },
      };

      const saveRes = await createDrawingsHandler({
        store: failingSaveStore,
        notifier,
      })(
        makePostRequest({
          sessionId,
          id: newId(),
          templateId: "fish-basic",
        }),
      );
      expect(saveRes.status).toBe(502);
      expectStandardHeaders(saveRes);
      const saveText = await saveRes.text();
      expect(saveText).not.toContain(secretSaveMessage);
      expect(JSON.parse(saveText) as { error: string }).toEqual({
        error: "storage_error",
      });

      const failingCountStore: DrawingStore = {
        async save() {
          return "created";
        },
        async list() {
          return [];
        },
        async count() {
          throw new Error(secretCountMessage);
        },
        async removeOldest() {
          return 0;
        },
      };

      const countRes = await createDrawingsHandler({
        store: failingCountStore,
        notifier,
      })(
        makePostRequest({
          sessionId,
          id: newId(),
          templateId: "fish-basic",
        }),
      );
      expect(countRes.status).toBe(502);
      expectStandardHeaders(countRes);
      const countText = await countRes.text();
      expect(countText).not.toContain(secretCountMessage);
      expect(JSON.parse(countText) as { error: string }).toEqual({
        error: "storage_error",
      });

      const failingListStore: DrawingStore = {
        async save() {
          return "created";
        },
        async list() {
          throw new Error(secretListMessage);
        },
        async count() {
          return 0;
        },
        async removeOldest() {
          return 0;
        },
      };

      const listRes = await createDrawingsHandler({
        store: failingListStore,
        notifier,
      })(
        new Request(`${BASE_URL}?s=${encodeURIComponent(sessionId)}`, {
          method: "GET",
        }),
      );
      expect(listRes.status).toBe(502);
      expectStandardHeaders(listRes);
      const listText = await listRes.text();
      expect(listText).not.toContain(secretListMessage);
      expect(JSON.parse(listText) as { error: string }).toEqual({
        error: "storage_error",
      });
    });
  });
});

function populatedTank(count: number, read: () => Promise<unknown>) {
  const sessionId = newId();
  const ids = Array.from({ length: count }, () => newId());
  let names = ids.map((id) => `${id}.fish-basic.png`);
  const remove = vi.fn(async (paths: string[]) => {
    names = names.filter((name) => !paths.includes(`${sessionId}/${name}`));
    return { data: paths, error: null };
  });
  const bucket: SupabaseStorageBucket = {
    remove,
    async upload(path) {
      names.push(path.split("/")[1]);
      return { data: path, error: null };
    },
    async list(_, options) {
      const { offset = 0, limit = 100, search = "", sortBy } = options ?? {};
      const files = [...names, "extra.txt"].filter((name) =>
        name.includes(search),
      );
      if (sortBy?.column === "created_at" && sortBy.order === "desc")
        files.reverse();
      return {
        data: files.slice(offset, offset + limit).map((name) => ({ name })),
        error: null,
      };
    },
    async createSignedUrls(paths) {
      return {
        data: paths.map((path) => ({
          path,
          signedUrl: "https://example.test/" + path,
        })),
        error: null,
      };
    },
  };
  const store = createSupabaseStore({ from: () => bucket });
  const save = vi.spyOn(store, "save");
  const removeOldest = vi.spyOn(store, "removeOldest");
  const handler = createDrawingsHandler({
    store,
    notifier: createSpyNotifier().notifier,
    readProtection: read,
  });
  return {
    ids,
    store,
    sessionId,
    save,
    removeOldest,
    remove,
    get: () => handler(new Request(`${BASE_URL}?s=${sessionId}`)),
    send: (id = newId()) =>
      handler(makePostRequest({ sessionId, id, templateId: "fish-basic" })),
  };
}

describe("protected drawing storage", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe.each([
    { kind: "ordinary", rows: [{ protected: false }] },
    { kind: "protected", rows: [{ protected: true }] },
    { kind: "legacy", rows: [] },
    { kind: "unreadable", rows: [{ protected: "false" }] },
  ])("$kind aquarium", ({ kind, rows }) => {
    it.each([99, 100, 101, 499, 500])("handles %i drawings", async (count) => {
      const read = vi.fn(async () => rows);
      const tank = populatedTank(count, read);
      const result = await tank.send();
      expect(read).toHaveBeenCalledTimes(count >= 100 ? 1 : 0);
      const evict = count >= 100 && kind === "ordinary";
      expect(tank.removeOldest).toHaveBeenCalledTimes(evict ? 1 : 0);
      expect(tank.remove.mock.calls.length > 0).toBe(evict);
      if (kind === "unreadable" && count >= 100) {
        expect(result.status).toBe(503);
        expect(await result.json()).toEqual({ error: "storage_error" });
        expect(tank.save).not.toHaveBeenCalled();
      } else if (!evict && count === 500) {
        expect(result.status).toBe(409);
        expect(await result.json()).toEqual({ error: "tank_full" });
        expect(tank.save).not.toHaveBeenCalled();
      } else {
        expect(result.status).toBe(201);
        expect(await tank.store.count(tank.sessionId)).toBe(
          evict ? 100 : count + 1,
        );
      }
    });
  });

  it.each(["throw", "timeout", "null", "missing", "multiple"])(
    "fails safely on %s",
    async (failure) => {
      vi.useFakeTimers();
      const tank = populatedTank(100, async () => {
        if (failure === "throw") throw new Error("offline");
        if (failure === "timeout") return new Promise<never>(() => {});
        if (failure === "null") return null;
        if (failure === "missing") return [{}];
        return [{ protected: false }, { protected: true }];
      });
      const pending = tank.send();
      await vi.advanceTimersByTimeAsync(2000);
      const result = await pending;
      expect(result.status).toBe(503);
      expect(await result.json()).toEqual({ error: "storage_error" });
      expect(tank.save).not.toHaveBeenCalled();
      expect(tank.removeOldest).not.toHaveBeenCalled();
      expect(tank.remove).not.toHaveBeenCalled();
    },
  );

  it.each([100, 250, 500])(
    "saves once when sent twice, reaching %i",
    async (count) => {
      const tank = populatedTank(count - 1, async () => [{ protected: true }]);
      const id = newId();
      expect((await tank.send(id)).status).toBe(201);
      const retry = await tank.send(id);
      expect(retry.status).toBe(200);
      expect(await retry.json()).toMatchObject({ id });
      expect(await tank.store.count(tank.sessionId)).toBe(count);
      expect(tank.save).toHaveBeenCalledTimes(1);
      expect(tank.removeOldest).not.toHaveBeenCalled();
      expect(tank.remove).not.toHaveBeenCalled();
    },
  );

  it.each([100, 250, 500])(
    "retries the oldest id at %i without writes",
    async (count) => {
      const tank = populatedTank(count, async () => [{ protected: true }]);
      const result = await tank.send(tank.ids[0]);
      expect(result.status).toBe(200);
      expect(await result.json()).toMatchObject({ id: tank.ids[0] });
      expect(await tank.store.count(tank.sessionId)).toBe(count);
      expect(tank.save).not.toHaveBeenCalled();
      expect(tank.removeOldest).not.toHaveBeenCalled();
      expect(tank.remove).not.toHaveBeenCalled();
    },
  );

  it("keeps every accepted drawing when two sends race at 499 protected drawings", async () => {
    const readProtection = async () => [{ protected: true }];
    const tank = populatedTank(499, readProtection);
    const otherHandler = createDrawingsHandler({
      store: tank.store,
      notifier: createSpyNotifier().notifier,
      readProtection,
    });
    const ids = [newId(), newId()];
    const responses = await Promise.all([
      tank.send(ids[0]),
      otherHandler(
        makePostRequest({
          sessionId: tank.sessionId,
          id: ids[1],
          templateId: "fish-basic",
        }),
      ),
    ]);
    const accepted = ids.filter((_, i) => responses[i].status === 201);
    expect(accepted.length).toBeGreaterThanOrEqual(1);
    for (const response of responses) {
      if (response.status === 201) continue;
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: "tank_full" });
    }

    const full = await tank.send();
    expect(full.status).toBe(409);
    expect(await full.json()).toEqual({ error: "tank_full" });
    expect(tank.removeOldest).not.toHaveBeenCalled();
    expect(tank.remove).not.toHaveBeenCalled();
    const count = await tank.store.count(tank.sessionId);
    expect([500, 501]).toContain(count);
    const stored = await tank.store.list(tank.sessionId, count);
    expect(stored.map((drawing) => drawing.id).sort()).toEqual(
      [...tank.ids, ...accepted].sort(),
    );
  });

  it("answers a second send to the same tank while the first save hangs", async () => {
    const tank = populatedTank(100, async () => [{ protected: true }]);
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started = new Promise<void>((resolve) => {
      tank.save.mockImplementationOnce(async (drawing) => {
        resolve();
        await blocked;
        return tank.store.save(drawing);
      });
    });
    const first = tank.send();
    await started;

    const id = newId();
    const response = await tank.send(id);
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ id });
    expect(await tank.store.count(tank.sessionId)).toBe(101);
    release();
    expect((await first).status).toBe(201);
    expect(await tank.store.count(tank.sessionId)).toBe(102);
    expect(tank.removeOldest).not.toHaveBeenCalled();
    expect(tank.remove).not.toHaveBeenCalled();
  });

  it("SupabaseStore counts 250 and lists the newest 60 despite unrelated files", async () => {
    const { store, sessionId, ids, get } = populatedTank(250, async () => []);
    expect(await store.count(sessionId)).toBe(250);
    const response = await get();
    expect(response.status).toBe(200);
    const { drawings } = (await response.json()) as { drawings: Drawing[] };
    expect(drawings.map((d) => d.id)).toEqual(ids.slice(-60));
  });
});

describe("plan list limits never remove stored drawings", () => {
  it.each([
    ["guest", 5],
    ["member", 10],
    ["premium", 7],
    ["protected", 60],
    ["off", 60],
    ["error", 60],
  ] as const)(
    "%s lists the newest drawings oldest first",
    async (mode, limit) => {
      const store = createMemoryStore();
      const membership = createMemoryMembershipStore(store);
      const sessionId = newId();
      await membership.register(sessionId, "hash");
      membership.limitsOn = mode !== "off";
      const tank = membership.tanks.get(sessionId)!;
      tank.protected = mode === "protected";
      if (mode === "member" || mode === "premium") {
        tank.owner = newId();
        tank.animals = 7;
        membership.members.set(tank.owner, { plan: mode });
      }
      const ids = Array.from({ length: 12 }, () => newId());
      for (const id of ids)
        await store.save({
          id,
          sessionId,
          templateId: "fish-basic",
          png: makePng(1, 1),
        });
      const remove = vi.spyOn(store, "removeOldest");
      const list = vi.spyOn(store, "list");
      const handle = createDrawingsHandler({
        store,
        notifier: { drawingAdded: vi.fn() },
        readPlan: async (id) => {
          if (mode === "error") throw new Error();
          return membership.plan(id);
        },
      });
      const response = await handle(new Request(BASE_URL + "?s=" + sessionId));
      expect(list).toHaveBeenCalledWith(sessionId, limit);
      expect(
        (await response.json()).drawings.map((d: Drawing) => d.id),
      ).toEqual(ids.slice(-limit));
      expect(remove).not.toHaveBeenCalled();
      expect(await store.count(sessionId)).toBe(12);
    },
  );
});

describe("POST drawing types", () => {
  it.each(["allowed", "refused", "repeat", "off", "protected", "down"])(
    "handles a %s submission without disturbing stored drawings",
    async (mode) => {
      const sessionId = newId();
      const id = newId();
      const templateId = mode === "allowed" ? "dolphin" : "tuna";
      const membership = createMemoryMembershipStore();
      await membership.register(sessionId, "hash");
      membership.limitsOn = mode !== "off";
      membership.tanks.get(sessionId)!.protected = mode === "protected";
      const store = createMemoryStore();
      const { notifier, calls } = createSpyNotifier();
      const handle = createDrawingsHandler({
        store,
        notifier,
        readPlan: async (s) => {
          if (mode === "down") throw new Error("unavailable");
          return membership.plan(s);
        },
      });
      if (mode === "repeat" || mode === "refused") {
        await store.save({
          sessionId,
          id: mode === "repeat" ? id : newId(),
          templateId,
          png: makePng(1, 1),
        });
      }
      const response = await handle(
        makePostRequest({ sessionId, id, templateId }),
      );
      expect(response.status).toBe(
        mode === "refused" ? 403 : mode === "repeat" ? 200 : 201,
      );
      if (mode === "refused")
        expect(await response.json()).toEqual({ error: "type_not_available" });
      expect(calls.length).toBe(response.status === 201 ? 1 : 0);
      const list = await handle(new Request(BASE_URL + "?s=" + sessionId));
      expect((await list.json()).drawings).toEqual([
        expect.objectContaining({ templateId }),
      ]);
    },
  );
});
