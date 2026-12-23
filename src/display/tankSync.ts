import type { AddDrawingOptions } from "../shared/testHooks";
import type { DrawingTransport } from "../shared/transport";
import type { Drawing } from "../shared/types";
import type { ReleasedStore } from "./releasedStore";
import { computeExistingFadeDelays } from "./stagecraft";

export interface TankDrawingTarget {
  addDrawing(drawing: Drawing, options?: AddDrawingOptions): Promise<void>;
  clear(): void;
  clearForNewTank?(): void;
  clearAllKeepingTank?(): string[];
}

export interface ConnectTankOptions {
  readonly newTank?: boolean;
}

function sortOldestFirst(drawings: readonly Drawing[]): Drawing[] {
  return [...drawings].sort((a, b) => {
    if (a.createdAt < b.createdAt) {
      return -1;
    }
    if (a.createdAt > b.createdAt) {
      return 1;
    }
    return 0;
  });
}

function safeAddDrawing(
  target: TankDrawingTarget,
  drawing: Drawing,
  options?: AddDrawingOptions,
): void {
  try {
    void target.addDrawing(drawing, options).catch(() => {
      // Keep the display running if adding an individual drawing fails.
    });
  } catch {
    // Keep the display running if adding an individual drawing throws synchronously.
  }
}

function addListedDrawings(
  target: TankDrawingTarget,
  drawings: readonly Drawing[],
): void {
  const delays = computeExistingFadeDelays(drawings.length);
  for (let i = 0; i < drawings.length; i += 1) {
    safeAddDrawing(target, drawings[i], {
      arrival: "existing",
      fadeDelay: delays[i],
    });
  }
}

export class DisplayTankSync {
  private readonly getTransport: () => DrawingTransport;
  private readonly releasedStore?: ReleasedStore;
  private target: TankDrawingTarget | null = null;
  private targetUnavailable = false;
  private unsubscribe: (() => void) | null = null;
  private currentSessionId: string | null = null;
  private connectionGeneration = 0;
  private listGeneration = 0;
  private readonly postClearLiveIds = new Set<string>();
  private pendingListDrawings: Drawing[] | null = null;
  private pendingLiveDrawings: Drawing[] = [];
  private disposed = false;

  constructor(
    getTransport: () => DrawingTransport,
    releasedStore?: ReleasedStore,
  ) {
    this.getTransport = getTransport;
    this.releasedStore = releasedStore;
  }

  public attachTarget(target: TankDrawingTarget | null): void {
    if (this.disposed) {
      return;
    }

    if (!target) {
      this.target = null;
      this.targetUnavailable = true;
      this.pendingListDrawings = null;
      this.pendingLiveDrawings = [];
      return;
    }

    this.target = target;
    this.targetUnavailable = false;

    const listed = (this.pendingListDrawings ?? []).filter(
      (drawing) => !this.isReleased(drawing.sessionId, drawing.id),
    );
    const live = this.pendingLiveDrawings.filter(
      (drawing) => !this.isReleased(drawing.sessionId, drawing.id),
    );
    this.pendingListDrawings = null;
    this.pendingLiveDrawings = [];

    const liveIds = new Set(live.map((drawing) => drawing.id));
    const existingOnly = listed.filter((drawing) => !liveIds.has(drawing.id));

    addListedDrawings(target, existingOnly);
    for (const drawing of live) {
      safeAddDrawing(target, drawing, { arrival: "live" });
    }
  }

  public recordReleased(ids: readonly string[]): void {
    if (this.disposed || !this.currentSessionId || ids.length === 0) {
      return;
    }
    this.releasedStore?.add(this.currentSessionId, ids);
  }

  public clearCurrentTank(): void {
    if (this.disposed) {
      return;
    }

    this.listGeneration += 1;
    this.postClearLiveIds.clear();

    const clearedIds: string[] = [];
    if (this.pendingListDrawings) {
      for (const drawing of this.pendingListDrawings) {
        clearedIds.push(drawing.id);
      }
      this.pendingListDrawings = null;
    }
    if (this.pendingLiveDrawings.length > 0) {
      for (const drawing of this.pendingLiveDrawings) {
        clearedIds.push(drawing.id);
      }
      this.pendingLiveDrawings = [];
    }

    if (this.target) {
      if (this.target.clearAllKeepingTank) {
        clearedIds.push(...this.target.clearAllKeepingTank());
      } else if (this.target.clearForNewTank) {
        this.target.clearForNewTank();
      } else {
        this.target.clear();
      }
    }

    if (this.currentSessionId && clearedIds.length > 0) {
      this.releasedStore?.add(this.currentSessionId, clearedIds);
    }
  }

  public connect(sessionId: string, options?: ConnectTankOptions): void {
    if (this.disposed) {
      return;
    }

    const generation = ++this.connectionGeneration;
    const activeListGeneration = ++this.listGeneration;
    this.currentSessionId = sessionId;
    this.postClearLiveIds.clear();

    const prevUnsub = this.unsubscribe;
    this.unsubscribe = null;
    prevUnsub?.();

    this.pendingListDrawings = null;
    this.pendingLiveDrawings = [];
    if (options?.newTank && this.target?.clearForNewTank) {
      this.target.clearForNewTank();
    } else {
      this.target?.clear();
    }

    const transport = this.getTransport();

    // Subscribe first so drawings sent while list() is in flight are not missed.
    try {
      this.unsubscribe = transport.subscribe(sessionId, (drawing) => {
        if (
          this.disposed ||
          generation !== this.connectionGeneration ||
          drawing.sessionId !== sessionId ||
          this.isReleased(sessionId, drawing.id)
        ) {
          return;
        }
        this.postClearLiveIds.add(drawing.id);
        this.deliverLiveDrawing(drawing);
      });
    } catch {
      return;
    }

    let listPromise: Promise<Drawing[]>;
    try {
      listPromise = transport.list(sessionId);
    } catch {
      return;
    }

    void listPromise
      .then((drawings) => {
        if (this.disposed || generation !== this.connectionGeneration) {
          return;
        }
        const sessionDrawings = drawings.filter(
          (drawing) => drawing.sessionId === sessionId,
        );
        if (activeListGeneration !== this.listGeneration) {
          // Clear all happened while this initial list() was still in flight.
          const preClearIds = sessionDrawings
            .filter((drawing) => !this.postClearLiveIds.has(drawing.id))
            .map((drawing) => drawing.id);
          if (preClearIds.length > 0) {
            this.releasedStore?.add(sessionId, preClearIds);
          }
          return;
        }
        const visible = sessionDrawings.filter(
          (drawing) => !this.isReleased(sessionId, drawing.id),
        );
        const ordered = sortOldestFirst(visible);
        this.deliverListedDrawings(ordered);
      })
      .catch(() => {
        // If list fails, keep the display running and still show new drawings.
      });
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.connectionGeneration += 1;
    this.listGeneration += 1;
    this.currentSessionId = null;
    this.postClearLiveIds.clear();
    const prevUnsub = this.unsubscribe;
    this.unsubscribe = null;
    prevUnsub?.();
    this.pendingListDrawings = null;
    this.pendingLiveDrawings = [];
    this.target = null;
  }

  private isReleased(sessionId: string, id: string): boolean {
    return this.releasedStore?.has(sessionId, id) ?? false;
  }

  private deliverListedDrawings(drawings: readonly Drawing[]): void {
    if (this.target) {
      addListedDrawings(this.target, drawings);
      return;
    }

    if (!this.targetUnavailable) {
      this.pendingListDrawings = [...drawings];
    }
  }

  private deliverLiveDrawing(drawing: Drawing): void {
    if (this.target) {
      safeAddDrawing(this.target, drawing, { arrival: "live" });
      return;
    }

    if (!this.targetUnavailable) {
      this.pendingLiveDrawings.push(drawing);
    }
  }
}
