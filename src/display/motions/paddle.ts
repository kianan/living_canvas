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

export const PADDLE_MAX_SPEED = 1.8;

/** Turtles turn slowly and rarely. */
const PADDLE_TURN_DURATION = 0.9;
const MIN_SPEED = 0.55;
const MAX_SPEED = 0.92;
const MIN_CURVE_FREQ = 0.18;
const MAX_CURVE_FREQ = 0.28;
const MIN_PADDLE_FREQ = 2.2;
const MAX_PADDLE_FREQ = 3.1;
const MAX_TILT_RAD = 0.24;

export interface PaddleMotionState extends MotionStateBase {
  readonly kind: "paddle";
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
  readonly paddleFrequency: number;
  readonly paddlePhase: number;
  readonly tilt: number;
  readonly frozen: boolean;
}

function buildPaddlePose(
  x: number,
  y: number,
  z: number,
  heading: SwimHeading,
  turnProgress: number,
  tilt: number,
  paddlePhase: number,
  reduced: boolean,
): MotionPose {
  const beat = Math.sin(paddlePhase);
  return {
    x: normalizeZero(x),
    y: normalizeZero(y),
    z: normalizeZero(z),
    tilt: normalizeZero(reduced ? 0 : clamp(tilt, -MAX_TILT_RAD, MAX_TILT_RAD)),
    squash: reduced
      ? { x: 1, y: 1 }
      : {
          x: 1 + 0.025 * beat,
          y: 1 - 0.02 * beat,
        },
    turn: normalizeZero(computeTurn(heading, turnProgress)),
    heading,
    bodyWave: {
      phase: normalizeZero(paddlePhase),
      amplitude: reduced ? 0 : 0.65,
    },
  };
}

function stepPaddleSubstep(
  state: Readonly<PaddleMotionState>,
  subDt: number,
  area: Readonly<MotionArea>,
  options?: Readonly<MotionStepOptions>,
): PaddleMotionState {
  const reduced = options?.reducedMotion === true;
  const steering = options?.steering;

  const nextZ =
    steering?.nextZ !== undefined && Number.isFinite(steering.nextZ)
      ? clamp(steering.nextZ, area.minZ, area.maxZ)
      : clamp(state.z, area.minZ, area.maxZ);

  if (state.frozen || subDt <= 0) {
    const x = clamp(state.x, area.minX, area.maxX);
    const y = clamp(state.y, area.minY, area.maxY);
    return {
      ...state,
      x,
      y,
      z: nextZ,
      pose: buildPaddlePose(
        x,
        y,
        nextZ,
        state.heading,
        state.turnProgress,
        state.tilt,
        state.paddlePhase,
        reduced,
      ),
    };
  }

  let heading: SwimHeading = state.heading;
  let turnProgress = clamp(
    state.turnProgress + subDt / PADDLE_TURN_DURATION,
    0,
    1,
  );

  // Turtles rarely turn voluntarily — only yield to steering when clearing the QR card.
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

  const nextPaddlePhase = reduced
    ? state.paddlePhase
    : wrapTwoPi(state.paddlePhase + state.paddleFrequency * subDt);
  const nextCurvePhase = reduced
    ? state.curvePhase
    : wrapTwoPi(state.curvePhase + state.curveFrequency * subDt);

  const surge = reduced ? 1 : 1 + 0.14 * Math.sin(nextPaddlePhase);
  let speedMult = reduced ? REDUCED_MOTION_SCALE : surge;
  if (steering?.spreadX !== undefined && Number.isFinite(steering.spreadX)) {
    const aligned = clamp(steering.spreadX, -1, 1) * heading;
    speedMult *= clamp(1 + aligned * 0.25, 0.8, 1.25);
  }

  const horizSpeed =
    state.speed * speedMult * turnSpeedFactor(turnProgress);

  const spanX = area.maxX - area.minX;
  let nextX = state.x + heading * horizSpeed * subDt;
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

  // Long gentle curves up and down within the water column.
  const spanY = Math.max(0, area.maxY - area.minY);
  const effectiveAmp = reduced
    ? 0
    : Math.min(state.curveAmplitude, spanY * 0.42);
  let nextBaseY = state.baseY;
  if (!reduced) {
    if (steering?.spreadY !== undefined && Number.isFinite(steering.spreadY)) {
      nextBaseY += clamp(steering.spreadY, -1, 1) * 0.25 * subDt;
    }
    if (steering?.avoidQr) {
      nextBaseY += 0.6 * subDt;
    }
  }
  const minBaseY = Math.min(area.maxY, area.minY + effectiveAmp);
  const maxBaseY = Math.max(minBaseY, area.maxY - effectiveAmp);
  nextBaseY = clamp(nextBaseY, minBaseY, maxBaseY);

  const targetY = clamp(
    nextBaseY + Math.sin(nextCurvePhase) * effectiveAmp,
    area.minY,
    area.maxY,
  );
  // Smooth vertical follow so area resizes never cause a sudden jump.
  const maxStepY = PADDLE_MAX_SPEED * 0.55 * subDt;
  const dy = clamp(targetY - state.y, -maxStepY, maxStepY);
  const nextY = clamp(state.y + dy, area.minY, area.maxY);

  // Combine gentle climb/dive slope with a soft paddling rock.
  const curveVy = Math.cos(nextCurvePhase) * effectiveAmp * state.curveFrequency;
  const slopeTilt = heading * clamp(curveVy * 0.35, -0.14, 0.14);
  const rockTilt = Math.sin(nextPaddlePhase) * 0.08;
  const desiredTilt = reduced
    ? 0
    : clamp(slopeTilt + rockTilt, -MAX_TILT_RAD, MAX_TILT_RAD);
  const tiltBlend = 1 - Math.exp(-subDt / 0.3);
  const nextTilt = clamp(
    state.tilt + (desiredTilt - state.tilt) * tiltBlend,
    -MAX_TILT_RAD,
    MAX_TILT_RAD,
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
    paddlePhase: normalizeZero(nextPaddlePhase),
    tilt: normalizeZero(nextTilt),
    pose: buildPaddlePose(
      nextX,
      nextY,
      nextZ,
      heading,
      turnProgress,
      nextTilt,
      nextPaddlePhase,
      reduced,
    ),
  };
}

export const paddleMotion: MotionModule<PaddleMotionState> = {
  kind: "paddle",
  maxSpeed: PADDLE_MAX_SPEED,
  staysOnFloor: false,

  create(
    params: Readonly<MotionCreateParams>,
    random: () => number = Math.random,
  ): PaddleMotionState {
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
    const curveAmplitude =
      overrides?.bobAmplitude !== undefined &&
      Number.isFinite(overrides.bobAmplitude)
        ? Math.max(0, overrides.bobAmplitude)
        : Math.min(randomBetween(0.65, 1.35, random), spanY * 0.36);

    const curvePhase =
      overrides?.y !== undefined && Number.isFinite(overrides.y)
        ? 0
        : randomBetween(0, TWO_PI, random);

    const minBaseY = Math.min(area.maxY, area.minY + curveAmplitude);
    const maxBaseY = Math.max(minBaseY, area.maxY - curveAmplitude);
    const baseY =
      overrides?.y !== undefined && Number.isFinite(overrides.y)
        ? clamp(overrides.y, area.minY, area.maxY)
        : randomBetween(minBaseY, maxBaseY, random);

    const y = clamp(
      baseY + Math.sin(curvePhase) * curveAmplitude,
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
    const paddleFrequency = randomBetween(
      MIN_PADDLE_FREQ,
      MAX_PADDLE_FREQ,
      random,
    );
    const paddlePhase = randomBetween(0, TWO_PI, random);

    return {
      kind: "paddle",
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
      paddleFrequency,
      paddlePhase: normalizeZero(paddlePhase),
      tilt: 0,
      frozen,
      pose: buildPaddlePose(
        x,
        y,
        z,
        heading,
        1,
        0,
        paddlePhase,
        false,
      ),
    };
  },

  step(
    state: Readonly<PaddleMotionState>,
    dt: number,
    rawArea: Readonly<MotionArea>,
    options?: Readonly<MotionStepOptions>,
  ): PaddleMotionState {
    const area = normalizeArea(rawArea);
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (safeDt === 0) {
      return stepPaddleSubstep(state, 0, area, options);
    }

    const substeps = Math.max(1, Math.ceil(safeDt / MAX_MOTION_STEP_SECONDS));
    const subDt = safeDt / substeps;
    let current: PaddleMotionState = state;
    for (let i = 0; i < substeps; i += 1) {
      current = stepPaddleSubstep(current, subDt, area, options);
    }
    return current;
  },
};
