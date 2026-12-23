import { stepWavePhase } from "./bodyWave";
import {
  createMotionState,
  getMotionModule,
  stepMotionState,
  type AnyMotionState,
  type MotionArea,
  type MotionKind,
  type MotionPose,
} from "./motions";
import { swimStateFromTurningSwimmer } from "./motions/swim";
import type { MotionSteering } from "./motions/types";
import type { ScreenRect } from "./stagecraft";
import type { SwimBounds, SwimHeading } from "./swimmer";
import {
  computeTurn,
  createTurningSwimmer,
  stepTurningSwimmer,
  turnSpeedFactor,
  type TurningSwimmerState,
} from "./turn";

const TWO_PI = Math.PI * 2;

/** Depth threshold at or above which an animal counts as being near the front of the tank. */
export const QR_FRONT_Z = -1.0;

/** Depth threshold where proactive QR steering begins so animals clear the front quickly. */
const QR_STEER_FRONT_Z = -1.6;

/** Extra pixel clearance around the QR card when steering animals away. */
const QR_STEER_MARGIN_PX = 26;

/** Floor clearance margin in world units above the sandy floor top edge. */
const FLOOR_CLEARANCE_WORLD = 0.16;

/** Maximum integration substep (seconds) to keep long and short steps consistent. */
const MAX_MOTION_SUBSTEP = 1 / 60;

/** Horizontal speed scale under `prefers-reduced-motion`. */
export const TANK_REDUCED_MOTION_SPEED_SCALE = 0.35;

/** Minimum template `baseSize` that counts as a giant (prefers middle and back depth). */
export const GIANT_BASE_SIZE = 1.5;

/** Maximum fraction of viewport width a swimming giant may cover at the very front (`z = maxDepthZ`). */
export const MAX_FRONT_WIDTH_FRACTION = 0.45;

/** Preferred depth band for giants (`minDepthZ + frac * depthSpan`), keeping them mostly in the back/middle. */
const GIANT_MIN_DEPTH_FRAC = 0.06;
const GIANT_MAX_HOME_DEPTH_FRAC = 0.48;
const GIANT_FRONT_RETREAT_RATE = 0.45;

export function isGiantBaseSize(baseSize: number | undefined): boolean {
  return (
    baseSize !== undefined &&
    Number.isFinite(baseSize) &&
    baseSize >= GIANT_BASE_SIZE
  );
}

/**
 * Computes a uniform scale factor in `(0, 1]` so big animals (`baseSize >= 1.5`)
 * stay inside the tank on every screen shape and never cover more than 45% of
 * the viewport width when swimming at the very front (`z = maxDepthZ`).
 * Existing smaller animals (`baseSize < 1.5` or omitted) always receive `1`.
 */
export function computeAnimalFitScale(
  env: Readonly<TankEnvironment>,
  width: number,
  height: number,
  baseSize?: number,
): number {
  if (!isGiantBaseSize(baseSize)) {
    return 1;
  }

  const safeW = Number.isFinite(width) && width > 0 ? width : 0.01;
  const safeH = Number.isFinite(height) && height > 0 ? height : 0.01;
  const vw = Math.max(1, env.viewportWidth);
  const vh = Math.max(1, env.viewportHeight);
  const frontDistance = Math.max(0.1, env.cameraZ - env.maxDepthZ);
  const frontVisH =
    2 * frontDistance * Math.tan((env.cameraFovDeg * Math.PI) / 360);
  const frontVisW = frontVisH * (vw / vh);

  const maxFrontW = Math.max(
    0.1,
    Math.min(
      frontVisW * MAX_FRONT_WIDTH_FRACTION,
      frontVisW - 2 * env.viewportMargin,
    ),
  );

  const floorFrac = clamp(env.floorFraction, 0, 0.4);
  const floorMargin =
    floorFrac > 0 ? FLOOR_CLEARANCE_WORLD : env.viewportMargin;
  const waterColumnH = Math.max(
    0.1,
    frontVisH * (1 - floorFrac) - env.viewportMargin - floorMargin,
  );
  const maxFrontH = waterColumnH * 0.84;

  const scaleW = maxFrontW / safeW;
  const scaleH = maxFrontH / safeH;
  return clamp(Math.min(1, scaleW, scaleH), 0.05, 1);
}

export interface TankEnvironment {
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly cameraZ: number;
  readonly cameraFovDeg: number;
  readonly minDepthZ: number;
  readonly maxDepthZ: number;
  readonly viewportMargin: number;
  /** Fraction of viewport height occupied by the floor (0.12 when enabled, 0 otherwise). */
  readonly floorFraction: number;
  /** Screen-space bounding rect of the QR card in px, or null if absent. */
  readonly qrRect: Readonly<ScreenRect> | null;
  readonly reducedMotion?: boolean;
}

export interface TankAnimalState {
  readonly id: string;
  readonly swimmer: TurningSwimmerState;
  readonly width: number;
  readonly height: number;
  readonly baseSize?: number;
  /** Center of this animal's preferred depth drift band. */
  readonly depthHomeZ: number;
  /** Gentle depth drift amplitude in world units. */
  readonly depthAmp: number;
  /** Gentle depth drift angular frequency in rad/s. */
  readonly depthFreq: number;
  /** Current depth drift phase in `[0, 2π)`. */
  readonly depthPhase: number;
  /** Cooldown in seconds before the animal can voluntarily initiate a steering turn. */
  readonly steerTurnCooldown: number;
  readonly motionKind: MotionKind;
  readonly motionState: AnyMotionState;
  readonly pose: MotionPose;
}

export interface CreateTankAnimalParams {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly baseSize?: number;
  readonly env: Readonly<TankEnvironment>;
  readonly minSpeed: number;
  readonly maxSpeed: number;
  readonly minBobAmplitude: number;
  readonly maxBobAmplitude: number;
  readonly minBobFrequency: number;
  readonly maxBobFrequency: number;
  readonly motion?: MotionKind;
  readonly existingAnimals?: readonly TankAnimalState[];
  readonly overrides?: {
    readonly x?: number;
    readonly y?: number;
    readonly z?: number;
    readonly heading?: SwimHeading;
    readonly speed?: number;
    readonly bobAmplitude?: number;
  };
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value === 0 ? 0 : value;
}

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function wrapTwoPi(angle: number): number {
  const wrapped = ((angle % TWO_PI) + TWO_PI) % TWO_PI;
  return wrapped === 0 ? 0 : wrapped;
}

function randomBetween(min: number, max: number, random: () => number): number {
  const r = clamp(Number.isFinite(random()) ? random() : 0.5, 0, 1);
  return min + r * (max - min);
}

function rectsOverlap(a: Readonly<ScreenRect>, b: Readonly<ScreenRect>): boolean {
  return (
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  );
}

function swimmerSummaryFromPose(
  pose: Readonly<MotionPose>,
  speed: number,
): TurningSwimmerState {
  return {
    x: pose.x,
    y: pose.y,
    z: pose.z,
    baseY: pose.y,
    heading: pose.heading,
    speed,
    bobAmplitude: 0,
    bobFrequency: 0,
    phase: pose.bodyWave.phase,
    turnProgress: 1,
    turn: pose.turn,
  };
}

/**
 * Computes swim bounds at depth `z`, keeping animals inside the viewport and off the floor.
 */
export function getTankBoundsAtDepth(
  env: Readonly<TankEnvironment>,
  z: number,
  width: number,
  height: number,
): SwimBounds {
  const vw = Math.max(1, env.viewportWidth);
  const vh = Math.max(1, env.viewportHeight);
  const distance = Math.max(0.1, env.cameraZ - z);
  const halfVisibleHeight =
    distance * Math.tan((env.cameraFovDeg * Math.PI) / 360);
  const halfVisibleWidth = halfVisibleHeight * (vw / vh);

  const maxX = Math.max(0, halfVisibleWidth - width / 2 - env.viewportMargin);
  const topY = Math.max(0, halfVisibleHeight - height / 2 - env.viewportMargin);

  const floorFrac = clamp(env.floorFraction, 0, 0.4);
  const floorTopY = -halfVisibleHeight + 2 * halfVisibleHeight * floorFrac;
  const floorMargin = floorFrac > 0 ? FLOOR_CLEARANCE_WORLD : 0;
  const minYFromViewport = -halfVisibleHeight + height / 2 + env.viewportMargin;
  const minYFromFloor = floorTopY + height / 2 + floorMargin;
  const bottomY = Math.min(topY, Math.max(minYFromViewport, minYFromFloor));

  return {
    minX: normalizeZero(-maxX),
    maxX: normalizeZero(maxX),
    minY: normalizeZero(bottomY),
    maxY: normalizeZero(topY),
  };
}

/**
 * Computes the full `MotionArea` (water column + sandy floor band) at depth `z`.
 */
export function getTankMotionAreaAtDepth(
  env: Readonly<TankEnvironment>,
  z: number,
  width: number,
  height: number,
): MotionArea {
  const bounds = getTankBoundsAtDepth(env, z, width, height);
  const distance = Math.max(0.1, env.cameraZ - z);
  const halfVisibleHeight =
    distance * Math.tan((env.cameraFovDeg * Math.PI) / 360);

  const floorFrac = clamp(env.floorFraction, 0, 0.4);
  const floorTopY = -halfVisibleHeight + 2 * halfVisibleHeight * floorFrac;
  const sandSurfaceFrac = floorFrac > 0 ? floorFrac * 0.55 : 0;
  const floorFeetY =
    floorFrac > 0
      ? -halfVisibleHeight + 2 * halfVisibleHeight * sandSurfaceFrac
      : -halfVisibleHeight + env.viewportMargin;

  const minCenterY = -halfVisibleHeight + height / 2 + env.viewportMargin * 0.25;
  const floorY = Math.min(
    bounds.maxY,
    Math.max(minCenterY, floorFeetY + height / 2),
  );
  const maxHop = Math.min(
    0.14,
    Math.max(0.04, (floorTopY - floorFeetY) * 0.5),
  );
  const floorMaxY = Math.min(bounds.maxY, floorY + maxHop);

  return {
    minX: bounds.minX,
    maxX: bounds.maxX,
    minY: bounds.minY,
    maxY: bounds.maxY,
    minZ: env.minDepthZ,
    maxZ: env.maxDepthZ,
    floorY: normalizeZero(floorY),
    floorMaxY: normalizeZero(Math.max(floorY, floorMaxY)),
  };
}

/**
 * Projects an animal's world bounding box at `(x, y, z)` into screen pixels.
 */
export function projectAnimalScreenBox(
  env: Readonly<TankEnvironment>,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
): ScreenRect {
  const vw = Math.max(1, env.viewportWidth);
  const vh = Math.max(1, env.viewportHeight);
  const distance = Math.max(0.1, env.cameraZ - z);
  const tanHalfFov = Math.tan((env.cameraFovDeg * Math.PI) / 360);
  const pxPerUnit = vh / (2 * distance * tanHalfFov);

  const sx = vw / 2 + x * pxPerUnit;
  const sy = vh / 2 - y * pxPerUnit;
  const halfW = (width * pxPerUnit) / 2;
  const halfH = (height * pxPerUnit) / 2;

  return {
    left: sx - halfW,
    top: sy - halfH,
    right: sx + halfW,
    bottom: sy + halfH,
  };
}

/**
 * Returns true if the animal is near the front (`z >= frontZ`) and its screen bounds
 * overlap the QR card rectangle.
 */
export function isAnimalInFrontQrArea(
  env: Readonly<TankEnvironment>,
  animal: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly width: number;
    readonly height: number;
  },
  frontZ: number = QR_FRONT_Z,
): boolean {
  if (!env.qrRect || animal.z < frontZ) {
    return false;
  }
  const box = projectAnimalScreenBox(
    env,
    animal.x,
    animal.y,
    animal.z,
    animal.width,
    animal.height,
  );
  return rectsOverlap(box, env.qrRect);
}

/**
 * Creates a tank animal with gentle depth-drift parameters and well-spread initial placement.
 */
export function createTankAnimal(
  params: Readonly<CreateTankAnimalParams>,
  random: () => number = Math.random,
): TankAnimalState {
  const { env, overrides } = params;
  const baseSize = params.baseSize;
  const isGiant = isGiantBaseSize(baseSize);
  const fitScale = computeAnimalFitScale(
    env,
    params.width,
    params.height,
    baseSize,
  );
  const width = params.width * fitScale;
  const height = params.height * fitScale;
  const motionKind: MotionKind = params.motion ?? "swim";
  const hasExplicitPosition =
    overrides?.x !== undefined ||
    overrides?.y !== undefined ||
    overrides?.z !== undefined;
  const explicitZ =
    overrides?.z !== undefined && Number.isFinite(overrides.z)
      ? overrides.z
      : undefined;
  const hasExplicitZ = explicitZ !== undefined;

  const candidateCount =
    hasExplicitPosition || !params.existingAnimals?.length ? 1 : 4;
  const existing = params.existingAnimals ?? [];
  const depthSpan = Math.max(0.1, env.maxDepthZ - env.minDepthZ);
  const giantSpawnMinZ = env.minDepthZ + depthSpan * GIANT_MIN_DEPTH_FRAC;
  const giantMaxHomeZ = env.minDepthZ + depthSpan * GIANT_MAX_HOME_DEPTH_FRAC;
  const spawnMinZ = isGiant && !hasExplicitZ ? giantSpawnMinZ : env.minDepthZ;
  const spawnMaxZ = isGiant && !hasExplicitZ ? giantMaxHomeZ : env.maxDepthZ;

  if (motionKind === "swim") {
    let bestSwimmer: TurningSwimmerState | null = null;
    let bestScore = -Infinity;

    for (let c = 0; c < candidateCount; c += 1) {
      const candidate = createTurningSwimmer(
        {
          minDepthZ: spawnMinZ,
          maxDepthZ: spawnMaxZ,
          minSpeed: params.minSpeed,
          maxSpeed: params.maxSpeed,
          minBobAmplitude: params.minBobAmplitude,
          maxBobAmplitude: params.maxBobAmplitude,
          minBobFrequency: params.minBobFrequency,
          maxBobFrequency: params.maxBobFrequency,
          getBoundsAtDepth: (z) => getTankBoundsAtDepth(env, z, width, height),
          overrides,
        },
        random,
      );

      if (candidateCount === 1) {
        bestSwimmer = candidate;
        break;
      }

      let minDistSq = Infinity;
      for (const other of existing) {
        const dx = (candidate.x - other.swimmer.x) * 0.7;
        const dy = candidate.y - other.swimmer.y;
        const dz = (candidate.z - other.swimmer.z) * 0.8;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq < minDistSq) {
          minDistSq = distSq;
        }
      }

      const qrPenalty = isAnimalInFrontQrArea(
        env,
        {
          x: candidate.x,
          y: candidate.y,
          z: candidate.z,
          width,
          height,
        },
        QR_STEER_FRONT_Z,
      )
        ? -100
        : 0;
      const score = Math.sqrt(minDistSq) + qrPenalty;

      if (score > bestScore) {
        bestScore = score;
        bestSwimmer = candidate;
      }
    }

    const swimmer =
      bestSwimmer ??
      createTurningSwimmer(
        {
          minDepthZ: spawnMinZ,
          maxDepthZ: spawnMaxZ,
          minSpeed: params.minSpeed,
          maxSpeed: params.maxSpeed,
          minBobAmplitude: params.minBobAmplitude,
          maxBobAmplitude: params.maxBobAmplitude,
          minBobFrequency: params.minBobFrequency,
          maxBobFrequency: params.maxBobFrequency,
          getBoundsAtDepth: (z) => getTankBoundsAtDepth(env, z, width, height),
          overrides,
        },
        random,
      );

    const swimState = swimStateFromTurningSwimmer(
      swimmer,
      0,
      env.reducedMotion === true,
    );

    const depthHomeZ = isGiant
      ? clamp(swimmer.z, env.minDepthZ, giantMaxHomeZ)
      : swimmer.z;
    const depthAmp = isGiant
      ? randomBetween(depthSpan * 0.1, depthSpan * 0.2, random)
      : randomBetween(depthSpan * 0.14, depthSpan * 0.28, random);

    return {
      id: params.id,
      swimmer,
      width,
      height,
      ...(baseSize !== undefined ? { baseSize } : {}),
      depthHomeZ,
      depthAmp,
      depthFreq: randomBetween(0.16, 0.34, random),
      depthPhase: randomBetween(0, TWO_PI, random),
      steerTurnCooldown: randomBetween(0.2, 1.5, random),
      motionKind: "swim",
      motionState: swimState,
      pose: swimState.pose,
    };
  }

  let bestMotion: AnyMotionState | null = null;
  let bestScore = -Infinity;

  for (let c = 0; c < candidateCount; c += 1) {
    const z =
      explicitZ !== undefined
        ? clamp(explicitZ, env.minDepthZ, env.maxDepthZ)
        : randomBetween(spawnMinZ, spawnMaxZ, random);
    const area = getTankMotionAreaAtDepth(env, z, width, height);
    const candidate = createMotionState(
      motionKind,
      {
        area,
        overrides: { ...overrides, z },
      },
      random,
    );

    if (candidateCount === 1) {
      bestMotion = candidate;
      break;
    }

    let minDistSq = Infinity;
    for (const other of existing) {
      const dx = (candidate.pose.x - other.pose.x) * 0.7;
      const dy = candidate.pose.y - other.pose.y;
      const dz = (candidate.pose.z - other.pose.z) * 0.8;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq < minDistSq) {
        minDistSq = distSq;
      }
    }

    const qrPenalty = isAnimalInFrontQrArea(
      env,
      {
        x: candidate.pose.x,
        y: candidate.pose.y,
        z: candidate.pose.z,
        width,
        height,
      },
      QR_STEER_FRONT_Z,
    )
      ? -100
      : 0;
    const score = Math.sqrt(minDistSq) + qrPenalty;

    if (score > bestScore) {
      bestScore = score;
      bestMotion = candidate;
    }
  }

  const chosen =
    bestMotion ??
    createMotionState(
      motionKind,
      {
        area: getTankMotionAreaAtDepth(env, env.minDepthZ, width, height),
        overrides,
      },
      random,
    );

  const summarySpeed =
    overrides?.speed === 0 ? 0 : getMotionModule(motionKind).maxSpeed * 0.5;
  const isFloor = getMotionModule(motionKind).staysOnFloor;
  const depthHomeZ = isGiant
    ? clamp(chosen.pose.z, env.minDepthZ, giantMaxHomeZ)
    : chosen.pose.z;

  return {
    id: params.id,
    swimmer: swimmerSummaryFromPose(chosen.pose, summarySpeed),
    width,
    height,
    ...(baseSize !== undefined ? { baseSize } : {}),
    depthHomeZ,
    depthAmp:
      motionKind === "sway"
        ? 0
        : isFloor
          ? randomBetween(depthSpan * 0.06, depthSpan * 0.14, random)
          : isGiant
            ? randomBetween(depthSpan * 0.1, depthSpan * 0.2, random)
            : randomBetween(depthSpan * 0.14, depthSpan * 0.28, random),
    depthFreq: randomBetween(0.16, 0.34, random),
    depthPhase: randomBetween(0, TWO_PI, random),
    steerTurnCooldown: randomBetween(0.2, 1.5, random),
    motionKind,
    motionState: chosen,
    pose: chosen.pose,
  };
}

function stepTankSubstep(
  animals: readonly TankAnimalState[],
  subDt: number,
  env: Readonly<TankEnvironment>,
): TankAnimalState[] {
  const count = animals.length;
  if (count === 0) {
    return [];
  }

  const reduced = env.reducedMotion === true;
  const depthSpan = Math.max(0.1, env.maxDepthZ - env.minDepthZ);
  const giantMaxHomeZ = env.minDepthZ + depthSpan * GIANT_MAX_HOME_DEPTH_FRAC;
  const frontThirdZ = env.maxDepthZ - depthSpan / 3;
  const vh = Math.max(1, env.viewportHeight);
  const tanHalfFov = Math.tan((env.cameraFovDeg * Math.PI) / 360);

  const fittedWidths = new Float64Array(count);
  const fittedHeights = new Float64Array(count);
  const boundsList: SwimBounds[] = new Array<SwimBounds>(count);
  const normU = new Float64Array(count);
  const normV = new Float64Array(count);
  const thirdCounts = [0, 0, 0];

  for (let i = 0; i < count; i += 1) {
    const a = animals[i];
    const stepFit = computeAnimalFitScale(env, a.width, a.height, a.baseSize);
    const w = a.width * stepFit;
    const h = a.height * stepFit;
    fittedWidths[i] = w;
    fittedHeights[i] = h;
    const bounds = getTankBoundsAtDepth(env, a.swimmer.z, w, h);
    boundsList[i] = bounds;

    const spanX = Math.max(0.001, bounds.maxX - bounds.minX);
    const spanY = Math.max(0.001, bounds.maxY - bounds.minY);
    const u = clamp((a.swimmer.x - bounds.minX) / spanX, 0, 1);
    const v = clamp((a.swimmer.y - bounds.minY) / spanY, 0, 1);
    normU[i] = u;
    normV[i] = v;

    const third = u < 1 / 3 ? 0 : u < 2 / 3 ? 1 : 2;
    thirdCounts[third] += 1;
  }

  const shares = [
    thirdCounts[0] / count,
    thirdCounts[1] / count,
    thirdCounts[2] / count,
  ];

  // Choose the least populated third (prefer center on ties).
  let leastThird = 1;
  if (shares[0] < shares[leastThird]) {
    leastThird = 0;
  }
  if (shares[2] < shares[leastThird]) {
    leastThird = 2;
  }
  const leastCenterU = (leastThird + 0.5) / 3;

  const paddedQr: ScreenRect | null = env.qrRect
    ? {
        left: env.qrRect.left - QR_STEER_MARGIN_PX,
        top: env.qrRect.top - QR_STEER_MARGIN_PX,
        right: env.qrRect.right + QR_STEER_MARGIN_PX,
        bottom: env.qrRect.bottom + QR_STEER_MARGIN_PX,
      }
    : null;

  const nextAnimals: TankAnimalState[] = new Array<TankAnimalState>(count);

  for (let i = 0; i < count; i += 1) {
    const a = animals[i];
    const animalWidth = fittedWidths[i];
    const animalHeight = fittedHeights[i];
    const isGiant = isGiantBaseSize(a.baseSize);
    const bounds = boundsList[i];
    const u = normU[i];
    const v = normV[i];
    const myThird = u < 1 / 3 ? 0 : u < 2 / 3 ? 1 : 2;

    let sepU = 0;
    let sepV = 0;
    let sepZ = 0;

    if (count > 1) {
      for (let j = 0; j < count; j += 1) {
        if (i === j) {
          continue;
        }
        const other = animals[j];
        const du = u - normU[j];
        const dv = v - normV[j];
        const dz = (a.swimmer.z - other.swimmer.z) / depthSpan;
        const distSq =
          (du / 0.16) * (du / 0.16) +
          (dv / 0.24) * (dv / 0.24) +
          (dz / 0.32) * (dz / 0.32);
        if (distSq < 1) {
          const weight = 1 - Math.sqrt(distSq);
          const tie = i < j ? -1 : 1;
          sepU += (Math.abs(du) > 1e-4 ? Math.sign(du) : tie) * weight;
          sepV += (Math.abs(dv) > 1e-4 ? Math.sign(dv) : tie) * weight;
          sepZ += (Math.abs(dz) > 1e-4 ? Math.sign(dz) : -tie) * weight;
        }
      }
    }

    if (a.motionKind === "swim") {
      const isFrozen = a.swimmer.speed <= 0 && a.swimmer.bobAmplitude <= 0;

      // 1. Gentle depth drift toward this animal's drifting target z + soft separation.
      const nextDepthPhase =
        reduced || isFrozen
          ? a.depthPhase
          : wrapTwoPi(a.depthPhase + a.depthFreq * subDt);
      let nextDepthHomeZ = a.depthHomeZ;
      let nextZ = a.swimmer.z;

      if (!reduced && !isFrozen) {
        if (isGiant) {
          nextDepthHomeZ = Math.min(nextDepthHomeZ, giantMaxHomeZ);
        }
        const targetZ = clamp(
          nextDepthHomeZ + Math.sin(nextDepthPhase) * a.depthAmp,
          env.minDepthZ,
          env.maxDepthZ,
        );
        const relax = 1 - Math.exp(-subDt / 2.2);
        nextZ += (targetZ - nextZ) * relax + clamp(sepZ, -1, 1) * 0.42 * subDt;
        if (isGiant && nextZ > frontThirdZ) {
          nextZ -= GIANT_FRONT_RETREAT_RATE * subDt;
        }
      }

      // 2. Horizontal spreading across the tank thirds.
      let speedMult = reduced ? TANK_REDUCED_MOTION_SPEED_SCALE : 1;
      let nextHeading: SwimHeading = a.swimmer.heading;
      let nextTurnProgress = a.swimmer.turnProgress;
      let nextCooldown = Math.max(0, a.steerTurnCooldown - subDt);

      if (count >= 3) {
        const myShare = shares[myThird];
        const crowdDir: SwimHeading = leastCenterU >= u ? 1 : -1;
        const overcrowd = Math.max(0, myShare - 0.36);
        const horizPressure =
          crowdDir * overcrowd * 2.4 + clamp(sepU, -1, 1) * 0.28;
        const aligned = horizPressure * nextHeading;
        const spreadFactor = clamp(1 + aligned * 0.45, 0.72, 1.5);
        speedMult *= spreadFactor;

        if (
          !reduced &&
          myShare > 0.46 &&
          nextHeading !== crowdDir &&
          nextTurnProgress >= 0.999 &&
          nextCooldown <= 0
        ) {
          nextHeading = crowdDir;
          nextTurnProgress = 0;
          nextCooldown = 2.4 + (i % 5) * 0.32;
        }
      }

      // 3. Gentle vertical spreading while staying inside floor-cleared bounds.
      let nextBaseY = a.swimmer.baseY;
      if (!reduced && !isFrozen) {
        nextBaseY += clamp(sepV, -1, 1) * 0.5 * subDt;
      }

      // 4. Steer away from the QR card when near the front.
      if (!isFrozen && paddedQr && nextZ >= QR_STEER_FRONT_Z) {
        const boxNow = projectAnimalScreenBox(
          env,
          a.swimmer.x,
          a.swimmer.y,
          nextZ,
          animalWidth,
          animalHeight,
        );
        const inQrNow = rectsOverlap(boxNow, paddedQr);

        const lookAheadX =
          a.swimmer.x + nextHeading * a.swimmer.speed * speedMult * 0.85;
        const boxAhead = projectAnimalScreenBox(
          env,
          lookAheadX,
          a.swimmer.y,
          nextZ,
          animalWidth,
          animalHeight,
        );
        const approachingQr =
          !inQrNow && nextHeading === 1 && rectsOverlap(boxAhead, paddedQr);

        const distance = Math.max(0.1, env.cameraZ - nextZ);
        const pxPerUnit = vh / (2 * distance * tanHalfFov);
        const qrWorldTop = (vh / 2 - paddedQr.top) / pxPerUnit;
        const safeAboveY = Math.min(
          bounds.maxY,
          qrWorldTop + animalHeight * 0.55,
        );

        if (inQrNow) {
          const retreatRate = reduced ? 2.8 : 4.6;
          nextZ -= retreatRate * subDt;
          nextDepthHomeZ = Math.min(nextDepthHomeZ, QR_STEER_FRONT_Z - 1.0);

          if (nextBaseY < safeAboveY) {
            nextBaseY = Math.min(
              safeAboveY,
              nextBaseY + (reduced ? 1.4 : 2.8) * subDt,
            );
          }

          if (
            !reduced &&
            nextHeading === 1 &&
            nextTurnProgress >= 0.999 &&
            nextCooldown <= 0
          ) {
            nextHeading = -1;
            nextTurnProgress = 0;
            nextCooldown = 1.6;
          }

          if (!reduced && nextHeading === -1) {
            speedMult = Math.max(speedMult, 1.3);
          }
        } else if (approachingQr && !reduced) {
          nextZ -= 2.4 * subDt;
          if (nextBaseY < safeAboveY) {
            nextBaseY = Math.min(safeAboveY, nextBaseY + 1.8 * subDt);
          }
        }
      }

      nextZ = clamp(nextZ, env.minDepthZ, env.maxDepthZ);
      nextDepthHomeZ = clamp(
        nextDepthHomeZ,
        env.minDepthZ,
        isGiant ? giantMaxHomeZ : env.maxDepthZ,
      );

      const nextBounds = getTankBoundsAtDepth(
        env,
        nextZ,
        animalWidth,
        animalHeight,
      );
      const activeBobAmp = reduced ? 0 : a.swimmer.bobAmplitude;
      const minBaseY = Math.min(
        nextBounds.maxY,
        nextBounds.minY + activeBobAmp,
      );
      const maxBaseY = Math.max(
        minBaseY,
        nextBounds.maxY - activeBobAmp,
      );
      nextBaseY = clamp(nextBaseY, minBaseY, maxBaseY);

      const swimmerInput: TurningSwimmerState = {
        ...a.swimmer,
        z: nextZ,
        baseY: nextBaseY,
        heading: nextHeading,
        turnProgress: nextTurnProgress,
        turn: computeTurn(nextHeading, nextTurnProgress),
        speed: a.swimmer.speed * speedMult,
        bobAmplitude: activeBobAmp,
      };

      const stepped = stepTurningSwimmer(swimmerInput, subDt, nextBounds);
      const restoredSwimmer: TurningSwimmerState = {
        ...stepped,
        z: nextZ,
        speed: a.swimmer.speed,
        bobAmplitude: a.swimmer.bobAmplitude,
      };

      const prevWavePhase =
        a.motionState.kind === "swim" ? a.motionState.wavePhase : 0;
      const nextWavePhase = reduced
        ? prevWavePhase
        : stepWavePhase(
            prevWavePhase,
            restoredSwimmer.speed * turnSpeedFactor(restoredSwimmer.turnProgress),
            subDt,
          );
      const nextSwimMotion = swimStateFromTurningSwimmer(
        restoredSwimmer,
        nextWavePhase,
        reduced,
      );

      nextAnimals[i] = {
        ...a,
        width: animalWidth,
        height: animalHeight,
        swimmer: restoredSwimmer,
        depthHomeZ: nextDepthHomeZ,
        depthPhase: nextDepthPhase,
        steerTurnCooldown: nextCooldown,
        motionKind: "swim",
        motionState: nextSwimMotion,
        pose: nextSwimMotion.pose,
      };
      continue;
    }

    // Non-swim motion kinds: pulse, jet, paddle, flap, bob, walk, crawl, sway.
    const isFrozen = a.swimmer.speed <= 0;
    const isStationarySway = a.motionKind === "sway";
    const nextDepthPhase =
      reduced || isFrozen || isStationarySway
        ? a.depthPhase
        : wrapTwoPi(a.depthPhase + a.depthFreq * subDt);
    let nextDepthHomeZ = a.depthHomeZ;
    let nextZ = a.pose.z;

    if (!reduced && !isFrozen && !isStationarySway) {
      if (isGiant) {
        nextDepthHomeZ = Math.min(nextDepthHomeZ, giantMaxHomeZ);
      }
      const targetZ = clamp(
        nextDepthHomeZ + Math.sin(nextDepthPhase) * a.depthAmp,
        env.minDepthZ,
        env.maxDepthZ,
      );
      const relax = 1 - Math.exp(-subDt / 2.2);
      nextZ += (targetZ - nextZ) * relax + clamp(sepZ, -1, 1) * 0.42 * subDt;
      if (isGiant && nextZ > frontThirdZ) {
        nextZ -= GIANT_FRONT_RETREAT_RATE * subDt;
      }
    }

    let nextCooldown = Math.max(0, a.steerTurnCooldown - subDt);
    let spreadX = 0;
    let preferHeading: SwimHeading | undefined;

    if (count >= 3 && !isStationarySway) {
      const myShare = shares[myThird];
      const crowdDir: SwimHeading = leastCenterU >= u ? 1 : -1;
      const overcrowd = Math.max(0, myShare - 0.36);
      spreadX = clamp(
        crowdDir * overcrowd * 2.4 + clamp(sepU, -1, 1) * 0.28,
        -1,
        1,
      );

      if (
        !reduced &&
        a.motionKind !== "paddle" &&
        a.motionKind !== "flap" &&
        myShare > 0.46 &&
        a.pose.heading !== crowdDir &&
        nextCooldown <= 0
      ) {
        preferHeading = crowdDir;
        nextCooldown = 2.6 + (i % 5) * 0.35;
      }
    }

    let avoidQr = false;
    if (!isFrozen && paddedQr) {
      const checkQrAtThisDepth = isStationarySway || nextZ >= QR_STEER_FRONT_Z;
      if (checkQrAtThisDepth) {
        const boxNow = projectAnimalScreenBox(
          env,
          a.pose.x,
          a.pose.y,
          nextZ,
          animalWidth,
          animalHeight,
        );
        const inQrNow = rectsOverlap(boxNow, paddedQr);

        const lookAheadX = a.pose.x + a.pose.heading * 1.2;
        const boxAhead = projectAnimalScreenBox(
          env,
          lookAheadX,
          a.pose.y,
          nextZ,
          animalWidth,
          animalHeight,
        );
        const approachingQr =
          !isStationarySway &&
          !inQrNow &&
          a.pose.heading === 1 &&
          rectsOverlap(boxAhead, paddedQr);

        if (inQrNow) {
          avoidQr = true;
          if (nextZ >= QR_STEER_FRONT_Z) {
            const retreatRate = reduced ? 2.8 : 4.6;
            nextZ -= retreatRate * subDt;
            nextDepthHomeZ = Math.min(nextDepthHomeZ, QR_STEER_FRONT_Z - 1.0);
          }
          preferHeading = -1;
        } else if (approachingQr && !reduced) {
          nextZ -= 2.4 * subDt;
        }
      }
    }

    nextZ = clamp(nextZ, env.minDepthZ, env.maxDepthZ);
    nextDepthHomeZ = clamp(
      nextDepthHomeZ,
      env.minDepthZ,
      isGiant ? giantMaxHomeZ : env.maxDepthZ,
    );

    const nextArea = getTankMotionAreaAtDepth(
      env,
      nextZ,
      animalWidth,
      animalHeight,
    );
    const steering: MotionSteering = {
      spreadX,
      spreadY: getMotionModule(a.motionKind).staysOnFloor
        ? 0
        : clamp(sepV, -1, 1),
      preferHeading,
      avoidQr,
      nextZ,
    };

    const nextMotionState = stepMotionState(a.motionState, subDt, nextArea, {
      reducedMotion: reduced,
      steering,
    });

    nextAnimals[i] = {
      ...a,
      width: animalWidth,
      height: animalHeight,
      swimmer: swimmerSummaryFromPose(nextMotionState.pose, a.swimmer.speed),
      depthHomeZ: nextDepthHomeZ,
      depthPhase: nextDepthPhase,
      steerTurnCooldown: nextCooldown,
      motionKind: a.motionKind,
      motionState: nextMotionState,
      pose: nextMotionState.pose,
    };
  }

  return nextAnimals;
}

/**
 * Advances all swimming animals in the tank by `dt` seconds without mutating inputs.
 * Handles depth drift, floor clearance, crowd spreading, and front QR card avoidance.
 * Subdivides long steps so one long step gives nearly the same result as many short steps.
 */
export function stepTankAnimals(
  animals: readonly TankAnimalState[],
  dt: number,
  env: Readonly<TankEnvironment>,
): TankAnimalState[] {
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  if (safeDt === 0 || animals.length === 0) {
    return [...animals];
  }

  const substeps = Math.max(1, Math.ceil(safeDt / MAX_MOTION_SUBSTEP));
  const subDt = safeDt / substeps;

  let current: TankAnimalState[] = [...animals];
  for (let s = 0; s < substeps; s += 1) {
    current = stepTankSubstep(current, subDt, env);
  }
  return current;
}
