import { describe, expect, it } from "vitest";
import {
  capturePaintSnapshot,
  decodeRgbaRle,
  encodeRgbaRle,
  restorePaintSnapshot,
} from "./paintSnapshot";

function setPixel(
  data: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
  rgba: readonly [number, number, number, number],
): void {
  const offset = (y * width + x) * 4;
  data[offset] = rgba[0];
  data[offset + 1] = rgba[1];
  data[offset + 2] = rgba[2];
  data[offset + 3] = rgba[3];
}

describe("RGBA RLE codec", () => {
  it("handles empty buffers and single-pixel buffers", () => {
    const empty = encodeRgbaRle(new Uint8ClampedArray(0));
    expect(empty.byteLength).toBe(0);
    expect(decodeRgbaRle(empty, 0)).toEqual(new Uint8ClampedArray(0));

    const single = new Uint8ClampedArray([239, 68, 68, 255]);
    const encoded = encodeRgbaRle(single);
    expect(decodeRgbaRle(encoded, 1)).toEqual(single);
  });

  it("round-trips repeat runs across 2, 128, 129, 130, and 300 pixel boundaries", () => {
    for (const count of [2, 3, 128, 129, 130, 258, 300]) {
      const input = new Uint8ClampedArray(count * 4);
      for (let i = 0; i < count; i += 1) {
        input[i * 4] = 59;
        input[i * 4 + 1] = 130;
        input[i * 4 + 2] = 246;
        input[i * 4 + 3] = 255;
      }

      const encoded = encodeRgbaRle(input);
      expect(encoded.byteLength).toBeLessThan(input.byteLength);
      expect(decodeRgbaRle(encoded, count)).toEqual(input);
    }
  });

  it("round-trips literal runs across 128 and 129 pixel boundaries and mixed runs", () => {
    const pixelCount = 280;
    const input = new Uint8ClampedArray(pixelCount * 4);

    // 140 distinct semi-transparent anti-aliased pixels, then 50 identical,
    // then 1 distinct, then 89 identical.
    for (let i = 0; i < 140; i += 1) {
      input[i * 4] = i % 256;
      input[i * 4 + 1] = (i * 3) % 256;
      input[i * 4 + 2] = (i * 7) % 256;
      input[i * 4 + 3] = (i % 254) + 1;
    }
    for (let i = 140; i < 190; i += 1) {
      input[i * 4] = 34;
      input[i * 4 + 1] = 197;
      input[i * 4 + 2] = 94;
      input[i * 4 + 3] = 255;
    }
    input[190 * 4] = 10;
    input[190 * 4 + 1] = 20;
    input[190 * 4 + 2] = 30;
    input[190 * 4 + 3] = 128;
    for (let i = 191; i < pixelCount; i += 1) {
      input[i * 4] = 139;
      input[i * 4 + 1] = 92;
      input[i * 4 + 2] = 246;
      input[i * 4 + 3] = 255;
    }

    const encoded = encodeRgbaRle(input);
    const decoded = decodeRgbaRle(encoded, pixelCount);
    expect(decoded).toEqual(input);
  });

  it("rejects invalid buffer lengths and truncated payloads", () => {
    expect(() => encodeRgbaRle(new Uint8ClampedArray(3))).toThrow(RangeError);
    expect(() => decodeRgbaRle(new Uint8Array([128, 1, 2]), 2)).toThrow();
    expect(() => decodeRgbaRle(new Uint8Array([0, 1, 2, 3, 4]), 2)).toThrow();
  });
});

describe("capturePaintSnapshot / restorePaintSnapshot", () => {
  it("returns null for an empty canvas", () => {
    const empty = new Uint8ClampedArray(32 * 32 * 4);
    expect(capturePaintSnapshot(empty, 32, 32)).toBeNull();
  });

  it("crops tightly, counts non-zero alpha pixels, and restores exact RGBA bytes", () => {
    const width = 40;
    const height = 30;
    const canvas = new Uint8ClampedArray(width * height * 4);

    // Paint an L-shaped multi-color region with an anti-aliased pixel.
    for (let x = 10; x <= 24; x += 1) {
      setPixel(canvas, width, x, 8, [239, 68, 68, 255]);
    }
    for (let y = 9; y <= 18; y += 1) {
      setPixel(canvas, width, 10, y, [59, 130, 246, 255]);
    }
    setPixel(canvas, width, 15, 14, [139, 92, 246, 127]);

    const snapshot = capturePaintSnapshot(canvas, width, height);
    expect(snapshot).not.toBeNull();
    if (!snapshot) {
      return;
    }

    expect(snapshot.rect).toEqual({ x: 10, y: 8, width: 15, height: 11 });
    expect(snapshot.paintedPixelCount).toBe(15 + 10 + 1);

    const restored = restorePaintSnapshot(snapshot);
    expect(restored.length).toBe(15 * 11 * 4);

    for (let row = 0; row < snapshot.rect.height; row += 1) {
      for (let col = 0; col < snapshot.rect.width; col += 1) {
        const src = ((snapshot.rect.y + row) * width + snapshot.rect.x + col) * 4;
        const dst = (row * snapshot.rect.width + col) * 4;
        expect(restored[dst]).toBe(canvas[src]);
        expect(restored[dst + 1]).toBe(canvas[src + 1]);
        expect(restored[dst + 2]).toBe(canvas[src + 2]);
        expect(restored[dst + 3]).toBe(canvas[src + 3]);
      }
    }
  });

  it("compresses a 1024×1024 painted fish compactly", () => {
    const size = 1024;
    const canvas = new Uint8ClampedArray(size * size * 4);

    // Simulate a 700×460 fish painted in three color bands.
    for (let y = 280; y < 740; y += 1) {
      const color: readonly [number, number, number, number] =
        y < 430
          ? [239, 68, 68, 255]
          : y < 580
            ? [59, 130, 246, 255]
            : [34, 197, 94, 255];
      for (let x = 160; x < 860; x += 1) {
        setPixel(canvas, size, x, y, color);
      }
    }

    const snapshot = capturePaintSnapshot(canvas, size, size);
    expect(snapshot).not.toBeNull();
    if (!snapshot) {
      return;
    }

    expect(snapshot.paintedPixelCount).toBe(700 * 460);
    // Full 1024×1024 canvas is 4 MB; compact copy must be tiny (< 32 KB) and not retain a large backing buffer.
    expect(snapshot.encoded.byteLength).toBeLessThan(32 * 1024);
    expect(snapshot.encoded.buffer.byteLength).toBe(snapshot.encoded.byteLength);

    const restored = restorePaintSnapshot(snapshot);
    expect(restored[0]).toBe(239);
    expect(restored[1]).toBe(68);
    expect(restored[2]).toBe(68);
    expect(restored[3]).toBe(255);
  });
});
