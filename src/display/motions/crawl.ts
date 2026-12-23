import { stepWavePhase } from "../bodyWave";
import type { SwimHeading } from "../swimmer";
import { computeTurn, smoothstep, turnSpeedFactor } from "../turn";
import {
  clamp,
  MAX_MOTION_STEP_SECONDS,
  nextRng,
  normalizeArea,
  normalizeZero,
  randomBetween,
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

export const CRAWL_MIN_SPEED = 0.12;
export const CRAWL_MAX_SPEED = 0.35;
export const CRAWL_MAX_SQUASH = 0.06;

const MIN_CRUISE_SPEED = 0.16;
const MAX_CRUISE_SPEED = 0.28;
const MIN_CRAWL_SECONDS = 4.5;
const MAX_CRAWL_SECONDS = 7.5;
const MIN_REST_SECONDS = 0.9;
const MAX_REST_SECONDS = 1.8;
const CRAWL_RAMP_SECONDS = 0.35;
const CRAWL_TURN_DURATION = 1.1;
const INCH_FREQ_RAD = 2.6;
const SQUASH_X_AMP = 0.055;
const SQUASH_Y_AMP = 0.05;
const REDUCED_CRAWL_SCALE = 0.55;
const TIME_EPSILON = 1e-9;
const MAX_ITERATIONS = 5000;

export type CrawlMode = "crawl" | "rest";

export interface CrawlMotionState extends MotionStateBase {
  readonly kind: "crawl";
  readonly x: number;
  readonly z: number;
  readonly heading: SwimHeading;
  readonly turnProgress: number;
  readonly mode: CrawlMode;
  readonly modeElapsed: number;
  readonly modeDuration: number;
  readonly crawlSpeed: number;
  readonly inchPhase: number;
  readonly wavePhase: number;
  readonly rngState: number;
  readonly frozen: boolean;
}

function crawlEnvelope(
  mode: CrawlMode,
  elapsed: number,
  duration: number,
): number {
  if (mode !== "crawl" || duration <= 0) {
    return 0;
  }
  const ramp = Math.min(CRAWL_RAMP_SECONDS, duration * 0.3);
  if (ramp <= 0) {
    return 1;
  }
  const rampIn = smoothstep(elapsed / ramp);
  const rampOut = smoothstep((duration - elapsed) / ramp);
  return Math.min(rampIn, rampOut);
}

function evaluateCrawlPose(
  x: number,
  z: number,
  heading: SwimHeading,
  turnProgress: number,
  mode: CrawlMode,
  modeElapsed: number,
  modeDuration: number,
  inchPhase: number,
  wavePhase: number,
  area: Readonly<MotionArea>,
  reduced: boolean,
): MotionPose {
  const env = reduced ? 0 : crawlEnvelope(mode, modeElapsed, modeDuration);
  const inch = Math.sin(inchPhase) * env;

  return {
    x: normalizeZero(clamp(x, area.minX, area.maxX)),
    y: normalizeZero(area.floorY),
    z: normalizeZero(clamp(z, area.minZ, area.maxZ)),
    tilt: 0,
    squash: reduced
      ? { x: 1, y: 1 }
      : {
          x: 1 + SQUASH_X_AMP * inch,
          y: 1 - SQUASH_Y_AMP * inch,
        },
    turn: normalizeZero(computeTurn(heading, turnProgress)),
    heading,
    bodyWave: {
      phase: normalizeZero(wavePhase),
      amplitude: reduced ? 0 : 0.45 * env,
    },
    anchorBottom: true,
  };
}

function stepCrawlSegment(
  state: Readonly<CrawlMotionState>,
  segDt: number,
  area: Readonly<MotionArea>,
  options?: Readonly<MotionStepOptions>,
): CrawlMotionState {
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
      x: normalizeZero(x),
      z: normalizeZero(nextZ),
      pose: evaluateCrawlPose(
        x,
        nextZ,
        state.heading,
        state.turnProgress,
        state.mode,
        state.modeElapsed,
        state.modeDuration,
        state.inchPhase,
        state.wavePhase,
        area,
        reduced,
      ),
    };
  }

  let heading: SwimHeading = state.heading;
  let turnProgress = clamp(
    state.turnProgress + segDt / CRAWL_TURN_DURATION,
    0,
    1,
  );

  if (steering?.avoidQr && heading !== -1 && turnProgress >= 0.999) {
    heading = -1;
    turnProgress = 0;
  }

  const nextElapsed = state.modeElapsed + segDt;
  const midElapsed = state.modeElapsed + segDt * 0.5;
  const spanX = area.maxX - area.minX;

  let nextX = state.x;
  let nextInchPhase = state.inchPhase;
  let nextWavePhase = state.wavePhase;

  if (reduced) {
    // Under reduced motion: slow and even along the sand with no squashing.
    const speed = Math.min(
      CRAWL_MAX_SPEED,
      state.crawlSpeed * REDUCED_CRAWL_SCALE * turnSpeedFactor(turnProgress),
    );
    nextX = state.x + heading * speed * segDt;
  } else if (state.mode === "crawl") {
    const env = crawlEnvelope(state.mode, midElapsed, state.modeDuration);
    let speed = state.crawlSpeed * env;
    if (steering?.spreadX !== undefined && Number.isFinite(steering.spreadX)) {
      const aligned = clamp(steering.spreadX, -1, 1) * heading;
      speed *= clamp(1 + aligned * 0.2, 0.85, 1.2);
    }
    if (steering?.avoidQr) {
      speed = Math.max(speed, state.crawlSpeed * 1.15);
    }
    speed = Math.min(CRAWL_MAX_SPEED, speed) * turnSpeedFactor(turnProgress);

    nextX = state.x + heading * speed * segDt;
    nextInchPhase = wrapTwoPi(state.inchPhase + INCH_FREQ_RAD * segDt);
    nextWavePhase = stepWavePhase(state.wavePhase, speed * 0.8, segDt);
  } else if (steering?.avoidQr) {
    // If resting inside the QR area, crawl away smoothly right away.
    const speed =
      Math.min(CRAWL_MAX_SPEED, state.crawlSpeed) *
      turnSpeedFactor(turnProgress);
    nextX = state.x + heading * speed * segDt;
    nextInchPhase = wrapTwoPi(state.inchPhase + INCH_FREQ_RAD * segDt);
  }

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

  return {
    ...state,
    x: normalizeZero(nextX),
    z: normalizeZero(nextZ),
    heading,
    turnProgress: normalizeZero(turnProgress),
    modeElapsed: normalizeZero(nextElapsed),
    inchPhase: normalizeZero(nextInchPhase),
    wavePhase: normalizeZero(nextWavePhase),
    pose: evaluateCrawlPose(
      nextX,
      nextZ,
      heading,
      turnProgress,
      state.mode,
      nextElapsed,
      state.modeDuration,
      nextInchPhase,
      nextWavePhase,
      area,
      reduced,
    ),
  };
}

function transitionCrawlMode(
  state: Readonly<CrawlMotionState>,
  area: Readonly<MotionArea>,
  options?: Readonly<MotionStepOptions>,
): CrawlMotionState {
  const reduced = options?.reducedMotion === true;
  const steering = options?.steering;
  const spanX = Math.max(0.01, area.maxX - area.minX);
  const u = (state.x - area.minX) / spanX;

  if (state.mode === "crawl") {
    const draw = rngRange(state.rngState, MIN_REST_SECONDS, MAX_REST_SECONDS);
    return {
      ...state,
      mode: "rest",
      modeElapsed: 0,
      modeDuration: draw.value,
      rngState: draw.state,
      pose: evaluateCrawlPose(
        state.x,
        state.z,
        state.heading,
        state.turnProgress,
        "rest",
        0,
        draw.value,
        state.inchPhase,
        state.wavePhase,
        area,
        reduced,
      ),
    };
  }

  const durDraw = rngRange(
    state.rngState,
    MIN_CRAWL_SECONDS,
    MAX_CRAWL_SECONDS,
  );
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
  } else if (dirDraw.value < 0.35) {
    nextHeading = state.heading === 1 ? -1 : 1;
  }

  const nextTurnProgress =
    nextHeading !== state.heading ? 0 : state.turnProgress;

  return {
    ...state,
    mode: "crawl",
    modeElapsed: 0,
    modeDuration: durDraw.value,
    heading: nextHeading,
    turnProgress: normalizeZero(nextTurnProgress),
    rngState: dirDraw.state,
    pose: evaluateCrawlPose(
      state.x,
      state.z,
      nextHeading,
      nextTurnProgress,
      "crawl",
      0,
      durDraw.value,
      state.inchPhase,
      state.wavePhase,
      area,
      reduced,
    ),
  };
}

export const crawlMotion: MotionModule<CrawlMotionState> = {
  kind: "crawl",
  maxSpeed: CRAWL_MAX_SPEED,
  staysOnFloor: true,

  create(
    params: Readonly<MotionCreateParams>,
    random: () => number = Math.random,
  ): CrawlMotionState {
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
    const crawlSpeed =
      overrides?.speed !== undefined &&
      Number.isFinite(overrides.speed) &&
      overrides.speed > 0
        ? clamp(overrides.speed, CRAWL_MIN_SPEED, CRAWL_MAX_SPEED)
        : randomBetween(MIN_CRUISE_SPEED, MAX_CRUISE_SPEED, random);
    const modeDuration = randomBetween(
      MIN_CRAWL_SECONDS,
      MAX_CRAWL_SECONDS,
      random,
    );
    const inchPhase = randomBetween(0, TWO_PI, random);
    const wavePhase = randomBetween(0, TWO_PI, random);
    const rngState = seedRng(random);

    return {
      kind: "crawl",
      x: normalizeZero(x),
      z: normalizeZero(z),
      heading,
      turnProgress: 1,
      mode: "crawl",
      modeElapsed: 0,
      modeDuration,
      crawlSpeed,
      inchPhase: normalizeZero(inchPhase),
      wavePhase: normalizeZero(wavePhase),
      rngState,
      frozen,
      pose: evaluateCrawlPose(
        x,
        z,
        heading,
        1,
        "crawl",
        0,
        modeDuration,
        inchPhase,
        wavePhase,
        area,
        false,
      ),
    };
  },

  step(
    state: Readonly<CrawlMotionState>,
    dt: number,
    rawArea: Readonly<MotionArea>,
    options?: Readonly<MotionStepOptions>,
  ): CrawlMotionState {
    const area = normalizeArea(rawArea);
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (safeDt === 0) {
      return stepCrawlSegment(state, 0, area, options);
    }

    const reduced = options?.reducedMotion === true;
    if (reduced) {
      const substeps = Math.max(1, Math.ceil(safeDt / MAX_MOTION_STEP_SECONDS));
      const subDt = safeDt / substeps;
      let current: CrawlMotionState = state;
      for (let i = 0; i < substeps; i += 1) {
        current = stepCrawlSegment(current, subDt, area, options);
      }
      return current;
    }

    let current: CrawlMotionState = state;
    let remaining = safeDt;
    let iterations = 0;

    while (remaining > TIME_EPSILON && iterations < MAX_ITERATIONS) {
      iterations += 1;
      const toModeEnd = current.modeDuration - current.modeElapsed;

      if (toModeEnd <= TIME_EPSILON) {
        current = transitionCrawlMode(current, area, options);
        continue;
      }

      const segment = Math.min(toModeEnd, remaining);
      const substeps = Math.max(
        1,
        Math.ceil(segment / MAX_MOTION_STEP_SECONDS),
      );
      const subDt = segment / substeps;

      for (let i = 0; i < substeps; i += 1) {
        current = stepCrawlSegment(current, subDt, area, options);
      }
      remaining = Math.max(0, remaining - segment);

      if (current.modeElapsed >= current.modeDuration - TIME_EPSILON) {
        current = transitionCrawlMode(current, area, options);
      }
    }

    return current;
  },
};
