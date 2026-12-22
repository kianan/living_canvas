import { describe, expect, it, vi } from "vitest";
import type { DrawingTransport } from "../shared/transport";
import type { Drawing } from "../shared/types";
import { DisplayTankSync, type TankDrawingTarget } from "./tankSync";

const SESSION_A = "11111111-1111-4111-8111-111111111111";
const SESSION_B = "22222222-2222-4222-8222-222222222222";

function makeDrawing(
  id: string,
  sessionId: string,
  createdAt: string,
): Drawing {
  return {
    id,
    sessionId,
    templateId: "fish-basic",
    imageUrl: "data:image/png;base64,AAAA",
    createdAt,
  };
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function createMockTarget(): {
  target: TankDrawingTarget;
  added: Drawing[];
  clearCount: () => number;
} {
  const added: Drawing[] = [];
  let clears = 0;
  const seenIds = new Set<string>();

  const target: TankDrawingTarget = {
    async addDrawing(drawing: Drawing): Promise<void> {
      if (seenIds.has(drawing.id)) {
        return;
      }
      seenIds.add(drawing.id);
      added.push(drawing);
    },
    clear(): void {
      clears += 1;
      added.length = 0;
      seenIds.clear();
    },
  };

  return {
    target,
    added,
    clearCount: () => clears,
  };
}

describe("DisplayTankSync", () => {
  it("subscribes before calling list and adds listed drawings oldest first", async () => {
    const callOrder: string[] = [];
    const listDeferred = createDeferred<Drawing[]>();
    let liveCallback: ((d: Drawing) => void) | null = null;

    const transport: DrawingTransport = {
      submit: async () => {
        throw new Error("not used");
      },
      subscribe: (sessionId, onDrawing) => {
        expect(sessionId).toBe(SESSION_A);
        callOrder.push("subscribe");
        liveCallback = onDrawing;
        return () => {
          callOrder.push("unsubscribe");
        };
      },
      list: (sessionId) => {
        expect(sessionId).toBe(SESSION_A);
        callOrder.push("list");
        return listDeferred.promise;
      },
    };

    const { target, added } = createMockTarget();
    const sync = new DisplayTankSync(() => transport);
    sync.attachTarget(target);
    sync.connect(SESSION_A);

    expect(callOrder).toEqual(["subscribe", "list"]);

    // A live drawing arrives while list() is still in flight.
    const liveDrawing = makeDrawing(
      "fish-live",
      SESSION_A,
      "2026-12-22T00:00:03.000Z",
    );
    const deliverLive = liveCallback as ((d: Drawing) => void) | null;
    if (!deliverLive) {
      throw new Error("Expected subscribe callback to be registered");
    }
    deliverLive(liveDrawing);
    expect(added.map((d) => d.id)).toEqual(["fish-live"]);

    // list() resolves out of order and also includes the live drawing.
    listDeferred.resolve([
      makeDrawing("fish-2", SESSION_A, "2026-12-22T00:00:02.000Z"),
      liveDrawing,
      makeDrawing("fish-1", SESSION_A, "2026-12-22T00:00:01.000Z"),
    ]);

    await flushMicrotasks();

    // Listed drawings are added oldest first; duplicate fish-live is ignored by target.
    expect(added.map((d) => d.id)).toEqual(["fish-live", "fish-1", "fish-2"]);

    sync.dispose();
  });

  it("unsubscribes, clears the scene, and ignores stale results when switching tanks", async () => {
    const listA = createDeferred<Drawing[]>();
    const listB = createDeferred<Drawing[]>();
    const unsubA = vi.fn();
    const unsubB = vi.fn();
    const listeners = new Map<string, (d: Drawing) => void>();

    const transport: DrawingTransport = {
      submit: async () => {
        throw new Error("not used");
      },
      subscribe: (sessionId, onDrawing) => {
        listeners.set(sessionId, onDrawing);
        return sessionId === SESSION_A ? unsubA : unsubB;
      },
      list: (sessionId) =>
        sessionId === SESSION_A ? listA.promise : listB.promise,
    };

    const { target, added, clearCount } = createMockTarget();
    const sync = new DisplayTankSync(() => transport);
    sync.attachTarget(target);

    sync.connect(SESSION_A);
    listeners.get(SESSION_A)?.(
      makeDrawing("old-1", SESSION_A, "2026-12-22T00:00:01.000Z"),
    );
    expect(added.map((d) => d.id)).toEqual(["old-1"]);

    // Switch to tank B before tank A's list resolves.
    sync.connect(SESSION_B);

    expect(unsubA).toHaveBeenCalledTimes(1);
    expect(clearCount()).toBe(2);
    expect(added).toEqual([]);

    // Late results from tank A (both list and a rogue live callback) must be ignored.
    listA.resolve([
      makeDrawing("old-list", SESSION_A, "2026-12-22T00:00:00.000Z"),
    ]);
    listeners.get(SESSION_A)?.(
      makeDrawing("old-live", SESSION_A, "2026-12-22T00:00:02.000Z"),
    );

    await flushMicrotasks();
    expect(added).toEqual([]);

    // Results for tank B appear in oldest-first order.
    listB.resolve([
      makeDrawing("new-2", SESSION_B, "2026-12-22T00:00:05.000Z"),
      makeDrawing("new-1", SESSION_B, "2026-12-22T00:00:04.000Z"),
    ]);
    await flushMicrotasks();
    expect(added.map((d) => d.id)).toEqual(["new-1", "new-2"]);

    listeners.get(SESSION_B)?.(
      makeDrawing("new-3", SESSION_B, "2026-12-22T00:00:06.000Z"),
    );
    expect(added.map((d) => d.id)).toEqual(["new-1", "new-2", "new-3"]);

    sync.dispose();
    expect(unsubB).toHaveBeenCalledTimes(1);
  });

  it("keeps running and delivers live drawings when list rejects", async () => {
    let liveCallback: ((d: Drawing) => void) | null = null;

    const transport: DrawingTransport = {
      submit: async () => {
        throw new Error("not used");
      },
      subscribe: (sessionId, onDrawing) => {
        expect(sessionId).toBe(SESSION_A);
        liveCallback = onDrawing;
        return () => {
          // noop
        };
      },
      list: () => Promise.reject(new Error("IndexedDB unavailable")),
    };

    const { target, added } = createMockTarget();
    const sync = new DisplayTankSync(() => transport);
    sync.attachTarget(target);
    sync.connect(SESSION_A);

    await flushMicrotasks();

    const deliverLive = liveCallback as ((d: Drawing) => void) | null;
    if (!deliverLive) {
      throw new Error("Expected subscribe callback to be registered");
    }
    deliverLive(
      makeDrawing("live-after-error", SESSION_A, "2026-12-22T00:00:10.000Z"),
    );

    expect(added.map((d) => d.id)).toEqual(["live-after-error"]);

    sync.dispose();
  });

  it("buffers drawings arriving before target attaches and flushes listed drawings oldest first", async () => {
    const listDeferred = createDeferred<Drawing[]>();
    let liveCallback: ((d: Drawing) => void) | null = null;

    const transport: DrawingTransport = {
      submit: async () => {
        throw new Error("not used");
      },
      subscribe: (sessionId, onDrawing) => {
        expect(sessionId).toBe(SESSION_A);
        liveCallback = onDrawing;
        return () => {
          // noop
        };
      },
      list: () => listDeferred.promise,
    };

    const sync = new DisplayTankSync(() => transport);
    sync.connect(SESSION_A);

    const deliverLive = liveCallback as ((d: Drawing) => void) | null;
    if (!deliverLive) {
      throw new Error("Expected subscribe callback to be registered");
    }
    deliverLive(makeDrawing("live-1", SESSION_A, "2026-12-22T00:00:03.000Z"));
    listDeferred.resolve([
      makeDrawing("listed-2", SESSION_A, "2026-12-22T00:00:02.000Z"),
      makeDrawing("listed-1", SESSION_A, "2026-12-22T00:00:01.000Z"),
    ]);

    await flushMicrotasks();

    const { target, added } = createMockTarget();
    sync.attachTarget(target);

    expect(added.map((d) => d.id)).toEqual(["listed-1", "listed-2", "live-1"]);

    sync.dispose();
  });
});
