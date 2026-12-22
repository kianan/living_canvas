import { TANKS_BUCKET, type StorageErrorLike } from "./supabaseStore.js";

const PAGE_SIZE = 100;
const DELETE_BATCH_SIZE = 100;
const DEFAULT_MAX_AGE_HOURS = 48;
const MS_PER_HOUR = 60 * 60 * 1000;
const EMPTY_FOLDER_PLACEHOLDER = ".emptyFolderPlaceholder";

export interface CleanupStorageListItem {
  name: string;
  id?: string | null;
  created_at?: string | null;
}

export interface CleanupStorageBucket {
  list(
    path?: string,
    options?: {
      limit?: number;
      offset?: number;
      sortBy?: {
        column?: "name" | "created_at";
        order?: "asc" | "desc";
      };
    },
  ): Promise<{
    data: ReadonlyArray<CleanupStorageListItem> | null;
    error: StorageErrorLike | null;
  }>;
  remove(paths: string[]): Promise<{
    data: unknown;
    error: StorageErrorLike | null;
  }>;
}

export interface CleanupStorageClient {
  from(bucketId: string): CleanupStorageBucket;
}

export interface CleanUpOptions {
  storage: CleanupStorageClient;
  now?: Date | number;
  maxAgeHours?: number;
}

export interface CleanUpResult {
  tanks: number;
  deleted: number;
  failed: number;
}

function toThrownError(error: StorageErrorLike, fallback: string): Error {
  if (error instanceof Error) {
    return error;
  }
  return new Error(error.message || fallback);
}

function parseCreatedAtMs(value: unknown): number | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) {
    return null;
  }
  return parsed;
}

function resolveNowMs(now: Date | number | undefined): number {
  if (now === undefined) {
    return Date.now();
  }
  const ms = now instanceof Date ? now.getTime() : now;
  if (!Number.isFinite(ms)) {
    throw new RangeError("Invalid now timestamp");
  }
  return ms;
}

async function listAllPages(
  bucket: CleanupStorageBucket,
  path: string,
): Promise<CleanupStorageListItem[]> {
  const items: CleanupStorageListItem[] = [];
  let offset = 0;
  let hasMore = true;

  while (hasMore) {
    const { data, error } = await bucket.list(path, {
      limit: PAGE_SIZE,
      offset,
      sortBy: { column: "name", order: "asc" },
    });

    if (error !== null) {
      throw toThrownError(error, `Storage list failed for "${path}"`);
    }

    if (data === null || data.length === 0) {
      hasMore = false;
    } else {
      items.push(...data);
      if (data.length < PAGE_SIZE) {
        hasMore = false;
      } else {
        offset += data.length;
      }
    }
  }

  return items;
}

export async function cleanUp({
  storage,
  now,
  maxAgeHours = DEFAULT_MAX_AGE_HOURS,
}: CleanUpOptions): Promise<CleanUpResult> {
  if (!Number.isFinite(maxAgeHours)) {
    throw new RangeError("Invalid maxAgeHours");
  }

  const nowMs = resolveNowMs(now);
  const cutoffMs = nowMs - maxAgeHours * MS_PER_HOUR;
  const bucket = storage.from(TANKS_BUCKET);

  const rootItems = await listAllPages(bucket, "");
  const tankNames: string[] = [];
  const seenTanks = new Set<string>();

  for (const entry of rootItems) {
    const name = entry.name.replace(/\/+$/, "");
    if (name.length === 0 || name === EMPTY_FOLDER_PLACEHOLDER) {
      continue;
    }
    if (!seenTanks.has(name)) {
      seenTanks.add(name);
      tankNames.push(name);
    }
  }

  let deleted = 0;
  let failed = 0;

  for (const tank of tankNames) {
    try {
      const files = await listAllPages(bucket, tank);
      const pathsToDelete: string[] = [];
      const seenPaths = new Set<string>();

      for (const file of files) {
        if (file.name.length === 0) {
          continue;
        }
        const createdAtMs = parseCreatedAtMs(file.created_at);
        if (createdAtMs === null) {
          continue;
        }
        if (createdAtMs < cutoffMs) {
          const fullPath = `${tank}/${file.name}`;
          if (!seenPaths.has(fullPath)) {
            seenPaths.add(fullPath);
            pathsToDelete.push(fullPath);
          }
        }
      }

      for (let i = 0; i < pathsToDelete.length; i += DELETE_BATCH_SIZE) {
        const batch = pathsToDelete.slice(i, i + DELETE_BATCH_SIZE);
        const { error } = await bucket.remove(batch);
        if (error !== null) {
          throw toThrownError(error, `Storage remove failed for tank "${tank}"`);
        }
        deleted += batch.length;
      }
    } catch {
      failed += 1;
    }
  }

  return {
    tanks: tankNames.length,
    deleted,
    failed,
  };
}
