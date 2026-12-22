import type { DrawingTransport } from "../shared/transport";
import type { Drawing } from "../shared/types";

export interface TankDrawingTarget {
  addDrawing(drawing: Drawing): Promise<void>;
  clear(): void;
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

function safeAddDrawing(target: TankDrawingTarget, drawing: Drawing): void {
  try {
    void target.addDrawing(drawing).catch(() => {
      // Keep the display running if adding an individual drawing fails.
    });
  } catch {
    // Keep the display running if adding an individual drawing throws synchronously.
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

    for (const drawing of listed) {
      safeAddDrawing(target, drawing);
    }
    for (const drawing of live) {
      safeAddDrawing(target, drawing);
    }
  }

  public connect(sessionId: string): void {
    if (this.disposed) {
      return;
    }

    const generation = ++this.connectionGeneration;

    const prevUnsub = this.unsubscribe;
    this.unsubscribe = null;
    prevUnsub?.();

    this.pendingListDrawings = null;
    this.pendingLiveDrawings = [];
    this.target?.clear();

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
      for (const drawing of drawings) {
        safeAddDrawing(this.target, drawing);
      }
      return;
    }

    if (!this.targetUnavailable) {
      this.pendingListDrawings = [...drawings];
    }
  }

  private deliverLiveDrawing(drawing: Drawing): void {
    if (this.target) {
      safeAddDrawing(this.target, drawing);
      return;
    }

    if (!this.targetUnavailable) {
      this.pendingLiveDrawings.push(drawing);
    }
  }
}
