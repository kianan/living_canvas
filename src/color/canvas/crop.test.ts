import { describe, expect, it } from "vitest";
import { alphaBounds, cropRect, outputSize } from "./crop";

function createRgbaBuffer(width: number, height: number): Uint8ClampedArray {
  return new Uint8ClampedArray(width * height * 4);
}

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

describe("alphaBounds", () => {
  it("returns null for an all-transparent image", () => {
    const data = createRgbaBuffer(16, 16);
    // Non-zero RGB with alpha 0 must still count as transparent.
    setPixel(data, 16, 4, 5, [255, 128, 64, 0]);

    expect(alphaBounds(data, 16, 16)).toBeNull();
  });

  it("returns null for zero dimensions", () => {
    expect(alphaBounds(new Uint8ClampedArray(0), 0, 0)).toBeNull();
    expect(alphaBounds(new Uint8ClampedArray(0), 10, 0)).toBeNull();
    expect(alphaBounds(new Uint8ClampedArray(0), 0, 10)).toBeNull();
  });

  it("finds bounds for a single opaque or semi-transparent pixel", () => {
    const data = createRgbaBuffer(10, 8);
    setPixel(data, 10, 6, 3, [200, 50, 10, 1]);

    expect(alphaBounds(data, 10, 8)).toEqual({
      minX: 6,
      minY: 3,
      maxX: 6,
      maxY: 3,
    });
  });

  it("finds bounds for a solid block of pixels", () => {
    const width = 20;
    const height = 16;
    const data = createRgbaBuffer(width, height);

    for (let y = 4; y <= 11; y += 1) {
      for (let x = 5; x <= 14; x += 1) {
        setPixel(data, width, x, y, [255, 0, 0, 255]);
      }
    }

    expect(alphaBounds(data, width, height)).toEqual({
      minX: 5,
      minY: 4,
      maxX: 14,
      maxY: 11,
    });
  });

  it("handles pixels touching all four edges", () => {
    const width = 12;
    const height = 9;
    const data = createRgbaBuffer(width, height);

    setPixel(data, width, 0, 4, [0, 0, 0, 255]);
    setPixel(data, width, 6, 0, [0, 0, 0, 255]);
    setPixel(data, width, 11, 5, [0, 0, 0, 255]);
    setPixel(data, width, 3, 8, [0, 0, 0, 255]);

    expect(alphaBounds(data, width, height)).toEqual({
      minX: 0,
      minY: 0,
      maxX: 11,
      maxY: 8,
    });
  });

  it("handles corner pixels at (0, 0) and (width - 1, height - 1)", () => {
    const width = 8;
    const height = 8;
    const topLeft = createRgbaBuffer(width, height);
    setPixel(topLeft, width, 0, 0, [10, 20, 30, 255]);
    expect(alphaBounds(topLeft, width, height)).toEqual({
      minX: 0,
      minY: 0,
      maxX: 0,
      maxY: 0,
    });

    const bottomRight = createRgbaBuffer(width, height);
    setPixel(bottomRight, width, 7, 7, [10, 20, 30, 255]);
    expect(alphaBounds(bottomRight, width, height)).toEqual({
      minX: 7,
      minY: 7,
      maxX: 7,
      maxY: 7,
    });
  });
});

describe("cropRect", () => {
  it("adds padding on all sides for interior bounds", () => {
    const rect = cropRect(
      { minX: 100, minY: 200, maxX: 299, maxY: 349 },
      8,
      1024,
    );

    expect(rect).toEqual({
      x: 92,
      y: 192,
      width: 216,
      height: 166,
    });
  });

  it("adds padding around a single pixel", () => {
    const rect = cropRect({ minX: 50, minY: 60, maxX: 50, maxY: 60 }, 8, 1024);

    expect(rect).toEqual({
      x: 42,
      y: 52,
      width: 17,
      height: 17,
    });
  });

  it("clamps at the top and left edges", () => {
    const rect = cropRect({ minX: 3, minY: 0, maxX: 20, maxY: 15 }, 8, 1024);

    expect(rect).toEqual({
      x: 0,
      y: 0,
      width: 29,
      height: 24,
    });
  });

  it("clamps at the bottom and right edges", () => {
    const rect = cropRect(
      { minX: 1000, minY: 1010, maxX: 1023, maxY: 1020 },
      8,
      1024,
    );

    expect(rect).toEqual({
      x: 992,
      y: 1002,
      width: 32,
      height: 22,
    });
  });

  it("clamps at all four edges when bounds fill the canvas", () => {
    const rect = cropRect(
      { minX: 2, minY: 4, maxX: 1021, maxY: 1023 },
      8,
      1024,
    );

    expect(rect).toEqual({
      x: 0,
      y: 0,
      width: 1024,
      height: 1024,
    });
  });

  it("supports rectangular canvas dimensions", () => {
    const rect = cropRect(
      { minX: 195, minY: 90, maxX: 199, maxY: 99 },
      8,
      { width: 200, height: 100 },
    );

    expect(rect).toEqual({
      x: 187,
      y: 82,
      width: 13,
      height: 18,
    });
  });
});

describe("outputSize", () => {
  it("scales down landscape dimensions so the long side equals maxSize", () => {
    expect(outputSize(800, 400, 256)).toEqual({ width: 256, height: 128 });

    const resized = outputSize(820, 560, 256);
    expect(resized.width).toBe(256);
    expect(Math.abs(resized.height - (560 / 820) * 256)).toBeLessThanOrEqual(1);
  });

  it("scales down portrait dimensions so the long side equals maxSize", () => {
    expect(outputSize(400, 800, 256)).toEqual({ width: 128, height: 256 });

    const resized = outputSize(560, 820, 256);
    expect(resized.height).toBe(256);
    expect(Math.abs(resized.width - (560 / 820) * 256)).toBeLessThanOrEqual(1);
  });

  it("scales down square dimensions evenly", () => {
    expect(outputSize(600, 600, 256)).toEqual({ width: 256, height: 256 });
  });

  it("never scales up when already smaller than or equal to maxSize", () => {
    expect(outputSize(200, 150, 256)).toEqual({ width: 200, height: 150 });
    expect(outputSize(256, 150, 256)).toEqual({ width: 256, height: 150 });
    expect(outputSize(820, 560, 1024)).toEqual({ width: 820, height: 560 });
  });

  it("keeps the short side at least 1 pixel for extreme aspect ratios", () => {
    expect(outputSize(1000, 1, 256)).toEqual({ width: 256, height: 1 });
    expect(outputSize(1, 1000, 256)).toEqual({ width: 1, height: 256 });
  });

  it("rejects invalid maxSize values", () => {
    expect(() => outputSize(500, 500, 0)).toThrow(RangeError);
    expect(() => outputSize(500, 500, -10)).toThrow(RangeError);
    expect(() => outputSize(500, 500, Number.NaN)).toThrow(RangeError);
    expect(() => outputSize(500, 500, Number.POSITIVE_INFINITY)).toThrow(
      RangeError,
    );
  });
});
