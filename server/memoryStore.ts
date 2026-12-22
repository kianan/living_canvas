import type { DrawingStore, StoredDrawing } from "./types.js";

function toPngDataUrl(bytes: Uint8Array): string {
  const base64 = Buffer.from(
    bytes.buffer,
    bytes.byteOffset,
    bytes.byteLength,
  ).toString("base64");
  return `data:image/png;base64,${base64}`;
}

export class MemoryStore implements DrawingStore {
  private readonly sessions = new Map<string, StoredDrawing[]>();

  async save(d: {
    id: string;
    sessionId: string;
    templateId: string;
    png: Uint8Array;
  }): Promise<"created" | "exists"> {
    let entries = this.sessions.get(d.sessionId);
    if (entries === undefined) {
      entries = [];
      this.sessions.set(d.sessionId, entries);
    }

    if (entries.some((entry) => entry.id === d.id)) {
      return "exists";
    }

    entries.push({
      id: d.id,
      sessionId: d.sessionId,
      templateId: d.templateId,
      imageUrl: toPngDataUrl(d.png),
      createdAt: new Date().toISOString(),
    });

    return "created";
  }

  async list(sessionId: string, limit: number): Promise<StoredDrawing[]> {
    if (limit <= 0) {
      return [];
    }

    const entries = this.sessions.get(sessionId);
    if (entries === undefined || entries.length === 0) {
      return [];
    }

    const slice =
      entries.length <= limit
        ? entries
        : entries.slice(entries.length - limit);

    return slice.map((entry) => ({ ...entry }));
  }

  async count(sessionId: string): Promise<number> {
    return this.sessions.get(sessionId)?.length ?? 0;
  }
}

export function createMemoryStore(): MemoryStore {
  return new MemoryStore();
}
