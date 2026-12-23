import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { cleanName } from "../animalName";
import { newId } from "../id";
import { isValidSessionId } from "../session";
import type { DrawingMeta, DrawingTransport } from "../transport";
import type { Drawing } from "../types";

const DEFAULT_DB_NAME = "living-canvas-local";
const DB_VERSION = 1;
const STORE_NAME = "drawings";
const CHANNEL_PREFIX = "lc-tank-";

interface StoredDrawing {
  seq?: number;
  id: string;
  sessionId: string;
  templateId: string;
  png: ArrayBuffer;
  createdAt: string;
  name?: string;
}

interface LocalTransportDB extends DBSchema {
  drawings: {
    key: number;
    value: StoredDrawing;
    indexes: {
      sessionId: string;
      id: string;
    };
  };
}

interface DrawingAnnouncement {
  id: string;
}

export function tankChannelName(sessionId: string): string {
  return `${CHANNEL_PREFIX}${sessionId}`;
}

function assertValidSessionId(sessionId: string): void {
  if (!isValidSessionId(sessionId)) {
    throw new Error(`Invalid session id: "${sessionId}"`);
  }
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  const parts: string[] = [];

  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...chunk));
  }

  return btoa(parts.join(""));
}

function toPngDataUrl(buffer: ArrayBuffer): string {
  return `data:image/png;base64,${arrayBufferToBase64(buffer)}`;
}

function recordToDrawing(record: StoredDrawing): Drawing {
  const drawing: Drawing = {
    id: record.id,
    sessionId: record.sessionId,
    templateId: record.templateId,
    imageUrl: toPngDataUrl(record.png),
    createdAt: record.createdAt,
  };

  if (record.name !== undefined) {
    const cleaned = cleanName(record.name);
    if (cleaned !== undefined) {
      drawing.name = cleaned;
    }
  }

  return drawing;
}

function extractAnnouncedId(data: unknown): string | null {
  if (typeof data === "string" && data.length > 0) {
    return data;
  }

  if (typeof data === "object" && data !== null && "id" in data) {
    const candidate = (data as { id: unknown }).id;
    if (typeof candidate === "string" && candidate.length > 0) {
      return candidate;
    }
  }

  return null;
}

export class LocalTransport implements DrawingTransport {
  private readonly dbName: string;
  private dbPromise: Promise<IDBPDatabase<LocalTransportDB>> | null = null;

  constructor(dbName: string = DEFAULT_DB_NAME) {
    this.dbName = dbName;
  }

  private getDb(): Promise<IDBPDatabase<LocalTransportDB>> {
    if (!this.dbPromise) {
      this.dbPromise = openDB<LocalTransportDB>(this.dbName, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            const store = db.createObjectStore(STORE_NAME, {
              keyPath: "seq",
              autoIncrement: true,
            });
            store.createIndex("sessionId", "sessionId", { unique: false });
            store.createIndex("id", "id", { unique: true });
          }
        },
        terminated: () => {
          this.dbPromise = null;
        },
      }).catch((error: unknown) => {
        this.dbPromise = null;
        throw error;
      });
    }

    return this.dbPromise;
  }

  private async readDrawingById(id: string): Promise<Drawing | null> {
    const db = await this.getDb();
    const record = await db.getFromIndex(STORE_NAME, "id", id);
    return record ? recordToDrawing(record) : null;
  }

  private announce(sessionId: string, id: string): void {
    const channel = new BroadcastChannel(tankChannelName(sessionId));
    const message: DrawingAnnouncement = { id };
    try {
      channel.postMessage(message);
    } finally {
      channel.close();
    }
  }

  async submit(
    sessionId: string,
    png: Blob,
    meta: DrawingMeta,
  ): Promise<Drawing> {
    assertValidSessionId(sessionId);

    const pngBuffer = await png.arrayBuffer();
    const id =
      meta.id !== undefined && meta.id.length > 0 ? meta.id : newId();

    const db = await this.getDb();
    const tx = db.transaction(STORE_NAME, "readwrite");
    const existing = await tx.store.index("id").get(id);
    if (existing) {
      await tx.done;
      return recordToDrawing(existing);
    }

    const cleanedName = cleanName(meta.name);
    const record: StoredDrawing = {
      id,
      sessionId,
      templateId: meta.templateId,
      png: pngBuffer,
      createdAt: new Date().toISOString(),
      ...(cleanedName !== undefined ? { name: cleanedName } : {}),
    };

    await tx.store.add(record);
    await tx.done;

    this.announce(sessionId, record.id);
    return recordToDrawing(record);
  }

  async list(sessionId: string): Promise<Drawing[]> {
    assertValidSessionId(sessionId);

    const db = await this.getDb();
    const records = await db.getAllFromIndex(
      STORE_NAME,
      "sessionId",
      sessionId,
    );

    records.sort((a, b) => {
      if (a.createdAt < b.createdAt) {
        return -1;
      }
      if (a.createdAt > b.createdAt) {
        return 1;
      }
      return (a.seq ?? 0) - (b.seq ?? 0);
    });

    return records.map(recordToDrawing);
  }

  subscribe(sessionId: string, onDrawing: (d: Drawing) => void): () => void {
    assertValidSessionId(sessionId);

    const channel = new BroadcastChannel(tankChannelName(sessionId));
    let active = true;

    channel.onmessage = (event: MessageEvent<unknown>) => {
      if (!active) {
        return;
      }

      const id = extractAnnouncedId(event.data);
      if (id === null) {
        return;
      }

      void this.readDrawingById(id)
        .then((drawing) => {
          if (!active || !drawing || drawing.sessionId !== sessionId) {
            return;
          }
          onDrawing(drawing);
        })
        .catch(() => {
          // Ignore read errors if the database was closed during teardown.
        });
    };

    return () => {
      if (!active) {
        return;
      }
      active = false;
      channel.onmessage = null;
      channel.close();
    };
  }

  async close(): Promise<void> {
    const pending = this.dbPromise;
    this.dbPromise = null;
    if (pending) {
      const db = await pending;
      db.close();
    }
  }
}
