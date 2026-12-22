export const SPLASH_RING_COUNT = 3;
export const SPLASH_DROP_COUNT = 9;
export const SPLASH_BUBBLE_COUNT = 12;

export interface SplashOrigin {
  readonly x: number;
  readonly surfaceY: number;
  readonly z: number;
  readonly scale?: number;
}

export interface SplashRingSpec {
  readonly delay: number;
  readonly duration: number;
  readonly startRadius: number;
  readonly endRadius: number;
  readonly maxOpacity: number;
}

export interface SplashDropSpec {
  readonly delay: number;
  readonly duration: number;
  readonly startOffsetX: number;
  readonly vx: number;
  readonly vy: number;
  readonly gravity: number;
  readonly radius: number;
  readonly maxOpacity: number;
}

export interface SplashBubbleSpec {
  readonly delay: number;
  readonly duration: number;
  readonly startOffsetX: number;
  readonly startDepthBelow: number;
  readonly offsetZ: number;
  readonly riseSpeed: number;
  readonly swayAmplitude: number;
  readonly swayFrequency: number;
  readonly swayPhase: number;
  readonly radius: number;
  readonly maxOpacity: number;
}

export interface SplashSpec {
  readonly x: number;
  readonly surfaceY: number;
  readonly z: number;
  readonly duration: number;
  readonly rings: readonly SplashRingSpec[];
  readonly drops: readonly SplashDropSpec[];
  readonly bubbles: readonly SplashBubbleSpec[];
}

export interface EvaluatedSplashRing {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly opacity: number;
  readonly visible: boolean;
}

export interface EvaluatedSplashDrop {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly opacity: number;
  readonly visible: boolean;
}

export interface EvaluatedSplashBubble {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly opacity: number;
  readonly visible: boolean;
}

export interface EvaluatedSplash {
  readonly done: boolean;
  readonly rings: readonly EvaluatedSplashRing[];
  readonly drops: readonly EvaluatedSplashDrop[];
  readonly bubbles: readonly EvaluatedSplashBubble[];
}

function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

function randomRange(min: number, max: number, random: () => number): number {
  return min + clamp01(random()) * (max - min);
}

function smoothEnvelope(u: number, fadeInEnd: number): number {
  if (u <= 0 || u >= 1) {
    return 0;
  }
  if (u < fadeInEnd) {
    const t = u / fadeInEnd;
    return t * t * (3 - 2 * t);
  }
  const t = (1 - u) / (1 - fadeInEnd);
  return t * t * (3 - 2 * t);
}

/**
 * Pure factory that builds a repeatable water-splash particle spec
 * (surface rings, surface splash drops, and rising underwater bubbles).
 */
export function createSplashSpec(
  origin: Readonly<SplashOrigin>,
  random: () => number = Math.random,
): SplashSpec {
  const scale =
    origin.scale !== undefined &&
    Number.isFinite(origin.scale) &&
    origin.scale > 0
      ? origin.scale
      : 1;

  const rings: SplashRingSpec[] = [];
  for (let i = 0; i < SPLASH_RING_COUNT; i += 1) {
    rings.push({
      delay: i * 0.14,
      duration: randomRange(0.85, 1.05, random),
      startRadius: (0.18 + i * 0.06) * scale,
      endRadius: randomRange(1.35, 1.95, random) * scale,
      maxOpacity: 0.62 - i * 0.1,
    });
  }

  const drops: SplashDropSpec[] = [];
  for (let i = 0; i < SPLASH_DROP_COUNT; i += 1) {
    const spread =
      SPLASH_DROP_COUNT > 1 ? (i / (SPLASH_DROP_COUNT - 1)) * 2 - 1 : 0;
    const jitter = randomRange(-0.22, 0.22, random);
    drops.push({
      delay: randomRange(0, 0.08, random),
      duration: randomRange(0.5, 0.78, random),
      startOffsetX: (spread * 0.35 + jitter * 0.2) * scale,
      vx: (spread * 1.85 + jitter * 1.1) * scale,
      vy: randomRange(1.8, 3.3, random) * scale,
      gravity: 7.8 * scale,
      radius: randomRange(0.055, 0.11, random) * scale,
      maxOpacity: randomRange(0.55, 0.78, random),
    });
  }

  const bubbles: SplashBubbleSpec[] = [];
  for (let i = 0; i < SPLASH_BUBBLE_COUNT; i += 1) {
    const spread =
      SPLASH_BUBBLE_COUNT > 1 ? (i / (SPLASH_BUBBLE_COUNT - 1)) * 2 - 1 : 0;
    bubbles.push({
      delay: randomRange(0.06, 0.34, random),
      duration: randomRange(0.75, 1.05, random),
      startOffsetX: (spread * 0.9 + randomRange(-0.25, 0.25, random)) * scale,
      startDepthBelow: randomRange(0.35, 1.55, random) * scale,
      offsetZ: randomRange(-0.18, 0.12, random) * scale,
      riseSpeed: randomRange(0.65, 1.3, random) * scale,
      swayAmplitude: randomRange(0.06, 0.16, random) * scale,
      swayFrequency: randomRange(3.0, 5.2, random),
      swayPhase: randomRange(0, Math.PI * 2, random),
      radius: randomRange(0.05, 0.13, random) * scale,
      maxOpacity: randomRange(0.42, 0.68, random),
    });
  }

  let duration = 0;
  for (const ring of rings) {
    duration = Math.max(duration, ring.delay + ring.duration);
  }
  for (const drop of drops) {
    duration = Math.max(duration, drop.delay + drop.duration);
  }
  for (const bubble of bubbles) {
    duration = Math.max(duration, bubble.delay + bubble.duration);
  }

  return {
    x: origin.x,
    surfaceY: origin.surfaceY,
    z: origin.z,
    duration,
    rings,
    drops,
    bubbles,
  };
}

/**
 * Advances a splash's elapsed age in seconds without mutating inputs.
 */
export function stepSplashAge(age: number, dt: number): number {
  const safeAge = Number.isFinite(age) && age > 0 ? age : 0;
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  return safeAge + safeDt;
}

/**
 * Closed-form evaluation of every ring, drop, and bubble at `age` seconds.
 * Because it depends only on total `age`, one long step gives the exact same
 * result as many short steps.
 */
export function evaluateSplash(
  spec: Readonly<SplashSpec>,
  age: number,
): EvaluatedSplash {
  const safeAge = Number.isFinite(age) && age > 0 ? age : 0;
  const done = safeAge >= spec.duration;

  const rings: EvaluatedSplashRing[] = spec.rings.map((ring) => {
    const local = safeAge - ring.delay;
    if (local <= 0 || local >= ring.duration) {
      return {
        x: spec.x,
        y: spec.surfaceY,
        z: spec.z,
        radius: ring.startRadius,
        opacity: 0,
        visible: false,
      };
    }
    const u = clamp01(local / ring.duration);
    const easeOut = 1 - (1 - u) * (1 - u);
    const radius = ring.startRadius + (ring.endRadius - ring.startRadius) * easeOut;
    const opacity = ring.maxOpacity * smoothEnvelope(u, 0.18);
    return {
      x: spec.x,
      y: spec.surfaceY,
      z: spec.z,
      radius,
      opacity,
      visible: opacity > 0.001,
    };
  });

  const drops: EvaluatedSplashDrop[] = spec.drops.map((drop) => {
    const local = safeAge - drop.delay;
    if (local <= 0 || local >= drop.duration) {
      return {
        x: spec.x + drop.startOffsetX,
        y: spec.surfaceY,
        z: spec.z,
        radius: drop.radius,
        opacity: 0,
        visible: false,
      };
    }
    const u = clamp01(local / drop.duration);
    const x = spec.x + drop.startOffsetX + drop.vx * local;
    const y =
      spec.surfaceY + drop.vy * local - 0.5 * drop.gravity * local * local;
    const opacity = drop.maxOpacity * smoothEnvelope(u, 0.15);
    return {
      x,
      y,
      z: spec.z,
      radius: drop.radius,
      opacity,
      visible: opacity > 0.001,
    };
  });

  const bubbles: EvaluatedSplashBubble[] = spec.bubbles.map((bubble) => {
    const local = safeAge - bubble.delay;
    if (local <= 0 || local >= bubble.duration) {
      return {
        x: spec.x + bubble.startOffsetX,
        y: spec.surfaceY - bubble.startDepthBelow,
        z: spec.z + bubble.offsetZ,
        radius: bubble.radius,
        opacity: 0,
        visible: false,
      };
    }
    const u = clamp01(local / bubble.duration);
    const x =
      spec.x +
      bubble.startOffsetX +
      Math.sin(bubble.swayPhase + bubble.swayFrequency * local) *
        bubble.swayAmplitude;
    const rawY = spec.surfaceY - bubble.startDepthBelow + bubble.riseSpeed * local;
    const y = Math.min(spec.surfaceY - bubble.radius, rawY);
    const opacity = bubble.maxOpacity * smoothEnvelope(u, 0.22);
    return {
      x,
      y,
      z: spec.z + bubble.offsetZ,
      radius: bubble.radius,
      opacity,
      visible: opacity > 0.001,
    };
  });

  return {
    done,
    rings,
    drops,
    bubbles,
  };
}
