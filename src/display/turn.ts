import type { SwimBounds, SwimHeading, SwimmerState } from "./swimmer";

const TWO_PI = Math.PI * 2;
const TIME_EPSILON = 1e-12;
const MAX_STEP_ITERATIONS = 10_000;

/** Total time in seconds for a fish to complete a 180-degree edge turn. */
export const TURN_DURATION = 0.7;

/** Speed multiplier at the very start of a turn; ramps linearly back to 1.0. */
export const TURN_MIN_SPEED_FACTOR = 0.25;

export interface TurningSwimmerState extends SwimmerState {
  /** Linear progress through the current turn in `[0, 1]`; `1` means fully aligned with `heading`. */
  readonly turnProgress: number;
  /** Visual horizontal facing orientation in `[-1, 1]` (`+1` = right, `-1` = left, `0` = edge-on). */
  readonly turn: number;
}

export interface SpawnTurningSwimmerParams {
  readonly minDepthZ: number;
  readonly maxDepthZ: number;
  readonly minSpeed: number;
  readonly maxSpeed: number;
  readonly minBobAmplitude: number;
  readonly maxBobAmplitude: number;
  readonly minBobFrequency: number;
  readonly maxBobFrequency: number;
  readonly getBoundsAtDepth: (z: number) => SwimBounds;
  readonly overrides?: {
    readonly x?: number;
    readonly y?: number;
    readonly z?: number;
    readonly heading?: SwimHeading;
    readonly speed?: number;
    readonly bobAmplitude?: number;
  };
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value === 0 ? 0 : value;
}

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function randomBetween(min: number, max: number, random: () => number): number {
  if (max <= min) {
    return min;
  }
  return min + clamp(random(), 0, 1) * (max - min);
}

/**
 * Cubic Hermite smoothstep on `[0, 1]`.
 * Accelerates through the midpoint (`u = 0.5`), keeping the edge-on thin-line
 * portion of a turn brief (< 0.1 s for a 0.7 s turn).
 */
export function smoothstep(u: number): number {
  const t = clamp(Number.isFinite(u) ? u : 0, 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Y-axis rotation angle in `[0, π]` for a right-facing fish:
 * `0` faces right (`+1`), `π` faces left (`-1`), `π/2` is edge-on (`0`).
 */
export function computeTurnAngle(
  heading: SwimHeading,
  turnProgress: number,
): number {
  const eased = smoothstep(turnProgress);
  const angle = heading === 1 ? Math.PI * (1 - eased) : Math.PI * eased;
  return normalizeZero(angle);
}

/**
 * Visual horizontal facing projection `cos(angle)` in `[-1, 1]`.
 */
export function computeTurn(
  heading: SwimHeading,
  turnProgress: number,
): number {
  const value = Math.cos(computeTurnAngle(heading, turnProgress));
  if (Math.abs(value) < 1e-12) {
    return 0;
  }
  return clamp(value, -1, 1);
}

/**
 * Instantaneous horizontal speed multiplier during a turn.
 * Starts at `TURN_MIN_SPEED_FACTOR` and ramps linearly back to `1`.
 */
export function turnSpeedFactor(turnProgress: number): number {
  const u = clamp(Number.isFinite(turnProgress) ? turnProgress : 1, 0, 1);
  return TURN_MIN_SPEED_FACTOR + (1 - TURN_MIN_SPEED_FACTOR) * u;
}

/**
 * Exact antiderivative of `turnSpeedFactor(u)` from `0` to `u`.
 */
function turnDistanceIntegral(u: number): number {
  return (
    TURN_MIN_SPEED_FACTOR * u + 0.5 * (1 - TURN_MIN_SPEED_FACTOR) * u * u
  );
}

/**
 * Exact inverse of `turnDistanceIntegral(u)` for `target >= 0`.
 */
function invertTurnDistanceIntegral(target: number): number {
  if (target <= 0) {
    return 0;
  }
  const a = 0.5 * (1 - TURN_MIN_SPEED_FACTOR);
  const b = TURN_MIN_SPEED_FACTOR;
  const discriminant = b * b + 4 * a * target;
  return (-b + Math.sqrt(Math.max(0, discriminant))) / (2 * a);
}

/**
 * Advances a turning swimmer by `dt` seconds inside `bounds` without mutating inputs.
 * Uses exact piecewise analytical integration so one long step equals several short ones.
 */
export function stepTurningSwimmer(
  state: Readonly<TurningSwimmerState>,
  dt: number,
  bounds: Readonly<SwimBounds>,
): TurningSwimmerState {
  const minX = Math.min(bounds.minX, bounds.maxX);
  const maxX = Math.max(bounds.minX, bounds.maxX);
  const minY = Math.min(bounds.minY, bounds.maxY);
  const maxY = Math.max(bounds.minY, bounds.maxY);

  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const safeSpeed =
    Number.isFinite(state.speed) && state.speed > 0 ? state.speed : 0;

  const spanX = maxX - minX;
  let x = clamp(state.x, minX, maxX);
  let heading: SwimHeading = state.heading;
  let turnProgress = clamp(
    Number.isFinite(state.turnProgress) ? state.turnProgress : 1,
    0,
    1,
  );

  if (safeDt > 0) {
    if (spanX <= 0 || safeSpeed <= 0) {
      if (spanX <= 0) {
        x = normalizeZero(minX);
      }
      turnProgress = clamp(turnProgress + safeDt / TURN_DURATION, 0, 1);
    } else {
      const fullTurnDist = safeSpeed * TURN_DURATION * turnDistanceIntegral(1);
      const canUseCycleMod = spanX > fullTurnDist;
      const fullCyclePeriod = canUseCycleMod
        ? 2 * (TURN_DURATION + (spanX - fullTurnDist) / safeSpeed)
        : 0;

      let remainingDt = safeDt;
      let iterations = 0;

      while (remainingDt > TIME_EPSILON && iterations < MAX_STEP_ITERATIONS) {
        iterations += 1;

        const distToEdge = heading === 1 ? maxX - x : x - minX;

        if (turnProgress < 1) {
          const uStep = Math.min(1, turnProgress + remainingDt / TURN_DURATION);
          const stepDist =
            safeSpeed *
            TURN_DURATION *
            (turnDistanceIntegral(uStep) - turnDistanceIntegral(turnProgress));

          if (stepDist < distToEdge) {
            const consumedDt = (uStep - turnProgress) * TURN_DURATION;
            x = clamp(x + heading * stepDist, minX, maxX);
            turnProgress = uStep;
            remainingDt = Math.max(0, remainingDt - consumedDt);
          } else {
            const targetIntegral =
              turnDistanceIntegral(turnProgress) +
              distToEdge / (safeSpeed * TURN_DURATION);
            const uHit = clamp(
              invertTurnDistanceIntegral(targetIntegral),
              turnProgress,
              uStep,
            );
            const consumedDt = Math.max(
              0,
              (uHit - turnProgress) * TURN_DURATION,
            );
            x = heading === 1 ? maxX : minX;
            heading = heading === 1 ? -1 : 1;
            turnProgress = clamp(1 - uHit, 0, 1);
            remainingDt = Math.max(0, remainingDt - consumedDt);
          }
        } else {
          const travel = safeSpeed * remainingDt;
          if (travel < distToEdge) {
            x = clamp(x + heading * travel, minX, maxX);
            remainingDt = 0;
          } else {
            const consumedDt = distToEdge / safeSpeed;
            x = heading === 1 ? maxX : minX;
            heading = heading === 1 ? -1 : 1;
            turnProgress = 0;
            remainingDt = Math.max(0, remainingDt - consumedDt);
            if (canUseCycleMod && remainingDt >= fullCyclePeriod) {
              remainingDt %= fullCyclePeriod;
            }
          }
        }
      }
    }
  }

  const nextPhase =
    (((state.phase + state.bobFrequency * safeDt) % TWO_PI) + TWO_PI) % TWO_PI;
  const rawY = state.baseY + Math.sin(nextPhase) * state.bobAmplitude;
  const nextY = clamp(rawY, minY, maxY);

  return {
    x: normalizeZero(x),
    y: normalizeZero(nextY),
    z: state.z,
    baseY: state.baseY,
    heading,
    speed: state.speed,
    bobAmplitude: state.bobAmplitude,
    bobFrequency: state.bobFrequency,
    phase: normalizeZero(nextPhase),
    turnProgress: normalizeZero(turnProgress),
    turn: computeTurn(heading, turnProgress),
  };
}

/**
 * Pure helper that builds an initial turning swimmer state using an injectable
 * `random` function so spawns are deterministic in tests.
 */
export function createTurningSwimmer(
  params: SpawnTurningSwimmerParams,
  random: () => number = Math.random,
): TurningSwimmerState {
  const overrides = params.overrides;
  const z =
    overrides?.z !== undefined && Number.isFinite(overrides.z)
      ? clamp(overrides.z, params.minDepthZ, params.maxDepthZ)
      : randomBetween(params.minDepthZ, params.maxDepthZ, random);

  const bounds = params.getBoundsAtDepth(z);
  const minX = Math.min(bounds.minX, bounds.maxX);
  const maxX = Math.max(bounds.minX, bounds.maxX);
  const minY = Math.min(bounds.minY, bounds.maxY);
  const maxY = Math.max(bounds.minY, bounds.maxY);

  const halfHeightSpan = Math.max(0, (maxY - minY) / 2);
  const bobAmplitude =
    overrides?.bobAmplitude !== undefined &&
    Number.isFinite(overrides.bobAmplitude)
      ? Math.max(0, overrides.bobAmplitude)
      : Math.min(
          randomBetween(params.minBobAmplitude, params.maxBobAmplitude, random),
          halfHeightSpan * 0.35,
        );

  const baseYMin = minY + bobAmplitude;
  const baseYMax = maxY - bobAmplitude;
  const phase =
    overrides?.y !== undefined && Number.isFinite(overrides.y)
      ? 0
      : randomBetween(0, TWO_PI, random);

  const baseY =
    overrides?.y !== undefined && Number.isFinite(overrides.y)
      ? clamp(overrides.y, minY, maxY)
      : baseYMin <= baseYMax
        ? randomBetween(baseYMin, baseYMax, random)
        : (minY + maxY) / 2;

  const heading: SwimHeading =
    overrides?.heading === 1 || overrides?.heading === -1
      ? overrides.heading
      : random() < 0.5
        ? 1
        : -1;

  const speed =
    overrides?.speed !== undefined && Number.isFinite(overrides.speed)
      ? Math.max(0, overrides.speed)
      : randomBetween(params.minSpeed, params.maxSpeed, random);

  const initialX =
    overrides?.x !== undefined && Number.isFinite(overrides.x)
      ? clamp(overrides.x, minX, maxX)
      : randomBetween(minX, maxX, random);

  const initialY = clamp(baseY + Math.sin(phase) * bobAmplitude, minY, maxY);

  return {
    x: normalizeZero(initialX),
    y: normalizeZero(initialY),
    z,
    baseY,
    heading,
    speed,
    bobAmplitude,
    bobFrequency: randomBetween(
      params.minBobFrequency,
      params.maxBobFrequency,
      random,
    ),
    phase: normalizeZero(phase),
    turnProgress: 1,
    turn: computeTurn(heading, 1),
  };
}
