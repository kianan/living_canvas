import "fake-indexeddb/auto";
import { openDB, type IDBPDatabase } from "idb";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newId } from "../shared/id";
import { createDraftAutoSaver, DraftStore } from "./drafts";

function bytesToArrayBuffer(bytes: readonly number[]): ArrayBuffer {
  return new Uint8Array(bytes).buffer;
}

function arrayBufferToBytes(buffer: ArrayBuffer): number[] {
  return Array.from(new Uint8Array(buffer));
}

describe("DraftStore animal name support", () => {
  let dbName: string;
  let nowMs: number;
  let store: DraftStore;
  const rawDbs: IDBPDatabase[] = [];

  beforeEach(() => {
    dbName = `lc-drafts-name-test-${newId()}`;
    nowMs = Date.parse("2026-06-01T12:00:00.000Z");
    store = new DraftStore({
      dbName,
      now: () => nowMs,
    });
  });

  afterEach(async () => {
    while (rawDbs.length > 0) {
      rawDbs.pop()?.close();
    }
    await store.close();
  });

  it("saves and restores a cleaned animal name alongside paint bytes", async () => {
    const tankId = newId();
    const drawingId = newId();
    const pngBytes = [0x89, 0x50, 0x4e, 0x47, 0x01, 0x02];

    await store.saveDraft({
      sessionId: tankId,
      templateId: "fish-basic",
      drawingId,
      png: bytesToArrayBuffer(pngBytes),
      name: "  Zoë   🐢  ",
    });

    const loaded = await store.loadDraft(tankId, "fish-basic");
    expect(loaded?.name).toBe("Zoë 🐢");
    expect(loaded ? arrayBufferToBytes(loaded.png) : []).toEqual(pngBytes);

    const tankDrafts = await store.loadTankDrafts(tankId);
    expect(tankDrafts.drafts).toHaveLength(1);
    expect(tankDrafts.drafts[0].name).toBe("Zoë 🐢");
  });

  it("loads old drafts written without a name property", async () => {
    const tankId = newId();
    const drawingId = newId();
    const pngBytes = [0x89, 0x50, 0x4e, 0x47, 0x42];

    // Write an old-format row directly into IndexedDB with no `name` field.
    const rawDb = await openDB(dbName, 1, {
      upgrade(db) {
        const drafts = db.createObjectStore("drafts", { keyPath: "key" });
        drafts.createIndex("sessionId", "sessionId", { unique: false });
        drafts.createIndex("updatedAt", "updatedAt", { unique: false });
        const tanks = db.createObjectStore("tanks", { keyPath: "sessionId" });
        tanks.createIndex("updatedAt", "updatedAt", { unique: false });
      },
    });
    rawDbs.push(rawDb);
    await rawDb.put("drafts", {
      key: `${tankId}:fish-basic`,
      sessionId: tankId,
      templateId: "fish-basic",
      drawingId,
      png: bytesToArrayBuffer(pngBytes),
      updatedAt: nowMs,
    });
    await rawDb.put("tanks", {
      sessionId: tankId,
      templateId: "fish-basic",
      updatedAt: nowMs,
    });

    const tankDrafts = await store.loadTankDrafts(tankId);
    expect(tankDrafts.activeTemplateId).toBe("fish-basic");
    expect(tankDrafts.drafts).toHaveLength(1);
    expect(tankDrafts.drafts[0].drawingId).toBe(drawingId);
    expect(tankDrafts.drafts[0].name).toBeUndefined();
    expect(arrayBufferToBytes(tankDrafts.drafts[0].png)).toEqual(pngBytes);
  });

  it("autosaver persists name-only drafts, updates on name change, and deletes when both paint and name are empty", async () => {
    const tankId = newId();
    const drawingId = newId();
    let empty = true;
    let name: string | undefined = "Coral";

    const autoSaver = createDraftAutoSaver({
      store,
      sessionId: tankId,
      isStrokeInProgress: () => false,
      isLocked: () => false,
      isEmpty: () => empty,
      getFishInfo: () => ({ templateId: "fish-basic", drawingId, name }),
      exportPaintPng: () =>
        Promise.resolve(empty ? null : bytesToArrayBuffer([1, 2, 3])),
      exportPaintPngSync: () => (empty ? null : bytesToArrayBuffer([1, 2, 3])),
    });

    autoSaver.onNameChange();
    await autoSaver.flushAsync();

    const nameOnly = await store.loadDraft(tankId, "fish-basic");
    expect(nameOnly?.name).toBe("Coral");
    expect(nameOnly?.png.byteLength).toBe(0);

    // Adding paint keeps both name and paint.
    empty = false;
    autoSaver.onPaintCommit();
    await autoSaver.flushAsync();
    const withPaint = await store.loadDraft(tankId, "fish-basic");
    expect(withPaint?.name).toBe("Coral");
    expect(withPaint ? arrayBufferToBytes(withPaint.png) : []).toEqual([
      1, 2, 3,
    ]);

    // Clearing paint keeps the name in the draft.
    empty = true;
    autoSaver.onPaintCommit();
    await autoSaver.flushAsync();
    const afterClearPaint = await store.loadDraft(tankId, "fish-basic");
    expect(afterClearPaint?.name).toBe("Coral");
    expect(afterClearPaint?.png.byteLength).toBe(0);

    // Clearing the name when canvas is also empty deletes the draft.
    name = undefined;
    autoSaver.onNameChange();
    await autoSaver.flushAsync();
    expect(await store.loadDraft(tankId, "fish-basic")).toBeNull();

    autoSaver.dispose();
  });
});
