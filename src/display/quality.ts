/** Frames averaging longer than this (ms) for 5 s step quality down. */
export const SLOW_FRAME_THRESHOLD_MS = 22;

/** Seconds of slow average frame time before stepping down one level. */
export const STEP_DOWN_SECONDS = 5;

/** Seconds of good frame time before trying one step up. */
export const STEP_UP_SECONDS = 60;

/** A quality level that failed this many times is never tried again. */
export const MAX_LEVEL_FAILURES = 2;

export type BubbleQuality = "full" | "reduced";

export interface QualitySettings {
  readonly level: number;
  readonly maxPixelRatio: number;
  readonly bubbles: BubbleQuality;
  readonly bubbleScale: number;
  readonly raysAndShimmer: boolean;
}

/**
 * Quality ladder ordered from highest (index 0) to lowest (last index):
 * 0: pixel ratio 2, full bubbles, rays & shimmer on
 * 1: pixel ratio 1.5, full bubbles, rays & shimmer on
 * 2: pixel ratio 1, full bubbles, rays & shimmer on
 * 3: pixel ratio 1, fewer bubbles, rays & shimmer on
 * 4: pixel ratio 1, fewer bubbles, rays & shimmer off
 *
 * Animals are never removed for speed.
 */
export const QUALITY_LEVELS: readonly QualitySettings[] = Object.freeze([
  Object.freeze({
    level: 0,
    maxPixelRatio: 2,
    bubbles: "full",
    bubbleScale: 1,
    raysAndShimmer: true,
  }),
  Object.freeze({
    level: 1,
    maxPixelRatio: 1.5,
    bubbles: "full",
    bubbleScale: 1,
    raysAndShimmer: true,
  }),
  Object.freeze({
    level: 2,
    maxPixelRatio: 1,
    bubbles: "full",
    bubbleScale: 1,
    raysAndShimmer: true,
  }),
  Object.freeze({
    level: 3,
    maxPixelRatio: 1,
    bubbles: "reduced",
    bubbleScale: 0.4,
    raysAndShimmer: true,
  }),
  Object.freeze({
    level: 4,
    maxPixelRatio: 1,
    bubbles: "reduced",
    bubbleScale: 0.4,
    raysAndShimmer: false,
  }),
]);

export const MAX_QUALITY_LEVEL = QUALITY_LEVELS.length - 1;

const TIME_EPSILON = 1e-9;
const MAX_STEP_ITERATIONS = 1000;

export interface QualityState {
  readonly level: number;
  readonly failures: readonly number[];
  readonly slowSeconds: number;
  readonly slowTotalMs: number;
  readonly goodSeconds: number;
}

export function createQualityState(): QualityState {
  return {
    level: 0,
    failures: QUALITY_LEVELS.map(() => 0),
    slowSeconds: 0,
    slowTotalMs: 0,
    goodSeconds: 0,
  };
}

export function getQualitySettings(
  state: Readonly<QualityState>,
): QualitySettings {
  const index = Math.max(0, Math.min(MAX_QUALITY_LEVEL, state.level));
  return QUALITY_LEVELS[index];
}

export function canStepUp(state: Readonly<QualityState>): boolean {
  if (state.level <= 0) {
    return false;
  }
  const targetLevel = state.level - 1;
  return (state.failures[targetLevel] ?? 0) < MAX_LEVEL_FAILURES;
}

/**
 * Advances the adaptive quality state machine by `dtSeconds` at observed `frameMs`.
 * Pure, uses seconds, and produces the same transitions for one long step as for
 * several shorter steps summing to the same duration.
 */
export function stepQuality(
  state: Readonly<QualityState>,
  frameMs: number,
  dtSeconds: number,
): QualityState {
  if (
    !Number.isFinite(frameMs) ||
    frameMs < 0 ||
    !Number.isFinite(dtSeconds) ||
    dtSeconds <= 0
  ) {
    return state;
  }

  let level = Math.max(0, Math.min(MAX_QUALITY_LEVEL, state.level));
  const failures = QUALITY_LEVELS.map((_, i) => state.failures[i] ?? 0);
  let slowSeconds =
    Number.isFinite(state.slowSeconds) && state.slowSeconds > 0
      ? state.slowSeconds
      : 0;
  let slowTotalMs =
    Number.isFinite(state.slowTotalMs) && state.slowTotalMs > 0
      ? state.slowTotalMs
      : 0;
  let goodSeconds =
    Number.isFinite(state.goodSeconds) && state.goodSeconds > 0
      ? state.goodSeconds
      : 0;

  let remaining = dtSeconds;
  let iterations = 0;

  while (remaining > TIME_EPSILON && iterations < MAX_STEP_ITERATIONS) {
    iterations += 1;

    if (slowSeconds > 0 || frameMs > SLOW_FRAME_THRESHOLD_MS) {
      if (frameMs > SLOW_FRAME_THRESHOLD_MS) {
        goodSeconds = 0;
      }

      const stepUpAllowed =
        level > 0 && failures[level - 1] < MAX_LEVEL_FAILURES;

      if (slowSeconds > 0 && frameMs < SLOW_FRAME_THRESHOLD_MS) {
        // Compute how long until the running slow-interval average drops back to <= threshold.
        const excess = slowTotalMs - SLOW_FRAME_THRESHOLD_MS * slowSeconds;
        if (excess <= TIME_EPSILON) {
          slowSeconds = 0;
          slowTotalMs = 0;
          continue;
        }

        const timeToRecover = excess / (SLOW_FRAME_THRESHOLD_MS - frameMs);
        const timeToStepDown = Math.max(0, STEP_DOWN_SECONDS - slowSeconds);

        if (timeToRecover <= timeToStepDown + TIME_EPSILON) {
          if (remaining + TIME_EPSILON >= timeToRecover) {
            remaining = Math.max(0, remaining - timeToRecover);
            if (stepUpAllowed) {
              goodSeconds += timeToRecover;
            }
            slowSeconds = 0;
            slowTotalMs = 0;
            continue;
          }
          slowSeconds += remaining;
          slowTotalMs += frameMs * remaining;
          if (stepUpAllowed) {
            goodSeconds += remaining;
          }
          break;
        }

        // Still above threshold by the time 5 seconds elapse.
        if (remaining + TIME_EPSILON >= timeToStepDown) {
          remaining = Math.max(0, remaining - timeToStepDown);
          if (level < MAX_QUALITY_LEVEL) {
            failures[level] += 1;
            level += 1;
          }
          slowSeconds = 0;
          slowTotalMs = 0;
          goodSeconds = 0;
          continue;
        }

        slowSeconds += remaining;
        slowTotalMs += frameMs * remaining;
        if (stepUpAllowed) {
          goodSeconds += remaining;
        }
        break;
      }

      if (level >= MAX_QUALITY_LEVEL) {
        // Already at the lowest quality level; never remove animals.
        slowSeconds = 0;
        slowTotalMs = 0;
        if (frameMs <= SLOW_FRAME_THRESHOLD_MS && stepUpAllowed) {
          continue;
        }
        break;
      }

      const timeToStepDown = Math.max(0, STEP_DOWN_SECONDS - slowSeconds);
      if (remaining + TIME_EPSILON >= timeToStepDown) {
        remaining = Math.max(0, remaining - timeToStepDown);
        failures[level] += 1;
        level += 1;
        slowSeconds = 0;
        slowTotalMs = 0;
        goodSeconds = 0;
        continue;
      }

      slowSeconds += remaining;
      slowTotalMs += frameMs * remaining;
      if (frameMs <= SLOW_FRAME_THRESHOLD_MS && stepUpAllowed) {
        goodSeconds += remaining;
      }
      break;
    }

    // Good frame (frameMs <= SLOW_FRAME_THRESHOLD_MS and no active slow stretch).
    const stepUpAllowed = level > 0 && failures[level - 1] < MAX_LEVEL_FAILURES;
    if (!stepUpAllowed) {
      goodSeconds = 0;
      break;
    }

    const timeToStepUp = Math.max(0, STEP_UP_SECONDS - goodSeconds);
    if (remaining + TIME_EPSILON >= timeToStepUp) {
      remaining = Math.max(0, remaining - timeToStepUp);
      level -= 1;
      goodSeconds = 0;
      slowSeconds = 0;
      slowTotalMs = 0;
      continue;
    }

    goodSeconds += remaining;
    break;
  }

  return {
    level,
    failures,
    slowSeconds,
    slowTotalMs,
    goodSeconds,
  };
}
