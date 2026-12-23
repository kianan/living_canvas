import type { SwimHeading } from "../swimmer";

export const KNOWN_MOTIONS = [
  "swim",
  "pulse",
  "jet",
  "paddle",
  "flap",
  "bob",
  "walk",
  "crawl",
  "sway",
] as const;

export type MotionKind = (typeof KNOWN_MOTIONS)[number];

const KNOWN_MOTION_SET: ReadonlySet<string> = new Set<string>(KNOWN_MOTIONS);

export function isMotionKind(value: unknown): value is MotionKind {
  return typeof value === "string" && KNOWN_MOTION_SET.has(value);
}

/** Allowed movement area in tank world coordinates. */
export interface MotionArea {
  readonly minX: number;
  readonly maxX: number;
  /** Bottom of the water column (above the sandy floor). */
  readonly minY: number;
  /** Top of the water column. */
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
  /** Resting center Y for a floor-walking animal so its feet sit on the sand. */
  readonly floorY: number;
  /** Highest center Y a floor-walking animal may reach during a tiny hop. */
  readonly floorMaxY: number;
}

export interface MotionSquash {
  readonly x: number;
  readonly y: number;
}

export interface MotionBodyWave {
  readonly phase: number;
  /** Multiplier applied to the template's `bend` (`0` = still, `1` = normal). */
  readonly amplitude: number;
  /** When true (on vertical `swimAxis: "y"`), anchors the wave at the bottom (`s = 0`) so the top sways (`s = 1`). */
  readonly anchorBottom?: boolean;
}

/** Visual pose evaluated from a motion state and drawn by the 3D scene. */
export interface MotionPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** World-space Z-axis tilt angle in radians (positive = CCW). */
  readonly tilt: number;
  /** Squash-and-stretch scale factors around `1`. */
  readonly squash: MotionSquash;
  /** Horizontal facing orientation in `[-1, 1]` (`+1` = right, `-1` = left, `0` = edge-on). */
  readonly turn: number;
  /** Logical horizontal travel direction (`+1` = right, `-1` = left). */
  readonly heading: SwimHeading;
  /** Body-wave phase and amplitude multiplier along `swimAxis`. */
  readonly bodyWave: MotionBodyWave;
  /** When true, vertical squash keeps the animal's bottom edge fixed on the sand instead of scaling around its center. */
  readonly anchorBottom?: boolean;
}

export interface MotionStateBase {
  readonly kind: MotionKind;
  readonly pose: MotionPose;
}

export interface MotionOverrides {
  readonly x?: number;
  readonly y?: number;
  readonly z?: number;
  readonly heading?: SwimHeading;
  readonly speed?: number;
  readonly bobAmplitude?: number;
}

export interface MotionCreateParams {
  readonly area: Readonly<MotionArea>;
  readonly overrides?: Readonly<MotionOverrides>;
}

/** Optional gentle steering hints supplied by the tank crowd & QR-avoidance layer. */
export interface MotionSteering {
  /** Soft horizontal pressure in `[-1, 1]` (positive nudges right, negative left). */
  readonly spreadX?: number;
  /** Soft vertical pressure in `[-1, 1]` (positive nudges up, negative down). */
  readonly spreadY?: number;
  /** Suggested heading when leaving an overcrowded third or avoiding the QR card. */
  readonly preferHeading?: SwimHeading;
  /** True when the animal is actively clearing the front QR card area. */
  readonly avoidQr?: boolean;
  /** New depth `z` computed by the tank's depth drift & QR retreat logic. */
  readonly nextZ?: number;
}

export interface MotionStepOptions {
  readonly reducedMotion?: boolean;
  readonly steering?: Readonly<MotionSteering>;
}

export interface MotionModule<S extends MotionStateBase = MotionStateBase> {
  readonly kind: MotionKind;
  /** Maximum instantaneous speed in world units per second. */
  readonly maxSpeed: number;
  /** True for animals that live on the sandy floor (`walk`). */
  readonly staysOnFloor: boolean;
  create(
    params: Readonly<MotionCreateParams>,
    random?: () => number,
  ): S;
  step(
    state: Readonly<S>,
    dt: number,
    area: Readonly<MotionArea>,
    options?: Readonly<MotionStepOptions>,
  ): S;
}

export const TWO_PI = Math.PI * 2;
export const MAX_MOTION_STEP_SECONDS = 1 / 60;
export const REDUCED_MOTION_SCALE = 0.35;

export function clamp(value: number, min: number, max: number): number {
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value === 0 ? 0 : value;
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

export function wrapTwoPi(angle: number): number {
  const safe = Number.isFinite(angle) ? angle : 0;
  const wrapped = ((safe % TWO_PI) + TWO_PI) % TWO_PI;
  return wrapped === 0 ? 0 : wrapped;
}

export function safeRandom(random: () => number): number {
  const value = random();
  return clamp01(Number.isFinite(value) ? value : 0.5);
}

export function randomBetween(
  min: number,
  max: number,
  random: () => number,
): number {
  if (max <= min) {
    return min;
  }
  return min + safeRandom(random) * (max - min);
}

/**
 * Seeds a 32-bit deterministic PRNG state from an injected `random` function.
 */
export function seedRng(random: () => number): number {
  const a = Math.floor(safeRandom(random) * 0x1_0000_0000) >>> 0;
  const b = Math.floor(safeRandom(random) * 0x1_0000_0000) >>> 0;
  return ((a ^ ((b << 13) | (b >>> 19)) ^ 0x9e3779b9) >>> 0) || 1;
}

/**
 * Pure LCG step returning the next PRNG state and a uniform sample in `[0, 1)`.
 */
export function nextRng(state: number): {
  readonly state: number;
  readonly value: number;
} {
  const next = (Math.imul(1664525, state >>> 0) + 1013904223) >>> 0;
  return {
    state: next,
    value: next / 0x1_0000_0000,
  };
}

export function rngRange(
  state: number,
  min: number,
  max: number,
): { readonly state: number; readonly value: number } {
  const draw = nextRng(state);
  return {
    state: draw.state,
    value: max <= min ? min : min + draw.value * (max - min),
  };
}

export function normalizeArea(area: Readonly<MotionArea>): MotionArea {
  const minX = Math.min(area.minX, area.maxX);
  const maxX = Math.max(area.minX, area.maxX);
  const minY = Math.min(area.minY, area.maxY);
  const maxY = Math.max(area.minY, area.maxY);
  const minZ = Math.min(area.minZ, area.maxZ);
  const maxZ = Math.max(area.minZ, area.maxZ);
  const floorY = Math.min(area.floorY, area.floorMaxY);
  const floorMaxY = Math.max(area.floorY, area.floorMaxY);
  return { minX, maxX, minY, maxY, minZ, maxZ, floorY, floorMaxY };
}
