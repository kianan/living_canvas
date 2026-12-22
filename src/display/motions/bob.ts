import { stepWavePhase } from "../bodyWave";
import type { SwimHeading } from "../swimmer";
import { computeTurn, smoothstep, TURN_DURATION } from "../turn";
import {
  clamp,
  lerp,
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

/** Maximum tilt in radians (8 degrees, well inside the 15-degree limit). */
export const BOB_MAX_TILT_RAD = (8 * Math.PI) / 180;
export const BOB_MAX_SPEED = 2.2;

const MIN_HOVER_SECONDS = 2.8;
const MAX_HOVER_SECONDS = 5.2;
const MIN_RELOCATE_SECONDS = 2.0;
const RELOCATE_SPEED = 1.05;
const MIN_BOB_AMP = 0.14;
const MAX_BOB_AMP = 0.24;
const MIN_BOB_FREQ = 1.2;
const MAX_BOB_FREQ = 1.8;
const SWAY_AMP = 0.07;
const SWAY_FREQ = 0.85;
const TIME_EPSILON = 1e-9;
const MAX_ITERATIONS = 5000;

export type BobMode = "hover" | "relocate";

export interface BobMotionState extends MotionStateBase {
  readonly kind: "bob";
  readonly mode: BobMode;
  readonly modeElapsed: number;
  readonly modeDuration: number;
  readonly startX: number;
  readonly startY: number;
  readonly targetX: number;
  readonly targetY: number;
  readonly z: number;
  readonly heading: SwimHeading;
  readonly turnProgress: number;
  readonly bobAmplitude: number;
  readonly bobFrequency: number;
  readonly bobPhase: number;
  readonly swayPhase: number;
  readonly wavePhase: number;
  readonly rngState: number;
  readonly frozen: boolean;
}

function safeAnchorBounds(
  area: Readonly<MotionArea>,
  bobAmp: number,
  swayAmp: number,
): {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
} {
  const minX = Math.min(area.maxX, area.minX + swayAmp);
  const maxX = Math.max(minX, area.maxX - swayAmp);
  const minY = Math.min(area.maxY, area.minY + bobAmp);
  const maxY = Math.max(minY, area.maxY - bobAmp);
  return { minX, maxX, minY, maxY };
}

function evaluateBobPose(
  state: Readonly<BobMotionState>,
  area: Readonly<MotionArea>,
  reduced: boolean,
): MotionPose {
  const activeBob = reduced ? 0 : state.bobAmplitude;
  const activeSway = reduced ? 0 : SWAY_AMP;
  const anchor = safeAnchorBounds(area, activeBob, activeSway);

  const sx = clamp(state.startX, anchor.minX, anchor.maxX);
  const sy = clamp(state.startY, anchor.minY, anchor.maxY);
  const tx = clamp(state.targetX, anchor.minX, anchor.maxX);
  const ty = clamp(state.targetY, anchor.minY, anchor.maxY);

  let baseX: number;
  let baseY: number;
  let horizVel = 0;

  if (state.mode === "relocate" && state.modeDuration > 0) {
    const u = clamp(state.modeElapsed / state.modeDuration, 0, 1);
    const e = smoothstep(u);
    baseX = lerp(sx, tx, e);
    baseY = lerp(sy, ty, e);
    // Derivative of smoothstep(u) is 6 * u * (1 - u).
    horizVel = ((tx - sx) * 6 * u * (1 - u)) / state.modeDuration;
  } else {
    baseX = tx;
    baseY = ty;
  }

  const x = clamp(
    baseX + Math.sin(state.swayPhase) * activeSway,
    area.minX,
    area.maxX,
  );
  const y = clamp(
    baseY + Math.sin(state.bobPhase) * activeBob,
    area.minY,
    area.maxY,
  );

  const swayTilt = Math.sin(state.bobPhase * 0.5) * 0.035;
  const rawTilt = reduced ? 0 : -horizVel * 0.085 + swayTilt;
  const tilt = clamp(rawTilt, -BOB_MAX_TILT_RAD, BOB_MAX_TILT_RAD);

  return {
    x: normalizeZero(x),
    y: normalizeZero(y),
    z: normalizeZero(clamp(state.z, area.minZ, area.maxZ)),
    tilt: normalizeZero(tilt),
    squash: { x: 1, y: 1 },
    turn: normalizeZero(computeTurn(state.heading, state.turnProgress)),
    heading: state.heading,
    bodyWave: {
      phase: normalizeZero(state.wavePhase),
      amplitude: reduced ? 0 : 0.75,
    },
  };
}

function pickNewRelocateTarget(
  currentX: number,
  currentY: number,
  area: Readonly<MotionArea>,
  bobAmp: number,
  rngState: number,
  steering?: Readonly<MotionStepOptions["steering"]>,
): {
  readonly targetX: number;
  readonly targetY: number;
  readonly duration: number;
  readonly rngState: number;
} {
  const bounds = safeAnchorBounds(area, bobAmp, SWAY_AMP);
  const spanX = bounds.maxX - bounds.minX;
  const spanY = bounds.maxY - bounds.minY;

  let rng = rngState;
  const drawX = rngRange(rng, bounds.minX, bounds.maxX);
  rng = drawX.state;
  const drawY = rngRange(rng, bounds.minY, bounds.maxY);
  rng = drawY.state;

  let targetX = drawX.value;
  let targetY = drawY.value;

  // Ensure the seahorse actually relocates a noticeable distance when space allows.
  if (spanX > 1.2 && Math.abs(targetX - currentX) < spanX * 0.2) {
    const pushDir = currentX <= (bounds.minX + bounds.maxX) * 0.5 ? 1 : -1;
    targetX = clamp(
      currentX + pushDir * Math.max(1.2, spanX * 0.28),
      bounds.minX,
      bounds.maxX,
    );
  }

  if (steering?.avoidQr) {
    targetX = clamp(
      bounds.minX + spanX * 0.35,
      bounds.minX,
      bounds.maxX,
    );
    targetY = clamp(
      bounds.minY + spanY * 0.7,
      bounds.minY,
      bounds.maxY,
    );
  } else {
    if (steering?.preferHeading !== undefined && spanX > 0.5) {
      targetX =
        steering.preferHeading === 1
          ? clamp(Math.max(targetX, currentX + spanX * 0.2), bounds.minX, bounds.maxX)
          : clamp(Math.min(targetX, currentX - spanX * 0.2), bounds.minX, bounds.maxX);
    }
    if (steering?.spreadY !== undefined && Number.isFinite(steering.spreadY)) {
      targetY = clamp(
        targetY + clamp(steering.spreadY, -1, 1) * spanY * 0.18,
        bounds.minY,
        bounds.maxY,
      );
    }
  }

  const dist = Math.hypot(targetX - currentX, targetY - currentY);
  // Since smoothstep max slope is 1.5, duration >= 1.5 * dist / RELOCATE_SPEED
  // guarantees relocation speed never exceeds RELOCATE_SPEED.
  const duration = Math.max(
    MIN_RELOCATE_SECONDS,
    (1.5 * dist) / RELOCATE_SPEED,
  );

  return { targetX, targetY, duration, rngState: rng };
}

export const bobMotion: MotionModule<BobMotionState> = {
  kind: "bob",
  maxSpeed: BOB_MAX_SPEED,
  staysOnFloor: false,

  create(
    params: Readonly<MotionCreateParams>,
    random: () => number = Math.random,
  ): BobMotionState {
    const area = normalizeArea(params.area);
    const overrides = params.overrides;

    const z =
      overrides?.z !== undefined && Number.isFinite(overrides.z)
        ? clamp(overrides.z, area.minZ, area.maxZ)
        : randomBetween(area.minZ, area.maxZ, random);

    const spanY = Math.max(0, area.maxY - area.minY);
    const bobAmplitude =
      overrides?.bobAmplitude !== undefined &&
      Number.isFinite(overrides.bobAmplitude)
        ? Math.max(0, overrides.bobAmplitude)
        : Math.min(randomBetween(MIN_BOB_AMP, MAX_BOB_AMP, random), spanY * 0.25);

    const anchor = safeAnchorBounds(area, bobAmplitude, SWAY_AMP);
    const x =
      overrides?.x !== undefined && Number.isFinite(overrides.x)
        ? clamp(overrides.x, anchor.minX, anchor.maxX)
        : randomBetween(anchor.minX, anchor.maxX, random);
    const y =
      overrides?.y !== undefined && Number.isFinite(overrides.y)
        ? clamp(overrides.y, anchor.minY, anchor.maxY)
        : randomBetween(anchor.minY, anchor.maxY, random);

    const heading: SwimHeading =
      overrides?.heading === 1 || overrides?.heading === -1
        ? overrides.heading
        : random() < 0.5
          ? 1
          : -1;

    const frozen = overrides?.speed === 0;
    const bobFrequency = randomBetween(MIN_BOB_FREQ, MAX_BOB_FREQ, random);
    const bobPhase =
      overrides?.y !== undefined && Number.isFinite(overrides.y)
        ? 0
        : randomBetween(0, TWO_PI, random);
    const swayPhase =
      overrides?.x !== undefined && Number.isFinite(overrides.x)
        ? 0
        : randomBetween(0, TWO_PI, random);
    const wavePhase = randomBetween(0, TWO_PI, random);
    const modeDuration = randomBetween(
      MIN_HOVER_SECONDS,
      MAX_HOVER_SECONDS,
      random,
    );
    const modeElapsed = randomBetween(0, modeDuration * 0.7, random);
    const rngState = seedRng(random);

    const state: BobMotionState = {
      kind: "bob",
      mode: "hover",
      modeElapsed: normalizeZero(modeElapsed),
      modeDuration,
      startX: normalizeZero(x),
      startY: normalizeZero(y),
      targetX: normalizeZero(x),
      targetY: normalizeZero(y),
      z: normalizeZero(z),
      heading,
      turnProgress: 1,
      bobAmplitude,
      bobFrequency,
      bobPhase: normalizeZero(bobPhase),
      swayPhase: normalizeZero(swayPhase),
      wavePhase: normalizeZero(wavePhase),
      rngState,
      frozen,
      pose: {
        x: normalizeZero(x),
        y: normalizeZero(y),
        z: normalizeZero(z),
        tilt: 0,
        squash: { x: 1, y: 1 },
        turn: heading,
        heading,
        bodyWave: { phase: normalizeZero(wavePhase), amplitude: 0.75 },
      },
    };

    return {
      ...state,
      pose: evaluateBobPose(state, area, false),
    };
  },

  step(
    state: Readonly<BobMotionState>,
    dt: number,
    rawArea: Readonly<MotionArea>,
    options?: Readonly<MotionStepOptions>,
  ): BobMotionState {
    const area = normalizeArea(rawArea);
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const reduced = options?.reducedMotion === true;
    const steering = options?.steering;

    const nextZ =
      steering?.nextZ !== undefined && Number.isFinite(steering.nextZ)
        ? clamp(steering.nextZ, area.minZ, area.maxZ)
        : clamp(state.z, area.minZ, area.maxZ);

    if (state.frozen || safeDt === 0) {
      const updated: BobMotionState = {
        ...state,
        z: normalizeZero(nextZ),
      };
      return {
        ...updated,
        pose: evaluateBobPose(updated, area, reduced),
      };
    }

    let mode = state.mode;
    let modeElapsed = state.modeElapsed;
    let modeDuration = state.modeDuration;
    let startX = state.startX;
    let startY = state.startY;
    let targetX = state.targetX;
    let targetY = state.targetY;
    let heading = state.heading;
    let turnProgress = state.turnProgress;
    let bobPhase = state.bobPhase;
    let swayPhase = state.swayPhase;
    let wavePhase = state.wavePhase;
    let rngState = state.rngState;

    const timeScale = reduced ? REDUCED_MOTION_SCALE : 1;
    let remaining = safeDt;
    let iterations = 0;

    while (remaining > TIME_EPSILON && iterations < MAX_ITERATIONS) {
      iterations += 1;

      if (!reduced && steering?.avoidQr && mode === "hover") {
        modeDuration = Math.min(modeDuration, modeElapsed);
      }

      const effectiveRemaining = remaining * timeScale;
      const toModeEnd = Math.max(0, modeDuration - modeElapsed);

      if (toModeEnd <= TIME_EPSILON) {
        if (mode === "hover") {
          const picked = pickNewRelocateTarget(
            targetX,
            targetY,
            area,
            reduced ? 0 : state.bobAmplitude,
            rngState,
            steering,
          );
          rngState = picked.rngState;
          startX = targetX;
          startY = targetY;
          targetX = picked.targetX;
          targetY = picked.targetY;
          mode = "relocate";
          modeElapsed = 0;
          modeDuration = picked.duration;
          const nextHeading: SwimHeading = targetX >= startX ? 1 : -1;
          if (nextHeading !== heading) {
            heading = nextHeading;
            turnProgress = 0;
          }
        } else {
          const draw = rngRange(rngState, MIN_HOVER_SECONDS, MAX_HOVER_SECONDS);
          rngState = draw.state;
          startX = targetX;
          startY = targetY;
          mode = "hover";
          modeElapsed = 0;
          modeDuration = draw.value;
        }
        continue;
      }

      const advanceEffective = Math.min(effectiveRemaining, toModeEnd);
      const advanceReal = advanceEffective / timeScale;

      modeElapsed += advanceEffective;
      turnProgress = clamp(turnProgress + advanceReal / TURN_DURATION, 0, 1);

      if (!reduced) {
        bobPhase = wrapTwoPi(bobPhase + state.bobFrequency * advanceReal);
        swayPhase = wrapTwoPi(swayPhase + SWAY_FREQ * advanceReal);
        wavePhase = stepWavePhase(wavePhase, 0.85, advanceReal);
      }

      remaining = Math.max(0, remaining - advanceReal);

      if (modeElapsed >= modeDuration - TIME_EPSILON) {
        if (mode === "hover") {
          const picked = pickNewRelocateTarget(
            targetX,
            targetY,
            area,
            reduced ? 0 : state.bobAmplitude,
            rngState,
            steering,
          );
          rngState = picked.rngState;
          startX = targetX;
          startY = targetY;
          targetX = picked.targetX;
          targetY = picked.targetY;
          mode = "relocate";
          modeElapsed = 0;
          modeDuration = picked.duration;
          const nextHeading: SwimHeading = targetX >= startX ? 1 : -1;
          if (nextHeading !== heading) {
            heading = nextHeading;
            turnProgress = 0;
          }
        } else {
          const draw = rngRange(rngState, MIN_HOVER_SECONDS, MAX_HOVER_SECONDS);
          rngState = draw.state;
          startX = targetX;
          startY = targetY;
          mode = "hover";
          modeElapsed = 0;
          modeDuration = draw.value;
        }
      }
    }

    const nextState: BobMotionState = {
      ...state,
      mode,
      modeElapsed: normalizeZero(modeElapsed),
      modeDuration,
      startX: normalizeZero(startX),
      startY: normalizeZero(startY),
      targetX: normalizeZero(targetX),
      targetY: normalizeZero(targetY),
      z: normalizeZero(nextZ),
      heading,
      turnProgress: normalizeZero(turnProgress),
      bobPhase: normalizeZero(bobPhase),
      swayPhase: normalizeZero(swayPhase),
      wavePhase: normalizeZero(wavePhase),
      rngState,
      pose: state.pose,
    };

    return {
      ...nextState,
      pose: evaluateBobPose(nextState, area, reduced),
    };
  },
};
