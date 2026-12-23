import type { SwimHeading } from "../swimmer";
import { computeTurn, turnSpeedFactor } from "../turn";
import {
  clamp,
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

/** Maximum instantaneous speed in world units per second. */
export const FLAP_MAX_SPEED = 2.0;

/** Maximum body tilt in radians (14 degrees, strictly within the 15-degree limit). */
export const FLAP_MAX_TILT_RAD = (14 * Math.PI) / 180;

/** Maximum smooth vertical height change during a wing beat (11%, within the 14% limit). */
export const FLAP_MAX_HEIGHT_CHANGE = 0.11;

/** Wing beat cycle duration bounds (2.5 to 4 seconds). */
export const FLAP_MIN_BEAT_SECONDS = 2.5;
export const FLAP_MAX_BEAT_SECONDS = 4.0;

const FLAP_TURN_DURATION = 1.0;
const BEAT_FRACTION = 0.42;
const MIN_SPEED = 0.72;
const MAX_SPEED = 1.08;
const MIN_CURVE_FREQ = 0.14;
const MAX_CURVE_FREQ = 0.22;
const BEAT_LIFT_AMPLITUDE = 0.12;
const BEAT_SURGE_AMOUNT = 0.18;
const BEAT_SQUASH_X_AMOUNT = 0.03;

export interface FlapMotionState extends MotionStateBase {
  readonly kind: "flap";
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly baseY: number;
  readonly heading: SwimHeading;
  readonly turnProgress: number;
  readonly speed: number;
  readonly curveAmplitude: number;
  readonly curveFrequency: number;
  readonly curvePhase: number;
  readonly beatDuration: number;
  readonly beatTime: number;
  readonly wavePhase: number;
  readonly tilt: number;
  readonly frozen: boolean;
}

/**
 * Smooth C1 wing-beat pulse in `[0, 1]`: rises and returns smoothly during the
 * beat fraction `[0, BEAT_FRACTION]`, and stays at `0` during the calm glide.
 */
function evaluateBeatPulse(cycleU: number): number {
  if (cycleU <= 0 || cycleU >= BEAT_FRACTION) {
    return 0;
  }
  const t = cycleU / BEAT_FRACTION;
  return 0.5 * (1 - Math.cos(TWO_PI * t));
}

/**
 * Smooth C1 vertical lift offset in `[-1, 1]`: rises steadily during each wing
 * beat (`[0, BEAT_FRACTION]`) and gently settles during the glide (`[BEAT_FRACTION, 1]`).
 */
function evaluateBeatLift(cycleU: number): number {
  if (cycleU < BEAT_FRACTION) {
    const t = cycleU / BEAT_FRACTION;
    return -Math.cos(Math.PI * t);
  }
  const t = (cycleU - BEAT_FRACTION) / (1 - BEAT_FRACTION);
  return Math.cos(Math.PI * t);
}

/**
 * Analytical time derivative of `evaluateBeatLift(cycleU)` with respect to `cycleU`.
 */
function evaluateBeatLiftRate(cycleU: number): number {
  if (cycleU < BEAT_FRACTION) {
    const t = cycleU / BEAT_FRACTION;
    return (Math.PI / BEAT_FRACTION) * Math.sin(Math.PI * t);
  }
  const t = (cycleU - BEAT_FRACTION) / (1 - BEAT_FRACTION);
  return -(Math.PI / (1 - BEAT_FRACTION)) * Math.sin(Math.PI * t);
}

function buildFlapPose(
  x: number,
  y: number,
  z: number,
  heading: SwimHeading,
  turnProgress: number,
  tilt: number,
  cycleU: number,
  wavePhase: number,
  reduced: boolean,
): MotionPose {
  const pulse = reduced ? 0 : evaluateBeatPulse(cycleU);
  return {
    x: normalizeZero(x),
    y: normalizeZero(y),
    z: normalizeZero(z),
    tilt: normalizeZero(
      reduced ? 0 : clamp(tilt, -FLAP_MAX_TILT_RAD, FLAP_MAX_TILT_RAD),
    ),
    squash: reduced
      ? { x: 1, y: 1 }
      : {
          x: normalizeZero(1 + BEAT_SQUASH_X_AMOUNT * pulse),
          y: normalizeZero(1 - FLAP_MAX_HEIGHT_CHANGE * pulse),
        },
    turn: normalizeZero(computeTurn(heading, turnProgress)),
    heading,
    bodyWave: {
      phase: normalizeZero(wavePhase),
      amplitude: reduced ? 0 : 0.35 + 0.45 * pulse,
    },
  };
}

function stepFlapSubstep(
  state: Readonly<FlapMotionState>,
  subDt: number,
  area: Readonly<MotionArea>,
  options?: Readonly<MotionStepOptions>,
): FlapMotionState {
  const reduced = options?.reducedMotion === true;
  const steering = options?.steering;

  const nextZ =
    steering?.nextZ !== undefined && Number.isFinite(steering.nextZ)
      ? clamp(steering.nextZ, area.minZ, area.maxZ)
      : clamp(state.z, area.minZ, area.maxZ);

  if (state.frozen || subDt <= 0) {
    const x = clamp(state.x, area.minX, area.maxX);
    const y = clamp(state.y, area.minY, area.maxY);
    const cycleU = state.beatTime / state.beatDuration;
    return {
      ...state,
      x: normalizeZero(x),
      y: normalizeZero(y),
      z: normalizeZero(nextZ),
      pose: buildFlapPose(
        x,
        y,
        nextZ,
        state.heading,
        state.turnProgress,
        state.tilt,
        cycleU,
        state.wavePhase,
        reduced,
      ),
    };
  }

  let heading: SwimHeading = state.heading;
  let turnProgress = clamp(
    state.turnProgress + subDt / FLAP_TURN_DURATION,
    0,
    1,
  );

  // Manta rays make long calm sweeps and only turn mid-tank to clear the QR card.
  if (
    !reduced &&
    steering?.avoidQr &&
    steering.preferHeading !== undefined &&
    steering.preferHeading !== heading &&
    turnProgress >= 0.999
  ) {
    heading = steering.preferHeading;
    turnProgress = 0;
  }

  const nextBeatTime = reduced
    ? state.beatTime
    : (state.beatTime + subDt) % state.beatDuration;
  const cycleU = nextBeatTime / state.beatDuration;
  const pulse = reduced ? 0 : evaluateBeatPulse(cycleU);

  const nextCurvePhase = reduced
    ? state.curvePhase
    : wrapTwoPi(state.curvePhase + state.curveFrequency * subDt);
  const nextWavePhase = reduced
    ? state.wavePhase
    : wrapTwoPi(state.wavePhase + (TWO_PI / state.beatDuration) * subDt);

  const surge = reduced ? 1 : 1 + BEAT_SURGE_AMOUNT * pulse;
  let speedMult = reduced ? REDUCED_MOTION_SCALE : surge;
  if (steering?.spreadX !== undefined && Number.isFinite(steering.spreadX)) {
    const aligned = clamp(steering.spreadX, -1, 1) * heading;
    speedMult *= clamp(1 + aligned * 0.25, 0.8, 1.25);
  }
  if (!reduced && steering?.avoidQr) {
    speedMult = Math.max(speedMult, 1.2);
  }

  const horizSpeed = state.speed * speedMult * turnSpeedFactor(turnProgress);

  const spanY = Math.max(0, area.maxY - area.minY);
  const effectiveLift = reduced ? 0 : Math.min(BEAT_LIFT_AMPLITUDE, spanY * 0.1);
  const effectiveAmp = reduced
    ? 0
    : Math.min(state.curveAmplitude, Math.max(0, spanY * 0.44 - effectiveLift));

  let nextBaseY = state.baseY;
  if (!reduced) {
    if (steering?.spreadY !== undefined && Number.isFinite(steering.spreadY)) {
      nextBaseY += clamp(steering.spreadY, -1, 1) * 0.22 * subDt;
    }
    if (steering?.avoidQr) {
      nextBaseY += 0.65 * subDt;
    }
  }
  const verticalPad = effectiveAmp + effectiveLift;
  const minBaseY = Math.min(area.maxY, area.minY + verticalPad);
  const maxBaseY = Math.max(minBaseY, area.maxY - verticalPad);
  nextBaseY = clamp(nextBaseY, minBaseY, maxBaseY);

  const liftOffset = reduced ? 0 : evaluateBeatLift(cycleU) * effectiveLift;
  const targetY = clamp(
    nextBaseY + Math.sin(nextCurvePhase) * effectiveAmp + liftOffset,
    area.minY,
    area.maxY,
  );
  const maxStepY = FLAP_MAX_SPEED * 0.45 * subDt;
  let dx = heading * horizSpeed * subDt;
  let dy = clamp(targetY - state.y, -maxStepY, maxStepY);

  // Guarantee total step speed stays strictly inside FLAP_MAX_SPEED.
  const stepDist = Math.hypot(dx, dy);
  const maxStepDist = FLAP_MAX_SPEED * 0.95 * subDt;
  if (stepDist > maxStepDist && stepDist > 0) {
    const scale = maxStepDist / stepDist;
    dx *= scale;
    dy *= scale;
  }

  const spanX = area.maxX - area.minX;
  let nextX = state.x + dx;
  if (spanX <= 0) {
    nextX = area.minX;
  } else if (nextX >= area.maxX) {
    nextX = area.maxX - Math.min(spanX, nextX - area.maxX);
    if (heading === 1) {
      heading = -1;
      turnProgress = 0;
    }
  } else if (nextX <= area.minX) {
    nextX = area.minX + Math.min(spanX, area.minX - nextX);
    if (heading === -1) {
      heading = 1;
      turnProgress = 0;
    }
  }
  nextX = clamp(nextX, area.minX, area.maxX);
  const nextY = clamp(state.y + dy, area.minY, area.maxY);

  const curveVy = Math.cos(nextCurvePhase) * effectiveAmp * state.curveFrequency;
  const liftVy =
    (evaluateBeatLiftRate(cycleU) / state.beatDuration) * effectiveLift;
  const totalVy = curveVy + liftVy;
  const desiredTilt = reduced
    ? 0
    : clamp(
        heading * clamp(totalVy * 0.32, -FLAP_MAX_TILT_RAD, FLAP_MAX_TILT_RAD),
        -FLAP_MAX_TILT_RAD,
        FLAP_MAX_TILT_RAD,
      );
  const tiltBlend = 1 - Math.exp(-subDt / 0.35);
  const nextTilt = clamp(
    state.tilt + (desiredTilt - state.tilt) * tiltBlend,
    -FLAP_MAX_TILT_RAD,
    FLAP_MAX_TILT_RAD,
  );

  return {
    ...state,
    x: normalizeZero(nextX),
    y: normalizeZero(nextY),
    z: normalizeZero(nextZ),
    baseY: normalizeZero(nextBaseY),
    heading,
    turnProgress: normalizeZero(turnProgress),
    curvePhase: normalizeZero(nextCurvePhase),
    beatTime: normalizeZero(nextBeatTime),
    wavePhase: normalizeZero(nextWavePhase),
    tilt: normalizeZero(nextTilt),
    pose: buildFlapPose(
      nextX,
      nextY,
      nextZ,
      heading,
      turnProgress,
      nextTilt,
      cycleU,
      nextWavePhase,
      reduced,
    ),
  };
}

export const flapMotion: MotionModule<FlapMotionState> = {
  kind: "flap",
  maxSpeed: FLAP_MAX_SPEED,
  staysOnFloor: false,

  create(
    params: Readonly<MotionCreateParams>,
    random: () => number = Math.random,
  ): FlapMotionState {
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

    const spanY = Math.max(0, area.maxY - area.minY);
    const effectiveLift = Math.min(BEAT_LIFT_AMPLITUDE, spanY * 0.1);
    const curveAmplitude =
      overrides?.bobAmplitude !== undefined &&
      Number.isFinite(overrides.bobAmplitude)
        ? Math.max(0, overrides.bobAmplitude)
        : Math.min(
            randomBetween(0.75, 1.4, random),
            Math.max(0, spanY * 0.38 - effectiveLift),
          );

    const curvePhase =
      overrides?.y !== undefined && Number.isFinite(overrides.y)
        ? 0
        : randomBetween(0, TWO_PI, random);

    const verticalPad = curveAmplitude + effectiveLift;
    const minBaseY = Math.min(area.maxY, area.minY + verticalPad);
    const maxBaseY = Math.max(minBaseY, area.maxY - verticalPad);
    const baseY =
      overrides?.y !== undefined && Number.isFinite(overrides.y)
        ? clamp(overrides.y, area.minY, area.maxY)
        : randomBetween(minBaseY, maxBaseY, random);

    const beatDuration = randomBetween(
      FLAP_MIN_BEAT_SECONDS,
      FLAP_MAX_BEAT_SECONDS,
      random,
    );
    const beatTime =
      overrides?.y !== undefined && Number.isFinite(overrides.y)
        ? beatDuration * BEAT_FRACTION * 0.5
        : randomBetween(0, beatDuration, random);
    const cycleU = beatTime / beatDuration;

    const y = clamp(
      baseY +
        Math.sin(curvePhase) * curveAmplitude +
        evaluateBeatLift(cycleU) * effectiveLift,
      area.minY,
      area.maxY,
    );

    const heading: SwimHeading =
      overrides?.heading === 1 || overrides?.heading === -1
        ? overrides.heading
        : random() < 0.5
          ? 1
          : -1;

    const frozen = overrides?.speed === 0;
    const speed =
      overrides?.speed !== undefined && Number.isFinite(overrides.speed)
        ? Math.max(0, Math.min(overrides.speed, MAX_SPEED * 1.4))
        : randomBetween(MIN_SPEED, MAX_SPEED, random);
    const curveFrequency = randomBetween(
      MIN_CURVE_FREQ,
      MAX_CURVE_FREQ,
      random,
    );
    const wavePhase = wrapTwoPi(cycleU * TWO_PI);

    return {
      kind: "flap",
      x: normalizeZero(x),
      y: normalizeZero(y),
      z: normalizeZero(z),
      baseY: normalizeZero(baseY),
      heading,
      turnProgress: 1,
      speed,
      curveAmplitude,
      curveFrequency,
      curvePhase: normalizeZero(curvePhase),
      beatDuration,
      beatTime: normalizeZero(beatTime),
      wavePhase,
      tilt: 0,
      frozen,
      pose: buildFlapPose(
        x,
        y,
        z,
        heading,
        1,
        0,
        cycleU,
        wavePhase,
        false,
      ),
    };
  },

  step(
    state: Readonly<FlapMotionState>,
    dt: number,
    rawArea: Readonly<MotionArea>,
    options?: Readonly<MotionStepOptions>,
  ): FlapMotionState {
    const area = normalizeArea(rawArea);
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (safeDt === 0) {
      return stepFlapSubstep(state, 0, area, options);
    }

    const substeps = Math.max(1, Math.ceil(safeDt / MAX_MOTION_STEP_SECONDS));
    const subDt = safeDt / substeps;
    let current: FlapMotionState = state;
    for (let i = 0; i < substeps; i += 1) {
      current = stepFlapSubstep(current, subDt, area, options);
    }
    return current;
  },
};
