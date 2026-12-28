export interface StoredDrawing {
  id: string;
  sessionId: string;
  templateId: string;
  imageUrl: string;
  createdAt: string;
  name?: string;
}

export interface DrawingStore {
  save(d: {
    id: string;
    sessionId: string;
    templateId: string;
    png: Uint8Array;
    name?: string;
  }): Promise<"created" | "exists">;
  list(sessionId: string, limit: number): Promise<StoredDrawing[]>; // the newest `limit`, returned oldest first
  find?(sessionId: string, id: string): Promise<StoredDrawing | undefined>;
  count(sessionId: string): Promise<number>;
  removeOldest(sessionId: string, keep: number): Promise<number>; // deletes oldest drawings so at most `keep` remain
}

export interface Notifier {
  drawingAdded(sessionId: string, id: string): Promise<void>;
}
