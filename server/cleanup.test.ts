import { describe, expect, it } from "vitest";
import {
  cleanUp,
  type CleanupStorageBucket,
  type CleanupStorageClient,
  type CleanupStorageListItem,
} from "./cleanup.js";
import { TANKS_BUCKET, type StorageErrorLike } from "./supabaseStore.js";

const NOW = new Date("2026-12-22T19:00:00.000Z");
const MS_PER_HOUR = 60 * 60 * 1000;

function hoursAgoIso(hours: number, base = NOW): string {
  return new Date(base.getTime() - hours * MS_PER_HOUR).toISOString();
}

interface FakeFileRecord {
  created_at?: string | null;
}

interface ListCall {
  bucket: string;
  path: string;
  limit: number;
  offset: number;
}

interface RemoveCall {
  bucket: string;
  paths: string[];
}

interface FakeStorageOptions {
  failListForTank?: Record<string, StorageErrorLike | Error>;
  failRemoveForTank?: Record<string, StorageErrorLike | Error>;
  keepEmptyTanks?: boolean;
}

function createFakeCleanupStorage(
  initial: Record<string, Record<string, FakeFileRecord>>,
  options: FakeStorageOptions = {},
): {
  storage: CleanupStorageClient;
  tanks: Map<string, Map<string, FakeFileRecord>>;
  listCalls: ListCall[];
  removeCalls: RemoveCall[];
  events: string[];
} {
  const tanks = new Map<string, Map<string, FakeFileRecord>>();
  for (const [tankName, files] of Object.entries(initial)) {
    const fileMap = new Map<string, FakeFileRecord>();
    for (const [fileName, meta] of Object.entries(files)) {
      fileMap.set(fileName, { ...meta });
    }
    tanks.set(tankName, fileMap);
  }

  const listCalls: ListCall[] = [];
  const removeCalls: RemoveCall[] = [];
  const events: string[] = [];

  const storage: CleanupStorageClient = {
    from(bucket: string): CleanupStorageBucket {
      return {
        async list(path = "", listOptions) {
          const limit = listOptions?.limit ?? 100;
          const offset = listOptions?.offset ?? 0;
          listCalls.push({ bucket, path, limit, offset });
          events.push(`list:${path}:${offset}`);

          const injected = options.failListForTank?.[path];
          if (injected !== undefined) {
            if (injected instanceof Error) {
              throw injected;
            }
            return { data: null, error: injected };
          }

          if (path === "") {
            const names = Array.from(tanks.keys())
              .filter(
                (name) =>
                  options.keepEmptyTanks === true ||
                  (tanks.get(name)?.size ?? 0) > 0,
              )
              .sort();
            const page: CleanupStorageListItem[] = names
              .slice(offset, offset + limit)
              .map((name) => ({ name, id: null, created_at: null }));
            return { data: page, error: null };
          }

          const files = tanks.get(path);
          if (files === undefined) {
            return { data: [], error: null };
          }

          const names = Array.from(files.keys()).sort();
          const page: CleanupStorageListItem[] = names
            .slice(offset, offset + limit)
            .map((name) => ({
              name,
              id: `${path}/${name}`,
              created_at: files.get(name)?.created_at,
            }));
          return { data: page, error: null };
        },

        async remove(paths: string[]) {
          removeCalls.push({ bucket, paths: [...paths] });
          const tankPrefix = paths[0]?.split("/", 1)[0] ?? "";
          events.push(`remove:${tankPrefix}:${paths.length}`);

          const injected = options.failRemoveForTank?.[tankPrefix];
          if (injected !== undefined) {
            if (injected instanceof Error) {
              throw injected;
            }
            return { data: null, error: injected };
          }

          for (const fullPath of paths) {
            const slash = fullPath.indexOf("/");
            if (slash === -1) {
              continue;
            }
            const tank = fullPath.slice(0, slash);
            const fileName = fullPath.slice(slash + 1);
            tanks.get(tank)?.delete(fileName);
          }

          return {
            data: paths.map((p) => ({ name: p })),
            error: null,
          };
        },
      };
    },
  };

  return { storage, tanks, listCalls, removeCalls, events };
}

describe("cleanUp", () => {
  it("keeps 47 h old files, deletes 49 h old files, and removes only old files in a mixed tank", async () => {
    const fake = createFakeCleanupStorage({
      "tank-keep": {
        "fresh-47h.png": { created_at: hoursAgoIso(47) },
        "boundary-48h.png": { created_at: hoursAgoIso(48) },
      },
      "tank-delete": {
        "old-49h.png": { created_at: hoursAgoIso(49) },
      },
      "tank-mixed": {
        "keep-1h.png": { created_at: hoursAgoIso(1) },
        "keep-47h.png": { created_at: hoursAgoIso(47) },
        "delete-49h.png": { created_at: hoursAgoIso(49) },
        "delete-96h.png": { created_at: hoursAgoIso(96) },
        "keep-missing-date.png": {},
        "keep-null-date.png": { created_at: null },
        "keep-empty-date.png": { created_at: "" },
        "keep-bad-date.png": { created_at: "not-a-readable-date" },
      },
    });

    const result = await cleanUp({ storage: fake.storage, now: NOW });

    expect(result).toEqual({
      tanks: 3,
      deleted: 3,
      failed: 0,
    });

    expect(fake.listCalls.every((c) => c.bucket === TANKS_BUCKET)).toBe(true);
    expect(fake.removeCalls.every((c) => c.bucket === TANKS_BUCKET)).toBe(true);

    expect(Array.from(fake.tanks.get("tank-keep")?.keys() ?? []).sort()).toEqual(
      ["boundary-48h.png", "fresh-47h.png"],
    );
    expect(Array.from(fake.tanks.get("tank-delete")?.keys() ?? [])).toEqual([]);
    expect(
      Array.from(fake.tanks.get("tank-mixed")?.keys() ?? []).sort(),
    ).toEqual([
      "keep-1h.png",
      "keep-47h.png",
      "keep-bad-date.png",
      "keep-empty-date.png",
      "keep-missing-date.png",
      "keep-null-date.png",
    ]);
  });

  it("supports a custom maxAgeHours limit", async () => {
    const fake = createFakeCleanupStorage({
      "tank-a": {
        "keep-23h.png": { created_at: hoursAgoIso(23) },
        "delete-25h.png": { created_at: hoursAgoIso(25) },
      },
    });

    const result = await cleanUp({
      storage: fake.storage,
      now: NOW,
      maxAgeHours: 24,
    });

    expect(result).toEqual({ tanks: 1, deleted: 1, failed: 0 });
    expect(Array.from(fake.tanks.get("tank-a")?.keys() ?? [])).toEqual([
      "keep-23h.png",
    ]);
  });

  it("handles 250 tanks across pages without deleting shifting the root pages", async () => {
    const initial: Record<string, Record<string, FakeFileRecord>> = {};
    for (let i = 0; i < 250; i += 1) {
      const tankName = `tank-${String(i).padStart(3, "0")}`;
      initial[tankName] = {
        "old.png": { created_at: hoursAgoIso(50) },
      };
    }

    const fake = createFakeCleanupStorage(initial);
    const result = await cleanUp({ storage: fake.storage, now: NOW });

    expect(result).toEqual({
      tanks: 250,
      deleted: 250,
      failed: 0,
    });

    const rootLists = fake.listCalls.filter((c) => c.path === "");
    expect(rootLists.map((c) => c.offset)).toEqual([0, 100, 200]);

    const firstRemoveIndex = fake.events.findIndex((e) =>
      e.startsWith("remove:"),
    );
    const lastRootListIndex = fake.events.reduce(
      (last, e, idx) => (e.startsWith("list::") ? idx : last),
      -1,
    );
    expect(lastRootListIndex).toBeLessThan(firstRemoveIndex);

    for (const call of fake.removeCalls) {
      expect(call.paths.length).toBeGreaterThan(0);
      expect(call.paths.length).toBeLessThanOrEqual(100);
    }

    for (const files of fake.tanks.values()) {
      expect(files.size).toBe(0);
    }
  });

  it("handles a tank with 250 old files, collecting all pages before deleting in batches of at most 100", async () => {
    const files: Record<string, FakeFileRecord> = {};
    for (let i = 0; i < 250; i += 1) {
      files[`old-${String(i).padStart(3, "0")}.png`] = {
        created_at: hoursAgoIso(60),
      };
    }
    for (let i = 0; i < 5; i += 1) {
      files[`keep-${String(i).padStart(2, "0")}.png`] = {
        created_at: hoursAgoIso(12),
      };
    }

    const fake = createFakeCleanupStorage({ "big-tank": files });
    const result = await cleanUp({ storage: fake.storage, now: NOW });

    expect(result).toEqual({
      tanks: 1,
      deleted: 250,
      failed: 0,
    });

    const tankLists = fake.listCalls.filter((c) => c.path === "big-tank");
    expect(tankLists.map((c) => c.offset)).toEqual([0, 100, 200]);

    const lastTankListIndex = fake.events.reduce(
      (last, e, idx) => (e.startsWith("list:big-tank:") ? idx : last),
      -1,
    );
    const firstRemoveIndex = fake.events.findIndex((e) =>
      e.startsWith("remove:big-tank:"),
    );
    expect(lastTankListIndex).toBeLessThan(firstRemoveIndex);

    expect(fake.removeCalls.map((c) => c.paths.length)).toEqual([100, 100, 50]);
    for (const call of fake.removeCalls) {
      expect(call.paths.length).toBeLessThanOrEqual(100);
    }

    expect(Array.from(fake.tanks.get("big-tank")?.keys() ?? []).sort()).toEqual(
      [
        "keep-00.png",
        "keep-01.png",
        "keep-02.png",
        "keep-03.png",
        "keep-04.png",
      ],
    );
  });

  it("counts a failing tank without stopping the remaining tanks (both list and remove errors)", async () => {
    const fake = createFakeCleanupStorage(
      {
        "tank-1": { "old-1.png": { created_at: hoursAgoIso(50) } },
        "tank-2-list-err": { "old-2.png": { created_at: hoursAgoIso(50) } },
        "tank-3-remove-err": { "old-3.png": { created_at: hoursAgoIso(50) } },
        "tank-4-throws": { "old-4.png": { created_at: hoursAgoIso(50) } },
        "tank-5": { "old-5.png": { created_at: hoursAgoIso(50) } },
      },
      {
        failListForTank: {
          "tank-2-list-err": { message: "list failed" },
        },
        failRemoveForTank: {
          "tank-3-remove-err": { message: "remove failed" },
          "tank-4-throws": new Error("unexpected network error"),
        },
      },
    );

    const result = await cleanUp({ storage: fake.storage, now: NOW });

    expect(result).toEqual({
      tanks: 5,
      deleted: 2,
      failed: 3,
    });

    expect(fake.tanks.get("tank-1")?.size).toBe(0);
    expect(fake.tanks.get("tank-5")?.size).toBe(0);
    expect(fake.tanks.get("tank-2-list-err")?.size).toBe(1);
    expect(fake.tanks.get("tank-3-remove-err")?.size).toBe(1);
    expect(fake.tanks.get("tank-4-throws")?.size).toBe(1);
  });

  it("is harmless when run twice in a row", async () => {
    const fake = createFakeCleanupStorage(
      {
        "tank-mixed": {
          "old.png": { created_at: hoursAgoIso(72) },
          "fresh.png": { created_at: hoursAgoIso(10) },
        },
        "tank-all-old": {
          "old-a.png": { created_at: hoursAgoIso(50) },
          "old-b.png": { created_at: hoursAgoIso(51) },
        },
      },
      { keepEmptyTanks: false },
    );

    const first = await cleanUp({ storage: fake.storage, now: NOW });
    expect(first).toEqual({ tanks: 2, deleted: 3, failed: 0 });
    expect(fake.removeCalls).toHaveLength(2);

    const second = await cleanUp({ storage: fake.storage, now: NOW });
    expect(second).toEqual({ tanks: 1, deleted: 0, failed: 0 });
    expect(fake.removeCalls).toHaveLength(2);
    expect(Array.from(fake.tanks.get("tank-mixed")?.keys() ?? [])).toEqual([
      "fresh.png",
    ]);
  });
});
