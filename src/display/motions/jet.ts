import { stepWavePhase } from "../bodyWave";
import type { SwimHeading } from "../swimmer";
import { computeTurn, smoothstep, TURN_DURATION } from "../turn";
import {
  clamp,
  lerp,
  MAX_MOTION_STEP_SECONDS,
  normalizeArea,
  normalizeZero,
  randomBetween,
  REDUCED_MOTION_SCALE,
  rngRange,
  seedRng,
  TWO_PI,
  type MotionArea,
  type MotionCreateParams,
  type MotionModule,
  type MotionPose,
  type MotionStateBase,
  type MotionStepOptions,
} from "./types";

export const JET_MAX_SPEED = 4.2;

/** Exponential deceleration rate during the post-push glide (s^-1). */
const JET_GLIDE_DECAY = 1.65;
const MIN_PUSH_SECONDS = 0.3;
const MAX_PUSH_SECONDS = 0.4;
const MIN_GLIDE_SECONDS = 2.1;
const MAX_GLIDE_SECONDS = 2.9;
const MIN_GLIDE_SPEED = 0.36;
const MAX_GLIDE_SPEED = 0.52;
const MIN_PEAK_SPEED = 2.7;
const MAX_PEAK_SPEED = 3.4;
const MAX_TILT_RAD = 0.48;
const TIME_EPSILON = 1e-9;
const MAX_ITERATIONS = 5000;

export interface JetMotionState extends MotionStateBase {
  readonly kind: "jet";
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly dirX: number;
  readonly dirY: number;
  readonly heading: SwimHeading;
  readonly turnProgress: number;
  readonly pushDuration: number;
  readonly glideDuration: number;
  readonly cycleTime: number;
  readonly peakSpeed: number;
  readonly minGlideSpeed: number;
  readonly tilt: number;
  readonly wavePhase: number;
  readonly rngState: number;
  readonly frozen: boolean;
}

/**
 * Computes the continuous instantaneous jet speed at `cycleTime`:
 * - Ramps smoothly up during `[0, pushDuration]`, peaking right at `cycleTime === pushDuration`.
 * - Decays smoothly through the glide `[pushDuration, pushDuration + glideDuration]`.
 */
export function evaluateJetSpeed(
  cycleTime: number,
  pushDuration: number,
  glideDuration: number,
  minGlideSpeed: number,
  peakSpeed: number,
): number {
  const endGlideSpeed =
    minGlideSpeed +
    (peakSpeed - minGlideSpeed) * Math.exp(-JET_GLIDE_DECAY * glideDuration);

  if (cycleTime <= pushDuration) {
    const u = pushDuration > 0 ? cycleTime / pushDuration : 1;
    return lerp(endGlideSpeed, peakSpeed, smoothstep(u));
  }

  const glideElapsed = cycleTime - pushDuration;
  return (
    minGlideSpeed +
    (peakSpeed - minGlideSpeed) * Math.exp(-JET_GLIDE_DECAY * glideElapsed)
  );
}

function evaluateJetSquash(
  cycleTime: number,
  pushDuration: number,
  reduced: boolean,
): { readonly x: number; readonly y: number } {
  if (reduced) {
    return { x: 1, y: 1 };
  }
  if (cycleTime < pushDuration) {
    // Stretch smoothly as the jet push fires.
    const u = pushDuration > 0 ? cycleTime / pushDuration : 1;
    const stretch = smoothstep(u);
    return {
      x: 1 - 0.11 * stretch,
      y: 1 + 0.14 * stretch,
    };
  }
  // Relax smoothly back to normal proportions while gliding.
  const glideT = cycleTime - pushDuration;
  const decay = Math.exp(-3.2 * glideT);
  return {
    x: 1 - 0.11 * decay,
    y: 1 + 0.14 * decay,
  };
}

function targetTiltFromVelocity(dirX: number, dirY: number): number {
  // World-space CCW tilt that leans the animal into its travel direction
  // while staying right-way-up and recognizable.
  const raw = -dirX * 0.34 + dirY * dirX * 0.16;
  return clamp(raw, -MAX_TILT_RAD, MAX_TILT_RAD);
}

function buildJetPose(
  x: number,
  y: number,
  z: number,
  heading: SwimHeading,
  turnProgress: number,
  tilt: number,
  cycleTime: number,
  pushDuration: number,
  wavePhase: number,
  reduced: boolean,
): MotionPose {
  return {
    x: normalizeZero(x),
    y: normalizeZero(y),
    z: normalizeZero(z),
    tilt: normalizeZero(reduced ? 0 : clamp(tilt, -MAX_TILT_RAD, MAX_TILT_RAD)),
    squash: evaluateJetSquash(cycleTime, pushDuration, reduced),
    turn: normalizeZero(computeTurn(heading, turnProgress)),
    heading,
    bodyWave: {
      phase: normalizeZero(wavePhase),
      amplitude: reduced ? 0 : 1,
    },
  };
}

function chooseNextJetDirection(
  x: number,
  y: number,
  heading: SwimHeading,
  area: Readonly<MotionArea>,
  rngState: number,
  steering?: Readonly<MotionStepOptions["steering"]>,
): {
  readonly dirX: number;
  readonly dirY: number;
  readonly heading: SwimHeading;
  readonly rngState: number;
} {
  const spanX = Math.max(0.01, area.maxX - area.minX);
  const spanY = Math.max(0.01, area.maxY - area.minY);
  const u = (x - area.minX) / spanX;
  const v = (y - area.minY) / spanY;

  let nextHeading: SwimHeading = heading;
  if (steering?.preferHeading !== undefined) {
    nextHeading = steering.preferHeading;
  } else if (u < 0.2) {
    nextHeading = 1;
  } else if (u > 0.8) {
    nextHeading = -1;
  }

  // Pick a gentle vertical pitch biased away from top/bottom bounds.
  const draw = rngRange(rngState, -0.45, 0.45);
  let angleY = draw.value;
  if (v > 0.72) {
    angleY = -Math.abs(angleY) - 0.12;
  } else if (v < 0.28) {
    angleY = Math.abs(angleY) + 0.12;
  }
  if (steering?.avoidQr) {
    nextHeading = -1;
    angleY = Math.max(angleY, 0.28);
  }
  angleY = clamp(angleY, -0.55, 0.55);

  const dirX = nextHeading * Math.cos(angleY);
  const dirY = Math.sin(angleY);
  const len = Math.hypot(dirX, dirY) || 1;
  return {
    dirX: dirX / len,
    dirY: dirY / len,
    heading: nextHeading,
    rngState: draw.state,
  };
}

function stepJetSegment(
  state: Readonly<JetMotionState>,
  segDt: number,
  area: Readonly<MotionArea>,
  options?: Readonly<MotionStepOptions>,
): JetMotionState {
  const reduced = options?.reducedMotion === true;
  const steering = options?.steering;

  const nextZ =
    steering?.nextZ !== undefined && Number.isFinite(steering.nextZ)
      ? clamp(steering.nextZ, area.minZ, area.maxZ)
      : clamp(state.z, area.minZ, area.maxZ);

  if (state.frozen || segDt <= 0) {
    const x = clamp(state.x, area.minX, area.maxX);
    const y = clamp(state.y, area.minY, area.maxY);
    return {
      ...state,
      x,
      y,
      z: nextZ,
      pose: buildJetPose(
        x,
        y,
        nextZ,
        state.heading,
        state.turnProgress,
        state.tilt,
        state.cycleTime,
        state.pushDuration,
        state.wavePhase,
        reduced,
      ),
    };
  }

  let dirX = state.dirX;
  let dirY = state.dirY;
  let heading: SwimHeading = state.heading;
  let turnProgress = clamp(state.turnProgress + segDt / TURN_DURATION, 0, 1);

  const midCycleTime = state.cycleTime + segDt * 0.5;
  let speed = reduced
    ? state.minGlideSpeed * (REDUCED_MOTION_SCALE * 1.4)
    : evaluateJetSpeed(
        midCycleTime,
        state.pushDuration,
        state.glideDuration,
        state.minGlideSpeed,
        state.peakSpeed,
      );

  if (!reduced && steering?.spreadX !== undefined && Number.isFinite(steering.spreadX)) {
    const aligned = clamp(steering.spreadX, -1, 1) * heading;
    speed *= clamp(1 + aligned * 0.2, 0.8, 1.2);
  }
  speed = Math.min(speed, JET_MAX_SPEED * 0.96);

  let vx = dirX * speed;
  let vy = reduced ? 0 : dirY * speed;

  if (!reduced && steering?.spreadY !== undefined && Number.isFinite(steering.spreadY)) {
    vy += clamp(steering.spreadY, -1, 1) * 0.18;
  }
  if (!reduced && steering?.avoidQr) {
    if (heading === 1 && turnProgress >= 0.999) {
      heading = -1;
      dirX = -Math.abs(dirX);
      turnProgress = 0;
    }
    vy += 0.35;
  }

  const velMag = Math.hypot(vx, vy);
  if (velMag > JET_MAX_SPEED * 0.96 && velMag > 0) {
    const scale = (JET_MAX_SPEED * 0.96) / velMag;
    vx *= scale;
    vy *= scale;
  }

  const spanX = area.maxX - area.minX;
  const spanY = area.maxY - area.minY;

  let nextX = state.x + vx * segDt;
  if (spanX <= 0) {
    nextX = area.minX;
  } else if (nextX >= area.maxX) {
    nextX = area.maxX - Math.min(spanX, nextX - area.maxX);
    if (dirX > 0) {
      dirX = -dirX;
      if (heading !== -1) {
        heading = -1;
        turnProgress = 0;
      }
    }
  } else if (nextX <= area.minX) {
    nextX = area.minX + Math.min(spanX, area.minX - nextX);
    if (dirX < 0) {
      dirX = -dirX;
      if (heading !== 1) {
        heading = 1;
        turnProgress = 0;
      }
    }
  }
  nextX = clamp(nextX, area.minX, area.maxX);

  let nextY = state.y + vy * segDt;
  if (spanY <= 0) {
    nextY = area.minY;
  } else if (nextY >= area.maxY) {
    nextY = area.maxY - Math.min(spanY, nextY - area.maxY);
    if (dirY > 0) {
      dirY = -dirY;
    }
  } else if (nextY <= area.minY) {
    nextY = area.minY + Math.min(spanY, area.minY - nextY);
    if (dirY < 0) {
      dirY = -dirY;
    }
  }
  nextY = clamp(nextY, area.minY, area.maxY);

  const desiredTilt = reduced ? 0 : targetTiltFromVelocity(dirX, dirY);
  const tiltBlend = 1 - Math.exp(-segDt / 0.24);
  const nextTilt = clamp(
    state.tilt + (desiredTilt - state.tilt) * tiltBlend,
    -MAX_TILT_RAD,
    MAX_TILT_RAD,
  );

  const nextWavePhase = reduced
    ? state.wavePhase
    : stepWavePhase(state.wavePhase, speed * 0.9, segDt);

  const nextCycleTime = state.cycleTime + segDt;

  return {
    ...state,
    x: normalizeZero(nextX),
    y: normalizeZero(nextY),
    z: normalizeZero(nextZ),
    dirX,
    dirY,
    heading,
    turnProgress: normalizeZero(turnProgress),
    cycleTime: normalizeZero(nextCycleTime),
    tilt: normalizeZero(nextTilt),
    wavePhase: normalizeZero(nextWavePhase),
    pose: buildJetPose(
      nextX,
      nextY,
      nextZ,
      heading,
      turnProgress,
      nextTilt,
      nextCycleTime,
      state.pushDuration,
      nextWavePhase,
      reduced,
    ),
  };
}

export const jetMotion: MotionModule<JetMotionState> = {
  kind: "jet",
  maxSpeed: JET_MAX_SPEED,
  staysOnFloor: false,

  create(
    params: Readonly<MotionCreateParams>,
    random: () => number = Math.random,
  ): JetMotionState {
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

    const angleY = randomBetween(-0.35, 0.35, random);
    const dirX = heading * Math.cos(angleY);
    const dirY = Math.sin(angleY);

    const pushDuration = randomBetween(
      MIN_PUSH_SECONDS,
      MAX_PUSH_SECONDS,
      random,
    );
    const glideDuration = randomBetween(
      MIN_GLIDE_SECONDS,
      MAX_GLIDE_SECONDS,
      random,
    );
    const totalDuration = pushDuration + glideDuration;
    const cycleTime = randomBetween(0, totalDuration, random);

    const frozen = overrides?.speed === 0;
    const peakSpeed =
      overrides?.speed !== undefined &&
      Number.isFinite(overrides.speed) &&
      overrides.speed > 0
        ? clamp(overrides.speed * 1.5, MIN_PEAK_SPEED * 0.7, MAX_PEAK_SPEED)
        : randomBetween(MIN_PEAK_SPEED, MAX_PEAK_SPEED, random);
    const minGlideSpeed = randomBetween(
      MIN_GLIDE_SPEED,
      MAX_GLIDE_SPEED,
      random,
    );
    const wavePhase = randomBetween(0, TWO_PI, random);
    const rngState = seedRng(random);
    const tilt = targetTiltFromVelocity(dirX, dirY);

    return {
      kind: "jet",
      x: normalizeZero(x),
      y: normalizeZero(y),
      z: normalizeZero(z),
      dirX,
      dirY,
      heading,
      turnProgress: 1,
      pushDuration,
      glideDuration,
      cycleTime: normalizeZero(cycleTime),
      peakSpeed,
      minGlideSpeed,
      tilt: normalizeZero(tilt),
      wavePhase: normalizeZero(wavePhase),
      rngState,
      frozen,
      pose: buildJetPose(
        x,
        y,
        z,
        heading,
        1,
        tilt,
        cycleTime,
        pushDuration,
        wavePhase,
        false,
      ),
    };
  },

  step(
    state: Readonly<JetMotionState>,
    dt: number,
    rawArea: Readonly<MotionArea>,
    options?: Readonly<MotionStepOptions>,
  ): JetMotionState {
    const area = normalizeArea(rawArea);
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (safeDt === 0) {
      return stepJetSegment(state, 0, area, options);
    }

    const reduced = options?.reducedMotion === true;
    let current: JetMotionState = state;
    let remaining = safeDt;
    let iterations = 0;

    while (remaining > TIME_EPSILON && iterations < MAX_ITERATIONS) {
      iterations += 1;
      const totalCycle = current.pushDuration + current.glideDuration;
      const toCycleEnd = totalCycle - current.cycleTime;

      if (toCycleEnd <= TIME_EPSILON) {
        // Start a fresh push with a gently steered direction.
        const picked = chooseNextJetDirection(
          current.x,
          current.y,
          current.heading,
          area,
          current.rngState,
          options?.steering,
        );
        const headingChanged = picked.heading !== current.heading;
        current = {
          ...current,
          dirX: picked.dirX,
          dirY: picked.dirY,
          heading: picked.heading,
          turnProgress: headingChanged ? 0 : current.turnProgress,
          cycleTime: 0,
          rngState: picked.rngState,
        };
        continue;
      }

      // Split cleanly at the push-to-glide boundary too so peak timing is exact.
      const toPushEnd =
        current.cycleTime < current.pushDuration - TIME_EPSILON
          ? current.pushDuration - current.cycleTime
          : Infinity;

      const nextEvent = Math.min(toCycleEnd, toPushEnd, remaining);
      const substeps = Math.max(
        1,
        Math.ceil(nextEvent / MAX_MOTION_STEP_SECONDS),
      );
      const subDt = nextEvent / substeps;

      for (let i = 0; i < substeps; i += 1) {
        current = stepJetSegment(current, subDt, area, options);
      }
      remaining = Math.max(0, remaining - nextEvent);

      if (
        !reduced &&
        current.cycleTime >= current.pushDuration + current.glideDuration - TIME_EPSILON
      ) {
        const picked = chooseNextJetDirection(
          current.x,
          current.y,
          current.heading,
          area,
          current.rngState,
          options?.steering,
        );
        const headingChanged = picked.heading !== current.heading;
        const nextTurnProgress = headingChanged ? 0 : current.turnProgress;
        current = {
          ...current,
          dirX: picked.dirX,
          dirY: picked.dirY,
          heading: picked.heading,
          turnProgress: nextTurnProgress,
          cycleTime: 0,
          rngState: picked.rngState,
          pose: buildJetPose(
            current.x,
            current.y,
            current.z,
            picked.heading,
            nextTurnProgress,
            current.tilt,
            0,
            current.pushDuration,
            current.wavePhase,
            reduced,
          ),
        };
      } else if (
        reduced &&
        current.cycleTime >= current.pushDuration + current.glideDuration - TIME_EPSILON
      ) {
        current = {
          ...current,
          cycleTime: 0,
          pose: buildJetPose(
            current.x,
            current.y,
            current.z,
            current.heading,
            current.turnProgress,
            current.tilt,
            0,
            current.pushDuration,
            current.wavePhase,
            reduced,
          ),
        };
      }
    }

    return current;
  },
};
