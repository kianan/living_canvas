import { cleanName } from "../src/shared/animalName.js";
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
    name?: string;
  }): Promise<"created" | "exists"> {
    let entries = this.sessions.get(d.sessionId);
    if (entries === undefined) {
      entries = [];
      this.sessions.set(d.sessionId, entries);
    }

    if (entries.some((entry) => entry.id === d.id)) {
      return "exists";
    }

    const name = cleanName(d.name);
    entries.push({
      id: d.id,
      sessionId: d.sessionId,
      templateId: d.templateId,
      imageUrl: toPngDataUrl(d.png),
      createdAt: new Date().toISOString(),
      ...(name !== undefined ? { name } : {}),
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

  async removeOldest(sessionId: string, keep: number): Promise<number> {
    const entries = this.sessions.get(sessionId);
    if (entries === undefined || entries.length === 0) {
      return 0;
    }

    const safeKeep = Number.isFinite(keep) ? Math.max(0, Math.floor(keep)) : 0;
    if (entries.length <= safeKeep) {
      return 0;
    }

    const removeCount = entries.length - safeKeep;
    entries.splice(0, removeCount);
    return removeCount;
  }
}

export function createMemoryStore(): MemoryStore {
  return new MemoryStore();
}
