import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { cleanName } from "../shared/animalName";

export const DRAFT_DB_NAME = "living-canvas-drafts";
export const DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const DRAFT_DEBOUNCE_MS = 1_000;

const DB_VERSION = 1;
const DRAFTS_STORE = "drafts";
const TANKS_STORE = "tanks";
const RELAXED_TX = { durability: "relaxed" } as const;

export interface FishDraftRecord {
  readonly sessionId: string;
  readonly templateId: string;
  readonly drawingId: string;
  readonly png: ArrayBuffer;
  readonly updatedAt: number;
  readonly name?: string;
}

export interface SaveFishDraftInput {
  readonly sessionId: string;
  readonly templateId: string;
  readonly drawingId: string;
  readonly png: ArrayBuffer;
  readonly updatedAt?: number;
  readonly name?: string;
}

export interface TankDrafts {
  readonly activeTemplateId: string | null;
  readonly drafts: readonly FishDraftRecord[];
}

interface StoredDraftRow {
  key: string;
  sessionId: string;
  templateId: string;
  drawingId: string;
  png: ArrayBuffer;
  updatedAt: number;
  name?: string;
}

interface StoredTankRow {
  sessionId: string;
  templateId: string;
  updatedAt: number;
}

export interface DraftsDB extends DBSchema {
  drafts: {
    key: string;
    value: StoredDraftRow;
    indexes: {
      sessionId: string;
      updatedAt: number;
    };
  };
  tanks: {
    key: string;
    value: StoredTankRow;
    indexes: {
      updatedAt: number;
    };
  };
}

export interface DraftStoreOptions {
  readonly dbName?: string;
  readonly now?: () => number;
  readonly openDatabase?: () => Promise<IDBPDatabase<DraftsDB>>;
  readonly openTimeoutMs?: number;
}

/** Safari sometimes never answers when a database is opened. */
const OPEN_TIMEOUT_MS = 2_000;

function draftKey(sessionId: string, templateId: string): string {
  return `${sessionId}:${templateId}`;
}

function normalizeArrayBuffer(value: unknown): ArrayBuffer | null {
  if (value instanceof ArrayBuffer) {
    return value;
  }
  if (ArrayBuffer.isView(value)) {
    const bytes = new Uint8Array(
      value.buffer,
      value.byteOffset,
      value.byteLength,
    );
    return bytes.slice().buffer;
  }
  return null;
}

function toFishDraftRecord(row: StoredDraftRow): FishDraftRecord | null {
  const png = normalizeArrayBuffer(row.png);
  if (!png) {
    return null;
  }
  const name = cleanName(row.name);
  return {
    sessionId: row.sessionId,
    templateId: row.templateId,
    drawingId: row.drawingId,
    png,
    updatedAt: row.updatedAt,
    ...(name !== undefined ? { name } : {}),
  };
}

export class DraftStore {
  private readonly dbName: string;
  private readonly now: () => number;
  private readonly openDatabase?: () => Promise<IDBPDatabase<DraftsDB>>;
  private dbPromise: Promise<IDBPDatabase<DraftsDB>> | null = null;
  private openDbInstance: IDBPDatabase<DraftsDB> | null = null;
  private readonly openTimeoutMs: number;
  private gaveUp = false;

  constructor(options: DraftStoreOptions = {}) {
    this.dbName = options.dbName ?? DRAFT_DB_NAME;
    this.now = options.now ?? (() => Date.now());
    this.openDatabase = options.openDatabase;
    this.openTimeoutMs = options.openTimeoutMs ?? OPEN_TIMEOUT_MS;
  }

  /** Opens the database, or gives up for good so that nothing waits for it twice. */
  private async getDb(): Promise<IDBPDatabase<DraftsDB>> {
    if (this.gaveUp) {
      throw new Error("Draft storage is not answering");
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        this.gaveUp = true;
        reject(new Error("Draft storage is not answering"));
      }, this.openTimeoutMs);
    });
    try {
      return await Promise.race([this.openOnce(), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  private openOnce(): Promise<IDBPDatabase<DraftsDB>> {
    if (!this.dbPromise) {
      const opening = this.openDatabase
        ? this.openDatabase()
        : openDB<DraftsDB>(this.dbName, DB_VERSION, {
            upgrade(db) {
              if (!db.objectStoreNames.contains(DRAFTS_STORE)) {
                const store = db.createObjectStore(DRAFTS_STORE, {
                  keyPath: "key",
                });
                store.createIndex("sessionId", "sessionId", { unique: false });
                store.createIndex("updatedAt", "updatedAt", { unique: false });
              }
              if (!db.objectStoreNames.contains(TANKS_STORE)) {
                const store = db.createObjectStore(TANKS_STORE, {
                  keyPath: "sessionId",
                });
                store.createIndex("updatedAt", "updatedAt", { unique: false });
              }
            },
            terminated: () => {
              this.dbPromise = null;
              this.openDbInstance = null;
            },
          });

      this.dbPromise = opening
        .then((db) => {
          this.openDbInstance = db;
          return db;
        })
        .catch((error: unknown) => {
          this.dbPromise = null;
          this.openDbInstance = null;
          throw error;
        });
    }

    return this.dbPromise;
  }

  async saveDraft(input: SaveFishDraftInput): Promise<void> {
    try {
      const png = normalizeArrayBuffer(input.png);
      if (!png) {
        return;
      }
      const name = cleanName(input.name);
      const record: StoredDraftRow = {
        key: draftKey(input.sessionId, input.templateId),
        sessionId: input.sessionId,
        templateId: input.templateId,
        drawingId: input.drawingId,
        png,
        updatedAt: input.updatedAt ?? this.now(),
        ...(name !== undefined ? { name } : {}),
      };
      const db = this.openDbInstance ?? (await this.getDb());
      const tx = db.transaction(DRAFTS_STORE, "readwrite", RELAXED_TX);
      const putPromise = tx.store.put(record);
      await Promise.all([putPromise, tx.done]);
    } catch {
      // Draft persistence is best-effort; never interrupt drawing.
    }
  }

  async loadDraft(
    sessionId: string,
    templateId: string,
  ): Promise<FishDraftRecord | null> {
    try {
      const db = this.openDbInstance ?? (await this.getDb());
      const row = await db.get(DRAFTS_STORE, draftKey(sessionId, templateId));
      if (!row) {
        return null;
      }
      return toFishDraftRecord(row);
    } catch {
      return null;
    }
  }

  async loadTankDrafts(sessionId: string): Promise<TankDrafts> {
    try {
      const db = this.openDbInstance ?? (await this.getDb());
      const tx = db.transaction([DRAFTS_STORE, TANKS_STORE], "readonly");
      const [rows, tankRow] = await Promise.all([
        tx.objectStore(DRAFTS_STORE).index("sessionId").getAll(sessionId),
        tx.objectStore(TANKS_STORE).get(sessionId),
        tx.done,
      ]);

      const drafts: FishDraftRecord[] = [];
      for (const row of rows) {
        const parsed = toFishDraftRecord(row);
        if (parsed) {
          drafts.push(parsed);
        }
      }

      return {
        activeTemplateId: tankRow?.templateId ?? null,
        drafts,
      };
    } catch {
      return { activeTemplateId: null, drafts: [] };
    }
  }

  async saveActiveTemplate(
    sessionId: string,
    templateId: string,
    updatedAt?: number,
  ): Promise<void> {
    try {
      const record: StoredTankRow = {
        sessionId,
        templateId,
        updatedAt: updatedAt ?? this.now(),
      };
      const db = this.openDbInstance ?? (await this.getDb());
      const tx = db.transaction(TANKS_STORE, "readwrite", RELAXED_TX);
      const putPromise = tx.store.put(record);
      await Promise.all([putPromise, tx.done]);
    } catch {
      // Draft persistence is best-effort; never interrupt drawing.
    }
  }

  async deleteDraft(sessionId: string, templateId: string): Promise<void> {
    try {
      const db = this.openDbInstance ?? (await this.getDb());
      const tx = db.transaction(DRAFTS_STORE, "readwrite", RELAXED_TX);
      const deletePromise = tx.store.delete(draftKey(sessionId, templateId));
      await Promise.all([deletePromise, tx.done]);
    } catch {
      // Draft persistence is best-effort; never interrupt drawing.
    }
  }

  async pruneOldDrafts(maxAgeMs: number = DRAFT_MAX_AGE_MS): Promise<void> {
    try {
      const cutoff = this.now() - maxAgeMs;
      const db = this.openDbInstance ?? (await this.getDb());
      const tx = db.transaction(
        [DRAFTS_STORE, TANKS_STORE],
        "readwrite",
        RELAXED_TX,
      );
      const range = IDBKeyRange.upperBound(cutoff, true);

      const draftsStore = tx.objectStore(DRAFTS_STORE);
      for (
        let cursor = await draftsStore.index("updatedAt").openCursor(range);
        cursor;
        cursor = await cursor.continue()
      ) {
        await cursor.delete();
      }

      const tanksStore = tx.objectStore(TANKS_STORE);
      for (
        let cursor = await tanksStore.index("updatedAt").openCursor(range);
        cursor;
        cursor = await cursor.continue()
      ) {
        await cursor.delete();
      }

      await tx.done;
    } catch {
      // Draft persistence is best-effort; never interrupt drawing.
    }
  }

  async close(): Promise<void> {
    const pending = this.dbPromise;
    this.dbPromise = null;
    this.openDbInstance = null;
    if (pending) {
      try {
        const db = await pending;
        db.close();
      } catch {
        // Ignore errors from a database that failed to open.
      }
    }
  }
}

export interface AutoSaveFishInfo {
  readonly templateId: string;
  readonly drawingId: string;
  readonly name?: string;
}

export interface DraftLifecycleDocument {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
}

export interface DraftLifecycleWindow {
  addEventListener(type: "pagehide", listener: () => void): void;
  removeEventListener(type: "pagehide", listener: () => void): void;
}

export interface DraftAutoSaverOptions {
  readonly store: DraftStore;
  readonly sessionId: string;
  readonly debounceMs?: number;
  readonly isStrokeInProgress: () => boolean;
  readonly isLocked: () => boolean;
  readonly isEmpty: () => boolean;
  readonly getFishInfo: () => AutoSaveFishInfo;
  readonly exportPaintPng: () => Promise<ArrayBuffer | null>;
  readonly exportPaintPngSync: () => ArrayBuffer | null;
}

export interface DraftAutoSaver {
  onStrokeStart(): void;
  onPaintCommit(): void;
  onStrokeEnd(): void;
  onNameChange(): void;
  flushAsync(): Promise<void>;
  flushSync(): void;
  ensureSavedBeforeSend(): Promise<void>;
  markSent(templateId: string): Promise<void>;
  markRestored(templateId: string): void;
  onTemplateChanged(templateId: string): void;
  attachLifecycleListeners(
    doc?: DraftLifecycleDocument,
    win?: DraftLifecycleWindow,
  ): () => void;
  dispose(): void;
}

export function createDraftAutoSaver({
  store,
  sessionId,
  debounceMs = DRAFT_DEBOUNCE_MS,
  isStrokeInProgress,
  isLocked,
  isEmpty,
  getFishInfo,
  exportPaintPng,
  exportPaintPngSync,
}: DraftAutoSaverOptions): DraftAutoSaver {
  let dirty = false;
  let changeVersion = 0;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let inFlightSave: Promise<void> | null = null;
  const savedTemplateIds = new Set<string>();

  const cancelTimer = (): void => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const armTimer = (): void => {
    cancelTimer();
    timerId = setTimeout(() => {
      timerId = null;
      void runAsyncSave();
    }, debounceMs);
  };

  const runAsyncSave = async (): Promise<void> => {
    if (!dirty || isStrokeInProgress() || isLocked()) {
      return;
    }

    const version = changeVersion;
    const { templateId, drawingId, name: rawName } = getFishInfo();
    const name = cleanName(rawName);
    const empty = isEmpty();

    const saveTask = (async (): Promise<void> => {
      try {
        let persisted = false;
        if (empty && name === undefined) {
          await store.deleteDraft(sessionId, templateId);
          savedTemplateIds.delete(templateId);
          persisted = true;
        } else {
          const png = empty ? new ArrayBuffer(0) : await exportPaintPng();
          if (png && !isStrokeInProgress() && changeVersion === version) {
            await Promise.all([
              store.saveDraft({
                sessionId,
                templateId,
                drawingId,
                png,
                ...(name !== undefined ? { name } : {}),
              }),
              store.saveActiveTemplate(sessionId, templateId),
            ]);
            savedTemplateIds.add(templateId);
            persisted = true;
          }
        }
        if (persisted && changeVersion === version) {
          dirty = false;
        }
      } catch {
        // Silent failure: drawing must continue uninterrupted.
      }
    })();

    inFlightSave = saveTask;
    try {
      await saveTask;
    } finally {
      if (inFlightSave === saveTask) {
        inFlightSave = null;
      }
    }
  };

  const flushAsync = async (): Promise<void> => {
    cancelTimer();
    if (inFlightSave) {
      await inFlightSave;
    }
    if (!dirty || isStrokeInProgress() || isLocked()) {
      return;
    }
    await runAsyncSave();
  };

  const flushSync = (): void => {
    if (isStrokeInProgress() || isLocked() || !dirty) {
      return;
    }
    cancelTimer();
    const { templateId, drawingId, name: rawName } = getFishInfo();
    const name = cleanName(rawName);
    const empty = isEmpty();
    try {
      if (empty && name === undefined) {
        dirty = false;
        savedTemplateIds.delete(templateId);
        void store.deleteDraft(sessionId, templateId);
        return;
      }
      const png = empty ? new ArrayBuffer(0) : exportPaintPngSync();
      if (!png) {
        return;
      }
      dirty = false;
      savedTemplateIds.add(templateId);
      void store.saveDraft({
        sessionId,
        templateId,
        drawingId,
        png,
        ...(name !== undefined ? { name } : {}),
      });
      void store.saveActiveTemplate(sessionId, templateId);
    } catch {
      // Silent failure on page hide.
    }
  };

  const ensureSavedBeforeSend = async (): Promise<void> => {
    cancelTimer();
    if (inFlightSave) {
      await inFlightSave;
    }
    if (isEmpty()) {
      return;
    }
    const { templateId, drawingId, name: rawName } = getFishInfo();
    const name = cleanName(rawName);
    if (!dirty && savedTemplateIds.has(templateId)) {
      return;
    }
    try {
      const png = await exportPaintPng();
      if (!png) {
        return;
      }
      await Promise.all([
        store.saveDraft({
          sessionId,
          templateId,
          drawingId,
          png,
          ...(name !== undefined ? { name } : {}),
        }),
        store.saveActiveTemplate(sessionId, templateId),
      ]);
      dirty = false;
      savedTemplateIds.add(templateId);
    } catch {
      // Silent failure: sending must still proceed.
    }
  };

  const markSent = async (templateId: string): Promise<void> => {
    cancelTimer();
    changeVersion += 1;
    dirty = false;
    savedTemplateIds.delete(templateId);
    await store.deleteDraft(sessionId, templateId);
  };

  return {
    onStrokeStart: () => {
      cancelTimer();
    },
    onPaintCommit: () => {
      if (isLocked()) {
        return;
      }
      dirty = true;
      changeVersion += 1;
      if (!isStrokeInProgress()) {
        armTimer();
      }
    },
    onStrokeEnd: () => {
      if (dirty && timerId === null && !isStrokeInProgress() && !isLocked()) {
        armTimer();
      }
    },
    onNameChange: () => {
      if (isLocked()) {
        return;
      }
      dirty = true;
      changeVersion += 1;
      if (!isStrokeInProgress()) {
        void flushAsync();
      }
    },
    flushAsync,
    flushSync,
    ensureSavedBeforeSend,
    markSent,
    markRestored: (templateId: string) => {
      savedTemplateIds.add(templateId);
    },
    onTemplateChanged: (templateId: string) => {
      cancelTimer();
      changeVersion += 1;
      dirty = false;
      void store.saveActiveTemplate(sessionId, templateId);
    },
    attachLifecycleListeners: (
      doc: DraftLifecycleDocument = document,
      win: DraftLifecycleWindow = window,
    ): (() => void) => {
      const handleVisibilityChange = (): void => {
        if (doc.visibilityState === "hidden") {
          flushSync();
        }
      };
      const handlePageHide = (): void => {
        flushSync();
      };
      doc.addEventListener("visibilitychange", handleVisibilityChange);
      win.addEventListener("pagehide", handlePageHide);
      return () => {
        doc.removeEventListener("visibilitychange", handleVisibilityChange);
        win.removeEventListener("pagehide", handlePageHide);
      };
    },
    dispose: () => {
      cancelTimer();
    },
  };
}
