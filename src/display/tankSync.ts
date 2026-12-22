import type { AddDrawingOptions } from "../shared/testHooks";
import type { DrawingTransport } from "../shared/transport";
import type { Drawing } from "../shared/types";
import { computeExistingFadeDelays } from "./stagecraft";

export interface TankDrawingTarget {
  addDrawing(drawing: Drawing, options?: AddDrawingOptions): Promise<void>;
  clear(): void;
  clearForNewTank?(): void;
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
  private target: TankDrawingTarget | null = null;
  private targetUnavailable = false;
  private unsubscribe: (() => void) | null = null;
  private connectionGeneration = 0;
  private pendingListDrawings: Drawing[] | null = null;
  private pendingLiveDrawings: Drawing[] = [];
  private disposed = false;

  constructor(getTransport: () => DrawingTransport) {
    this.getTransport = getTransport;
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

    const listed = this.pendingListDrawings ?? [];
    const live = this.pendingLiveDrawings;
    this.pendingListDrawings = null;
    this.pendingLiveDrawings = [];

    const liveIds = new Set(live.map((drawing) => drawing.id));
    const existingOnly = listed.filter((drawing) => !liveIds.has(drawing.id));

    addListedDrawings(target, existingOnly);
    for (const drawing of live) {
      safeAddDrawing(target, drawing, { arrival: "live" });
    }
  }

  public connect(sessionId: string, options?: ConnectTankOptions): void {
    if (this.disposed) {
      return;
    }

    const generation = ++this.connectionGeneration;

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
          drawing.sessionId !== sessionId
        ) {
          return;
        }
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
        const ordered = sortOldestFirst(
          drawings.filter((drawing) => drawing.sessionId === sessionId),
        );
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
    const prevUnsub = this.unsubscribe;
    this.unsubscribe = null;
    prevUnsub?.();
    this.pendingListDrawings = null;
    this.pendingLiveDrawings = [];
    this.target = null;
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
