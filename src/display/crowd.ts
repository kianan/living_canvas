/** Up to this many animals are shown at full size. */
export const ROOMY_COUNT = 8;
export const MIN_CROWD_SCALE = 0.5;

/** Seconds until most of a size change has happened. */
const EASE_SECONDS = 0.8;

/** The fuller the tank, the smaller everyone gets, so each drawing stays visible. */
export function crowdScale(count: number): number {
  if (!(count > ROOMY_COUNT)) {
    return 1;
  }
  return Math.max(MIN_CROWD_SCALE, (ROOMY_COUNT / count) ** 0.4);
}

/** Moves `current` smoothly towards `target`; the same for one long or several short steps. */
export function easeCrowdScale(
  current: number,
  target: number,
  dt: number,
): number {
  return target + (current - target) * Math.exp(-Math.max(0, dt) / EASE_SECONDS);
}
