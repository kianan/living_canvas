import { describe, expect, it } from "vitest";
import {
  buildPuffyShape,
  PUFFY_MAX_THICKNESS_RATIO,
  PUFFY_MAX_TRIANGLES,
  type PuffyShapeGeometry,
} from "./puffyShape";

function makeDiscAlpha(
  width: number,
  height: number,
  radius: number,
): Uint8Array {
  const alpha = new Uint8Array(width * height);
  const cx = width / 2;
  const cy = height / 2;
  const r2 = radius * radius;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= r2) {
        alpha[y * width + x] = 255;
      }
    }
  }
  return alpha;
}

function makeRingAlpha(
  width: number,
  height: number,
  outerRadius: number,
  innerRadius: number,
): Uint8Array {
  const alpha = new Uint8Array(width * height);
  const cx = width / 2;
  const cy = height / 2;
  const outer2 = outerRadius * outerRadius;
  const inner2 = innerRadius * innerRadius;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 <= outer2 && d2 >= inner2) {
        alpha[y * width + x] = 255;
      }
    }
  }
  return alpha;
}

function fillRect(
  alpha: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): void {
  const startX = Math.max(0, x0);
  const endX = Math.min(width, x1);
  const startY = Math.max(0, y0);
  const endY = Math.min(height, y1);
  for (let y = startY; y < endY; y += 1) {
    for (let x = startX; x < endX; x += 1) {
      alpha[y * width + x] = 255;
    }
  }
}

function assertValidGeometry(shape: PuffyShapeGeometry): void {
  const vertexCount = shape.positions.length / 3;
  const triangleCount = shape.indices.length / 3;

  expect(shape.positions.length).toBeGreaterThan(0);
  expect(shape.positions.length % 3).toBe(0);
  expect(shape.normals.length).toBe(shape.positions.length);
  expect(shape.uvs.length).toBe(vertexCount * 2);
  expect(shape.indices.length).toBeGreaterThan(0);
  expect(shape.indices.length % 3).toBe(0);
  expect(triangleCount).toBeLessThanOrEqual(PUFFY_MAX_TRIANGLES);
  expect(Number.isFinite(shape.maxZ)).toBe(true);
  expect(shape.maxZ).toBeGreaterThanOrEqual(0);

  for (let i = 0; i < shape.positions.length; i += 1) {
    expect(Number.isFinite(shape.positions[i])).toBe(true);
  }

  for (let i = 0; i < shape.normals.length; i += 3) {
    const nx = shape.normals[i];
    const ny = shape.normals[i + 1];
    const nz = shape.normals[i + 2];
    expect(Number.isFinite(nx)).toBe(true);
    expect(Number.isFinite(ny)).toBe(true);
    expect(Number.isFinite(nz)).toBe(true);
    const len = Math.hypot(nx, ny, nz);
    expect(Math.abs(len - 1)).toBeLessThan(1e-4);
  }

  for (let i = 0; i < shape.uvs.length; i += 1) {
    const uv = shape.uvs[i];
    expect(Number.isFinite(uv)).toBe(true);
    expect(uv).toBeGreaterThanOrEqual(0);
    expect(uv).toBeLessThanOrEqual(1);
  }

  for (let i = 0; i < shape.indices.length; i += 3) {
    const a = shape.indices[i];
    const b = shape.indices[i + 1];
    const c = shape.indices[i + 2];

    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(vertexCount);
    expect(b).toBeGreaterThanOrEqual(0);
    expect(b).toBeLessThan(vertexCount);
    expect(c).toBeGreaterThanOrEqual(0);
    expect(c).toBeLessThan(vertexCount);
    expect(a).not.toBe(b);
    expect(b).not.toBe(c);
    expect(c).not.toBe(a);

    const ax = shape.positions[a * 3];
    const ay = shape.positions[a * 3 + 1];
    const az = shape.positions[a * 3 + 2];
    const abx = shape.positions[b * 3] - ax;
    const aby = shape.positions[b * 3 + 1] - ay;
    const abz = shape.positions[b * 3 + 2] - az;
    const acx = shape.positions[c * 3] - ax;
    const acy = shape.positions[c * 3 + 1] - ay;
    const acz = shape.positions[c * 3 + 2] - az;

    const cx = aby * acz - abz * acy;
    const cy = abz * acx - abx * acz;
    const cz = abx * acy - aby * acx;
    const twiceArea = Math.hypot(cx, cy, cz);
    expect(twiceArea).toBeGreaterThan(1e-10);
  }
}

function assertWatertightManifold(shape: PuffyShapeGeometry): void {
  const halfEdges = new Map<string, number>();

  const record = (from: number, to: number): void => {
    const key = `${from}:${to}`;
    halfEdges.set(key, (halfEdges.get(key) ?? 0) + 1);
  };

  for (let i = 0; i < shape.indices.length; i += 3) {
    const a = shape.indices[i];
    const b = shape.indices[i + 1];
    const c = shape.indices[i + 2];
    record(a, b);
    record(b, c);
    record(c, a);
  }

  for (const [key, count] of halfEdges) {
    expect(count).toBe(1);
    const [from, to] = key.split(":");
    expect(halfEdges.get(`${to}:${from}`)).toBe(1);
  }
}

function pointInTriangle2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): boolean {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

describe("buildPuffyShape", () => {
  it("makes a disc highest in its middle and 0 at the edge with front/back joined", () => {
    const size = 96;
    const radius = 38;
    const alpha = makeDiscAlpha(size, size, radius);
    const shape = buildPuffyShape({
      alpha,
      alphaWidth: size,
      alphaHeight: size,
      width: 1,
      height: 1,
    });

    expect(shape.isFlatFallback).toBe(false);
    assertValidGeometry(shape);
    assertWatertightManifold(shape);

    // Peak total thickness (~2 * maxZ) is close to 22% of drawing height.
    expect(shape.maxZ * 2).toBeGreaterThan(PUFFY_MAX_THICKNESS_RATIO * 0.75);
    expect(shape.maxZ * 2).toBeLessThanOrEqual(
      PUFFY_MAX_THICKNESS_RATIO * 1.05,
    );

    let peakRadius = Infinity;
    let peakZ = -Infinity;
    let minZ = Infinity;
    let boundaryCount = 0;
    let centerSum = 0;
    let centerCount = 0;
    let outerSum = 0;
    let outerCount = 0;

    for (let i = 0; i < shape.positions.length; i += 3) {
      const x = shape.positions[i];
      const y = shape.positions[i + 1];
      const z = shape.positions[i + 2];
      const r = Math.hypot(x, y);

      if (z > peakZ) {
        peakZ = z;
        peakRadius = r;
      }
      if (z < minZ) {
        minZ = z;
      }
      if (z === 0) {
        boundaryCount += 1;
        // Boundary vertices follow the disc's perimeter (~38/96 = 0.396).
        expect(r).toBeGreaterThan(0.35);
        expect(r).toBeLessThan(0.44);
      } else if (z > 0) {
        if (r < 0.08) {
          centerSum += z;
          centerCount += 1;
        } else if (r > 0.32 && r < 0.38) {
          outerSum += z;
          outerCount += 1;
        }
      }
    }

    expect(peakRadius).toBeLessThan(0.08);
    expect(minZ).toBeCloseTo(-peakZ, 6);
    expect(boundaryCount).toBeGreaterThan(20);
    expect(centerCount).toBeGreaterThan(0);
    expect(outerCount).toBeGreaterThan(0);
    expect(centerSum / centerCount).toBeGreaterThan(outerSum / outerCount);
  });

  it("makes a thin bar thinner than a wide bar, both separately and in one image", () => {
    const size = 96;

    const thinAlpha = new Uint8Array(size * size);
    fillRect(thinAlpha, size, size, 12, 44, 84, 52); // 8 px tall

    const wideAlpha = new Uint8Array(size * size);
    fillRect(wideAlpha, size, size, 12, 30, 84, 66); // 36 px tall

    const thin = buildPuffyShape({
      alpha: thinAlpha,
      alphaWidth: size,
      alphaHeight: size,
      width: 1,
      height: 1,
    });
    const wide = buildPuffyShape({
      alpha: wideAlpha,
      alphaWidth: size,
      alphaHeight: size,
      width: 1,
      height: 1,
    });

    expect(thin.isFlatFallback).toBe(false);
    expect(wide.isFlatFallback).toBe(false);
    assertValidGeometry(thin);
    assertValidGeometry(wide);
    assertWatertightManifold(thin);
    assertWatertightManifold(wide);

    expect(thin.maxZ).toBeGreaterThan(0);
    expect(wide.maxZ).toBeGreaterThan(0);
    expect(thin.maxZ).toBeLessThan(wide.maxZ * 0.6);

    // Separate parts in a single image: thin bar on top, wide bar on bottom.
    const combinedAlpha = new Uint8Array(size * size);
    fillRect(combinedAlpha, size, size, 12, 14, 84, 22); // top (y > 0.2)
    fillRect(combinedAlpha, size, size, 12, 46, 84, 82); // bottom (y < 0)

    const combined = buildPuffyShape({
      alpha: combinedAlpha,
      alphaWidth: size,
      alphaHeight: size,
      width: 1,
      height: 1,
    });

    expect(combined.isFlatFallback).toBe(false);
    assertValidGeometry(combined);
    assertWatertightManifold(combined);

    let topMaxZ = 0;
    let bottomMaxZ = 0;
    for (let i = 0; i < combined.positions.length; i += 3) {
      const y = combined.positions[i + 1];
      const z = Math.abs(combined.positions[i + 2]);
      if (y > 0.15) {
        topMaxZ = Math.max(topMaxZ, z);
      } else if (y < -0.05) {
        bottomMaxZ = Math.max(bottomMaxZ, z);
      }
    }

    expect(topMaxZ).toBeGreaterThan(0);
    expect(bottomMaxZ).toBeGreaterThan(0);
    expect(topMaxZ).toBeLessThan(bottomMaxZ * 0.6);
  });

  it("keeps the hole in a ring and closes both inner and outer rims", () => {
    const size = 96;
    const alpha = makeRingAlpha(size, size, 40, 18);
    const shape = buildPuffyShape({
      alpha,
      alphaWidth: size,
      alphaHeight: size,
      width: 1,
      height: 1,
    });

    expect(shape.isFlatFallback).toBe(false);
    assertValidGeometry(shape);
    assertWatertightManifold(shape);

    let innerBoundaryCount = 0;
    let outerBoundaryCount = 0;
    let midRingMaxZ = 0;

    for (let i = 0; i < shape.positions.length; i += 3) {
      const x = shape.positions[i];
      const y = shape.positions[i + 1];
      const z = shape.positions[i + 2];
      const r = Math.hypot(x, y);

      // No vertex inside the central hole (inner radius is 18/96 = 0.1875).
      expect(r).toBeGreaterThan(0.14);

      if (z === 0) {
        if (r < 0.25) {
          innerBoundaryCount += 1;
        } else if (r > 0.35) {
          outerBoundaryCount += 1;
        }
      } else if (r > 0.24 && r < 0.35) {
        midRingMaxZ = Math.max(midRingMaxZ, Math.abs(z));
      }
    }

    expect(innerBoundaryCount).toBeGreaterThan(10);
    expect(outerBoundaryCount).toBeGreaterThan(20);
    expect(midRingMaxZ).toBeGreaterThan(0);

    // No triangle covers the center of the hole (0, 0).
    for (let i = 0; i < shape.indices.length; i += 3) {
      const ia = shape.indices[i] * 3;
      const ib = shape.indices[i + 1] * 3;
      const ic = shape.indices[i + 2] * 3;
      const coversCenter = pointInTriangle2D(
        0,
        0,
        shape.positions[ia],
        shape.positions[ia + 1],
        shape.positions[ib],
        shape.positions[ib + 1],
        shape.positions[ic],
        shape.positions[ic + 1],
      );
      expect(coversCenter).toBe(false);
    }
  });

  it("enforces the 6,000 triangle limit even on solid and complex inputs", () => {
    // 100% opaque 96x96 square
    const solid96 = new Uint8Array(96 * 96).fill(255);
    const solidShape96 = buildPuffyShape({
      alpha: solid96,
      alphaWidth: 96,
      alphaHeight: 96,
      width: 2,
      height: 2,
    });
    expect(solidShape96.isFlatFallback).toBe(false);
    assertValidGeometry(solidShape96);
    assertWatertightManifold(solidShape96);
    expect(solidShape96.indices.length / 3).toBeLessThanOrEqual(
      PUFFY_MAX_TRIANGLES,
    );

    // Large 256x192 solid image (tests downscaling + triangle cap)
    const solidLarge = new Uint8Array(256 * 192).fill(255);
    const solidShapeLarge = buildPuffyShape({
      alpha: solidLarge,
      alphaWidth: 256,
      alphaHeight: 192,
      width: 4,
      height: 3,
    });
    expect(solidShapeLarge.isFlatFallback).toBe(false);
    assertValidGeometry(solidShapeLarge);
    assertWatertightManifold(solidShapeLarge);
    expect(solidShapeLarge.indices.length / 3).toBeLessThanOrEqual(
      PUFFY_MAX_TRIANGLES,
    );

    // Dense multi-island checkerboard pattern
    const checker = new Uint8Array(96 * 96);
    for (let y = 0; y < 96; y += 1) {
      for (let x = 0; x < 96; x += 1) {
        if ((Math.floor(x / 6) + Math.floor(y / 6)) % 2 === 0) {
          checker[y * 96 + x] = 255;
        }
      }
    }
    const checkerShape = buildPuffyShape({
      alpha: checker,
      alphaWidth: 96,
      alphaHeight: 96,
      width: 1,
      height: 1,
    });
    expect(checkerShape.isFlatFallback).toBe(false);
    assertValidGeometry(checkerShape);
    assertWatertightManifold(checkerShape);
    expect(checkerShape.indices.length / 3).toBeLessThanOrEqual(
      PUFFY_MAX_TRIANGLES,
    );
  });

  it("returns a valid flat shape instead of throwing for empty or strange images", () => {
    const cases = [
      {
        name: "all transparent 96x96",
        input: {
          alpha: new Uint8Array(96 * 96),
          alphaWidth: 96,
          alphaHeight: 96,
          width: 2,
          height: 1,
        },
      },
      {
        name: "1x1 opaque",
        input: {
          alpha: new Uint8Array([255]),
          alphaWidth: 1,
          alphaHeight: 1,
          width: 1,
          height: 1,
        },
      },
      {
        name: "1x1 transparent",
        input: {
          alpha: new Uint8Array([0]),
          alphaWidth: 1,
          alphaHeight: 1,
          width: 1,
          height: 1,
        },
      },
      {
        name: "0x0 empty",
        input: {
          alpha: new Uint8Array(0),
          alphaWidth: 0,
          alphaHeight: 0,
          width: 1,
          height: 1,
        },
      },
      {
        name: "truncated alpha buffer",
        input: {
          alpha: new Uint8Array(10),
          alphaWidth: 32,
          alphaHeight: 32,
          width: 1,
          height: 1,
        },
      },
    ];

    for (const testCase of cases) {
      const shape = buildPuffyShape(testCase.input);
      expect(shape.isFlatFallback, testCase.name).toBe(true);
      expect(shape.maxZ, testCase.name).toBe(0);
      assertValidGeometry(shape);
      for (let i = 2; i < shape.positions.length; i += 3) {
        expect(shape.positions[i], testCase.name).toBe(0);
      }
    }
  });
});
