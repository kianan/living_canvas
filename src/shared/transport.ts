import { LocalTransport } from "./transports/local";
import type { Drawing } from "./types";

export interface DrawingMeta {
  id?: string;
  templateId: string;
  name?: string;
}

export interface DrawingTransport {
  submit(sessionId: string, png: Blob, meta: DrawingMeta): Promise<Drawing>;
  list(sessionId: string): Promise<Drawing[]>;
  subscribe(sessionId: string, onDrawing: (d: Drawing) => void): () => void;
}

let sharedTransport: DrawingTransport | null = null;

export function getTransport(): DrawingTransport {
  const rawMode: unknown = import.meta.env.VITE_TRANSPORT;
  const mode = typeof rawMode === "string" ? rawMode : undefined;

  if (mode !== undefined && mode !== "" && mode !== "local") {
    throw new Error(`Unsupported transport: "${mode}"`);
  }

  if (!sharedTransport) {
    sharedTransport = new LocalTransport();
  }

  return sharedTransport;
}
