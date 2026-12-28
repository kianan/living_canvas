import { cleanName } from "../src/shared/animalName.js";
import { isValidSessionId } from "../src/shared/session.js";
import { THEME_NAME_PATTERN } from "../src/shared/types.js";
import type { DrawingStore, StoredDrawing } from "./types.js";

export const TANKS_BUCKET = "tanks";
export const SIGNED_URL_TTL_SECONDS = 24 * 60 * 60;
const COUNT_LIMIT = 101;
const ID_LOOKUP_LIMIT = 10;
const REMOVE_PAGE_SIZE = 100;
const DELETE_BATCH_SIZE = 100;
const MAX_TEMPLATE_ID_LENGTH = 40;
const PNG_EXTENSION = ".png";
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const SAFE_STORAGE_PATH_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const utf8FatalDecoder = new TextDecoder("utf-8", { fatal: true });

export interface StorageErrorLike {
  message: string;
  statusCode?: string | number | null;
  status?: number | null;
  error?: string | null;
  code?: string | null;
}

export interface StorageListItem {
  name: string;
  created_at?: string | null;
}

export interface SignedUrlResult {
  path: string | null;
  signedUrl: string | null;
  error?: string | null;
}

export interface SupabaseStorageBucket {
  upload(
    path: string,
    fileBody: Uint8Array,
    fileOptions?: {
      contentType?: string;
      upsert?: boolean;
    },
  ): Promise<{
    data: unknown;
    error: StorageErrorLike | null;
  }>;
  list(
    path?: string,
    options?: {
      limit?: number;
      offset?: number;
      sortBy?: {
        column?: "created_at";
        order?: "asc" | "desc";
      };
      search?: string;
    },
  ): Promise<{
    data: ReadonlyArray<StorageListItem> | null;
    error: StorageErrorLike | null;
  }>;
  createSignedUrls(
    paths: string[],
    expiresIn: number,
  ): Promise<{
    data: ReadonlyArray<SignedUrlResult> | null;
    error: StorageErrorLike | null;
  }>;
  remove?(paths: string[]): Promise<{
    data: unknown;
    error: StorageErrorLike | null;
  }>;
}

export interface SupabaseStorageClient {
  from(bucketId: string): SupabaseStorageBucket;
}

interface ParsedDrawingFileName {
  id: string;
  templateId: string;
  name?: string;
}

export function encodeDrawingName(name: string): string {
  return Buffer.from(name, "utf8").toString("base64url");
}

export function decodeDrawingName(encoded: string): string | undefined {
  if (
    encoded.length === 0 ||
    encoded.length % 4 === 1 ||
    !BASE64URL_PATTERN.test(encoded)
  ) {
    return undefined;
  }

  const bytes = Buffer.from(encoded, "base64url");
  if (bytes.length === 0 || bytes.toString("base64url") !== encoded) {
    return undefined;
  }

  let decoded: string;
  try {
    decoded = utf8FatalDecoder.decode(bytes);
  } catch {
    return undefined;
  }

  return cleanName(decoded);
}

function parseDrawingFileName(name: string): ParsedDrawingFileName | null {
  if (!name.endsWith(PNG_EXTENSION)) {
    return null;
  }

  const base = name.slice(0, -PNG_EXTENSION.length);
  const parts = base.split(".");
  if (parts.length !== 2 && parts.length !== 3) {
    return null;
  }

  const [id, templateId, encodedName] = parts;
  if (!isValidSessionId(id)) {
    return null;
  }

  if (
    templateId.length === 0 ||
    templateId.length > MAX_TEMPLATE_ID_LENGTH ||
    !THEME_NAME_PATTERN.test(templateId)
  ) {
    return null;
  }

  if (encodedName === undefined) {
    return { id, templateId };
  }

  const decodedName = decodeDrawingName(encodedName);
  return decodedName !== undefined
    ? { id, templateId, name: decodedName }
    : { id, templateId };
}

function isAlreadyExistsError(error: StorageErrorLike): boolean {
  if (error.statusCode === 409 || error.statusCode === "409") {
    return true;
  }
  if (error.status === 409) {
    return true;
  }
  if (
    typeof error.error === "string" &&
    error.error.toLowerCase() === "duplicate"
  ) {
    return true;
  }
  if (
    typeof error.code === "string" &&
    error.code.toLowerCase() === "resourcealreadyexists"
  ) {
    return true;
  }
  return error.message.toLowerCase().includes("already exists");
}

function toThrownError(error: StorageErrorLike, fallback: string): Error {
  if (error instanceof Error) {
    return error;
  }
  return new Error(error.message || fallback);
}

export class SupabaseStore implements DrawingStore {
  private readonly storage: SupabaseStorageClient;

  constructor(storage: SupabaseStorageClient) {
    this.storage = storage;
  }

  async save(d: {
    id: string;
    sessionId: string;
    templateId: string;
    png: Uint8Array;
    name?: string;
  }): Promise<"created" | "exists"> {
    const folder = d.sessionId.toLowerCase();
    const bucket = this.storage.from(TANKS_BUCKET);
    const idPrefix = `${d.id}.`;

    const { data: existingFiles, error: lookupError } = await bucket.list(
      folder,
      {
        limit: ID_LOOKUP_LIMIT,
        search: idPrefix,
      },
    );

    if (lookupError !== null) {
      throw toThrownError(lookupError, "Storage lookup failed");
    }

    if (
      existingFiles !== null &&
      existingFiles.some((item) =>
        item.name.toLowerCase().startsWith(idPrefix.toLowerCase()),
      )
    ) {
      return "exists";
    }

    const cleanedName = cleanName(d.name);
    const fileName =
      cleanedName !== undefined
        ? `${d.id}.${d.templateId}.${encodeDrawingName(cleanedName)}${PNG_EXTENSION}`
        : `${d.id}.${d.templateId}${PNG_EXTENSION}`;
    const path = `${folder}/${fileName}`;

    if (!SAFE_STORAGE_PATH_PATTERN.test(path)) {
      throw new Error("Invalid drawing storage path");
    }

    const { error } = await bucket.upload(path, d.png, {
      contentType: "image/png",
      upsert: false,
    });

    if (error !== null) {
      if (isAlreadyExistsError(error)) {
        return "exists";
      }
      throw toThrownError(error, "Storage upload failed");
    }

    return "created";
  }

  async list(sessionId: string, limit: number): Promise<StoredDrawing[]> {
    if (limit <= 0) {
      return [];
    }

    const folder = sessionId.toLowerCase();
    const bucket = this.storage.from(TANKS_BUCKET);
    const { data, error } = await bucket.list(folder, {
      limit,
      sortBy: { column: "created_at", order: "desc" },
    });

    if (error !== null) {
      throw toThrownError(error, "Storage list failed");
    }

    if (data === null || data.length === 0) {
      return [];
    }

    const candidates: Array<{
      id: string;
      templateId: string;
      name?: string;
      path: string;
      createdAt: string;
    }> = [];

    for (const item of data.slice(0, limit)) {
      const parsed = parseDrawingFileName(item.name);
      if (parsed === null) {
        continue;
      }
      candidates.push({
        id: parsed.id,
        templateId: parsed.templateId,
        ...(parsed.name !== undefined ? { name: parsed.name } : {}),
        path: `${folder}/${item.name}`,
        createdAt: typeof item.created_at === "string" ? item.created_at : "",
      });
    }

    if (candidates.length === 0) {
      return [];
    }

    const ordered = candidates.reverse();
    const paths = ordered.map((item) => item.path);

    const { data: signedData, error: signedError } =
      await bucket.createSignedUrls(paths, SIGNED_URL_TTL_SECONDS);

    if (signedError !== null) {
      throw toThrownError(signedError, "Storage createSignedUrls failed");
    }

    if (signedData === null || signedData.length === 0) {
      return [];
    }

    const signedByPath = new Map<string, string>();
    for (let i = 0; i < signedData.length; i += 1) {
      const entry = signedData[i];
      if (
        (entry.error === null || entry.error === undefined) &&
        typeof entry.signedUrl === "string" &&
        entry.signedUrl.length > 0
      ) {
        const key = entry.path ?? ordered[i]?.path;
        if (key !== undefined) {
          signedByPath.set(key, entry.signedUrl);
        }
      }
    }

    const drawings: StoredDrawing[] = [];
    for (const item of ordered) {
      const imageUrl = signedByPath.get(item.path);
      if (imageUrl === undefined) {
        continue;
      }
      drawings.push({
        id: item.id,
        sessionId: folder,
        templateId: item.templateId,
        imageUrl,
        createdAt: item.createdAt,
        ...(item.name !== undefined ? { name: item.name } : {}),
      });
    }

    return drawings;
  }

  async count(sessionId: string): Promise<number> {
    const folder = sessionId.toLowerCase();
    const { data, error } = await this.storage
      .from(TANKS_BUCKET)
      .list(folder, { limit: COUNT_LIMIT });

    if (error !== null) {
      throw toThrownError(error, "Storage count failed");
    }

    if (!Array.isArray(data)) {
      throw new Error("Storage count unavailable");
    }

    let validCount = 0;
    for (const item of data) {
      if (parseDrawingFileName(item.name) !== null) {
        validCount += 1;
      }
    }

    return validCount;
  }

  async removeOldest(sessionId: string, keep: number): Promise<number> {
    const folder = sessionId.toLowerCase();
    const safeKeep = Number.isFinite(keep) ? Math.max(0, Math.floor(keep)) : 0;
    const bucket = this.storage.from(TANKS_BUCKET);

    const validPaths: string[] = [];
    const seenPaths = new Set<string>();
    let offset = 0;
    let hasMore = true;

    while (hasMore) {
      const { data, error } = await bucket.list(folder, {
        limit: REMOVE_PAGE_SIZE,
        offset,
        sortBy: { column: "created_at", order: "desc" },
      });

      if (error !== null) {
        throw toThrownError(error, "Storage list failed during removeOldest");
      }

      if (data === null || data.length === 0) {
        hasMore = false;
      } else {
        for (const item of data) {
          if (parseDrawingFileName(item.name) === null) {
            continue;
          }
          const fullPath = `${folder}/${item.name}`;
          if (!seenPaths.has(fullPath)) {
            seenPaths.add(fullPath);
            validPaths.push(fullPath);
          }
        }
        if (data.length < REMOVE_PAGE_SIZE) {
          hasMore = false;
        } else {
          offset += data.length;
        }
      }
    }

    if (validPaths.length <= safeKeep) {
      return 0;
    }

    if (typeof bucket.remove !== "function") {
      throw new Error("Storage remove is unavailable");
    }

    const toDelete = validPaths.slice(safeKeep);
    for (let i = 0; i < toDelete.length; i += DELETE_BATCH_SIZE) {
      const batch = toDelete.slice(i, i + DELETE_BATCH_SIZE);
      const { error } = await bucket.remove(batch);
      if (error !== null) {
        throw toThrownError(error, "Storage remove failed");
      }
    }

    return toDelete.length;
  }
}

export function createSupabaseStore(
  storage: SupabaseStorageClient,
): SupabaseStore {
  return new SupabaseStore(storage);
}
