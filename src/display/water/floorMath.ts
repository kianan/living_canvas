import { FLOOR_MAX_HEIGHT_FRACTION } from "./types";

export interface StoneSpec {
  readonly u: number;
  readonly radiusYFraction: number;
  readonly aspectRatio: number;
  readonly embedRatio: number;
  readonly rotation: number;
  readonly shade: number;
}

export interface StoneWorldPlacement {
  readonly x: number;
  readonly y: number;
  readonly radiusX: number;
  readonly radiusY: number;
  readonly rotation: number;
  readonly shade: number;
}

export const FLOOR_SEGMENTS = 72;

function clamp(value: number, min: number, max: number): number {
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value === 0 ? 0 : value;
}

function randomBetween(min: number, max: number, random: () => number): number {
  const r = clamp(Number.isFinite(random()) ? random() : 0.5, 0, 1);
  return min + r * (max - min);
}

/**
 * Main sandy floor height as a fraction of viewport height at horizontal position `u` in `[0, 1]`.
 * Always gently uneven and strictly inside the bottom 12 % (`[0.055, 0.12]`).
 */
export function floorHeightFraction(u: number): number {
  const safeU = Number.isFinite(u) ? u : 0.5;
  const base = 0.088;
  const wave =
    0.015 * Math.sin(safeU * Math.PI * 2.1 + 0.4) +
    0.009 * Math.sin(safeU * Math.PI * 4.3 + 1.9) +
    0.005 * Math.cos(safeU * Math.PI * 6.7 + 0.8);
  return clamp(base + wave, 0.055, FLOOR_MAX_HEIGHT_FRACTION);
}

/**
 * Subtle back sand ridge behind the main floor for depth layering; also stays within bottom 12 %.
 */
export function backFloorHeightFraction(u: number): number {
  const safeU = Number.isFinite(u) ? u : 0.5;
  const base = 0.096;
  const wave =
    0.013 * Math.sin(safeU * Math.PI * 1.8 + 2.5) +
    0.008 * Math.cos(safeU * Math.PI * 3.9 + 0.6);
  return clamp(base + wave, 0.06, FLOOR_MAX_HEIGHT_FRACTION);
}

const STONE_ANCHORS: readonly {
  readonly u: number;
  readonly minR: number;
  readonly maxR: number;
  readonly minAspect: number;
  readonly maxAspect: number;
}[] = [
  { u: 0.14, minR: 0.019, maxR: 0.025, minAspect: 1.35, maxAspect: 1.65 },
  { u: 0.185, minR: 0.012, maxR: 0.016, minAspect: 1.25, maxAspect: 1.5 },
  { u: 0.35, minR: 0.016, maxR: 0.022, minAspect: 1.4, maxAspect: 1.7 },
  { u: 0.56, minR: 0.018, maxR: 0.024, minAspect: 1.3, maxAspect: 1.65 },
  { u: 0.61, minR: 0.011, maxR: 0.015, minAspect: 1.2, maxAspect: 1.45 },
  { u: 0.74, minR: 0.015, maxR: 0.021, minAspect: 1.35, maxAspect: 1.65 },
];

/**
 * Builds deterministic rounded stone specs along the sandy floor using the provided `random`.
 */
export function createStoneSpecs(
  random: () => number = Math.random,
): StoneSpec[] {
  return STONE_ANCHORS.map((anchor) => ({
    u: clamp(anchor.u + randomBetween(-0.014, 0.014, random), 0.08, 0.88),
    radiusYFraction: randomBetween(anchor.minR, anchor.maxR, random),
    aspectRatio: randomBetween(anchor.minAspect, anchor.maxAspect, random),
    embedRatio: randomBetween(0.42, 0.64, random),
    rotation: randomBetween(-0.14, 0.14, random),
    shade: randomBetween(0.15, 0.9, random),
  }));
}

/**
 * Converts normalized stone specs into world coordinates at the floor plane,
 * keeping every stone rounded and seated inside the bottom 12 % across any aspect ratio.
 */
export function computeStonePlacements(
  stones: readonly StoneSpec[],
  visibleWidth: number,
  visibleHeight: number,
): StoneWorldPlacement[] {
  const safeW = Math.max(0.01, visibleWidth);
  const safeH = Math.max(0.01, visibleHeight);
  const maxFloorY = -safeH / 2 + safeH * FLOOR_MAX_HEIGHT_FRACTION;

  return stones.map((stone) => {
    const edgeFrac = floorHeightFraction(stone.u);
    const radiusY = stone.radiusYFraction * safeH;
    const rawRadiusX = radiusY * stone.aspectRatio;
    // Prevent stones from stretching too wide on narrow portrait viewports.
    const radiusX = Math.min(rawRadiusX, safeW * 0.065);
    const effectiveRadiusY = Math.min(radiusY, radiusX / 1.15);

    const floorEdgeY = -safeH / 2 + edgeFrac * safeH;
    const desiredY = -safeH / 2 + edgeFrac * stone.embedRatio * safeH;
    const clampedTopY = Math.min(
      desiredY,
      maxFloorY - effectiveRadiusY * 1.02,
      floorEdgeY - effectiveRadiusY * 0.12,
    );
    const y = Math.max(-safeH / 2 + effectiveRadiusY * 0.45, clampedTopY);
    const x = (stone.u - 0.5) * safeW;

    return {
      x,
      y,
      radiusX,
      radiusY: effectiveRadiusY,
      rotation: stone.rotation,
      shade: stone.shade,
    };
  });
}
