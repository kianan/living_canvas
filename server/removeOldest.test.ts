import { describe, expect, it } from "vitest";
import { newId } from "../src/shared/id.js";
import { createMemoryStore } from "./memoryStore.js";
import {
  createSupabaseStore,
  TANKS_BUCKET,
  type StorageErrorLike,
  type StorageListItem,
  type SupabaseStorageBucket,
  type SupabaseStorageClient,
} from "./supabaseStore.js";

describe("MemoryStore.removeOldest", () => {
  it("deletes oldest drawings until at most keep remain and isolates other sessions", async () => {
    const store = createMemoryStore();
    const sessionA = newId();
    const sessionB = newId();
    const png = new Uint8Array([1, 2, 3]);
    const idsA: string[] = [];

    for (let i = 0; i < 5; i += 1) {
      const id = newId();
      idsA.push(id);
      await store.save({ id, sessionId: sessionA, templateId: "fish-basic", png });
    }
    const idB = newId();
    await store.save({ id: idB, sessionId: sessionB, templateId: "fish-basic", png });

    expect(await store.removeOldest(sessionA, 5)).toBe(0);
    expect(await store.removeOldest(sessionA, 3)).toBe(2);
    expect(await store.count(sessionA)).toBe(3);
    expect((await store.list(sessionA, 10)).map((d) => d.id)).toEqual(
      idsA.slice(2),
    );
    expect(await store.count(sessionB)).toBe(1);
    expect(await store.removeOldest(sessionA, 0)).toBe(3);
    expect(await store.count(sessionA)).toBe(0);
    expect(await store.removeOldest(newId(), 10)).toBe(0);
  });
});

describe("SupabaseStore.removeOldest", () => {
  it("paginates newest-first, skips invalid filenames, and removes only the oldest beyond keep", async () => {
    const rawSessionId = newId().toUpperCase();
    const folder = rawSessionId.toLowerCase();
    const allIds = Array.from({ length: 105 }, () => newId());
    // Storage returns newest first: index 0 is newest, index 104 is oldest.
    const storageItems: StorageListItem[] = [
      { name: ".emptyFolderPlaceholder" },
      ...allIds.map((id, i) => ({
        name: `${id}.fish-basic.png`,
        created_at: new Date(Date.UTC(2026, 11, 23, 12, 0, 0) - i * 1000).toISOString(),
      })),
    ];

    const removedBatches: string[][] = [];
    const storage: SupabaseStorageClient = {
      from(bucket: string): SupabaseStorageBucket {
        expect(bucket).toBe(TANKS_BUCKET);
        return {
          async upload() {
            return { data: null, error: null };
          },
          async list(path, options) {
            expect(path).toBe(folder);
            expect(options?.sortBy).toEqual({
              column: "created_at",
              order: "desc",
            });
            const offset = options?.offset ?? 0;
            const limit = options?.limit ?? 100;
            return {
              data: storageItems.slice(offset, offset + limit),
              error: null,
            };
          },
          async createSignedUrls() {
            return { data: [], error: null };
          },
          async remove(paths) {
            removedBatches.push([...paths]);
            return { data: paths, error: null };
          },
        };
      },
    };

    const store = createSupabaseStore(storage);
    const removedCount = await store.removeOldest(rawSessionId, 99);

    expect(removedCount).toBe(6);
    expect(removedBatches).toEqual([
      allIds.slice(99).map((id) => `${folder}/${id}.fish-basic.png`),
    ]);
  });

  it("does not call remove when drawing count is already within keep, and throws on remove error", async () => {
    const sessionId = newId();
    const id1 = newId();
    const id2 = newId();
    let removeError: StorageErrorLike | null = null;
    const removed: string[][] = [];

    const storage: SupabaseStorageClient = {
      from(): SupabaseStorageBucket {
        return {
          async upload() {
            return { data: null, error: null };
          },
          async list() {
            return {
              data: [
                { name: `${id2}.fish-basic.png` },
                { name: `${id1}.fish-basic.png` },
              ],
              error: null,
            };
          },
          async createSignedUrls() {
            return { data: [], error: null };
          },
          async remove(paths) {
            removed.push([...paths]);
            return { data: null, error: removeError };
          },
        };
      },
    };

    const store = createSupabaseStore(storage);
    expect(await store.removeOldest(sessionId, 2)).toBe(0);
    expect(removed).toHaveLength(0);

    removeError = { message: "remove failed" };
    await expect(store.removeOldest(sessionId, 1)).rejects.toThrow(
      "remove failed",
    );
  });
});
