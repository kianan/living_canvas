import { describe, expect, it } from "vitest";
import { newId } from "../src/shared/id.js";
import {
  SIGNED_URL_TTL_SECONDS,
  TANKS_BUCKET,
  createSupabaseStore,
  type SignedUrlResult,
  type StorageErrorLike,
  type StorageListItem,
  type SupabaseStorageBucket,
  type SupabaseStorageClient,
} from "./supabaseStore.js";

interface UploadCall {
  bucket: string;
  path: string;
  fileBody: Uint8Array;
  fileOptions?: {
    contentType?: string;
    upsert?: boolean;
  };
}

interface ListCall {
  bucket: string;
  path?: string;
  options?: {
    limit?: number;
    offset?: number;
    sortBy?: {
      column?: "created_at";
      order?: "asc" | "desc";
    };
    search?: string;
  };
}

interface SignedUrlsCall {
  bucket: string;
  paths: string[];
  expiresIn: number;
}

function createFakeStorage(handlers?: {
  upload?: (
    call: UploadCall,
  ) => Promise<{ data: unknown; error: StorageErrorLike | null }>;
  list?: (call: ListCall) => Promise<{
    data: ReadonlyArray<StorageListItem> | null;
    error: StorageErrorLike | null;
  }>;
  createSignedUrls?: (call: SignedUrlsCall) => Promise<{
    data: ReadonlyArray<SignedUrlResult> | null;
    error: StorageErrorLike | null;
  }>;
}): {
  storage: SupabaseStorageClient;
  uploads: UploadCall[];
  lists: ListCall[];
  signedUrlCalls: SignedUrlsCall[];
} {
  const uploads: UploadCall[] = [];
  const lists: ListCall[] = [];
  const signedUrlCalls: SignedUrlsCall[] = [];

  const storage: SupabaseStorageClient = {
    from(bucket: string): SupabaseStorageBucket {
      return {
        async upload(path, fileBody, fileOptions) {
          const call: UploadCall = { bucket, path, fileBody, fileOptions };
          uploads.push(call);
          if (handlers?.upload) {
            return handlers.upload(call);
          }
          return { data: { path }, error: null };
        },
        async list(path, options) {
          const call: ListCall = { bucket, path, options };
          lists.push(call);
          if (handlers?.list) {
            return handlers.list(call);
          }
          return { data: [], error: null };
        },
        async createSignedUrls(paths, expiresIn) {
          const call: SignedUrlsCall = { bucket, paths, expiresIn };
          signedUrlCalls.push(call);
          if (handlers?.createSignedUrls) {
            return handlers.createSignedUrls(call);
          }
          return {
            data: paths.map((p) => ({
              path: p,
              signedUrl: `https://example.supabase.co/storage/v1/object/sign/${bucket}/${p}?token=fake`,
              error: null,
            })),
            error: null,
          };
        },
      };
    },
  };

  return { storage, uploads, lists, signedUrlCalls };
}

describe("SupabaseStore", () => {
  describe("save", () => {
    it("uploads to the tanks bucket with lowercased sessionId, image/png content type, and upsert false", async () => {
      const { storage, uploads } = createFakeStorage();
      const store = createSupabaseStore(storage);
      const rawSessionId = newId().toUpperCase();
      const drawingId = newId();
      const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

      const result = await store.save({
        id: drawingId,
        sessionId: rawSessionId,
        templateId: "fish-basic",
        png,
      });

      expect(result).toBe("created");
      expect(uploads).toHaveLength(1);
      expect(uploads[0].bucket).toBe(TANKS_BUCKET);
      expect(uploads[0].path).toBe(
        `${rawSessionId.toLowerCase()}/${drawingId}.fish-basic.png`,
      );
      expect(uploads[0].fileBody).toBe(png);
      expect(uploads[0].fileOptions).toEqual({
        contentType: "image/png",
        upsert: false,
      });
    });

    it('maps "already exists" upload errors to "exists"', async () => {
      const duplicateErrors: StorageErrorLike[] = [
        {
          statusCode: "409",
          error: "Duplicate",
          message: "The resource already exists",
        },
        {
          statusCode: 409,
          message: "Conflict",
        },
        {
          status: 409,
          message: "Conflict",
        },
        {
          code: "ResourceAlreadyExists",
          message: "Duplicate object",
        },
        {
          message: "The resource already exists",
        },
      ];

      for (const error of duplicateErrors) {
        const { storage } = createFakeStorage({
          async upload() {
            return { data: null, error };
          },
        });
        const store = createSupabaseStore(storage);
        const result = await store.save({
          id: newId(),
          sessionId: newId(),
          templateId: "fish-basic",
          png: new Uint8Array([1, 2, 3]),
        });
        expect(result).toBe("exists");
      }
    });

    it("throws on non-duplicate upload errors", async () => {
      const { storage } = createFakeStorage({
        async upload() {
          return {
            data: null,
            error: { statusCode: "500", message: "Internal storage error" },
          };
        },
      });
      const store = createSupabaseStore(storage);

      await expect(
        store.save({
          id: newId(),
          sessionId: newId(),
          templateId: "fish-basic",
          png: new Uint8Array([1, 2, 3]),
        }),
      ).rejects.toThrow("Internal storage error");
    });
  });

  describe("list", () => {
    it("requests newest first with limit, reverses to oldest first, and signs all URLs in one 24 h call", async () => {
      const rawSessionId = newId().toUpperCase();
      const lowerSessionId = rawSessionId.toLowerCase();
      const idOld = newId();
      const idMid = newId();
      const idNew = newId();

      const { storage, lists, signedUrlCalls } = createFakeStorage({
        async list() {
          return {
            data: [
              {
                name: `${idNew}.fish-3.png`,
                created_at: "2026-12-22T12:03:00.000Z",
              },
              {
                name: `${idMid}.fish-2.png`,
                created_at: "2026-12-22T12:02:00.000Z",
              },
              {
                name: `${idOld}.fish-1.png`,
                created_at: "2026-12-22T12:01:00.000Z",
              },
            ],
            error: null,
          };
        },
      });

      const store = createSupabaseStore(storage);
      const result = await store.list(rawSessionId, 60);

      expect(lists).toEqual([
        {
          bucket: TANKS_BUCKET,
          path: lowerSessionId,
          options: {
            limit: 60,
            sortBy: { column: "created_at", order: "desc" },
          },
        },
      ]);

      expect(signedUrlCalls).toEqual([
        {
          bucket: TANKS_BUCKET,
          paths: [
            `${lowerSessionId}/${idOld}.fish-1.png`,
            `${lowerSessionId}/${idMid}.fish-2.png`,
            `${lowerSessionId}/${idNew}.fish-3.png`,
          ],
          expiresIn: SIGNED_URL_TTL_SECONDS,
        },
      ]);
      expect(SIGNED_URL_TTL_SECONDS).toBe(86400);

      expect(result).toEqual([
        {
          id: idOld,
          sessionId: lowerSessionId,
          templateId: "fish-1",
          imageUrl: `https://example.supabase.co/storage/v1/object/sign/tanks/${lowerSessionId}/${idOld}.fish-1.png?token=fake`,
          createdAt: "2026-12-22T12:01:00.000Z",
        },
        {
          id: idMid,
          sessionId: lowerSessionId,
          templateId: "fish-2",
          imageUrl: `https://example.supabase.co/storage/v1/object/sign/tanks/${lowerSessionId}/${idMid}.fish-2.png?token=fake`,
          createdAt: "2026-12-22T12:02:00.000Z",
        },
        {
          id: idNew,
          sessionId: lowerSessionId,
          templateId: "fish-3",
          imageUrl: `https://example.supabase.co/storage/v1/object/sign/tanks/${lowerSessionId}/${idNew}.fish-3.png?token=fake`,
          createdAt: "2026-12-22T12:03:00.000Z",
        },
      ]);
    });

    it("enforces limit even if storage returns more items and returns [] for non-positive limit", async () => {
      const sessionId = newId();
      const id1 = newId();
      const id2 = newId();
      const id3 = newId();

      const { storage, lists } = createFakeStorage({
        async list() {
          return {
            data: [
              { name: `${id3}.fish-3.png`, created_at: "2026-12-22T12:03:00Z" },
              { name: `${id2}.fish-2.png`, created_at: "2026-12-22T12:02:00Z" },
              { name: `${id1}.fish-1.png`, created_at: "2026-12-22T12:01:00Z" },
            ],
            error: null,
          };
        },
      });

      const store = createSupabaseStore(storage);
      expect(await store.list(sessionId, 0)).toEqual([]);
      expect(lists).toHaveLength(0);

      const limited = await store.list(sessionId, 2);
      expect(limited.map((d) => d.id)).toEqual([id2, id3]);
    });

    it("skips unusual filenames and files that did not receive a signed URL", async () => {
      const sessionId = newId();
      const idGood = newId();
      const idNoUrl = newId();
      const idErroredUrl = newId();
      const validUuid = newId();

      const { storage, signedUrlCalls } = createFakeStorage({
        async list() {
          return {
            data: [
              {
                name: `${idErroredUrl}.fish-c.png`,
                created_at: "2026-12-22T12:05:00Z",
              },
              { name: ".emptyFolderPlaceholder", created_at: "2026-12-22T12:04:30Z" },
              { name: "notes.txt", created_at: "2026-12-22T12:04:20Z" },
              { name: "not-a-uuid.fish.png", created_at: "2026-12-22T12:04:10Z" },
              { name: `${validUuid}.png`, created_at: "2026-12-22T12:04:05Z" },
              {
                name: `${validUuid}.fish.extra.more.png`,
                created_at: "2026-12-22T12:04:00Z",
              },
              {
                name: `${validUuid}.Bad_Name.png`,
                created_at: "2026-12-22T12:03:50Z",
              },
              {
                name: `${validUuid}.${"a".repeat(41)}.png`,
                created_at: "2026-12-22T12:03:40Z",
              },
              {
                name: `${validUuid}.fish-basic.PNG`,
                created_at: "2026-12-22T12:03:30Z",
              },
              {
                name: `${idNoUrl}.fish-b.png`,
                created_at: "2026-12-22T12:02:00Z",
              },
              {
                name: `${idGood}.fish-a.png`,
                created_at: "2026-12-22T12:01:00Z",
              },
            ],
            error: null,
          };
        },
        async createSignedUrls({ paths }) {
          return {
            data: paths.map((p) => {
              if (p.includes(idNoUrl)) {
                return { path: p, signedUrl: "", error: null };
              }
              if (p.includes(idErroredUrl)) {
                return {
                  path: p,
                  signedUrl: "https://example.supabase.co/should-skip",
                  error: "Object not found",
                };
              }
              return {
                path: p,
                signedUrl: `https://example.supabase.co/signed/${p}`,
                error: null,
              };
            }),
            error: null,
          };
        },
      });

      const store = createSupabaseStore(storage);
      const drawings = await store.list(sessionId, 60);

      expect(signedUrlCalls).toHaveLength(1);
      expect(signedUrlCalls[0].paths).toEqual([
        `${sessionId}/${idGood}.fish-a.png`,
        `${sessionId}/${idNoUrl}.fish-b.png`,
        `${sessionId}/${idErroredUrl}.fish-c.png`,
      ]);

      expect(drawings).toEqual([
        {
          id: idGood,
          sessionId,
          templateId: "fish-a",
          imageUrl: `https://example.supabase.co/signed/${sessionId}/${idGood}.fish-a.png`,
          createdAt: "2026-12-22T12:01:00Z",
        },
      ]);
    });

    it("does not call createSignedUrls when there are no valid files", async () => {
      const { storage, signedUrlCalls } = createFakeStorage({
        async list() {
          return {
            data: [{ name: ".emptyFolderPlaceholder" }],
            error: null,
          };
        },
      });

      const store = createSupabaseStore(storage);
      expect(await store.list(newId(), 60)).toEqual([]);
      expect(signedUrlCalls).toHaveLength(0);
    });

    it("throws when list or createSignedUrls returns an error", async () => {
      const listFailing = createFakeStorage({
        async list() {
          return { data: null, error: { message: "list boom" } };
        },
      });
      await expect(
        createSupabaseStore(listFailing.storage).list(newId(), 10),
      ).rejects.toThrow("list boom");

      const signFailing = createFakeStorage({
        async list() {
          return {
            data: [
              {
                name: `${newId()}.fish-basic.png`,
                created_at: "2026-12-22T12:00:00Z",
              },
            ],
            error: null,
          };
        },
        async createSignedUrls() {
          return { data: null, error: { message: "sign boom" } };
        },
      });
      await expect(
        createSupabaseStore(signFailing.storage).list(newId(), 10),
      ).rejects.toThrow("sign boom");
    });
  });

  describe("count", () => {
    it("counts only valid drawing files with limit 101 and lowercased sessionId", async () => {
      const rawSessionId = newId().toUpperCase();
      const { storage, lists } = createFakeStorage({
        async list() {
          return {
            data: [
              { name: `${newId()}.fish-a.png` },
              { name: ".emptyFolderPlaceholder" },
              { name: `${newId()}.fish-b.png` },
            ],
            error: null,
          };
        },
      });

      const store = createSupabaseStore(storage);
      expect(await store.count(rawSessionId)).toBe(2);
      expect(lists).toEqual([
        {
          bucket: TANKS_BUCKET,
          path: rawSessionId.toLowerCase(),
          options: { limit: 101 },
        },
      ]);
    });

    it("throws when storage list fails during count", async () => {
      const { storage } = createFakeStorage({
        async list() {
          return { data: null, error: { message: "count boom" } };
        },
      });
      const store = createSupabaseStore(storage);
      await expect(store.count(newId())).rejects.toThrow("count boom");
    });
  });
});
