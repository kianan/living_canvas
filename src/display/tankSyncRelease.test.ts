import { describe, expect, it, vi } from "vitest";
import type { DrawingTransport } from "../shared/transport";
import type { Drawing } from "../shared/types";
import { createReleasedStore } from "./releasedStore";
import type { SettingsStorage } from "./settings";
import { DisplayTankSync, type TankDrawingTarget } from "./tankSync";

const SESSION_A = "11111111-1111-4111-8111-111111111111";

function createMemoryStorage(): SettingsStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

function makeDrawing(id: string, createdAt: string): Drawing {
  return {
    id,
    sessionId: SESSION_A,
    templateId: "fish-basic",
    imageUrl: "data:image/png;base64,AAAA",
    createdAt,
  };
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

describe("DisplayTankSync with releasedStore", () => {
  it("never re-adds remembered released drawings on list, live check, or reconnect", async () => {
    const storage = createMemoryStorage();
    const releasedStore = createReleasedStore({ storage });
    releasedStore.add(SESSION_A, ["fish-old-1"]);

    let liveCallback: ((d: Drawing) => void) | null = null;
    const d1 = makeDrawing("fish-old-1", "2026-12-23T00:00:01.000Z");
    const d2 = makeDrawing("fish-live-2", "2026-12-23T00:00:02.000Z");

    const transport: DrawingTransport = {
      submit: async () => {
        throw new Error("not used");
      },
      subscribe: (_sessionId, onDrawing) => {
        liveCallback = onDrawing;
        return () => undefined;
      },
      list: async () => [d1, d2],
    };

    const added: string[] = [];
    const target: TankDrawingTarget = {
      async addDrawing(drawing) {
        added.push(drawing.id);
      },
      clear() {
        added.length = 0;
      },
    };

    const sync = new DisplayTankSync(() => transport, releasedStore);
    sync.attachTarget(target);
    sync.connect(SESSION_A);
    await flushMicrotasks();

    expect(added).toEqual(["fish-live-2"]);

    // Even if a live check re-emits fish-old-1, it is ignored.
    const deliverLive = liveCallback as ((d: Drawing) => void) | null;
    deliverLive?.(d1);
    expect(added).toEqual(["fish-live-2"]);

    // Recording fish-live-2 as released keeps it away after a reconnect/reload.
    sync.recordReleased(["fish-live-2"]);
    sync.dispose();

    const reloadedStore = createReleasedStore({ storage });
    const reloadedSync = new DisplayTankSync(() => transport, reloadedStore);
    added.length = 0;
    reloadedSync.attachTarget(target);
    reloadedSync.connect(SESSION_A);
    await flushMicrotasks();

    expect(added).toEqual([]);
    reloadedSync.dispose();
  });

  it("clearCurrentTank clears active and loading drawings, remembers them, and keeps receiving new drawings", async () => {
    const storage = createMemoryStorage();
    const releasedStore = createReleasedStore({ storage });
    const unsub = vi.fn();
    let liveCallback: ((d: Drawing) => void) | null = null;

    const d1 = makeDrawing("fish-1", "2026-12-23T00:00:01.000Z");
    const d2 = makeDrawing("fish-2", "2026-12-23T00:00:02.000Z");
    const d3 = makeDrawing("fish-3", "2026-12-23T00:00:03.000Z");
    const serverDrawings = [d1, d2];

    const transport: DrawingTransport = {
      submit: async () => {
        throw new Error("not used");
      },
      subscribe: (_sessionId, onDrawing) => {
        liveCallback = onDrawing;
        return unsub;
      },
      list: async () => [...serverDrawings],
    };

    const activeIds: string[] = [];
    const target: TankDrawingTarget = {
      async addDrawing(drawing) {
        activeIds.push(drawing.id);
      },
      clear() {
        activeIds.length = 0;
      },
      clearAllKeepingTank() {
        const cleared = [...activeIds, "fish-still-loading"];
        activeIds.length = 0;
        return cleared;
      },
    };

    const sync = new DisplayTankSync(() => transport, releasedStore);
    sync.attachTarget(target);
    sync.connect(SESSION_A);
    await flushMicrotasks();

    expect(activeIds).toEqual(["fish-1", "fish-2"]);

    sync.clearCurrentTank();
    expect(activeIds).toEqual([]);
    expect(unsub).not.toHaveBeenCalled();
    expect(releasedStore.has(SESSION_A, "fish-1")).toBe(true);
    expect(releasedStore.has(SESSION_A, "fish-2")).toBe(true);
    expect(releasedStore.has(SESSION_A, "fish-still-loading")).toBe(true);

    // A new drawing sent afterwards to the same tank still arrives.
    serverDrawings.push(d3);
    const deliverLive = liveCallback as ((d: Drawing) => void) | null;
    deliverLive?.(d3);
    expect(activeIds).toEqual(["fish-3"]);

    sync.dispose();

    // After a reload, only fish-3 appears.
    const reloadedSync = new DisplayTankSync(
      () => transport,
      createReleasedStore({ storage }),
    );
    activeIds.length = 0;
    reloadedSync.attachTarget(target);
    reloadedSync.connect(SESSION_A);
    await flushMicrotasks();

    expect(activeIds).toEqual(["fish-3"]);
    reloadedSync.dispose();
  });
});
