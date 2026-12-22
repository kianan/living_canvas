import { describe, expect, it } from "vitest";
import {
  DEFAULT_BLEED_RADIUS,
  DEFAULT_SNAP_RADIUS,
  MIN_REGION_AREA,
  OUTLINE_ALPHA_THRESHOLD,
  expandRegions,
  findNearestRegion,
  labelRegions,
} from "./regions";

function makeFilledMask(
  width: number,
  height: number,
  value: number = 255,
): Uint8Array {
  const arr = new Uint8Array(width * height);
  arr.fill(value);
  return arr;
}

describe("labelRegions", () => {
  it("splits two areas separated by a line and labels line pixels 0", () => {
    const width = 40;
    const height = 20;
    const insideAlpha = makeFilledMask(width, height, 255);
    const outlineAlpha = new Uint8Array(width * height);

    // Draw a vertical line at x = 20 with alpha >= 128.
    for (let y = 0; y < height; y += 1) {
      outlineAlpha[y * width + 20] = OUTLINE_ALPHA_THRESHOLD;
    }

    const result = labelRegions({ outlineAlpha, insideAlpha, width, height });

    expect(result.count).toBe(2);
    expect(result.regions).toHaveLength(2);

    const leftId = result.labels[5 * width + 5];
    const rightId = result.labels[5 * width + 30];
    expect(leftId).toBeGreaterThan(0);
    expect(rightId).toBeGreaterThan(0);
    expect(leftId).not.toBe(rightId);

    // Every pixel on the dividing line is 0.
    for (let y = 0; y < height; y += 1) {
      expect(result.labels[y * width + 20]).toBe(0);
    }

    // Left area is 20 * 20 = 400 px, right area is 19 * 20 = 380 px.
    expect(result.regions[leftId - 1].area).toBe(400);
    expect(result.regions[leftId - 1].bounds).toEqual({
      minX: 0,
      minY: 0,
      maxX: 19,
      maxY: 19,
    });
    expect(result.regions[rightId - 1].area).toBe(380);
    expect(result.regions[rightId - 1].bounds).toEqual({
      minX: 21,
      minY: 0,
      maxX: 39,
      maxY: 19,
    });
  });

  it("treats outline alpha 127 as fillable and 128 as a boundary", () => {
    const width = 30;
    const height = 20;
    const insideAlpha = makeFilledMask(width, height, 255);
    const outlineAlpha = new Uint8Array(width * height);

    // A column with alpha 127 does NOT split the region.
    for (let y = 0; y < height; y += 1) {
      outlineAlpha[y * width + 10] = 127;
      outlineAlpha[y * width + 20] = 128;
    }

    const result = labelRegions({ outlineAlpha, insideAlpha, width, height });
    expect(result.count).toBe(2);

    const idA = result.labels[5 * width + 5];
    const idOn127 = result.labels[5 * width + 10];
    const idMid = result.labels[5 * width + 15];
    const idOn128 = result.labels[5 * width + 20];
    const idRight = result.labels[5 * width + 25];

    expect(idA).toBeGreaterThan(0);
    expect(idOn127).toBe(idA);
    expect(idMid).toBe(idA);
    expect(idOn128).toBe(0);
    expect(idRight).toBeGreaterThan(0);
    expect(idRight).not.toBe(idA);
  });

  it("does not leak across a 1-pixel-wide diagonal line in alpha", () => {
    const size = 30;
    const insideAlpha = makeFilledMask(size, size, 255);
    const outlineAlpha = new Uint8Array(size * size);

    // 1-px diagonal line x === y.
    for (let i = 0; i < size; i += 1) {
      outlineAlpha[i * size + i] = 255;
    }

    const result = labelRegions({
      outlineAlpha,
      insideAlpha,
      width: size,
      height: size,
    });

    expect(result.count).toBe(2);

    const upperRightId = result.labels[0 * size + 1];
    const lowerLeftId = result.labels[1 * size + 0];
    expect(upperRightId).toBeGreaterThan(0);
    expect(lowerLeftId).toBeGreaterThan(0);
    expect(upperRightId).not.toBe(lowerLeftId);

    // Verify all pixels on each side have consistent labels and diagonal is 0.
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const label = result.labels[y * size + x];
        if (x === y) {
          expect(label).toBe(0);
        } else if (x > y) {
          expect(label).toBe(upperRightId);
        } else {
          expect(label).toBe(lowerLeftId);
        }
      }
    }
  });

  it("ignores areas under 60 pixels and keeps areas of 60 or more pixels", () => {
    expect(MIN_REGION_AREA).toBe(60);

    const width = 40;
    const height = 20;
    const insideAlpha = new Uint8Array(width * height);
    const outlineAlpha = new Uint8Array(width * height);

    // Pocket 1: 59 pixels (10×6 minus 1 pixel) -> ignored.
    let countTiny = 0;
    for (let y = 1; y <= 6; y += 1) {
      for (let x = 1; x <= 10; x += 1) {
        if (countTiny < 59) {
          insideAlpha[y * width + x] = 255;
          countTiny += 1;
        }
      }
    }

    // Pocket 2: exactly 60 pixels (10×6) -> kept.
    for (let y = 1; y <= 6; y += 1) {
      for (let x = 20; x <= 29; x += 1) {
        insideAlpha[y * width + x] = 255;
      }
    }

    // Pocket 3: 100 pixels (10×10) -> kept.
    for (let y = 9; y <= 18; y += 1) {
      for (let x = 20; x <= 29; x += 1) {
        insideAlpha[y * width + x] = 255;
      }
    }

    const result = labelRegions({ outlineAlpha, insideAlpha, width, height });

    expect(result.count).toBe(2);
    expect(result.labels[2 * width + 2]).toBe(0);
    expect(result.labels[2 * width + 25]).toBeGreaterThan(0);
    expect(result.labels[12 * width + 25]).toBeGreaterThan(0);
    expect(result.labels[2 * width + 25]).not.toBe(
      result.labels[12 * width + 25],
    );
    expect(result.regions.map((r) => r.area)).toEqual([60, 100]);
  });

  it("labels everything outside the silhouette as 0", () => {
    const width = 30;
    const height = 30;
    const insideAlpha = new Uint8Array(width * height);
    const outlineAlpha = new Uint8Array(width * height);

    // Interior rectangle [8..21] × [8..21] (14×14 = 196 px).
    for (let y = 8; y <= 21; y += 1) {
      for (let x = 8; x <= 21; x += 1) {
        insideAlpha[y * width + x] = 255;
      }
    }

    const result = labelRegions({ outlineAlpha, insideAlpha, width, height });

    expect(result.count).toBe(1);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const inside = x >= 8 && x <= 21 && y >= 8 && y <= 21;
        expect(result.labels[y * width + x]).toBe(inside ? 1 : 0);
      }
    }
  });

  it("handles a full 1024×1024 area without recursion or stack overflow", () => {
    const size = 1024;
    const insideAlpha = makeFilledMask(size, size, 255);
    const outlineAlpha = new Uint8Array(size * size);

    const result = labelRegions({
      outlineAlpha,
      insideAlpha,
      width: size,
      height: size,
    });

    expect(result.count).toBe(1);
    expect(result.regions[0]).toEqual({
      id: 1,
      area: size * size,
      bounds: { minX: 0, minY: 0, maxX: size - 1, maxY: size - 1 },
    });
    expect(result.labels[0]).toBe(1);
    expect(result.labels[512 * size + 512]).toBe(1);
    expect(result.labels[size * size - 1]).toBe(1);
  });

  it("handles empty dimensions and rejects undersized buffers", () => {
    expect(
      labelRegions({
        outlineAlpha: new Uint8Array(0),
        insideAlpha: new Uint8Array(0),
        width: 0,
        height: 0,
      }),
    ).toEqual({
      width: 0,
      height: 0,
      labels: new Uint32Array(0),
      count: 0,
      regions: [],
    });

    expect(() =>
      labelRegions({
        outlineAlpha: new Uint8Array(5),
        insideAlpha: new Uint8Array(16),
        width: 4,
        height: 4,
      }),
    ).toThrow(RangeError);
  });
});

describe("expandRegions", () => {
  it("bleeds under lines up to 6 px without crossing an 8 px line or leaving the silhouette", () => {
    expect(DEFAULT_BLEED_RADIUS).toBe(6);

    const width = 60;
    const height = 20;
    const insideAlpha = new Uint8Array(width * height);
    const outlineAlpha = new Uint8Array(width * height);

    // Silhouette is x in [5..54], y in [2..17].
    for (let y = 2; y <= 17; y += 1) {
      for (let x = 5; x <= 54; x += 1) {
        insideAlpha[y * width + x] = 255;
      }
    }

    // 8 px wide vertical line at x in [26..33], plus 10 px wide outer outline on left [5..14].
    for (let y = 0; y < height; y += 1) {
      for (let x = 26; x <= 33; x += 1) {
        outlineAlpha[y * width + x] = 255;
      }
      for (let x = 5; x <= 14; x += 1) {
        outlineAlpha[y * width + x] = 255;
      }
    }

    const regionMap = labelRegions({
      outlineAlpha,
      insideAlpha,
      width,
      height,
    });
    expect(regionMap.count).toBe(2);

    const leftId = regionMap.labels[10 * width + 20];
    const rightId = regionMap.labels[10 * width + 40];
    expect(leftId).not.toBe(rightId);

    const expanded = expandRegions(regionMap, insideAlpha, 6);

    // Under the 8 px separating line [26..33], both sides meet at the midline with no gap.
    for (let x = 26; x <= 29; x += 1) {
      expect(expanded.labels[10 * width + x]).toBe(leftId);
    }
    for (let x = 30; x <= 33; x += 1) {
      expect(expanded.labels[10 * width + x]).toBe(rightId);
    }

    // Left region bleeds 6 px under the left outer outline (from x = 15 to x = 9),
    // stops at 6 px (x = 8 stays 0), and never leaves the silhouette (x < 5 stays 0).
    for (let x = 9; x <= 14; x += 1) {
      expect(expanded.labels[10 * width + x]).toBe(leftId);
    }
    expect(expanded.labels[10 * width + 8]).toBe(0);
    expect(expanded.labels[10 * width + 4]).toBe(0);
    expect(expanded.labels[1 * width + 20]).toBe(0);

    // Neither region ever overwrites pixels belonging to the other region.
    expect(expanded.labels[10 * width + 25]).toBe(leftId);
    expect(expanded.labels[10 * width + 34]).toBe(rightId);
  });
});

describe("findNearestRegion", () => {
  it("returns the tapped region, snaps within 28 px, and returns 0 further away", () => {
    expect(DEFAULT_SNAP_RADIUS).toBe(28);

    const width = 100;
    const height = 40;
    const insideAlpha = new Uint8Array(width * height);
    const outlineAlpha = new Uint8Array(width * height);

    // Single region in x in [40..59], y in [10..29] (20×20 = 400 px).
    for (let y = 10; y <= 29; y += 1) {
      for (let x = 40; x <= 59; x += 1) {
        insideAlpha[y * width + x] = 255;
      }
    }

    const regionMap = labelRegions({
      outlineAlpha,
      insideAlpha,
      width,
      height,
    });
    expect(regionMap.count).toBe(1);

    // Directly inside.
    expect(findNearestRegion(regionMap, 50, 20)).toBe(1);
    // Exactly 28 px away from x = 40 -> x = 12 snaps to region 1.
    expect(findNearestRegion(regionMap, 12, 20)).toBe(1);
    // 29 px away -> x = 11 returns 0.
    expect(findNearestRegion(regionMap, 11, 20)).toBe(0);
    // Far outside -> returns 0.
    expect(findNearestRegion(regionMap, 0, 0)).toBe(0);
  });
});
