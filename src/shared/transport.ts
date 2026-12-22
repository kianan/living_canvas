import { CloudTransport } from "./transports/cloud";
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

let sharedLocalTransport: LocalTransport | null = null;
let sharedCloudTransport: CloudTransport | null = null;

export function getTransport(): DrawingTransport {
  const rawMode: unknown = import.meta.env.VITE_TRANSPORT;
  const mode = typeof rawMode === "string" ? rawMode : undefined;

  if (mode === undefined || mode === "" || mode === "local") {
    if (!sharedLocalTransport) {
      sharedLocalTransport = new LocalTransport();
    }
    return sharedLocalTransport;
  }

  if (mode === "cloud") {
    if (!sharedCloudTransport) {
      sharedCloudTransport = new CloudTransport();
    }
    return sharedCloudTransport;
  }

  throw new Error(`Unsupported transport: "${mode}"`);
}
