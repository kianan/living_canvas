const TWO_PI = Math.PI * 2;

/** Spatial angular frequency along the body from nose (s=0) to tail (s=1). */
export const BODY_WAVE_SPATIAL_FREQ = Math.PI * 1.6;

/** Baseline tail-beat frequency in Hz at zero swim speed. */
export const BODY_WAVE_BASE_HZ = 0.9;

/** Additional tail-beat frequency in Hz per world unit/second of swim speed. */
export const BODY_WAVE_SPEED_HZ = 0.55;

/** Depth displacement multiplier (relative to mesh width) used by the vertex shader. */
export const BODY_WAVE_Z_SCALE = 0.8;

/** Vertical displacement multiplier (relative to mesh height) used by the vertex shader. */
export const BODY_WAVE_Y_SCALE = 0.25;

function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

/**
 * Tail-beat frequency in Hz. Faster swimming produces a faster beat.
 */
export function bodyWaveFrequency(speed: number): number {
  const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : 0;
  return BODY_WAVE_BASE_HZ + BODY_WAVE_SPEED_HZ * safeSpeed;
}

/**
 * Tail-beat angular frequency in radians/second.
 */
export function bodyWaveAngularFrequency(speed: number): number {
  return TWO_PI * bodyWaveFrequency(speed);
}

/**
 * Amplitude envelope along the body: 0 at the nose (s = 0), 1 at the tail (s = 1).
 */
export function bodyWaveEnvelope(s: number): number {
  const clamped = clamp01(s);
  return clamped * clamped;
}

/**
 * Advances a wave phase angle by `dt` seconds at `speed`, wrapped into `[0, 2π)`.
 */
export function stepWavePhase(phase: number, speed: number, dt: number): number {
  const safePhase = Number.isFinite(phase) ? phase : 0;
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const next =
    (((safePhase + bodyWaveAngularFrequency(speed) * safeDt) % TWO_PI) +
      TWO_PI) %
    TWO_PI;
  return next === 0 ? 0 : next;
}

export type BodyWaveAnchor = "default" | "bottom";

/**
 * Computes normalized body-wave coordinate `s` in `[0, 1]` for a mesh vertex `(x, y)`:
 * - `swimAxis === "x"`: `0` at the nose, `1` at the tail (based on `noseDir`: `+1` right, `-1` left).
 * - `swimAxis === "y"` with `anchor === "default"`: `0` at the top (`+height / 2`), `1` at the bottom (`-height / 2`),
 *   so the lower part of a jellyfish or octopus trails and waves behind.
 * - `swimAxis === "y"` with `anchor === "bottom"`: `0` at the bottom (`-height / 2`), `1` at the top (`+height / 2`),
 *   so garden eels stay rooted at the sand while their tops sway.
 */
export function bodyWaveCoordinate(
  swimAxis: "x" | "y",
  x: number,
  y: number,
  width: number,
  height: number,
  noseDir: 1 | -1 = 1,
  anchor: BodyWaveAnchor = "default",
): number {
  if (swimAxis === "y") {
    const safeH = Math.max(Math.abs(height), 0.0001);
    return anchor === "bottom"
      ? clamp01(0.5 + y / safeH)
      : clamp01(0.5 - y / safeH);
  }
  const safeW = Math.max(Math.abs(width), 0.0001);
  return clamp01(0.5 - noseDir * (x / safeW));
}

/**
 * Pure lateral body-wave offset at position `s` along the fish (`0` = nose, `1` = tail)
 * at `time` seconds, scaled by `bend` and beating faster with `speed`.
 */
export function bodyWave(
  s: number,
  time: number,
  bend: number,
  speed = 1,
  phase = 0,
): number {
  const safeBend = Number.isFinite(bend) && bend > 0 ? bend : 0;
  if (safeBend === 0) {
    return 0;
  }

  const clampedS = clamp01(s);
  const safeTime = Number.isFinite(time) ? time : 0;
  const safePhase = Number.isFinite(phase) ? phase : 0;
  const omega = bodyWaveAngularFrequency(speed);
  const waveAngle =
    omega * safeTime - BODY_WAVE_SPATIAL_FREQ * clampedS + safePhase;
  const result = safeBend * bodyWaveEnvelope(clampedS) * Math.sin(waveAngle);
  return result === 0 ? 0 : result;
}
