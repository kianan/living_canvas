import "fake-indexeddb/auto";
import { openDB, type IDBPDatabase } from "idb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newId } from "../shared/id";
import {
  createDraftAutoSaver,
  DRAFT_DB_NAME,
  DRAFT_MAX_AGE_MS,
  DraftStore,
  type DraftLifecycleDocument,
  type DraftLifecycleWindow,
  type DraftsDB,
} from "./drafts";

function bytesToArrayBuffer(bytes: readonly number[]): ArrayBuffer {
  return new Uint8Array(bytes).buffer;
}

function arrayBufferToBytes(buffer: ArrayBuffer): number[] {
  return Array.from(new Uint8Array(buffer));
}

describe("DraftStore", () => {
  let dbName: string;
  let nowMs: number;
  let store: DraftStore;
  const rawDbs: IDBPDatabase[] = [];

  beforeEach(() => {
    dbName = `lc-drafts-test-${newId()}`;
    nowMs = Date.parse("2026-06-01T12:00:00.000Z");
    store = new DraftStore({
      dbName,
      now: () => nowMs,
    });
  });

  afterEach(async () => {
    vi.useRealTimers();
    while (rawDbs.length > 0) {
      rawDbs.pop()?.close();
    }
    await store.close();
  });

  it("uses its own database name distinct from local transport", () => {
    expect(DRAFT_DB_NAME).toBe("living-canvas-drafts");
    expect(DRAFT_DB_NAME).not.toBe("living-canvas-local");
  });

  it("saves and loads the exact PNG bytes as an ArrayBuffer with metadata and active template", async () => {
    const tankId = newId();
    const drawingId = newId();
    const pngBytes = [
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x42, 0xfe, 0x99,
    ];

    await store.saveDraft({
      sessionId: tankId,
      templateId: "fish-basic",
      drawingId,
      png: bytesToArrayBuffer(pngBytes),
    });
    await store.saveActiveTemplate(tankId, "fish-puffer");

    const loaded = await store.loadDraft(tankId, "fish-basic");
    expect(loaded).not.toBeNull();
    expect(loaded?.sessionId).toBe(tankId);
    expect(loaded?.templateId).toBe("fish-basic");
    expect(loaded?.drawingId).toBe(drawingId);
    expect(loaded?.updatedAt).toBe(nowMs);
    expect(loaded?.png instanceof ArrayBuffer).toBe(true);
    expect(loaded ? arrayBufferToBytes(loaded.png) : []).toEqual(pngBytes);

    const tankDrafts = await store.loadTankDrafts(tankId);
    expect(tankDrafts.activeTemplateId).toBe("fish-puffer");
    expect(tankDrafts.drafts).toHaveLength(1);
    expect(tankDrafts.drafts[0].drawingId).toBe(drawingId);
    expect(arrayBufferToBytes(tankDrafts.drafts[0].png)).toEqual(pngBytes);

    // Inspect raw IndexedDB row to verify ArrayBuffer storage (never Blob).
    const rawDb = await openDB(dbName, 1);
    rawDbs.push(rawDb);
    const tx = rawDb.transaction("drafts", "readonly");
    const rows: unknown[] = await tx.store.index("sessionId").getAll(tankId);
    await tx.done;

    expect(rows).toHaveLength(1);
    const rawRow = rows[0] as { png: unknown };
    expect(rawRow.png instanceof ArrayBuffer).toBe(true);
    expect(rawRow.png instanceof Blob).toBe(false);
  });

  it("isolates drafts and remembered templates by tank id", async () => {
    const tankA = newId();
    const tankB = newId();

    await store.saveDraft({
      sessionId: tankA,
      templateId: "fish-basic",
      drawingId: newId(),
      png: bytesToArrayBuffer([1, 2, 3, 4]),
    });
    await store.saveActiveTemplate(tankA, "fish-puffer");

    expect(await store.loadDraft(tankB, "fish-basic")).toBeNull();
    expect(await store.loadTankDrafts(tankB)).toEqual({
      activeTemplateId: null,
      drafts: [],
    });
  });

  it("deletes a single fish draft without affecting other fish in the same tank", async () => {
    const tankId = newId();

    await store.saveDraft({
      sessionId: tankId,
      templateId: "fish-basic",
      drawingId: newId(),
      png: bytesToArrayBuffer([10, 20]),
    });
    await store.saveDraft({
      sessionId: tankId,
      templateId: "fish-puffer",
      drawingId: newId(),
      png: bytesToArrayBuffer([30, 40]),
    });

    await store.deleteDraft(tankId, "fish-basic");

    expect(await store.loadDraft(tankId, "fish-basic")).toBeNull();
    const remaining = await store.loadDraft(tankId, "fish-puffer");
    expect(remaining).not.toBeNull();
    expect(remaining ? arrayBufferToBytes(remaining.png) : []).toEqual([
      30, 40,
    ]);
  });

  it("removes drafts and remembered templates older than 24 hours while keeping recent ones", async () => {
    const oldTank = newId();
    const freshTank = newId();

    // Save old draft and active template at t = 0.
    await store.saveDraft({
      sessionId: oldTank,
      templateId: "fish-basic",
      drawingId: newId(),
      png: bytesToArrayBuffer([1, 1, 1]),
    });
    await store.saveActiveTemplate(oldTank, "fish-basic");

    // Advance 23 hours and save a fresh draft and active template.
    nowMs += 23 * 60 * 60 * 1000;
    const freshDrawingId = newId();
    await store.saveDraft({
      sessionId: freshTank,
      templateId: "fish-angel",
      drawingId: freshDrawingId,
      png: bytesToArrayBuffer([9, 8, 7]),
    });
    await store.saveActiveTemplate(freshTank, "fish-angel");

    // Advance 2 more hours: oldTank is 25h old (> 24h), freshTank is 2h old (< 24h).
    nowMs += 2 * 60 * 60 * 1000;
    await store.pruneOldDrafts(DRAFT_MAX_AGE_MS);

    expect(await store.loadDraft(oldTank, "fish-basic")).toBeNull();
    expect(await store.loadTankDrafts(oldTank)).toEqual({
      activeTemplateId: null,
      drafts: [],
    });

    const fresh = await store.loadTankDrafts(freshTank);
    expect(fresh.activeTemplateId).toBe("fish-angel");
    expect(fresh.drafts).toHaveLength(1);
    expect(fresh.drafts[0].drawingId).toBe(freshDrawingId);
    expect(arrayBufferToBytes(fresh.drafts[0].png)).toEqual([9, 8, 7]);
  });

  it("never throws when opening the database fails", async () => {
    const brokenStore = new DraftStore({
      openDatabase: () => Promise.reject(new Error("IndexedDB blocked")),
    });
    const tankId = newId();

    await expect(
      brokenStore.saveDraft({
        sessionId: tankId,
        templateId: "fish-basic",
        drawingId: newId(),
        png: bytesToArrayBuffer([1, 2, 3]),
      }),
    ).resolves.toBeUndefined();
    await expect(
      brokenStore.saveActiveTemplate(tankId, "fish-puffer"),
    ).resolves.toBeUndefined();
    await expect(
      brokenStore.loadDraft(tankId, "fish-basic"),
    ).resolves.toBeNull();
    await expect(brokenStore.loadTankDrafts(tankId)).resolves.toEqual({
      activeTemplateId: null,
      drafts: [],
    });
    await expect(
      brokenStore.deleteDraft(tankId, "fish-basic"),
    ).resolves.toBeUndefined();
    await expect(brokenStore.pruneOldDrafts()).resolves.toBeUndefined();
    await expect(brokenStore.close()).resolves.toBeUndefined();
  });

  it("never throws when database operations fail mid-transaction", async () => {
    const failingDb = {
      transaction() {
        throw new Error("QuotaExceededError");
      },
      get() {
        return Promise.reject(new Error("Read failure"));
      },
      close() {
        throw new Error("Close failure");
      },
    } as unknown as IDBPDatabase<DraftsDB>;

    const brokenStore = new DraftStore({
      openDatabase: () => Promise.resolve(failingDb),
    });
    const tankId = newId();

    await expect(
      brokenStore.saveDraft({
        sessionId: tankId,
        templateId: "fish-basic",
        drawingId: newId(),
        png: bytesToArrayBuffer([4, 5, 6]),
      }),
    ).resolves.toBeUndefined();
    await expect(
      brokenStore.saveActiveTemplate(tankId, "fish-basic"),
    ).resolves.toBeUndefined();
    await expect(
      brokenStore.loadDraft(tankId, "fish-basic"),
    ).resolves.toBeNull();
    await expect(brokenStore.loadTankDrafts(tankId)).resolves.toEqual({
      activeTemplateId: null,
      drafts: [],
    });
    await expect(
      brokenStore.deleteDraft(tankId, "fish-basic"),
    ).resolves.toBeUndefined();
    await expect(brokenStore.pruneOldDrafts()).resolves.toBeUndefined();
    await expect(brokenStore.close()).resolves.toBeUndefined();
  });

  it("autosaver debounces 1s after changes, never saves during a stroke, and flushes on visibilitychange and pagehide", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const tankId = newId();
    const drawingId = newId();
    let stroking = false;
    let empty = false;
    const pngBytes = [0x89, 0x50, 0x4e, 0x47, 0x01];
    const exportPaintPng = vi.fn(() =>
      Promise.resolve(bytesToArrayBuffer(pngBytes)),
    );
    const exportPaintPngSync = vi.fn(() => bytesToArrayBuffer(pngBytes));

    const saveDraftSpy = vi
      .spyOn(store, "saveDraft")
      .mockResolvedValue(undefined);
    const saveActiveSpy = vi
      .spyOn(store, "saveActiveTemplate")
      .mockResolvedValue(undefined);
    const deleteDraftSpy = vi
      .spyOn(store, "deleteDraft")
      .mockResolvedValue(undefined);

    const autoSaver = createDraftAutoSaver({
      store,
      sessionId: tankId,
      isStrokeInProgress: () => stroking,
      isLocked: () => false,
      isEmpty: () => empty,
      getFishInfo: () => ({ templateId: "fish-basic", drawingId }),
      exportPaintPng,
      exportPaintPngSync,
    });

    const visibilityListeners = new Set<() => void>();
    let visibilityState: DocumentVisibilityState = "visible";
    const fakeDoc: DraftLifecycleDocument = {
      get visibilityState() {
        return visibilityState;
      },
      addEventListener(_type, listener) {
        visibilityListeners.add(listener);
      },
      removeEventListener(_type, listener) {
        visibilityListeners.delete(listener);
      },
    };
    const pageHideListeners = new Set<() => void>();
    const fakeWin: DraftLifecycleWindow = {
      addEventListener(_type, listener) {
        pageHideListeners.add(listener);
      },
      removeEventListener(_type, listener) {
        pageHideListeners.delete(listener);
      },
    };
    const detach = autoSaver.attachLifecycleListeners(fakeDoc, fakeWin);

    // Commit a stroke: should not save before 1s.
    autoSaver.onPaintCommit();
    await vi.advanceTimersByTimeAsync(900);
    expect(exportPaintPng).not.toHaveBeenCalled();
    expect(saveDraftSpy).not.toHaveBeenCalled();

    // Start a new stroke before 1s expires: timer cancels and nothing saves during stroke.
    stroking = true;
    autoSaver.onStrokeStart();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(exportPaintPng).not.toHaveBeenCalled();
    expect(saveDraftSpy).not.toHaveBeenCalled();

    // Even if pagehide/visibilitychange fires mid-stroke, never save during a stroke.
    visibilityState = "hidden";
    for (const fn of visibilityListeners) fn();
    for (const fn of pageHideListeners) fn();
    expect(exportPaintPngSync).not.toHaveBeenCalled();
    expect(saveDraftSpy).not.toHaveBeenCalled();

    // Stroke finishes -> saves 1s later.
    stroking = false;
    visibilityState = "visible";
    autoSaver.onStrokeEnd();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(exportPaintPng).toHaveBeenCalledTimes(1);
    expect(saveDraftSpy).toHaveBeenCalledTimes(1);
    expect(saveActiveSpy).toHaveBeenCalledWith(tankId, "fish-basic");
    const firstSaved = saveDraftSpy.mock.calls[0][0];
    expect(firstSaved.sessionId).toBe(tankId);
    expect(firstSaved.templateId).toBe("fish-basic");
    expect(firstSaved.drawingId).toBe(drawingId);
    expect(arrayBufferToBytes(firstSaved.png)).toEqual(pngBytes);

    // Another commit flushed immediately on visibilitychange -> hidden (when not stroking).
    autoSaver.onPaintCommit();
    visibilityState = "hidden";
    for (const fn of visibilityListeners) fn();
    expect(exportPaintPngSync).toHaveBeenCalledTimes(1);
    expect(saveDraftSpy).toHaveBeenCalledTimes(2);

    // Another commit flushed immediately on pagehide (when not stroking).
    visibilityState = "visible";
    autoSaver.onPaintCommit();
    for (const fn of pageHideListeners) fn();
    expect(exportPaintPngSync).toHaveBeenCalledTimes(2);
    expect(saveDraftSpy).toHaveBeenCalledTimes(3);

    // Marking sent deletes the draft.
    empty = true;
    await autoSaver.markSent("fish-basic");
    expect(deleteDraftSpy).toHaveBeenCalledWith(tankId, "fish-basic");

    detach();
    autoSaver.dispose();
  });
});

describe("storage that never answers", () => {
  it("gives up once, so the page and sending are never blocked", async () => {
    let opened = 0;
    const store = new DraftStore({
      openTimeoutMs: 30,
      openDatabase: () => {
        opened += 1;
        return new Promise(() => undefined);
      },
    });

    const started = Date.now();
    await store.pruneOldDrafts();
    expect(await store.loadTankDrafts("tank")).toEqual({
      activeTemplateId: null,
      drafts: [],
    });
    await store.saveActiveTemplate("tank", "fish-basic");
    await store.deleteDraft("tank", "fish-basic");

    expect(opened).toBe(1);
    expect(Date.now() - started).toBeLessThan(500);
  });
});
