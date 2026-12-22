import { describe, expect, it } from "vitest";
import {
  DEFAULT_MAX_HISTORY_BYTES,
  DEFAULT_MAX_HISTORY_ENTRIES,
  History,
  clampHistoryRect,
  countNonZeroAlpha,
  diffPixelBuffers,
  type HistoryEntry,
} from "./history";

interface FakePixelBuffer {
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

function makeFakeEntry(
  id: string,
  width: number = 10,
  height: number = 10,
  x: number = 0,
  y: number = 0,
): HistoryEntry<FakePixelBuffer> {
  const byteLength = width * height * 4;
  return {
    rect: { x, y, width, height },
    before: {
      label: `${id}:before`,
      width,
      height,
      data: new Uint8ClampedArray(byteLength),
    },
    after: {
      label: `${id}:after`,
      width,
      height,
      data: new Uint8ClampedArray(byteLength),
    },
  };
}

describe("History", () => {
  it("starts empty and returns null when nothing can be undone or redone", () => {
    const history = new History<FakePixelBuffer>();

    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
    expect(history.undoCount).toBe(0);
    expect(history.redoCount).toBe(0);
    expect(history.byteSize).toBe(0);
    expect(history.undo()).toBeNull();
    expect(history.redo()).toBeNull();
  });

  it("undoes and redoes entries in LIFO / reverse order", () => {
    const history = new History<FakePixelBuffer>();
    const first = makeFakeEntry("1", 4, 4, 10, 20);
    const second = makeFakeEntry("2", 6, 6, 30, 40);
    const third = makeFakeEntry("3", 8, 8, 50, 60);

    history.push(first);
    history.push(second);
    history.push(third);

    expect(history.canUndo()).toBe(true);
    expect(history.canRedo()).toBe(false);
    expect(history.undoCount).toBe(3);
    expect(history.redoCount).toBe(0);

    expect(history.undo()).toBe(third);
    expect(history.undo()).toBe(second);
    expect(history.undo()).toBe(first);
    expect(history.undo()).toBeNull();

    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(true);
    expect(history.undoCount).toBe(0);
    expect(history.redoCount).toBe(3);

    expect(history.redo()).toBe(first);
    expect(history.redo()).toBe(second);
    expect(history.redo()).toBe(third);
    expect(history.redo()).toBeNull();

    expect(history.canUndo()).toBe(true);
    expect(history.canRedo()).toBe(false);
    expect(history.undoCount).toBe(3);
    expect(history.redoCount).toBe(0);
  });

  it("drops the redo stack when a new action is pushed", () => {
    const history = new History<FakePixelBuffer>();
    const first = makeFakeEntry("1", 10, 10);
    const second = makeFakeEntry("2", 10, 10);
    const third = makeFakeEntry("3", 10, 10);
    const replacement = makeFakeEntry("4", 5, 5);

    history.push(first);
    history.push(second);
    history.push(third);

    expect(history.undo()).toBe(third);
    expect(history.undo()).toBe(second);
    expect(history.canRedo()).toBe(true);
    expect(history.redoCount).toBe(2);

    history.push(replacement);

    expect(history.canRedo()).toBe(false);
    expect(history.redoCount).toBe(0);
    expect(history.redo()).toBeNull();
    expect(history.undoCount).toBe(2);
    expect(history.byteSize).toBe(
      first.before.data.byteLength * 2 + replacement.before.data.byteLength * 2,
    );

    expect(history.undo()).toBe(replacement);
    expect(history.undo()).toBe(first);
    expect(history.undo()).toBeNull();
  });

  it("drops the oldest entries when exceeding the entry count limit", () => {
    const history = new History<FakePixelBuffer>({
      maxEntries: 3,
      maxBytes: 1024 * 1024,
    });
    const entries = [
      makeFakeEntry("1"),
      makeFakeEntry("2"),
      makeFakeEntry("3"),
      makeFakeEntry("4"),
      makeFakeEntry("5"),
    ];

    for (const entry of entries) {
      history.push(entry);
    }

    expect(history.undoCount).toBe(3);
    expect(history.undo()).toBe(entries[4]);
    expect(history.undo()).toBe(entries[3]);
    expect(history.undo()).toBe(entries[2]);
    expect(history.undo()).toBeNull();
  });

  it("uses 30 entries and 48 MB as default limits and drops the oldest beyond 30", () => {
    expect(DEFAULT_MAX_HISTORY_ENTRIES).toBe(30);
    expect(DEFAULT_MAX_HISTORY_BYTES).toBe(48 * 1024 * 1024);

    const history = new History<FakePixelBuffer>();
    const entries: HistoryEntry<FakePixelBuffer>[] = [];

    for (let i = 0; i < 35; i += 1) {
      const entry = makeFakeEntry(String(i), 4, 4);
      entries.push(entry);
      history.push(entry);
    }

    expect(history.undoCount).toBe(30);
    for (let i = 34; i >= 5; i -= 1) {
      expect(history.undo()).toBe(entries[i]);
    }
    expect(history.undo()).toBeNull();
  });

  it("drops the oldest entries when exceeding the byte budget", () => {
    // Each 10×10 entry stores before + after = 10 * 10 * 4 * 2 = 800 bytes.
    const history = new History<FakePixelBuffer>({
      maxEntries: 30,
      maxBytes: 2000,
    });
    const first = makeFakeEntry("1", 10, 10);
    const second = makeFakeEntry("2", 10, 10);
    const third = makeFakeEntry("3", 10, 10);
    const fourth = makeFakeEntry("4", 10, 10);

    history.push(first);
    expect(history.byteSize).toBe(800);

    history.push(second);
    expect(history.byteSize).toBe(1600);

    // Pushing third brings total to 2400 > 2000 -> first is dropped (1600 left).
    history.push(third);
    expect(history.undoCount).toBe(2);
    expect(history.byteSize).toBe(1600);

    // Pushing fourth drops second (1600 left).
    history.push(fourth);
    expect(history.undoCount).toBe(2);
    expect(history.byteSize).toBe(1600);

    expect(history.undo()).toBe(fourth);
    expect(history.undo()).toBe(third);
    expect(history.undo()).toBeNull();
  });

  it("enforces the default 48 MB byte limit by dropping the oldest large entries", () => {
    // Each 1024×1024 entry is 1024 * 1024 * 4 * 2 = 8 MB.
    // 48 MB holds 6 such entries; pushing 8 keeps only the newest 6.
    const history = new History<FakePixelBuffer>();
    const entries: HistoryEntry<FakePixelBuffer>[] = [];

    for (let i = 0; i < 8; i += 1) {
      const entry = makeFakeEntry(String(i), 1024, 1024);
      entries.push(entry);
      history.push(entry);
    }

    expect(history.undoCount).toBe(6);
    expect(history.byteSize).toBe(48 * 1024 * 1024);
    for (let i = 7; i >= 2; i -= 1) {
      expect(history.undo()).toBe(entries[i]);
    }
    expect(history.undo()).toBeNull();
  });

  it("keeps byteSize within budget even if a single entry exceeds maxBytes", () => {
    const history = new History<FakePixelBuffer>({
      maxEntries: 10,
      maxBytes: 500,
    });
    const small = makeFakeEntry("small", 5, 5); // 200 bytes
    const huge = makeFakeEntry("huge", 10, 10); // 800 bytes

    history.push(small);
    expect(history.undoCount).toBe(1);
    expect(history.byteSize).toBe(200);

    history.push(huge);
    expect(history.undoCount).toBe(0);
    expect(history.byteSize).toBe(0);
  });

  it("clear empties both undo and redo stacks and resets byteSize", () => {
    const history = new History<FakePixelBuffer>();
    history.push(makeFakeEntry("1", 10, 10));
    history.push(makeFakeEntry("2", 10, 10));
    history.undo();

    expect(history.canUndo()).toBe(true);
    expect(history.canRedo()).toBe(true);
    expect(history.byteSize).toBeGreaterThan(0);

    history.clear();

    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
    expect(history.undoCount).toBe(0);
    expect(history.redoCount).toBe(0);
    expect(history.byteSize).toBe(0);
  });

  it("rejects invalid limit options", () => {
    expect(() => new History({ maxEntries: 0 })).toThrow(RangeError);
    expect(() => new History({ maxEntries: 1.5 })).toThrow(RangeError);
    expect(() => new History({ maxBytes: -1 })).toThrow(RangeError);
    expect(() => new History({ maxBytes: Number.NaN })).toThrow(RangeError);
  });
});

describe("history helpers", () => {
  it("clampHistoryRect clamps to canvas bounds and returns null when empty", () => {
    expect(clampHistoryRect(10.2, 20.8, 50.1, 60.9, 1024, 1024)).toEqual({
      x: 10,
      y: 20,
      width: 41,
      height: 41,
    });

    expect(clampHistoryRect(-20, -10, 15, 25, 1024, 1024)).toEqual({
      x: 0,
      y: 0,
      width: 15,
      height: 25,
    });

    expect(clampHistoryRect(1000, 1010, 1050, 1040, 1024, 1024)).toEqual({
      x: 1000,
      y: 1010,
      width: 24,
      height: 14,
    });

    expect(clampHistoryRect(-50, -50, -10, -10, 1024, 1024)).toBeNull();
    expect(clampHistoryRect(1050, 100, 1100, 200, 1024, 1024)).toBeNull();
    expect(
      clampHistoryRect(
        Number.POSITIVE_INFINITY,
        0,
        Number.NEGATIVE_INFINITY,
        10,
        1024,
        1024,
      ),
    ).toBeNull();
  });

  it("diffPixelBuffers detects identical vs changed buffers and counts non-zero alpha pixels", () => {
    const before = new Uint8ClampedArray([
      0, 0, 0, 0, 239, 68, 68, 255, 0, 0, 0, 0,
    ]);
    const same = new Uint8ClampedArray(before);
    const after = new Uint8ClampedArray([
      59, 130, 246, 255, 239, 68, 68, 255, 0, 0, 0, 0,
    ]);

    expect(diffPixelBuffers(before, same)).toEqual({
      changed: false,
      beforeNonZero: 1,
      afterNonZero: 1,
    });

    expect(diffPixelBuffers(before, after)).toEqual({
      changed: true,
      beforeNonZero: 1,
      afterNonZero: 2,
    });

    expect(countNonZeroAlpha(before)).toBe(1);
    expect(countNonZeroAlpha(after)).toBe(2);
  });
});
