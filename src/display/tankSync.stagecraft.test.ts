import { describe, expect, it, vi } from "vitest";
import type { AddDrawingOptions } from "../shared/testHooks";
import type { DrawingTransport } from "../shared/transport";
import type { Drawing } from "../shared/types";
import { EXISTING_SPREAD_SECONDS } from "./stagecraft";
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

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

describe("DisplayTankSync stagecraft integration", () => {
  it("marks listed drawings as existing with spread fade delays and subscribed drawings as live", async () => {
    let onLive: ((d: Drawing) => void) | null = null;
    const listedDrawings = [
      makeDrawing("old-1", SESSION_A, "2026-12-22T00:00:01.000Z"),
      makeDrawing("old-2", SESSION_A, "2026-12-22T00:00:02.000Z"),
      makeDrawing("old-3", SESSION_A, "2026-12-22T00:00:03.000Z"),
    ];

    const transport: DrawingTransport = {
      submit: async () => {
        throw new Error("unused");
      },
      subscribe: (_sessionId, cb) => {
        onLive = cb;
        return () => {
          // noop
        };
      },
      list: async () => listedDrawings,
    };

    const calls: Array<{ id: string; options?: AddDrawingOptions }> = [];
    const clearForNewTank = vi.fn();
    const clear = vi.fn();

    const target: TankDrawingTarget = {
      async addDrawing(drawing, options) {
        calls.push({ id: drawing.id, options });
      },
      clear,
      clearForNewTank,
    };

    const sync = new DisplayTankSync(() => transport);
    sync.attachTarget(target);
    sync.connect(SESSION_A);

    await flushMicrotasks();

    expect(clear).toHaveBeenCalledTimes(1);
    expect(clearForNewTank).not.toHaveBeenCalled();

    expect(calls.map((c) => c.id)).toEqual(["old-1", "old-2", "old-3"]);
    expect(calls.every((c) => c.options?.arrival === "existing")).toBe(true);
    expect(calls[0].options?.fadeDelay).toBe(0);
    expect(calls[1].options?.fadeDelay).toBeCloseTo(
      EXISTING_SPREAD_SECONDS / 2,
      6,
    );
    expect(calls[2].options?.fadeDelay).toBeCloseTo(EXISTING_SPREAD_SECONDS, 6);

    const deliverLive = onLive as ((d: Drawing) => void) | null;
    if (!deliverLive) {
      throw new Error("Expected subscribe callback");
    }
    deliverLive(makeDrawing("live-1", SESSION_A, "2026-12-22T00:00:05.000Z"));

    expect(calls[3]).toEqual({
      id: "live-1",
      options: { arrival: "live" },
    });

    // Switching with { newTank: true } uses clearForNewTank().
    sync.connect(SESSION_B, { newTank: true });
    expect(clearForNewTank).toHaveBeenCalledTimes(1);
    expect(clear).toHaveBeenCalledTimes(1);

    sync.dispose();
  });

  it("keeps live arrival kind when a live drawing arrives before target attaches and also appears in list()", async () => {
    let onLive: ((d: Drawing) => void) | null = null;
    const shared = makeDrawing("shared-1", SESSION_A, "2026-12-22T00:00:03.000Z");
    const older = makeDrawing("older-1", SESSION_A, "2026-12-22T00:00:01.000Z");

    const transport: DrawingTransport = {
      submit: async () => {
        throw new Error("unused");
      },
      subscribe: (_sessionId, cb) => {
        onLive = cb;
        return () => {
          // noop
        };
      },
      list: async () => [older, shared],
    };

    const sync = new DisplayTankSync(() => transport);
    sync.connect(SESSION_A);

    const deliverLive = onLive as ((d: Drawing) => void) | null;
    if (!deliverLive) {
      throw new Error("Expected subscribe callback");
    }
    deliverLive(shared);
    await flushMicrotasks();

    const calls: Array<{ id: string; options?: AddDrawingOptions }> = [];
    sync.attachTarget({
      async addDrawing(drawing, options) {
        calls.push({ id: drawing.id, options });
      },
      clear() {
        // noop
      },
    });

    expect(calls).toEqual([
      { id: "older-1", options: { arrival: "existing", fadeDelay: 0 } },
      { id: "shared-1", options: { arrival: "live" } },
    ]);

    sync.dispose();
  });
});
