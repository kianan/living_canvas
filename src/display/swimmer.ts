export type SwimHeading = 1 | -1;

export interface SwimmerState {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly baseY: number;
  readonly heading: SwimHeading;
  readonly speed: number;
  readonly bobAmplitude: number;
  readonly bobFrequency: number;
  readonly phase: number;
}

export interface SwimBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

const TWO_PI = Math.PI * 2;

function clamp(value: number, min: number, max: number): number {
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value === 0 ? 0 : value;
}

/**
 * Advances a swimmer by `dt` seconds inside `bounds` without mutating inputs.
 * Horizontal motion reflects smoothly off `minX` / `maxX`, and vertical motion
 * bobs sinusoidally around `baseY`, clamped to `[minY, maxY]`.
 */
export function stepSwimmer(
  state: Readonly<SwimmerState>,
  dt: number,
  bounds: Readonly<SwimBounds>,
): SwimmerState {
  const minX = Math.min(bounds.minX, bounds.maxX);
  const maxX = Math.max(bounds.minX, bounds.maxX);
  const minY = Math.min(bounds.minY, bounds.maxY);
  const maxY = Math.max(bounds.minY, bounds.maxY);

  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const safeSpeed =
    Number.isFinite(state.speed) && state.speed > 0 ? state.speed : 0;

  const spanX = maxX - minX;
  let nextX: number;
  let nextHeading: SwimHeading = state.heading;

  if (spanX <= 0) {
    nextX = minX === 0 ? 0 : minX;
  } else {
    const clampedX = clamp(state.x, minX, maxX);
    const period = spanX * 2;
    const unwrappedStart =
      state.heading === 1 ? clampedX - minX : period - (clampedX - minX);
    const travel = safeSpeed * safeDt;
    const unwrappedEnd =
      (((unwrappedStart + travel) % period) + period) % period;

    if (unwrappedEnd < spanX) {
      nextX = clamp(minX + unwrappedEnd, minX, maxX);
      nextHeading = 1;
    } else {
      nextX = clamp(minX + (period - unwrappedEnd), minX, maxX);
      nextHeading = -1;
    }
  }

  const nextPhase =
    (((state.phase + state.bobFrequency * safeDt) % TWO_PI) + TWO_PI) % TWO_PI;
  const rawY = state.baseY + Math.sin(nextPhase) * state.bobAmplitude;
  const nextY = clamp(rawY, minY, maxY);

  return {
    x: nextX,
    y: nextY,
    z: state.z,
    baseY: state.baseY,
    heading: nextHeading,
    speed: state.speed,
    bobAmplitude: state.bobAmplitude,
    bobFrequency: state.bobFrequency,
    phase: nextPhase === 0 ? 0 : nextPhase,
  };
}
