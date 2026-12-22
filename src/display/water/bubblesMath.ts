import { floorHeightFraction } from "./floorMath";

export const STREAM_BUBBLES_PER_STREAM = 7;
export const MAX_ANIMAL_BUBBLES = 19;

export interface BubbleStreamBubbleSpec {
  readonly cycleDuration: number;
  readonly phaseOffset: number;
  readonly baseOffsetU: number;
  readonly wobbleAmpU: number;
  readonly wobbleFreq: number;
  readonly wobblePhase: number;
  readonly radiusFraction: number;
  readonly maxOpacity: number;
}

export interface BubbleStreamSpec {
  readonly id: string;
  readonly anchorU: number;
  readonly areaMinU: number;
  readonly areaMaxU: number;
  readonly z: number;
  readonly bubbles: readonly BubbleStreamBubbleSpec[];
}

export interface EvaluatedStreamBubble {
  readonly u: number;
  readonly v: number;
  readonly z: number;
  readonly radiusFraction: number;
  readonly opacity: number;
  readonly progress: number;
}

export interface AnimalBubbleState {
  readonly originX: number;
  readonly originY: number;
  readonly originZ: number;
  readonly topY: number;
  readonly riseSpeed: number;
  readonly wobbleAmp: number;
  readonly wobbleFreq: number;
  readonly wobblePhase: number;
  readonly radius: number;
  readonly maxOpacity: number;
  readonly age: number;
  readonly maxAge: number;
}

export interface EvaluatedAnimalBubble {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly opacity: number;
  readonly alive: boolean;
}

const STREAM_CONFIGS: readonly {
  readonly id: string;
  readonly anchorU: number;
  readonly halfWidthU: number;
  readonly z: number;
}[] = [
  { id: "stream-left", anchorU: 0.17, halfWidthU: 0.024, z: -4.4 },
  { id: "stream-mid", anchorU: 0.44, halfWidthU: 0.024, z: -5.2 },
  { id: "stream-right", anchorU: 0.74, halfWidthU: 0.024, z: -3.8 },
];

function clamp(value: number, min: number, max: number): number {
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value === 0 ? 0 : value;
}

function clamp01(value: number): number {
  return clamp(Number.isFinite(value) ? value : 0, 0, 1);
}

function randomBetween(min: number, max: number, random: () => number): number {
  return min + clamp01(random()) * (max - min);
}

function smoothEnvelope(u: number, fadeIn: number, fadeOut: number): number {
  if (u <= 0 || u >= 1) {
    return 0;
  }
  if (u < fadeIn) {
    const t = u / fadeIn;
    return t * t * (3 - 2 * t);
  }
  if (u > 1 - fadeOut) {
    const t = (1 - u) / fadeOut;
    return t * t * (3 - 2 * t);
  }
  return 1;
}

/**
 * Creates deterministic floor bubble stream specs from `random`.
 */
export function createBubbleStreams(
  random: () => number = Math.random,
): BubbleStreamSpec[] {
  return STREAM_CONFIGS.map((cfg) => {
    const areaMinU = clamp(cfg.anchorU - cfg.halfWidthU, 0.02, 0.98);
    const areaMaxU = clamp(cfg.anchorU + cfg.halfWidthU, 0.02, 0.98);
    const bubbles: BubbleStreamBubbleSpec[] = [];

    for (let i = 0; i < STREAM_BUBBLES_PER_STREAM; i += 1) {
      const cycleDuration = randomBetween(5.8, 9.6, random);
      const stagger =
        (i / STREAM_BUBBLES_PER_STREAM) * cycleDuration +
        randomBetween(-0.4, 0.4, random);
      bubbles.push({
        cycleDuration,
        phaseOffset:
          (((stagger % cycleDuration) + cycleDuration) % cycleDuration),
        baseOffsetU: randomBetween(-0.005, 0.005, random),
        wobbleAmpU: randomBetween(0.005, 0.012, random),
        wobbleFreq: randomBetween(1.4, 2.5, random),
        wobblePhase: randomBetween(0, Math.PI * 2, random),
        radiusFraction: randomBetween(0.0055, 0.0115, random),
        maxOpacity: randomBetween(0.36, 0.56, random),
      });
    }

    return {
      id: cfg.id,
      anchorU: cfg.anchorU,
      areaMinU,
      areaMaxU,
      z: cfg.z,
      bubbles,
    };
  });
}

/**
 * Advances elapsed bubble stream time in seconds.
 */
export function stepBubbleTime(time: number, dt: number): number {
  const safeTime = Number.isFinite(time) && time > 0 ? time : 0;
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  return safeTime + safeDt;
}

/**
 * Closed-form evaluation of a floor-stream bubble at elapsed `time` (seconds).
 * Guarantees `u` stays inside `[stream.areaMinU, stream.areaMaxU]` and `v` rises inside `[floorV, 1]`.
 */
export function evaluateStreamBubble(
  stream: Readonly<BubbleStreamSpec>,
  bubble: Readonly<BubbleStreamBubbleSpec>,
  time: number,
): EvaluatedStreamBubble {
  const safeTime = Number.isFinite(time) && time > 0 ? time : 0;
  const cyclePos =
    (((safeTime + bubble.phaseOffset) % bubble.cycleDuration) +
      bubble.cycleDuration) %
    bubble.cycleDuration;
  const progress = clamp01(cyclePos / bubble.cycleDuration);

  const floorV = floorHeightFraction(stream.anchorU) * 0.78;
  const v = clamp(floorV + progress * (1 - floorV), floorV, 1);

  const wobble =
    Math.sin(safeTime * bubble.wobbleFreq + bubble.wobblePhase) *
    bubble.wobbleAmpU *
    (0.35 + 0.65 * progress);
  const u = clamp(
    stream.anchorU + bubble.baseOffsetU + wobble,
    stream.areaMinU,
    stream.areaMaxU,
  );
  const opacity = bubble.maxOpacity * smoothEnvelope(progress, 0.08, 0.12);

  return {
    u,
    v,
    z: stream.z,
    radiusFraction: bubble.radiusFraction,
    opacity,
    progress,
  };
}

/**
 * Spawns a single bubble rising from a passing animal's position.
 */
export function createAnimalBubble(
  origin: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly topY: number;
  },
  random: () => number = Math.random,
): AnimalBubbleState {
  const riseSpeed = randomBetween(0.75, 1.25, random);
  const safeTopY = Math.max(origin.y + 0.4, origin.topY);
  const travel = safeTopY - origin.y;
  const maxAge = clamp(travel / riseSpeed, 0.6, 12);

  return {
    originX: origin.x,
    originY: origin.y,
    originZ: origin.z,
    topY: safeTopY,
    riseSpeed,
    wobbleAmp: randomBetween(0.08, 0.18, random),
    wobbleFreq: randomBetween(2.0, 3.2, random),
    wobblePhase: randomBetween(0, Math.PI * 2, random),
    radius: randomBetween(0.055, 0.105, random),
    maxOpacity: randomBetween(0.38, 0.58, random),
    age: 0,
    maxAge,
  };
}

/**
 * Advances all active animal-emitted bubbles by `dt` seconds and removes expired ones.
 */
export function stepAnimalBubbles(
  bubbles: readonly AnimalBubbleState[],
  dt: number,
): AnimalBubbleState[] {
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  if (safeDt === 0) {
    return [...bubbles];
  }

  const next: AnimalBubbleState[] = [];
  for (const bubble of bubbles) {
    const nextAge = bubble.age + safeDt;
    if (nextAge < bubble.maxAge) {
      next.push({ ...bubble, age: nextAge });
    }
  }
  return next;
}

/**
 * Evaluates an animal-emitted bubble's world position and opacity at its current age.
 * Stays within `[originX - wobbleAmp, originX + wobbleAmp]` and `[originY, topY]`.
 */
export function evaluateAnimalBubble(
  bubble: Readonly<AnimalBubbleState>,
): EvaluatedAnimalBubble {
  if (bubble.age < 0 || bubble.age >= bubble.maxAge) {
    return {
      x: bubble.originX,
      y: bubble.topY,
      z: bubble.originZ,
      radius: bubble.radius,
      opacity: 0,
      alive: false,
    };
  }

  const progress = clamp01(bubble.age / bubble.maxAge);
  const wobble =
    Math.sin(bubble.age * bubble.wobbleFreq + bubble.wobblePhase) *
    bubble.wobbleAmp *
    (0.3 + 0.7 * progress);
  const x = clamp(
    bubble.originX + wobble,
    bubble.originX - bubble.wobbleAmp,
    bubble.originX + bubble.wobbleAmp,
  );
  const y = clamp(
    bubble.originY + bubble.riseSpeed * bubble.age,
    bubble.originY,
    bubble.topY,
  );
  const opacity = bubble.maxOpacity * smoothEnvelope(progress, 0.12, 0.18);

  return {
    x,
    y,
    z: bubble.originZ,
    radius: bubble.radius,
    opacity,
    alive: true,
  };
}
