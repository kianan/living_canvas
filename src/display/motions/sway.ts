import { smoothstep } from "../turn";
import {
  clamp,
  lerp,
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

export const SWAY_MAX_SPEED = 2.2;
export const SWAY_MIN_DUCK_SCALE_Y = 0.55;
export const SWAY_MAX_GLIDE_DISTANCE = 1.5;

const MIN_STAND_SECONDS = 20;
const MAX_STAND_SECONDS = 40;
const DUCK_DURATION_SECONDS = 0.45;
const RISE_DURATION_SECONDS = 0.5;
const MIN_GLIDE_DISTANCE = 0.55;
const VOLUNTARY_GLIDE_PEAK_SPEED = 1.25;
const QR_ESCAPE_GLIDE_PEAK_SPEED = 2.0;
const MIN_GLIDE_SECONDS = 0.45;
const SWAY_WAVE_RAD_PER_SEC = 1.9;
const REDUCED_SWAY_RAD_PER_SEC = 0.65;
const REDUCED_SWAY_AMPLITUDE = 0.25;
const DUCK_WIDEN_AMOUNT = 0.04;
const TIME_EPSILON = 1e-9;
const MAX_ITERATIONS = 5000;

export type SwayMode = "stand" | "duck" | "glide" | "rise";

export interface SwayMotionState extends MotionStateBase {
  readonly kind: "sway";
  readonly mode: SwayMode;
  readonly modeElapsed: number;
  readonly modeDuration: number;
  readonly startX: number;
  readonly targetX: number;
  readonly z: number;
  readonly wavePhase: number;
  readonly escapingQr: boolean;
  readonly rngState: number;
  readonly frozen: boolean;
}

function evaluateSwayPose(
  state: Readonly<SwayMotionState>,
  area: Readonly<MotionArea>,
  reduced: boolean,
): MotionPose {
  const sx = clamp(state.startX, area.minX, area.maxX);
  const tx = clamp(state.targetX, area.minX, area.maxX);
  const u =
    state.modeDuration > 0
      ? clamp(state.modeElapsed / state.modeDuration, 0, 1)
      : 1;
  const e = smoothstep(u);

  let x = tx;
  let squashX = 1;
  let squashY = 1;

  const isReducedStandRise = reduced && state.mode === "rise" && !state.escapingQr;

  if (state.mode === "duck") {
    x = sx;
    squashY = lerp(1, SWAY_MIN_DUCK_SCALE_Y, e);
    squashX = reduced ? 1 : 1 + DUCK_WIDEN_AMOUNT * e;
  } else if (state.mode === "glide") {
    x = lerp(sx, tx, e);
    squashY = SWAY_MIN_DUCK_SCALE_Y;
    squashX = reduced ? 1 : 1 + DUCK_WIDEN_AMOUNT;
  } else if (state.mode === "rise" && !isReducedStandRise) {
    x = tx;
    squashY = lerp(SWAY_MIN_DUCK_SCALE_Y, 1, e);
    squashX = reduced ? 1 : 1 + DUCK_WIDEN_AMOUNT * (1 - e);
  }

  // Strictly never dip below 55 % height.
  const safeSquashY = Math.max(SWAY_MIN_DUCK_SCALE_Y, squashY);
  const heightFrac =
    (safeSquashY - SWAY_MIN_DUCK_SCALE_Y) / (1 - SWAY_MIN_DUCK_SCALE_Y);
  const waveAmplitude = reduced
    ? state.mode === "stand" || isReducedStandRise
      ? REDUCED_SWAY_AMPLITUDE
      : 0
    : 0.25 + 0.75 * heightFrac;

  return {
    x: normalizeZero(clamp(x, area.minX, area.maxX)),
    y: normalizeZero(area.floorY),
    z: normalizeZero(clamp(state.z, area.minZ, area.maxZ)),
    tilt: 0,
    squash: {
      x: normalizeZero(squashX),
      y: normalizeZero(safeSquashY),
    },
    // Garden eels always face front/right as drawn and are never mirrored.
    turn: 1,
    heading: 1,
    bodyWave: {
      phase: normalizeZero(state.wavePhase),
      amplitude: normalizeZero(waveAmplitude),
      anchorBottom: true,
    },
    anchorBottom: true,
  };
}

function pickGlideTarget(
  currentX: number,
  area: Readonly<MotionArea>,
  rngState: number,
  escapingQr: boolean,
  preferHeading?: 1 | -1,
): {
  readonly targetX: number;
  readonly duration: number;
  readonly rngState: number;
} {
  let rng = rngState;

  if (escapingQr) {
    const dir: 1 | -1 = preferHeading ?? -1;
    const targetX = clamp(
      currentX + dir * SWAY_MAX_GLIDE_DISTANCE,
      area.minX,
      area.maxX,
    );
    const dist = Math.abs(targetX - currentX);
    const duration = Math.max(
      MIN_GLIDE_SECONDS,
      (1.5 * dist) / QR_ESCAPE_GLIDE_PEAK_SPEED,
    );
    return { targetX, duration, rngState: rng };
  }

  const distDraw = rngRange(rng, MIN_GLIDE_DISTANCE, SWAY_MAX_GLIDE_DISTANCE);
  rng = distDraw.state;
  const dirDraw = nextRng(rng);
  rng = dirDraw.state;

  const spanX = area.maxX - area.minX;
  const spaceLeft = currentX - area.minX;
  const spaceRight = area.maxX - currentX;

  let dir: 1 | -1 = dirDraw.value < 0.5 ? -1 : 1;
  if (spaceLeft < MIN_GLIDE_DISTANCE && spaceRight >= MIN_GLIDE_DISTANCE) {
    dir = 1;
  } else if (
    spaceRight < MIN_GLIDE_DISTANCE &&
    spaceLeft >= MIN_GLIDE_DISTANCE
  ) {
    dir = -1;
  } else if (spanX > 0.1) {
    const u = (currentX - area.minX) / spanX;
    if (u < 0.12) {
      dir = 1;
    } else if (u > 0.88) {
      dir = -1;
    }
  }

  const targetX = clamp(currentX + dir * distDraw.value, area.minX, area.maxX);
  const dist = Math.abs(targetX - currentX);
  const duration = Math.max(
    MIN_GLIDE_SECONDS,
    (1.5 * dist) / VOLUNTARY_GLIDE_PEAK_SPEED,
  );

  return { targetX, duration, rngState: rng };
}

export const swayMotion: MotionModule<SwayMotionState> = {
  kind: "sway",
  maxSpeed: SWAY_MAX_SPEED,
  staysOnFloor: true,

  create(
    params: Readonly<MotionCreateParams>,
    random: () => number = Math.random,
  ): SwayMotionState {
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

    const frozen = overrides?.speed === 0;
    const mode: SwayMode = frozen ? "stand" : "rise";
    const modeDuration = frozen
      ? randomBetween(MIN_STAND_SECONDS, MAX_STAND_SECONDS, random)
      : RISE_DURATION_SECONDS;
    const modeElapsed = 0;
    const wavePhase = randomBetween(0, TWO_PI, random);
    const rngState = seedRng(random);

    const state: SwayMotionState = {
      kind: "sway",
      mode,
      modeElapsed: normalizeZero(modeElapsed),
      modeDuration,
      startX: normalizeZero(x),
      targetX: normalizeZero(x),
      z: normalizeZero(z),
      wavePhase: normalizeZero(wavePhase),
      escapingQr: false,
      rngState,
      frozen,
      pose: {
        x: normalizeZero(x),
        y: normalizeZero(area.floorY),
        z: normalizeZero(z),
        tilt: 0,
        squash: { x: 1, y: 1 },
        turn: 1,
        heading: 1,
        bodyWave: {
          phase: normalizeZero(wavePhase),
          amplitude: 1,
          anchorBottom: true,
        },
        anchorBottom: true,
      },
    };

    return {
      ...state,
      pose: evaluateSwayPose(state, area, false),
    };
  },

  step(
    state: Readonly<SwayMotionState>,
    dt: number,
    rawArea: Readonly<MotionArea>,
    options?: Readonly<MotionStepOptions>,
  ): SwayMotionState {
    const area = normalizeArea(rawArea);
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const reduced = options?.reducedMotion === true;
    const steering = options?.steering;
    const avoidQr = steering?.avoidQr === true;

    const nextZ =
      steering?.nextZ !== undefined && Number.isFinite(steering.nextZ)
        ? clamp(steering.nextZ, area.minZ, area.maxZ)
        : clamp(state.z, area.minZ, area.maxZ);

    if (state.frozen || safeDt === 0) {
      const clampedX = clamp(state.targetX, area.minX, area.maxX);
      const updated: SwayMotionState = {
        ...state,
        startX: normalizeZero(clamp(state.startX, area.minX, area.maxX)),
        targetX: normalizeZero(clampedX),
        z: normalizeZero(nextZ),
      };
      return {
        ...updated,
        pose: evaluateSwayPose(updated, area, reduced),
      };
    }

    let mode = state.mode;
    let modeElapsed = state.modeElapsed;
    let modeDuration = state.modeDuration;
    let startX = clamp(state.startX, area.minX, area.maxX);
    let targetX = clamp(state.targetX, area.minX, area.maxX);
    let wavePhase = state.wavePhase;
    let escapingQr = state.escapingQr;
    let rngState = state.rngState;

    const waveRate = reduced ? REDUCED_SWAY_RAD_PER_SEC : SWAY_WAVE_RAD_PER_SEC;
    let remaining = safeDt;
    let iterations = 0;

    while (remaining > TIME_EPSILON && iterations < MAX_ITERATIONS) {
      iterations += 1;

      // If standing in the QR card's area, duck immediately (even under reduced motion).
      if (avoidQr) {
        if (mode === "stand") {
          mode = "duck";
          modeElapsed = 0;
          modeDuration = DUCK_DURATION_SECONDS;
          startX = targetX;
          escapingQr = true;
        } else if (mode === "rise") {
          const riseFrac =
            modeDuration > 0 ? clamp(modeElapsed / modeDuration, 0, 1) : 1;
          mode = "duck";
          modeElapsed = (1 - riseFrac) * DUCK_DURATION_SECONDS;
          modeDuration = DUCK_DURATION_SECONDS;
          startX = targetX;
          escapingQr = true;
        } else {
          escapingQr = true;
        }
      }

      // Under reduced motion, stand upright immediately when clear of the QR card
      // (unless finishing a rise back up after escaping the QR card).
      if (reduced && mode === "rise" && !avoidQr && !escapingQr) {
        mode = "stand";
        modeElapsed = 0;
        modeDuration = MIN_STAND_SECONDS;
      }

      // Under reduced motion, never voluntarily duck while standing clear of the QR card.
      if (reduced && mode === "stand" && !avoidQr) {
        wavePhase = wrapTwoPi(wavePhase + waveRate * remaining);
        break;
      }

      const toModeEnd = Math.max(0, modeDuration - modeElapsed);

      if (toModeEnd <= TIME_EPSILON) {
        if (mode === "stand") {
          mode = "duck";
          modeElapsed = 0;
          modeDuration = DUCK_DURATION_SECONDS;
          startX = targetX;
          escapingQr = avoidQr;
        } else if (mode === "duck") {
          const picked = pickGlideTarget(
            startX,
            area,
            rngState,
            avoidQr || escapingQr,
            steering?.preferHeading,
          );
          rngState = picked.rngState;
          targetX = picked.targetX;
          mode = "glide";
          modeElapsed = 0;
          modeDuration = picked.duration;
        } else if (mode === "glide") {
          startX = targetX;
          const escapeDir = steering?.preferHeading ?? -1;
          const canEscapeFurther =
            avoidQr &&
            ((escapeDir === -1 && targetX - area.minX > 0.05) ||
              (escapeDir === 1 && area.maxX - targetX > 0.05));
          if (canEscapeFurther) {
            const picked = pickGlideTarget(
              targetX,
              area,
              rngState,
              true,
              escapeDir,
            );
            rngState = picked.rngState;
            targetX = picked.targetX;
            mode = "glide";
            modeElapsed = 0;
            modeDuration = picked.duration;
            escapingQr = true;
          } else {
            mode = "rise";
            modeElapsed = 0;
            modeDuration = RISE_DURATION_SECONDS;
          }
        } else {
          const standDraw = rngRange(
            rngState,
            MIN_STAND_SECONDS,
            MAX_STAND_SECONDS,
          );
          rngState = standDraw.state;
          startX = targetX;
          mode = "stand";
          modeElapsed = 0;
          modeDuration = standDraw.value;
          escapingQr = false;
        }
        continue;
      }

      const advance = Math.min(remaining, toModeEnd);
      modeElapsed += advance;
      wavePhase = wrapTwoPi(wavePhase + waveRate * advance);
      remaining = Math.max(0, remaining - advance);
    }

    const nextState: SwayMotionState = {
      ...state,
      mode,
      modeElapsed: normalizeZero(modeElapsed),
      modeDuration,
      startX: normalizeZero(startX),
      targetX: normalizeZero(targetX),
      z: normalizeZero(nextZ),
      wavePhase: normalizeZero(wavePhase),
      escapingQr,
      rngState,
      pose: state.pose,
    };

    return {
      ...nextState,
      pose: evaluateSwayPose(nextState, area, reduced),
    };
  },
};
