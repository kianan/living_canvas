export const DEFAULT_MAX_HISTORY_ENTRIES = 30;
export const DEFAULT_MAX_HISTORY_BYTES = 48 * 1024 * 1024;

export interface HistoryRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PixelBuffer {
  readonly width: number;
  readonly height: number;
  readonly data: { readonly byteLength: number };
}

export interface HistoryEntry<T extends PixelBuffer = PixelBuffer> {
  readonly rect: HistoryRect;
  readonly before: T;
  readonly after: T;
}

export interface HistoryOptions {
  readonly maxEntries?: number;
  readonly maxBytes?: number;
}

export interface PixelDiffResult {
  readonly changed: boolean;
  readonly beforeNonZero: number;
  readonly afterNonZero: number;
}

interface StoredEntry<T extends PixelBuffer> {
  readonly entry: HistoryEntry<T>;
  readonly bytes: number;
}

function entryByteSize<T extends PixelBuffer>(entry: HistoryEntry<T>): number {
  return entry.before.data.byteLength + entry.after.data.byteLength;
}

/**
 * Bounded undo/redo stack that stores only the changed rectangle's before and
 * after pixel buffers. Pure logic with no DOM dependencies.
 */
export class History<T extends PixelBuffer = PixelBuffer> {
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly undoStack: StoredEntry<T>[] = [];
  private readonly redoStack: StoredEntry<T>[] = [];
  private totalBytes = 0;

  constructor(options: HistoryOptions = {}) {
    const maxEntries = options.maxEntries ?? DEFAULT_MAX_HISTORY_ENTRIES;
    const maxBytes = options.maxBytes ?? DEFAULT_MAX_HISTORY_BYTES;

    if (!Number.isInteger(maxEntries) || maxEntries < 1) {
      throw new RangeError("maxEntries must be an integer >= 1");
    }
    if (!Number.isFinite(maxBytes) || maxBytes < 0) {
      throw new RangeError("maxBytes must be a finite number >= 0");
    }

    this.maxEntries = maxEntries;
    this.maxBytes = maxBytes;
  }

  public push(entry: HistoryEntry<T>): void {
    // A new action discards any undone actions that could be put back.
    while (this.redoStack.length > 0) {
      const dropped = this.redoStack.pop();
      if (dropped) {
        this.totalBytes -= dropped.bytes;
      }
    }

    const bytes = entryByteSize(entry);
    this.undoStack.push({ entry, bytes });
    this.totalBytes += bytes;

    // Enforce both the action count limit and the byte budget, dropping oldest first.
    while (
      this.undoStack.length > this.maxEntries ||
      (this.undoStack.length > 0 && this.totalBytes > this.maxBytes)
    ) {
      const oldest = this.undoStack.shift();
      if (oldest) {
        this.totalBytes -= oldest.bytes;
      }
    }
  }

  public undo(): HistoryEntry<T> | null {
    const item = this.undoStack.pop();
    if (!item) {
      return null;
    }
    this.redoStack.push(item);
    return item.entry;
  }

  public redo(): HistoryEntry<T> | null {
    const item = this.redoStack.pop();
    if (!item) {
      return null;
    }
    this.undoStack.push(item);
    return item.entry;
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public clear(): void {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.totalBytes = 0;
  }

  public get undoCount(): number {
    return this.undoStack.length;
  }

  public get redoCount(): number {
    return this.redoStack.length;
  }

  public get byteSize(): number {
    return this.totalBytes;
  }
}

/**
 * Clamps floating-point bounds to an integer pixel rectangle inside the canvas.
 * Returns null if the clamped rectangle is empty.
 */
export function clampHistoryRect(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  canvasWidth: number,
  canvasHeight: number,
): HistoryRect | null {
  if (
    !Number.isFinite(minX) ||
    !Number.isFinite(minY) ||
    !Number.isFinite(maxX) ||
    !Number.isFinite(maxY) ||
    canvasWidth <= 0 ||
    canvasHeight <= 0
  ) {
    return null;
  }

  const x = Math.max(0, Math.floor(minX));
  const y = Math.max(0, Math.floor(minY));
  const right = Math.min(canvasWidth, Math.ceil(maxX));
  const bottom = Math.min(canvasHeight, Math.ceil(maxY));
  const width = right - x;
  const height = bottom - y;

  if (width <= 0 || height <= 0) {
    return null;
  }

  return { x, y, width, height };
}

/**
 * Compares two equal-length RGBA byte buffers and counts pixels with alpha > 0
 * in each buffer.
 */
export function diffPixelBuffers(
  before: ArrayLike<number>,
  after: ArrayLike<number>,
): PixelDiffResult {
  if (before.length !== after.length) {
    throw new RangeError(
      `RGBA buffer length mismatch: ${before.length} vs ${after.length}`,
    );
  }

  let changed = false;
  let beforeNonZero = 0;
  let afterNonZero = 0;

  for (let i = 0; i < before.length; i += 4) {
    const br = before[i];
    const bg = before[i + 1];
    const bb = before[i + 2];
    const ba = before[i + 3];
    const ar = after[i];
    const ag = after[i + 1];
    const ab = after[i + 2];
    const aa = after[i + 3];

    if (ba !== 0) {
      beforeNonZero += 1;
    }
    if (aa !== 0) {
      afterNonZero += 1;
    }
    if (!changed && (br !== ar || bg !== ag || bb !== ab || ba !== aa)) {
      changed = true;
    }
  }

  return { changed, beforeNonZero, afterNonZero };
}

/**
 * Counts pixels with alpha > 0 in an RGBA byte buffer.
 */
export function countNonZeroAlpha(data: ArrayLike<number>): number {
  let count = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 0) {
      count += 1;
    }
  }
  return count;
}
