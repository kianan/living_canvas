import { removalPolicy } from "./membershipStore.js";
import { cleanName } from "../src/shared/animalName.js";
import { isValidSessionId } from "../src/shared/session.js";
import { THEME_NAME_PATTERN, type Drawing } from "../src/shared/types.js";
import { inspectPng } from "./png.js";
import type { DrawingStore, Notifier, StoredDrawing } from "./types.js";

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_PNG_SIDE = 2048;
const MAX_TEMPLATE_ID_LENGTH = 40;
const MAX_DRAWINGS_PER_TANK = 100;
const PROTECTED_LIMIT = 500;
const MAX_LIST_DRAWINGS = 60;
const NOTIFIER_TIMEOUT_MS = 3000;
const ALLOWED_METHODS = "GET, POST";

export interface DrawingsHandlerDeps {
  store: DrawingStore;
  readProtection?: (id: string, signal: AbortSignal) => Promise<unknown>;
  notifier: Notifier;
}

type ReadBodyResult =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; reason: "too_large" | "read_error" };

function jsonResponse(
  status: number,
  body: unknown,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = new Headers(extraHeaders);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(body), { status, headers });
}

function errorResponse(
  status: number,
  code: string,
  extraHeaders?: Record<string, string>,
): Response {
  return jsonResponse(status, { error: code }, extraHeaders);
}

function toDrawing(stored: StoredDrawing): Drawing {
  return {
    id: stored.id,
    sessionId: stored.sessionId,
    templateId: stored.templateId,
    imageUrl: stored.imageUrl,
    createdAt: stored.createdAt,
    ...(stored.name !== undefined ? { name: stored.name } : {}),
  };
}

function toPngDataUrl(bytes: Uint8Array): string {
  const base64 = Buffer.from(
    bytes.buffer,
    bytes.byteOffset,
    bytes.byteLength,
  ).toString("base64");
  return `data:image/png;base64,${base64}`;
}

function isValidTemplateId(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= MAX_TEMPLATE_ID_LENGTH &&
    THEME_NAME_PATTERN.test(value)
  );
}

function isPngContentType(headerValue: string | null): boolean {
  if (headerValue === null) {
    return false;
  }
  const mediaType = headerValue.split(";", 1)[0].trim().toLowerCase();
  return mediaType === "image/png";
}

async function readBodyWithLimit(
  request: Request,
  maxBytes: number,
): Promise<ReadBodyResult> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const trimmed = contentLengthHeader.trim();
    if (trimmed.length > 0) {
      const declared = Number(trimmed);
      if (Number.isFinite(declared) && declared > maxBytes) {
        return { ok: false, reason: "too_large" };
      }
    }
  }

  if (request.body === null) {
    return { ok: true, bytes: new Uint8Array(0) };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    let result = await reader.read();
    while (!result.done) {
      const chunk = result.value;
      total += chunk.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, reason: "too_large" };
      }
      chunks.push(chunk);
      result = await reader.read();
    }
  } catch {
    return { ok: false, reason: "read_error" };
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return { ok: true, bytes: merged };
}

async function safeNotify(
  notifier: Notifier,
  sessionId: string,
  id: string,
  timeoutMs: number,
): Promise<void> {
  let notifyPromise: Promise<void>;
  try {
    notifyPromise = Promise.resolve(notifier.drawingAdded(sessionId, id));
  } catch {
    return;
  }

  // Swallow rejections (including ones settling after timeout).
  const settledNotify = notifyPromise.catch(() => undefined);

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, timeoutMs);
  });

  try {
    await Promise.race([settledNotify, timeoutPromise]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export function createDrawingsHandler({
  store,
  notifier,
  readProtection,
}: DrawingsHandlerDeps): (request: Request) => Promise<Response> {
  // In this handler, each send must see the previous save before counting.
  // Listing and notifying the display can run outside the queue.
  const pendingWrites = new Map<string, Promise<void>>();

  async function withTankWrite<T>(
    sessionId: string,
    write: () => Promise<T>,
  ): Promise<T> {
    const key = sessionId.toLowerCase();
    const previous = pendingWrites.get(key);
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    pendingWrites.set(key, current);
    try {
      if (previous) await previous;
      return await write();
    } finally {
      release();
      if (pendingWrites.get(key) === current) pendingWrites.delete(key);
    }
  }

  return async (request: Request): Promise<Response> => {
    const method = request.method;

    if (method === "GET") {
      const url = new URL(request.url);
      const sessionId = url.searchParams.get("s");
      if (sessionId === null || !isValidSessionId(sessionId)) {
        return errorResponse(400, "invalid_session");
      }

      try {
        const stored = await store.list(sessionId, MAX_LIST_DRAWINGS);
        const bounded =
          stored.length <= MAX_LIST_DRAWINGS
            ? stored
            : stored.slice(stored.length - MAX_LIST_DRAWINGS);
        return jsonResponse(200, { drawings: bounded.map(toDrawing) });
      } catch {
        return errorResponse(502, "storage_error");
      }
    }

    if (method === "POST") {
      const url = new URL(request.url);
      const sessionId = url.searchParams.get("s");
      if (sessionId === null || !isValidSessionId(sessionId)) {
        return errorResponse(400, "invalid_session");
      }

      const id = url.searchParams.get("id");
      if (id === null || !isValidSessionId(id)) {
        return errorResponse(400, "invalid_id");
      }

      const templateId = url.searchParams.get("t");
      if (templateId === null || !isValidTemplateId(templateId)) {
        return errorResponse(400, "invalid_template");
      }

      const name = cleanName(url.searchParams.get("n"));

      if (!isPngContentType(request.headers.get("content-type"))) {
        return errorResponse(415, "unsupported_media_type");
      }

      const body = await readBodyWithLimit(request, MAX_BODY_BYTES);
      if (!body.ok) {
        if (body.reason === "too_large") {
          return errorResponse(413, "payload_too_large");
        }
        return errorResponse(400, "invalid_body");
      }

      const dimensions = inspectPng(body.bytes);
      if (
        dimensions === null ||
        dimensions.width === 0 ||
        dimensions.height === 0 ||
        dimensions.width > MAX_PNG_SIDE ||
        dimensions.height > MAX_PNG_SIDE
      ) {
        return errorResponse(400, "invalid_png");
      }

      try {
        const outcome = await withTankWrite(sessionId, async () => {
          const currentCount = await store.count(sessionId);
          if (currentCount >= MAX_DRAWINGS_PER_TANK) {
            const existing = store.find
              ? await store.find(sessionId, id)
              : (await store.list(sessionId, currentCount)).find(
                  (d) => d.id === id,
                );
            if (existing) return jsonResponse(200, toDrawing(existing));

            const decision = readProtection
              ? await removalPolicy((signal) =>
                  readProtection(sessionId, signal),
                )
              : "unknown";
            if (decision === "allow") {
              try {
                await store.removeOldest(sessionId, MAX_DRAWINGS_PER_TANK - 1);
              } catch {
                return errorResponse(409, "tank_full");
              }
            } else if (decision === "keep") {
              if (currentCount >= PROTECTED_LIMIT)
                return errorResponse(409, "tank_full");
            } else {
              return errorResponse(503, "storage_error");
            }
          }

          return store.save({
            id,
            sessionId,
            templateId,
            png: body.bytes,
            ...(name !== undefined ? { name } : {}),
          });
        });
        if (outcome instanceof Response) return outcome;

        const drawings = await store.list(sessionId, MAX_DRAWINGS_PER_TANK);
        const stored = drawings.find((d) => d.id === id);
        const drawing: Drawing =
          stored !== undefined
            ? toDrawing(stored)
            : {
                id,
                sessionId,
                templateId,
                imageUrl: toPngDataUrl(body.bytes),
                createdAt: new Date().toISOString(),
                ...(name !== undefined ? { name } : {}),
              };

        if (outcome === "created") {
          await safeNotify(notifier, sessionId, id, NOTIFIER_TIMEOUT_MS);
          return jsonResponse(201, drawing);
        }

        return jsonResponse(200, drawing);
      } catch {
        return errorResponse(502, "storage_error");
      }
    }

    return errorResponse(405, "method_not_allowed", { Allow: ALLOWED_METHODS });
  };
}
