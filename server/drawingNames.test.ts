import type { IncomingMessage, ServerResponse } from "node:http";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { cleanName } from "../src/shared/animalName.js";
import { newId } from "../src/shared/id.js";
import type { Drawing } from "../src/shared/types.js";
import { createDrawingsHandler } from "./drawingsHandler.js";
import { createFakeApiMiddleware } from "./fakeApi.js";
import { createMemoryStore } from "./memoryStore.js";
import {
  createSupabaseStore,
  decodeDrawingName,
  encodeDrawingName,
  TANKS_BUCKET,
  type StorageListItem,
  type SupabaseStorageBucket,
  type SupabaseStorageClient,
} from "./supabaseStore.js";
import type { Notifier } from "./types.js";

const SAFE_PATH_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const BASE_URL = "https://example.test/api/drawings";

function makePng(width = 64, height = 64): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(67);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13, false);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  bytes.set([8, 6, 0, 0, 0], 24);
  return bytes;
}

interface StoredObject {
  path: string;
  name: string;
  folder: string;
  createdAt: string;
  bytes: Uint8Array;
}

function createStatefulFakeStorage(): {
  storage: SupabaseStorageClient;
  objects: Map<string, StoredObject>;
  uploadedPaths: string[];
  addRawFile(folder: string, fileName: string, createdAt?: string): void;
} {
  const objects = new Map<string, StoredObject>();
  const uploadedPaths: string[] = [];
  let seq = 0;

  const nextIso = (): string => {
    seq += 1;
    return new Date(Date.UTC(2026, 11, 23, 12, 0, seq)).toISOString();
  };

  const addRawFile = (
    folder: string,
    fileName: string,
    createdAt: string = nextIso(),
  ): void => {
    const path = `${folder}/${fileName}`;
    objects.set(path, {
      path,
      name: fileName,
      folder,
      createdAt,
      bytes: makePng(),
    });
  };

  const storage: SupabaseStorageClient = {
    from(bucket: string): SupabaseStorageBucket {
      expect(bucket).toBe(TANKS_BUCKET);
      return {
        async upload(path, fileBody, fileOptions) {
          uploadedPaths.push(path);
          if (objects.has(path) && fileOptions?.upsert === false) {
            return {
              data: null,
              error: {
                statusCode: "409",
                error: "Duplicate",
                message: "The resource already exists",
              },
            };
          }
          const slash = path.indexOf("/");
          const folder = slash === -1 ? "" : path.slice(0, slash);
          const name = slash === -1 ? path : path.slice(slash + 1);
          objects.set(path, {
            path,
            name,
            folder,
            createdAt: nextIso(),
            bytes: new Uint8Array(fileBody),
          });
          return { data: { path }, error: null };
        },
        async list(path = "", options) {
          let items = Array.from(objects.values()).filter(
            (obj) => obj.folder === path,
          );
          if (options?.search) {
            const needle = options.search.toLowerCase();
            items = items.filter((obj) =>
              obj.name.toLowerCase().includes(needle),
            );
          }
          if (options?.sortBy?.column === "created_at") {
            const dir = options.sortBy.order === "desc" ? -1 : 1;
            items.sort((a, b) => a.createdAt.localeCompare(b.createdAt) * dir);
          }
          const offset = options?.offset ?? 0;
          const limit = options?.limit ?? 100;
          const page: StorageListItem[] = items
            .slice(offset, offset + limit)
            .map((obj) => ({
              name: obj.name,
              created_at: obj.createdAt,
            }));
          return { data: page, error: null };
        },
        async createSignedUrls(paths) {
          return {
            data: paths.map((p) => ({
              path: p,
              signedUrl: `https://example.supabase.co/signed/${p}`,
              error: null,
            })),
            error: null,
          };
        },
        async remove(paths) {
          for (const p of paths) {
            objects.delete(p);
          }
          return { data: paths, error: null };
        },
      };
    },
  };

  return { storage, objects, uploadedPaths, addRawFile };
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

async function runFakeApi(
  middleware: ReturnType<typeof createFakeApiMiddleware>,
  options: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: Uint8Array;
  },
): Promise<{ statusCode: number; body: Buffer }> {
  const reqStream = new PassThrough();
  const req = Object.assign(reqStream, {
    method: options.method,
    url: options.url,
    headers: {
      host: "localhost:4274",
      ...(options.headers ?? {}),
    },
  }) as unknown as IncomingMessage;

  let resolveDone!: (result: { statusCode: number; body: Buffer }) => void;
  const done = new Promise<{ statusCode: number; body: Buffer }>((resolve) => {
    resolveDone = resolve;
  });

  const resState = {
    statusCode: 200,
    headersSent: false,
    writableEnded: false,
    setHeader() {
      return resState;
    },
    end(chunk?: Buffer | Uint8Array | string) {
      resState.headersSent = true;
      resState.writableEnded = true;
      const body =
        chunk === undefined
          ? Buffer.alloc(0)
          : Buffer.isBuffer(chunk)
            ? chunk
            : typeof chunk === "string"
              ? Buffer.from(chunk)
              : Buffer.from(chunk);
      resolveDone({ statusCode: resState.statusCode, body });
      return resState;
    },
  };

  middleware(req, resState as unknown as ServerResponse, () => {
    resolveDone({ statusCode: 404, body: Buffer.alloc(0) });
  });

  if (options.body) {
    reqStream.end(Buffer.from(options.body));
  } else {
    reqStream.end();
  }

  return done;
}

describe("SupabaseStore drawing names", () => {
  it("stores file names with and without a name and reads both kinds back", async () => {
    const fake = createStatefulFakeStorage();
    const store = createSupabaseStore(fake.storage);
    const sessionId = newId();
    const unnamedId = newId();
    const namedId = newId();
    const png = makePng();

    expect(
      await store.save({
        id: unnamedId,
        sessionId,
        templateId: "fish-basic",
        png,
      }),
    ).toBe("created");

    expect(
      await store.save({
        id: namedId,
        sessionId,
        templateId: "fish-basic",
        png,
        name: "Zoë 🐢",
      }),
    ).toBe("created");

    const encoded = encodeDrawingName("Zoë 🐢");
    expect(fake.uploadedPaths).toEqual([
      `${sessionId}/${unnamedId}.fish-basic.png`,
      `${sessionId}/${namedId}.fish-basic.${encoded}.png`,
    ]);

    const listed = await store.list(sessionId, 60);
    expect(listed).toHaveLength(2);
    expect(listed[0].id).toBe(unnamedId);
    expect("name" in listed[0]).toBe(false);
    expect(listed[1].id).toBe(namedId);
    expect(listed[1].name).toBe("Zoë 🐢");
    expect(await store.count(sessionId)).toBe(2);
  });

  it("round-trips every allowed name and guarantees safe storage paths", async () => {
    const fake = createStatefulFakeStorage();
    const store = createSupabaseStore(fake.storage);
    const sessionId = newId();
    const png = makePng();

    const samples = [
      "Nemo",
      "Zoë 🐢",
      "Zoe\u0308 🐢",
      "小蓝鱼",
      "一二三四五六七八九十十一",
      "👨‍👩‍👧‍👦",
      "🏳️‍🌈 👩🏽‍🚀",
      "../../x",
      "<b>",
      "a/b\\c?d#e",
      "🐢".repeat(12),
      "  padded   name  ",
    ];

    const expected: Array<{ id: string; name: string }> = [];

    for (const raw of samples) {
      const id = newId();
      const cleaned = cleanName(raw);
      if (cleaned === undefined) {
        throw new Error(`Expected cleaned name for ${JSON.stringify(raw)}`);
      }
      expected.push({ id, name: cleaned });

      const outcome = await store.save({
        id,
        sessionId,
        templateId: "fish-basic",
        png,
        name: raw,
      });
      expect(outcome).toBe("created");
    }

    expect(fake.uploadedPaths).toHaveLength(samples.length);
    for (const path of fake.uploadedPaths) {
      expect(SAFE_PATH_RE.test(path)).toBe(true);
      expect(path.split("/")).toHaveLength(2);
    }

    const listed = await store.list(sessionId, 60);
    expect(listed.map((d) => ({ id: d.id, name: d.name }))).toEqual(expected);
  });

  it("ignores damaged name parts and still shows those drawings alongside old files", async () => {
    const fake = createStatefulFakeStorage();
    const store = createSupabaseStore(fake.storage);
    const sessionId = newId();

    const oldId = newId();
    const badCharsId = newId();
    const badLenId = newId();
    const paddedId = newId();
    const nonCanonicalId = newId();
    const invalidUtf8Id = newId();
    const spacesOnlyId = newId();
    const validId = newId();

    fake.addRawFile(sessionId, `${oldId}.fish-basic.png`);
    fake.addRawFile(sessionId, `${badCharsId}.fish-basic.not!valid.png`);
    fake.addRawFile(sessionId, `${badLenId}.fish-basic.abcde.png`);
    fake.addRawFile(sessionId, `${paddedId}.fish-basic.PGI=.png`);
    fake.addRawFile(sessionId, `${nonCanonicalId}.fish-basic.AB.png`);
    // 0xFF 0xFF in base64url is "__8" -> invalid UTF-8
    fake.addRawFile(sessionId, `${invalidUtf8Id}.fish-basic.__8.png`);
    // "   " in base64url is "ICAg" -> cleans to undefined
    fake.addRawFile(sessionId, `${spacesOnlyId}.fish-basic.ICAg.png`);
    fake.addRawFile(
      sessionId,
      `${validId}.fish-basic.${encodeDrawingName("Bubbles")}.png`,
    );

    expect(decodeDrawingName("not!valid")).toBeUndefined();
    expect(decodeDrawingName("abcde")).toBeUndefined();
    expect(decodeDrawingName("PGI=")).toBeUndefined();
    expect(decodeDrawingName("AB")).toBeUndefined();
    expect(decodeDrawingName("__8")).toBeUndefined();
    expect(decodeDrawingName("ICAg")).toBeUndefined();
    expect(decodeDrawingName("")).toBeUndefined();

    const listed = await store.list(sessionId, 60);
    expect(listed.map((d) => d.id)).toEqual([
      oldId,
      badCharsId,
      badLenId,
      paddedId,
      nonCanonicalId,
      invalidUtf8Id,
      spacesOnlyId,
      validId,
    ]);

    for (const drawing of listed.slice(0, -1)) {
      expect(drawing.name).toBeUndefined();
      expect("name" in drawing).toBe(false);
    }
    expect(listed[listed.length - 1].name).toBe("Bubbles");
    expect(await store.count(sessionId)).toBe(8);
  });

  it("treats the same id with a different name as existing without uploading a second file", async () => {
    const fake = createStatefulFakeStorage();
    const store = createSupabaseStore(fake.storage);
    const sessionId = newId();
    const drawingId = newId();
    const unnamedId = newId();
    const png = makePng();

    expect(
      await store.save({
        id: drawingId,
        sessionId,
        templateId: "fish-basic",
        png,
        name: "First",
      }),
    ).toBe("created");

    expect(
      await store.save({
        id: drawingId,
        sessionId,
        templateId: "fish-basic",
        png,
        name: "Second",
      }),
    ).toBe("exists");

    expect(
      await store.save({
        id: drawingId,
        sessionId,
        templateId: "fish-basic",
        png,
      }),
    ).toBe("exists");

    // Also test unnamed first, then retried with a name.
    expect(
      await store.save({
        id: unnamedId,
        sessionId,
        templateId: "fish-basic",
        png,
      }),
    ).toBe("created");

    expect(
      await store.save({
        id: unnamedId,
        sessionId,
        templateId: "fish-basic",
        png,
        name: "AddedLater",
      }),
    ).toBe("exists");

    expect(fake.uploadedPaths).toHaveLength(2);
    expect(await store.count(sessionId)).toBe(2);

    const listed = await store.list(sessionId, 60);
    expect(listed).toHaveLength(2);
    expect(listed[0].id).toBe(drawingId);
    expect(listed[0].name).toBe("First");
    expect(listed[1].id).toBe(unnamedId);
    expect(listed[1].name).toBeUndefined();
  });
});

describe("drawingsHandler and pretend server with names", () => {
  it("keeps one drawing and returns 200 when the same id is retried with another name (SupabaseStore)", async () => {
    const fake = createStatefulFakeStorage();
    const store = createSupabaseStore(fake.storage);
    const { notifier, calls } = createSpyNotifier();
    const handler = createDrawingsHandler({ store, notifier });

    const sessionId = newId();
    const drawingId = newId();

    const firstRes = await handler(
      new Request(
        `${BASE_URL}?s=${sessionId}&id=${drawingId}&t=fish-basic&n=${encodeURIComponent("  Zoë   🐢 ")}`,
        {
          method: "POST",
          headers: { "Content-Type": "image/png" },
          body: makePng(),
        },
      ),
    );
    expect(firstRes.status).toBe(201);
    const first = (await firstRes.json()) as Drawing;
    expect(first.name).toBe("Zoë 🐢");

    const retryRes = await handler(
      new Request(
        `${BASE_URL}?s=${sessionId}&id=${drawingId}&t=fish-basic&n=${encodeURIComponent("Other Name")}`,
        {
          method: "POST",
          headers: { "Content-Type": "image/png" },
          body: makePng(),
        },
      ),
    );
    expect(retryRes.status).toBe(200);
    const retried = (await retryRes.json()) as Drawing;
    expect(retried).toEqual(first);
    expect(retried.name).toBe("Zoë 🐢");

    expect(fake.uploadedPaths).toHaveLength(1);
    expect(calls).toEqual([{ sessionId, id: drawingId }]);

    const listRes = await handler(
      new Request(`${BASE_URL}?s=${sessionId}`, { method: "GET" }),
    );
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json()) as { drawings: Drawing[] };
    expect(listed.drawings).toEqual([first]);
  });

  it("never refuses a drawing because of its name and behaves the same in MemoryStore", async () => {
    const store = createMemoryStore();
    const { notifier, calls } = createSpyNotifier();
    const handler = createDrawingsHandler({ store, notifier });
    const sessionId = newId();

    const weirdNames = [
      "",
      "    ",
      "\u0000\u202E\u200B",
      "../../x",
      "<b>",
      "a".repeat(200),
    ];

    for (const rawName of weirdNames) {
      const id = newId();
      const res = await handler(
        new Request(
          `${BASE_URL}?s=${sessionId}&id=${id}&t=fish-basic&n=${encodeURIComponent(rawName)}`,
          {
            method: "POST",
            headers: { "Content-Type": "image/png" },
            body: makePng(),
          },
        ),
      );
      expect(res.status).toBe(201);
      const body = (await res.json()) as Drawing;
      expect(body.name).toBe(cleanName(rawName));
    }

    expect(calls).toHaveLength(weirdNames.length);
    for (const call of calls) {
      expect(Object.keys(call).sort()).toEqual(["id", "sessionId"]);
    }
  });

  it("behaves the same through the pretend server (fakeApi middleware)", async () => {
    const middleware = createFakeApiMiddleware();
    const sessionId = newId();
    const drawingId = newId();

    const first = await runFakeApi(middleware, {
      method: "POST",
      url: `/api/drawings?s=${sessionId}&id=${drawingId}&t=fish-basic&n=${encodeURIComponent("Zoë 🐢")}`,
      headers: { "content-type": "image/png" },
      body: makePng(),
    });
    expect(first.statusCode).toBe(201);
    const firstBody = JSON.parse(first.body.toString("utf8")) as Drawing;
    expect(firstBody.name).toBe("Zoë 🐢");

    const retry = await runFakeApi(middleware, {
      method: "POST",
      url: `/api/drawings?s=${sessionId}&id=${drawingId}&t=fish-basic&n=${encodeURIComponent("Different")}`,
      headers: { "content-type": "image/png" },
      body: makePng(),
    });
    expect(retry.statusCode).toBe(200);
    const retryBody = JSON.parse(retry.body.toString("utf8")) as Drawing;
    expect(retryBody).toEqual(firstBody);

    const list = await runFakeApi(middleware, {
      method: "GET",
      url: `/api/drawings?s=${sessionId}`,
    });
    expect(list.statusCode).toBe(200);
    const listed = JSON.parse(list.body.toString("utf8")) as {
      drawings: Drawing[];
    };
    expect(listed.drawings).toEqual([firstBody]);
  });
});
