import { MAX_QUALITY_LEVEL, SLOW_FRAME_THRESHOLD_MS } from "./quality";

/**
 * Many TVs and projectors show only 30 pictures per second. Frames then take
 * 33 ms however simple the scene is, which looks like a slow computer. If the
 * lowest quality is no faster than the highest, the drawing isn't the problem.
 */
export interface ScreenRateState {
  /** Smoothed frame time at full quality. */
  readonly topMs: number | null;
  /** Smoothed frame time at the lowest quality, and how long it was measured. */
  readonly bottomMs: number | null;
  readonly bottomSeconds: number;
  /** True once we know that lowering quality doesn't help. */
  readonly limitedByScreen: boolean;
}

const SMOOTHING_SECONDS = 2;
const PROOF_SECONDS = 6;
/** Lower quality must save at least this share of the time to be worth it. */
const WORTHWHILE = 0.85;

export function createScreenRateState(): ScreenRateState {
  return { topMs: null, bottomMs: null, bottomSeconds: 0, limitedByScreen: false };
}

function smooth(old: number | null, value: number, dt: number): number {
  return old === null
    ? value
    : value + (old - value) * Math.exp(-dt / SMOOTHING_SECONDS);
}

export function stepScreenRate(
  state: ScreenRateState,
  level: number,
  frameMs: number,
  dt: number,
): ScreenRateState {
  if (state.limitedByScreen || !(dt > 0) || !(frameMs > 0)) {
    return state;
  }
  if (level === 0) {
    return {
      ...state,
      topMs: smooth(state.topMs, frameMs, dt),
      bottomMs: null,
      bottomSeconds: 0,
    };
  }
  if (level < MAX_QUALITY_LEVEL || state.topMs === null) {
    return { ...state, bottomMs: null, bottomSeconds: 0 };
  }
  const bottomMs = smooth(state.bottomMs, frameMs, dt);
  const bottomSeconds = state.bottomSeconds + dt;
  return {
    ...state,
    bottomMs,
    bottomSeconds,
    limitedByScreen:
      bottomSeconds >= PROOF_SECONDS &&
      bottomMs > SLOW_FRAME_THRESHOLD_MS &&
      bottomMs >= state.topMs * WORTHWHILE,
  };
}
