import { stepWavePhase } from "../bodyWave";
import type { SwimBounds, SwimHeading } from "../swimmer";
import {
  computeTurn,
  createTurningSwimmer,
  stepTurningSwimmer,
  turnSpeedFactor,
  type TurningSwimmerState,
} from "../turn";
import {
  clamp,
  normalizeArea,
  normalizeZero,
  randomBetween,
  REDUCED_MOTION_SCALE,
  TWO_PI,
  type MotionArea,
  type MotionCreateParams,
  type MotionModule,
  type MotionPose,
  type MotionStateBase,
  type MotionStepOptions,
} from "./types";

const DEFAULT_MIN_SPEED = 0.9;
const DEFAULT_MAX_SPEED = 2.2;
const DEFAULT_MIN_BOB_AMP = 0.12;
const DEFAULT_MAX_BOB_AMP = 0.3;
const DEFAULT_MIN_BOB_FREQ = 1.2;
const DEFAULT_MAX_BOB_FREQ = 2.4;

export const SWIM_MAX_SPEED = 4.5;

export interface SwimMotionState extends MotionStateBase {
  readonly kind: "swim";
  readonly swimmer: TurningSwimmerState;
  readonly wavePhase: number;
}

export function buildSwimPose(
  swimmer: Readonly<TurningSwimmerState>,
  wavePhase: number,
  reducedMotion: boolean,
): MotionPose {
  return {
    x: normalizeZero(swimmer.x),
    y: normalizeZero(swimmer.y),
    z: normalizeZero(swimmer.z),
    tilt: 0,
    squash: { x: 1, y: 1 },
    turn: normalizeZero(swimmer.turn),
    heading: swimmer.heading,
    bodyWave: {
      phase: normalizeZero(wavePhase),
      amplitude: reducedMotion ? 0 : 1,
    },
  };
}

export function swimStateFromTurningSwimmer(
  swimmer: Readonly<TurningSwimmerState>,
  wavePhase = 0,
  reducedMotion = false,
): SwimMotionState {
  return {
    kind: "swim",
    swimmer,
    wavePhase: normalizeZero(wavePhase),
    pose: buildSwimPose(swimmer, wavePhase, reducedMotion),
  };
}

function areaToSwimBounds(area: Readonly<MotionArea>): SwimBounds {
  return {
    minX: area.minX,
    maxX: area.maxX,
    minY: area.minY,
    maxY: area.maxY,
  };
}

export const swimMotion: MotionModule<SwimMotionState> = {
  kind: "swim",
  maxSpeed: SWIM_MAX_SPEED,
  staysOnFloor: false,

  create(
    params: Readonly<MotionCreateParams>,
    random: () => number = Math.random,
  ): SwimMotionState {
    const area = normalizeArea(params.area);
    const bounds = areaToSwimBounds(area);
    const swimmer = createTurningSwimmer(
      {
        minDepthZ: area.minZ,
        maxDepthZ: area.maxZ,
        minSpeed: DEFAULT_MIN_SPEED,
        maxSpeed: DEFAULT_MAX_SPEED,
        minBobAmplitude: DEFAULT_MIN_BOB_AMP,
        maxBobAmplitude: DEFAULT_MAX_BOB_AMP,
        minBobFrequency: DEFAULT_MIN_BOB_FREQ,
        maxBobFrequency: DEFAULT_MAX_BOB_FREQ,
        getBoundsAtDepth: () => bounds,
        overrides: params.overrides,
      },
      random,
    );
    const wavePhase = randomBetween(0, TWO_PI, random);
    return swimStateFromTurningSwimmer(swimmer, wavePhase, false);
  },

  step(
    state: Readonly<SwimMotionState>,
    dt: number,
    rawArea: Readonly<MotionArea>,
    options?: Readonly<MotionStepOptions>,
  ): SwimMotionState {
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const area = normalizeArea(rawArea);
    const bounds = areaToSwimBounds(area);
    const reduced = options?.reducedMotion === true;
    const steering = options?.steering;

    const nextZ =
      steering?.nextZ !== undefined && Number.isFinite(steering.nextZ)
        ? clamp(steering.nextZ, area.minZ, area.maxZ)
        : clamp(state.swimmer.z, area.minZ, area.maxZ);

    let speedMult = reduced ? REDUCED_MOTION_SCALE : 1;
    let heading: SwimHeading = state.swimmer.heading;
    let turnProgress = state.swimmer.turnProgress;

    if (steering?.spreadX !== undefined && Number.isFinite(steering.spreadX)) {
      const aligned = clamp(steering.spreadX, -1, 1) * heading;
      speedMult *= clamp(1 + aligned * 0.35, 0.72, 1.4);
    }

    if (
      !reduced &&
      steering?.preferHeading !== undefined &&
      steering.preferHeading !== heading &&
      turnProgress >= 0.999
    ) {
      heading = steering.preferHeading;
      turnProgress = 0;
    }

    const activeBobAmp = reduced ? 0 : state.swimmer.bobAmplitude;
    let baseY = state.swimmer.baseY;
    if (
      !reduced &&
      steering?.spreadY !== undefined &&
      Number.isFinite(steering.spreadY) &&
      safeDt > 0
    ) {
      baseY += clamp(steering.spreadY, -1, 1) * 0.5 * safeDt;
    }
    const minBaseY = Math.min(bounds.maxY, bounds.minY + activeBobAmp);
    const maxBaseY = Math.max(minBaseY, bounds.maxY - activeBobAmp);
    baseY = clamp(baseY, minBaseY, maxBaseY);

    const input: TurningSwimmerState = {
      ...state.swimmer,
      z: nextZ,
      baseY,
      heading,
      turnProgress,
      turn: computeTurn(heading, turnProgress),
      speed: state.swimmer.speed * speedMult,
      bobAmplitude: activeBobAmp,
    };

    const stepped = stepTurningSwimmer(input, safeDt, bounds);
    const restored: TurningSwimmerState = {
      ...stepped,
      z: nextZ,
      speed: state.swimmer.speed,
      bobAmplitude: state.swimmer.bobAmplitude,
    };

    const effectiveSpeed =
      restored.speed * speedMult * turnSpeedFactor(restored.turnProgress);
    const wavePhase = reduced
      ? state.wavePhase
      : stepWavePhase(state.wavePhase, effectiveSpeed, safeDt);

    return swimStateFromTurningSwimmer(restored, wavePhase, reduced);
  },
};
