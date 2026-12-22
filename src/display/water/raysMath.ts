export const LIGHT_RAY_COUNT = 5;

export interface LightRaySpec {
  readonly anchorU: number;
  readonly widthU: number;
  readonly tilt: number;
  readonly swayAmpU: number;
  readonly swayFreq: number;
  readonly intensityFreq: number;
  readonly baseAlpha: number;
  readonly phase: number;
}

export interface EvaluatedLightRay {
  readonly centerU: number;
  readonly widthU: number;
  readonly tilt: number;
  readonly alpha: number;
}

export interface ShimmerPhases {
  readonly phaseA: number;
  readonly phaseB: number;
}

const RAY_ANCHORS = [0.16, 0.34, 0.52, 0.7, 0.86] as const;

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
 * Builds 5 soft, slowly swaying sunlight shaft specs using the injected `random`.
 */
export function createLightRays(
  random: () => number = Math.random,
): LightRaySpec[] {
  return RAY_ANCHORS.map((anchor) => ({
    anchorU: clamp(anchor + randomBetween(-0.025, 0.025, random), 0.08, 0.92),
    widthU: randomBetween(0.065, 0.115, random),
    tilt: randomBetween(0.11, 0.21, random),
    swayAmpU: randomBetween(0.018, 0.036, random),
    // Very slow sway & breathing (period ~18-35 s) so rays never flicker.
    swayFreq: randomBetween(0.18, 0.34, random),
    intensityFreq: randomBetween(0.14, 0.26, random),
    baseAlpha: randomBetween(0.065, 0.11, random),
    phase: randomBetween(0, Math.PI * 2, random),
  }));
}

/**
 * Advances elapsed rays & shimmer time in seconds.
 */
export function stepRaysTime(time: number, dt: number): number {
  const safeTime = Number.isFinite(time) && time > 0 ? time : 0;
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  return safeTime + safeDt;
}

/**
 * Closed-form evaluation of one light ray at `time` seconds.
 */
export function evaluateLightRay(
  ray: Readonly<LightRaySpec>,
  time: number,
): EvaluatedLightRay {
  const safeTime = Number.isFinite(time) ? time : 0;
  const centerU =
    ray.anchorU + Math.sin(safeTime * ray.swayFreq + ray.phase) * ray.swayAmpU;
  const breath =
    0.76 + 0.24 * Math.sin(safeTime * ray.intensityFreq + ray.phase * 1.3);
  return {
    centerU: clamp(centerU, 0.02, 0.98),
    widthU: ray.widthU,
    tilt: ray.tilt,
    alpha: ray.baseAlpha * breath,
  };
}

/**
 * Closed-form shimmer wave phases for the floor caustics at `time` seconds.
 */
export function evaluateShimmerPhases(time: number): ShimmerPhases {
  const safeTime = Number.isFinite(time) ? time : 0;
  return {
    phaseA: safeTime * 0.58,
    phaseB: safeTime * 0.41,
  };
}
