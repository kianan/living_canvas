import { createHash, timingSafeEqual } from "node:crypto";
import {
  cleanUp,
  type CleanUpResult,
  type CleanupStorageClient,
} from "./cleanup.js";
import { MissingEnvError } from "./env.js";

export const MIN_CRON_SECRET_LENGTH = 16;

const BEARER_PREFIX = "Bearer ";

export interface CleanupHandlerDeps {
  getSecret: () => string | undefined;
  getStorage: () => CleanupStorageClient;
  now?: () => Date | number;
  maxAgeHours?: number;
}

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

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

export function timingSafeSecretEqual(
  provided: string,
  expected: string,
): boolean {
  return timingSafeEqual(sha256(provided), sha256(expected));
}

export function isAuthorizedCronRequest(
  request: Request,
  rawSecret: string | undefined,
): boolean {
  if (typeof rawSecret !== "string") {
    return false;
  }
  const secret = rawSecret.trim();
  if (secret.length < MIN_CRON_SECRET_LENGTH) {
    return false;
  }

  const header = request.headers.get("authorization");
  if (header === null || !header.startsWith(BEARER_PREFIX)) {
    return false;
  }

  const token = header.slice(BEARER_PREFIX.length);
  return timingSafeSecretEqual(token, secret);
}

export function createCleanupHandler(
  deps: CleanupHandlerDeps,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "GET") {
      return jsonResponse(
        405,
        { error: "method_not_allowed" },
        { Allow: "GET" },
      );
    }

    if (!isAuthorizedCronRequest(request, deps.getSecret())) {
      return jsonResponse(401, { error: "unauthorized" });
    }

    let storage: CleanupStorageClient;
    try {
      storage = deps.getStorage();
    } catch (error) {
      if (error instanceof MissingEnvError) {
        console.error(
          `Missing required environment variable: ${error.variableName}`,
        );
        return jsonResponse(503, { error: "not_configured" });
      }
      return jsonResponse(500, { error: "storage_error" });
    }

    let result: CleanUpResult;
    try {
      result = await cleanUp({
        storage,
        now: deps.now ? deps.now() : new Date(),
        maxAgeHours: deps.maxAgeHours,
      });
    } catch {
      return jsonResponse(500, { error: "storage_error" });
    }

    const status = result.failed > 0 ? 500 : 200;
    return jsonResponse(status, result);
  };
}
