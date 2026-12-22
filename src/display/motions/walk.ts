import { stepWavePhase } from "../bodyWave";
import type { SwimHeading } from "../swimmer";
import { smoothstep } from "../turn";
import {
  clamp,
  MAX_MOTION_STEP_SECONDS,
  nextRng,
  normalizeArea,
  normalizeZero,
  randomBetween,
  REDUCED_MOTION_SCALE,
  rngRange,
  seedRng,
  TWO_PI,
  wrapTwoPi,
  type MotionArea,
  type MotionCreateParams,
  type MotionModule,
  type MotionPose,
  type MotionStateBase,
  type MotionStepOptions,
} from "./types";

export const WALK_MAX_SPEED = 2.6;

const MIN_RUN_SECONDS = 1.0;
const MAX_RUN_SECONDS = 2.1;
const MIN_PAUSE_SECONDS = 0.65;
const MAX_PAUSE_SECONDS = 1.6;
const MIN_RUN_SPEED = 1.15;
const MAX_RUN_SPEED = 1.8;
const RUN_RAMP_SECONDS = 0.14;
const HOP_FREQ_RAD = 12.0;
const MAX_HOP_HEIGHT = 0.1;
const MAX_WADDLE_TILT = 0.055;
const TIME_EPSILON = 1e-9;
const MAX_ITERATIONS = 5000;

export type WalkMode = "run" | "pause";

export interface WalkMotionState extends MotionStateBase {
  readonly kind: "walk";
  readonly x: number;
  readonly z: number;
  readonly heading: SwimHeading;
  readonly mode: WalkMode;
  readonly modeElapsed: number;
  readonly modeDuration: number;
  readonly runSpeed: number;
  readonly hopPhase: number;
  readonly wavePhase: number;
  readonly rngState: number;
  readonly frozen: boolean;
}

function runEnvelope(mode: WalkMode, elapsed: number, duration: number): number {
  if (mode !== "run" || duration <= 0) {
    return 0;
  }
  const ramp = Math.min(RUN_RAMP_SECONDS, duration * 0.35);
  if (ramp <= 0) {
    return 1;
  }
  const rampIn = smoothstep(elapsed / ramp);
  const rampOut = smoothstep((duration - elapsed) / ramp);
  return Math.min(rampIn, rampOut);
}

function evaluateWalkPose(
  x: number,
  z: number,
  heading: SwimHeading,
  mode: WalkMode,
  modeElapsed: number,
  modeDuration: number,
  hopPhase: number,
  wavePhase: number,
  area: Readonly<MotionArea>,
  reduced: boolean,
): MotionPose {
  const maxAllowedHop = Math.max(0, area.floorMaxY - area.floorY);
  const hopAmp = Math.min(MAX_HOP_HEIGHT, maxAllowedHop);
  const env = reduced ? 0 : runEnvelope(mode, modeElapsed, modeDuration);

  // Smooth C1 hop curve in [0, 1] that starts and ends cleanly on the floor.
  const hopUnit = 0.5 * (1 - Math.cos(hopPhase));
  const hopOffset = hopAmp * hopUnit * env;
  const y = clamp(area.floorY + hopOffset, area.floorY, area.floorMaxY);

  const waddle = reduced ? 0 : Math.sin(hopPhase * 0.5) * MAX_WADDLE_TILT * env;
  const squashDelta = reduced ? 0 : (hopUnit - 0.5) * 0.045 * env;

  return {
    x: normalizeZero(clamp(x, area.minX, area.maxX)),
    y: normalizeZero(y),
    z: normalizeZero(clamp(z, area.minZ, area.maxZ)),
    tilt: normalizeZero(waddle),
    squash: {
      x: 1 - squashDelta,
      y: 1 + squashDelta,
    },
    // Crabs never turn around: they simply walk the other way.
    turn: 1,
    heading,
    bodyWave: {
      phase: normalizeZero(wavePhase),
      amplitude: reduced ? 0 : 0.45 * env,
    },
  };
}

function stepWalkSegment(
  state: Readonly<WalkMotionState>,
  segDt: number,
  area: Readonly<MotionArea>,
  options?: Readonly<MotionStepOptions>,
): WalkMotionState {
  const reduced = options?.reducedMotion === true;
  const steering = options?.steering;

  const nextZ =
    steering?.nextZ !== undefined && Number.isFinite(steering.nextZ)
      ? clamp(steering.nextZ, area.minZ, area.maxZ)
      : clamp(state.z, area.minZ, area.maxZ);

  if (state.frozen || segDt <= 0) {
    const x = clamp(state.x, area.minX, area.maxX);
    return {
      ...state,
      x,
      z: nextZ,
      pose: evaluateWalkPose(
        x,
        nextZ,
        state.heading,
        state.mode,
        state.modeElapsed,
        state.modeDuration,
        state.hopPhase,
        state.wavePhase,
        area,
        reduced,
      ),
    };
  }

  let heading: SwimHeading = state.heading;
  if (steering?.avoidQr) {
    heading = -1;
  }

  const nextElapsed = state.modeElapsed + segDt;
  const midElapsed = state.modeElapsed + segDt * 0.5;
  const spanX = area.maxX - area.minX;

  let nextX = state.x;
  let nextHopPhase = state.hopPhase;
  let nextWavePhase = state.wavePhase;

  if (reduced) {
    // Under reduced motion, walk slowly and evenly along the floor with no hops.
    const speed = state.runSpeed * REDUCED_MOTION_SCALE;
    nextX = state.x + heading * speed * segDt;
  } else if (state.mode === "run") {
    const env = runEnvelope(state.mode, midElapsed, state.modeDuration);
    let speed = state.runSpeed * env;
    if (steering?.spreadX !== undefined && Number.isFinite(steering.spreadX)) {
      const aligned = clamp(steering.spreadX, -1, 1) * heading;
      speed *= clamp(1 + aligned * 0.25, 0.8, 1.25);
    }
    if (steering?.avoidQr) {
      speed = Math.max(speed, state.runSpeed * 1.15);
    }
    nextX = state.x + heading * speed * segDt;
    nextHopPhase = wrapTwoPi(state.hopPhase + HOP_FREQ_RAD * segDt);
    nextWavePhase = stepWavePhase(state.wavePhase, speed * 1.1, segDt);
  } else if (steering?.avoidQr) {
    // If paused right in front of the QR card, scuttle left immediately.
    nextX = state.x - state.runSpeed * segDt;
    nextHopPhase = wrapTwoPi(state.hopPhase + HOP_FREQ_RAD * segDt);
  }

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

  return {
    ...state,
    x: normalizeZero(nextX),
    z: normalizeZero(nextZ),
    heading,
    modeElapsed: normalizeZero(nextElapsed),
    hopPhase: normalizeZero(nextHopPhase),
    wavePhase: normalizeZero(nextWavePhase),
    pose: evaluateWalkPose(
      nextX,
      nextZ,
      heading,
      state.mode,
      nextElapsed,
      state.modeDuration,
      nextHopPhase,
      nextWavePhase,
      area,
      reduced,
    ),
  };
}

function transitionWalkMode(
  state: Readonly<WalkMotionState>,
  area: Readonly<MotionArea>,
  options?: Readonly<MotionStepOptions>,
): WalkMotionState {
  const reduced = options?.reducedMotion === true;
  const steering = options?.steering;
  const spanX = Math.max(0.01, area.maxX - area.minX);
  const u = (state.x - area.minX) / spanX;

  if (state.mode === "run") {
    const draw = rngRange(state.rngState, MIN_PAUSE_SECONDS, MAX_PAUSE_SECONDS);
    return {
      ...state,
      mode: "pause",
      modeElapsed: 0,
      modeDuration: draw.value,
      hopPhase: 0,
      rngState: draw.state,
      pose: evaluateWalkPose(
        state.x,
        state.z,
        state.heading,
        "pause",
        0,
        draw.value,
        0,
        state.wavePhase,
        area,
        reduced,
      ),
    };
  }

  // Transition from pause -> run; sometimes reverse direction.
  const durDraw = rngRange(state.rngState, MIN_RUN_SECONDS, MAX_RUN_SECONDS);
  const dirDraw = nextRng(durDraw.state);
  let nextHeading: SwimHeading = state.heading;

  if (steering?.avoidQr) {
    nextHeading = -1;
  } else if (steering?.preferHeading !== undefined) {
    nextHeading = steering.preferHeading;
  } else if (u < 0.15) {
    nextHeading = 1;
  } else if (u > 0.85) {
    nextHeading = -1;
  } else if (dirDraw.value < 0.4) {
    nextHeading = state.heading === 1 ? -1 : 1;
  }

  return {
    ...state,
    mode: "run",
    modeElapsed: 0,
    modeDuration: durDraw.value,
    heading: nextHeading,
    hopPhase: 0,
    rngState: dirDraw.state,
    pose: evaluateWalkPose(
      state.x,
      state.z,
      nextHeading,
      "run",
      0,
      durDraw.value,
      0,
      state.wavePhase,
      area,
      reduced,
    ),
  };
}

export const walkMotion: MotionModule<WalkMotionState> = {
  kind: "walk",
  maxSpeed: WALK_MAX_SPEED,
  staysOnFloor: true,

  create(
    params: Readonly<MotionCreateParams>,
    random: () => number = Math.random,
  ): WalkMotionState {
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

    const heading: SwimHeading =
      overrides?.heading === 1 || overrides?.heading === -1
        ? overrides.heading
        : random() < 0.5
          ? 1
          : -1;

    const frozen = overrides?.speed === 0;
    const runSpeed =
      overrides?.speed !== undefined &&
      Number.isFinite(overrides.speed) &&
      overrides.speed > 0
        ? Math.min(overrides.speed, MAX_RUN_SPEED * 1.2)
        : randomBetween(MIN_RUN_SPEED, MAX_RUN_SPEED, random);
    const modeDuration = randomBetween(
      MIN_RUN_SECONDS,
      MAX_RUN_SECONDS,
      random,
    );
    const wavePhase = randomBetween(0, TWO_PI, random);
    const rngState = seedRng(random);

    return {
      kind: "walk",
      x: normalizeZero(x),
      z: normalizeZero(z),
      heading,
      mode: "run",
      modeElapsed: 0,
      modeDuration,
      runSpeed,
      hopPhase: 0,
      wavePhase: normalizeZero(wavePhase),
      rngState,
      frozen,
      pose: evaluateWalkPose(
        x,
        z,
        heading,
        "run",
        0,
        modeDuration,
        0,
        wavePhase,
        area,
        false,
      ),
    };
  },

  step(
    state: Readonly<WalkMotionState>,
    dt: number,
    rawArea: Readonly<MotionArea>,
    options?: Readonly<MotionStepOptions>,
  ): WalkMotionState {
    const area = normalizeArea(rawArea);
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (safeDt === 0) {
      return stepWalkSegment(state, 0, area, options);
    }

    const reduced = options?.reducedMotion === true;
    if (reduced) {
      const substeps = Math.max(1, Math.ceil(safeDt / MAX_MOTION_STEP_SECONDS));
      const subDt = safeDt / substeps;
      let current: WalkMotionState = state;
      for (let i = 0; i < substeps; i += 1) {
        current = stepWalkSegment(current, subDt, area, options);
      }
      return current;
    }

    let current: WalkMotionState = state;
    let remaining = safeDt;
    let iterations = 0;

    while (remaining > TIME_EPSILON && iterations < MAX_ITERATIONS) {
      iterations += 1;
      const toModeEnd = current.modeDuration - current.modeElapsed;

      if (toModeEnd <= TIME_EPSILON) {
        current = transitionWalkMode(current, area, options);
        continue;
      }

      const segment = Math.min(toModeEnd, remaining);
      const substeps = Math.max(
        1,
        Math.ceil(segment / MAX_MOTION_STEP_SECONDS),
      );
      const subDt = segment / substeps;

      for (let i = 0; i < substeps; i += 1) {
        current = stepWalkSegment(current, subDt, area, options);
      }
      remaining = Math.max(0, remaining - segment);

      if (current.modeElapsed >= current.modeDuration - TIME_EPSILON) {
        current = transitionWalkMode(current, area, options);
      }
    }

    return current;
  },
};
