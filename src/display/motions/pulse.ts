import type { SwimHeading } from "../swimmer";
import {
  clamp,
  clamp01,
  MAX_MOTION_STEP_SECONDS,
  normalizeArea,
  normalizeZero,
  randomBetween,
  REDUCED_MOTION_SCALE,
  TWO_PI,
  wrapTwoPi,
  type MotionArea,
  type MotionCreateParams,
  type MotionModule,
  type MotionPose,
  type MotionStateBase,
  type MotionStepOptions,
} from "./types";

/** Maximum tilt in radians (10 degrees, well inside the 15-degree limit). */
export const PULSE_MAX_TILT_RAD = (10 * Math.PI) / 180;
export const PULSE_MAX_SPEED = 2.6;

const PULSE_THRUST_FRACTION = 0.32;
const MIN_CYCLE_SECONDS = 2.6;
const MAX_CYCLE_SECONDS = 3.6;
const MIN_THRUST_SPEED = 1.15;
const MAX_THRUST_SPEED = 1.55;
const MIN_DRIFT_SPEED = 0.28;
const MAX_DRIFT_SPEED = 0.52;

export interface PulseMotionState extends MotionStateBase {
  readonly kind: "pulse";
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly heading: SwimHeading;
  readonly driftSpeed: number;
  readonly thrustSpeed: number;
  readonly cycleDuration: number;
  readonly cycleTime: number;
  readonly meanderPhase: number;
  readonly meanderFreq: number;
  readonly wavePhase: number;
  readonly tilt: number;
  readonly frozen: boolean;
}

function evaluatePulseSquash(
  cycleU: number,
  reduced: boolean,
): { readonly x: number; readonly y: number } {
  if (reduced) {
    return { x: 1, y: 1 };
  }
  if (cycleU < PULSE_THRUST_FRACTION) {
    // Squeeze inward horizontally and stretch vertically during the push.
    const t = cycleU / PULSE_THRUST_FRACTION;
    const pulse = Math.sin(t * Math.PI);
    return {
      x: 1 - 0.13 * pulse,
      y: 1 + 0.13 * pulse,
    };
  }
  // Gentle umbrella recovery during the slow sink.
  const t = (cycleU - PULSE_THRUST_FRACTION) / (1 - PULSE_THRUST_FRACTION);
  const bloom = Math.sin(t * Math.PI) * (1 - t);
  return {
    x: 1 + 0.06 * bloom,
    y: 1 - 0.05 * bloom,
  };
}

function buildPulsePose(
  x: number,
  y: number,
  z: number,
  heading: SwimHeading,
  tilt: number,
  cycleU: number,
  wavePhase: number,
  reduced: boolean,
): MotionPose {
  const inThrust = cycleU < PULSE_THRUST_FRACTION;
  const thrustWave = inThrust
    ? Math.sin((cycleU / PULSE_THRUST_FRACTION) * Math.PI)
    : 0;
  return {
    x: normalizeZero(x),
    y: normalizeZero(y),
    z: normalizeZero(z),
    tilt: normalizeZero(
      reduced ? 0 : clamp(tilt, -PULSE_MAX_TILT_RAD, PULSE_MAX_TILT_RAD),
    ),
    squash: evaluatePulseSquash(cycleU, reduced),
    turn: 1,
    heading,
    bodyWave: {
      phase: normalizeZero(wavePhase),
      amplitude: reduced ? 0 : 0.78 + 0.32 * thrustWave,
    },
  };
}

function stepPulseSubstep(
  state: Readonly<PulseMotionState>,
  subDt: number,
  area: Readonly<MotionArea>,
  options?: Readonly<MotionStepOptions>,
): PulseMotionState {
  const reduced = options?.reducedMotion === true;
  const steering = options?.steering;

  const nextZ =
    steering?.nextZ !== undefined && Number.isFinite(steering.nextZ)
      ? clamp(steering.nextZ, area.minZ, area.maxZ)
      : clamp(state.z, area.minZ, area.maxZ);

  if (state.frozen || subDt <= 0) {
    const x = clamp(state.x, area.minX, area.maxX);
    const y = clamp(state.y, area.minY, area.maxY);
    const cycleU = state.cycleTime / state.cycleDuration;
    return {
      ...state,
      x,
      y,
      z: nextZ,
      pose: buildPulsePose(
        x,
        y,
        nextZ,
        state.heading,
        0,
        cycleU,
        state.wavePhase,
        reduced,
      ),
    };
  }

  let heading: SwimHeading = state.heading;
  if (steering?.preferHeading !== undefined && !reduced) {
    heading = steering.preferHeading;
  }

  const nextCycleTime =
    (state.cycleTime + subDt) % state.cycleDuration;
  const cycleU = nextCycleTime / state.cycleDuration;
  const nextMeanderPhase = wrapTwoPi(
    state.meanderPhase + state.meanderFreq * subDt,
  );

  const spanX = area.maxX - area.minX;
  const spanY = area.maxY - area.minY;

  let vx: number;
  let vy: number;

  if (reduced) {
    vx = heading * state.driftSpeed * REDUCED_MOTION_SCALE;
    vy = Math.sin(nextMeanderPhase) * 0.08;
  } else {
    const spreadX =
      steering?.spreadX !== undefined && Number.isFinite(steering.spreadX)
        ? clamp(steering.spreadX, -1, 1) * 0.22
        : 0;
    const qrBoost = steering?.avoidQr && heading === -1 ? 1.35 : 1;
    const meander = 1 + 0.25 * Math.sin(nextMeanderPhase);
    vx = heading * state.driftSpeed * meander * qrBoost + spreadX;

    // Normalized vertical height inside water column: 0 at bottom, 1 at top.
    const vNorm = spanY > 1e-4 ? clamp01((state.y - area.minY) / spanY) : 0.5;
    // Gently bias pulses stronger near bottom and sink stronger near top so it
    // explores the whole water column without pinning against top or bottom.
    const upBias = 1.15 - 0.35 * vNorm;
    const downBias = 0.78 + 0.45 * vNorm;

    if (cycleU < PULSE_THRUST_FRACTION) {
      const t = cycleU / PULSE_THRUST_FRACTION;
      const burst = Math.sin(t * Math.PI);
      const topClearance =
        spanY > 1e-4 ? clamp01((area.maxY - state.y) / (spanY * 0.22)) : 0;
      vy = state.thrustSpeed * upBias * burst * (0.15 + 0.85 * topClearance);
    } else {
      const t =
        (cycleU - PULSE_THRUST_FRACTION) / (1 - PULSE_THRUST_FRACTION);
      const sinkProfile = Math.sin(t * Math.PI);
      const balancedSinkPeak =
        state.thrustSpeed *
        (PULSE_THRUST_FRACTION / (1 - PULSE_THRUST_FRACTION));
      const bottomClearance =
        spanY > 1e-4 ? clamp01((state.y - area.minY) / (spanY * 0.22)) : 0;
      vy =
        -balancedSinkPeak *
        downBias *
        sinkProfile *
        (0.15 + 0.85 * bottomClearance);
    }

    if (steering?.spreadY !== undefined && Number.isFinite(steering.spreadY)) {
      vy += clamp(steering.spreadY, -1, 1) * 0.22;
    }
    if (steering?.avoidQr) {
      vy += 0.35;
    }
  }

  // Enforce speed cap so no substep can exceed PULSE_MAX_SPEED.
  const speedMag = Math.hypot(vx, vy);
  const cap = PULSE_MAX_SPEED * 0.94;
  if (speedMag > cap && speedMag > 0) {
    const scale = cap / speedMag;
    vx *= scale;
    vy *= scale;
  }

  let nextX = state.x + vx * subDt;
  if (spanX <= 0) {
    nextX = area.minX;
  } else if (nextX >= area.maxX) {
    nextX = area.maxX - Math.min(spanX, nextX - area.maxX);
    heading = -1;
  } else if (nextX <= area.minX) {
    nextX = area.minX + Math.min(spanX, area.minX - nextX);
    heading = 1;
  }
  nextX = clamp(nextX, area.minX, area.maxX);

  const nextY = clamp(state.y + vy * subDt, area.minY, area.maxY);

  // Upright jellyfish tilts gently with its sideways drift (strictly <= 10 deg < 15 deg).
  const targetTilt = reduced
    ? 0
    : clamp(-vx * 0.16, -PULSE_MAX_TILT_RAD, PULSE_MAX_TILT_RAD);
  const tiltBlend = 1 - Math.exp(-subDt / 0.35);
  const nextTilt = clamp(
    state.tilt + (targetTilt - state.tilt) * tiltBlend,
    -PULSE_MAX_TILT_RAD,
    PULSE_MAX_TILT_RAD,
  );

  // Tentacles wave faster during the pulse squeeze and trail gently during the sink.
  const waveSpeed = cycleU < PULSE_THRUST_FRACTION ? 6.2 : 2.6;
  const nextWavePhase = reduced
    ? state.wavePhase
    : wrapTwoPi(state.wavePhase + waveSpeed * subDt);

  return {
    ...state,
    x: normalizeZero(nextX),
    y: normalizeZero(nextY),
    z: normalizeZero(nextZ),
    heading,
    cycleTime: normalizeZero(nextCycleTime),
    meanderPhase: normalizeZero(nextMeanderPhase),
    wavePhase: normalizeZero(nextWavePhase),
    tilt: normalizeZero(nextTilt),
    pose: buildPulsePose(
      nextX,
      nextY,
      nextZ,
      heading,
      nextTilt,
      cycleU,
      nextWavePhase,
      reduced,
    ),
  };
}

export const pulseMotion: MotionModule<PulseMotionState> = {
  kind: "pulse",
  maxSpeed: PULSE_MAX_SPEED,
  staysOnFloor: false,

  create(
    params: Readonly<MotionCreateParams>,
    random: () => number = Math.random,
  ): PulseMotionState {
    const area = normalizeArea(params.area);
    const overrides = params.overrides;

    const z =
      overrides?.z !== undefined && Number.isFinite(overrides.z)
        ? clamp(overrides.z, area.minZ, area.maxZ)
        : randomBetween(area.minZ, area.maxZ, random);

    const x =
      overrides?.x !== undefined && Number.isFinite(overrides.x)
        ? clamp(overrides.x, area.minX, area.maxX)
        : randomBetween(area.minX, area.maxX, random);

    const y =
      overrides?.y !== undefined && Number.isFinite(overrides.y)
        ? clamp(overrides.y, area.minY, area.maxY)
        : randomBetween(area.minY, area.maxY, random);

    const heading: SwimHeading =
      overrides?.heading === 1 || overrides?.heading === -1
        ? overrides.heading
        : random() < 0.5
          ? 1
          : -1;

    const frozen = overrides?.speed === 0;
    const cycleDuration = randomBetween(
      MIN_CYCLE_SECONDS,
      MAX_CYCLE_SECONDS,
      random,
    );
    const cycleTime = randomBetween(0, cycleDuration, random);
    const thrustSpeed = randomBetween(
      MIN_THRUST_SPEED,
      MAX_THRUST_SPEED,
      random,
    );
    const driftSpeed =
      overrides?.speed !== undefined &&
      Number.isFinite(overrides.speed) &&
      overrides.speed > 0
        ? Math.min(overrides.speed, MAX_DRIFT_SPEED * 1.5)
        : randomBetween(MIN_DRIFT_SPEED, MAX_DRIFT_SPEED, random);
    const meanderPhase = randomBetween(0, TWO_PI, random);
    const meanderFreq = randomBetween(0.35, 0.7, random);
    const wavePhase = randomBetween(0, TWO_PI, random);
    const cycleU = cycleTime / cycleDuration;

    return {
      kind: "pulse",
      x: normalizeZero(x),
      y: normalizeZero(y),
      z: normalizeZero(z),
      heading,
      driftSpeed,
      thrustSpeed,
      cycleDuration,
      cycleTime: normalizeZero(cycleTime),
      meanderPhase: normalizeZero(meanderPhase),
      meanderFreq,
      wavePhase: normalizeZero(wavePhase),
      tilt: 0,
      frozen,
      pose: buildPulsePose(
        x,
        y,
        z,
        heading,
        0,
        cycleU,
        wavePhase,
        false,
      ),
    };
  },

  step(
    state: Readonly<PulseMotionState>,
    dt: number,
    rawArea: Readonly<MotionArea>,
    options?: Readonly<MotionStepOptions>,
  ): PulseMotionState {
    const area = normalizeArea(rawArea);
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (safeDt === 0) {
      return stepPulseSubstep(state, 0, area, options);
    }

    const substeps = Math.max(1, Math.ceil(safeDt / MAX_MOTION_STEP_SECONDS));
    const subDt = safeDt / substeps;
    let current: PulseMotionState = state;
    for (let i = 0; i < substeps; i += 1) {
      current = stepPulseSubstep(current, subDt, area, options);
    }
    return current;
  },
};
