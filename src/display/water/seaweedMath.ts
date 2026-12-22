import { floorHeightFraction } from "./floorMath";

export type SeaweedSide = "left" | "right";
export type SeaweedLayer = "back" | "front";

/** Maximum combined width fraction that front seaweed may occupy across both sides. */
export const MAX_FRONT_SEAWEED_WIDTH_FRACTION = 0.15;

/** Vertical segment count for each seaweed blade ribbon. */
export const SEAWEED_BLADE_SEGMENTS = 10;

export interface SeaweedBladeSpec {
  readonly groupId: string;
  readonly side: SeaweedSide;
  readonly layer: SeaweedLayer;
  readonly anchorU: number;
  readonly areaMinU: number;
  readonly areaMaxU: number;
  readonly heightFraction: number;
  readonly baseHalfWidthU: number;
  readonly swayAmpU: number;
  readonly swayFreq: number;
  readonly phase: number;
  readonly leanU: number;
  readonly tint: number;
}

export interface SeaweedBladeSample {
  readonly centerU: number;
  readonly leftU: number;
  readonly rightU: number;
  readonly v: number;
}

export interface SeaweedCoverage {
  readonly leftBackMaxU: number;
  readonly rightBackMinU: number;
  readonly leftFrontMaxU: number;
  readonly rightFrontMinU: number;
  readonly frontWidthFraction: number;
  readonly leftMaxU: number;
  readonly rightMinU: number;
}

interface GroupConfig {
  readonly groupId: string;
  readonly side: SeaweedSide;
  readonly layer: SeaweedLayer;
  readonly areaMinU: number;
  readonly areaMaxU: number;
  readonly anchors: readonly number[];
  readonly heights: readonly number[];
  readonly baseHalfWidthU: number;
  readonly minSwayU: number;
  readonly maxSwayU: number;
}

const SEAWEED_GROUPS: readonly GroupConfig[] = [
  {
    groupId: "left-back",
    side: "left",
    layer: "back",
    areaMinU: 0.0,
    areaMaxU: 0.14,
    anchors: [0.025, 0.052, 0.078, 0.104],
    heights: [0.36, 0.56, 0.48, 0.32],
    baseHalfWidthU: 0.013,
    minSwayU: 0.012,
    maxSwayU: 0.02,
  },
  {
    groupId: "right-back",
    side: "right",
    layer: "back",
    areaMinU: 0.86,
    areaMaxU: 1.0,
    anchors: [0.896, 0.922, 0.948, 0.975],
    heights: [0.36, 0.5, 0.58, 0.42],
    baseHalfWidthU: 0.013,
    minSwayU: 0.012,
    maxSwayU: 0.02,
  },
  {
    groupId: "left-front",
    side: "left",
    layer: "front",
    areaMinU: 0.0,
    areaMaxU: 0.072,
    anchors: [0.015, 0.03, 0.044],
    heights: [0.24, 0.36, 0.3],
    baseHalfWidthU: 0.01,
    minSwayU: 0.008,
    maxSwayU: 0.014,
  },
  {
    groupId: "right-front",
    side: "right",
    layer: "front",
    areaMinU: 0.928,
    areaMaxU: 1.0,
    anchors: [0.956, 0.97, 0.985],
    heights: [0.28, 0.38, 0.25],
    baseHalfWidthU: 0.01,
    minSwayU: 0.008,
    maxSwayU: 0.014,
  },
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

function randomBetween(min: number, max: number, random: () => number): number {
  const r = clamp(Number.isFinite(random()) ? random() : 0.5, 0, 1);
  return min + r * (max - min);
}

/**
 * Builds 4 side seaweed groups (2 back, 2 front) deterministically from `random`.
 */
export function createSeaweedBlades(
  random: () => number = Math.random,
): SeaweedBladeSpec[] {
  const blades: SeaweedBladeSpec[] = [];

  for (const group of SEAWEED_GROUPS) {
    for (let i = 0; i < group.anchors.length; i += 1) {
      const baseAnchor = group.anchors[i];
      const jitter = randomBetween(-0.004, 0.004, random);
      const halfW = group.baseHalfWidthU * randomBetween(0.85, 1.05, random);
      const anchorU = clamp(
        baseAnchor + jitter,
        group.areaMinU + halfW,
        group.areaMaxU - halfW,
      );
      const inwardSign = group.side === "left" ? 1 : -1;

      blades.push({
        groupId: group.groupId,
        side: group.side,
        layer: group.layer,
        anchorU,
        areaMinU: group.areaMinU,
        areaMaxU: group.areaMaxU,
        heightFraction: clamp(
          group.heights[i] + randomBetween(-0.025, 0.025, random),
          0.18,
          0.64,
        ),
        baseHalfWidthU: halfW,
        swayAmpU: randomBetween(group.minSwayU, group.maxSwayU, random),
        swayFreq: randomBetween(0.48, 0.84, random),
        phase: randomBetween(0, Math.PI * 2, random),
        leanU: inwardSign * randomBetween(-0.004, 0.007, random),
        tint: randomBetween(0, 1, random),
      });
    }
  }

  return blades;
}

/**
 * Advances elapsed seaweed sway time in seconds.
 */
export function stepSeaweedTime(time: number, dt: number): number {
  const safeTime = Number.isFinite(time) && time > 0 ? time : 0;
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  return safeTime + safeDt;
}

/**
 * Evaluates a single cross-section along a seaweed blade at normalized height `s` in `[0, 1]`
 * (`0` = root on sandy floor, `1` = swaying tip) at elapsed `time` (seconds).
 * Guarantees every point stays strictly inside the blade's assigned side area `[areaMinU, areaMaxU]`.
 */
export function evaluateSeaweedPoint(
  blade: Readonly<SeaweedBladeSpec>,
  s: number,
  time: number,
  options?: { readonly swayScale?: number; readonly aspect?: number },
): SeaweedBladeSample {
  const safeS = clamp(Number.isFinite(s) ? s : 0, 0, 1);
  const safeTime = Number.isFinite(time) ? time : 0;
  const swayScale = clamp(
    options?.swayScale !== undefined && Number.isFinite(options.swayScale)
      ? options.swayScale
      : 1,
    0,
    1,
  );
  const aspect =
    options?.aspect !== undefined &&
    Number.isFinite(options.aspect) &&
    options.aspect > 0
      ? options.aspect
      : 16 / 9;

  // Slightly refine visual width on very wide viewports without ever exceeding baseHalfWidthU.
  const aspectWidthFactor = aspect > 1.8 ? Math.max(0.72, 1.8 / aspect) : 1;
  const profile =
    (1 - safeS * 0.88) * (0.75 + 0.35 * Math.sin(safeS * Math.PI * 0.85));
  const halfWidthU = Math.min(
    blade.baseHalfWidthU * aspectWidthFactor * profile,
    (blade.areaMaxU - blade.areaMinU) * 0.45,
  );

  const primary = Math.sin(
    safeTime * blade.swayFreq + blade.phase - safeS * 1.45,
  );
  const secondary =
    0.25 *
    Math.sin(
      safeTime * blade.swayFreq * 0.55 + blade.phase * 1.7 - safeS * 2.4,
    );
  const wave = (primary + secondary) / 1.25;
  const bend = safeS * safeS;
  const rawCenterU =
    blade.anchorU +
    blade.leanU * bend +
    wave * blade.swayAmpU * swayScale * bend;

  const minCenterU = blade.areaMinU + halfWidthU;
  const maxCenterU = blade.areaMaxU - halfWidthU;
  const centerU = clamp(rawCenterU, minCenterU, maxCenterU);
  const leftU = clamp(centerU - halfWidthU, blade.areaMinU, blade.areaMaxU);
  const rightU = clamp(centerU + halfWidthU, blade.areaMinU, blade.areaMaxU);

  const rootV = floorHeightFraction(blade.anchorU) * 0.55;
  // Tiny gentle vertical shortening as the blade bends laterally.
  const lateralDelta = centerU - blade.anchorU;
  const verticalLift = Math.max(
    0,
    blade.heightFraction * safeS - lateralDelta * lateralDelta * 1.5,
  );
  const v = clamp(rootV + verticalLift, 0, 0.92);

  return { centerU, leftU, rightU, v };
}

/**
 * Computes the horizontal screen coverage of back and front seaweed at `time`.
 */
export function measureSeaweedCoverage(
  blades: readonly SeaweedBladeSpec[],
  time: number,
  options?: { readonly swayScale?: number; readonly aspect?: number },
): SeaweedCoverage {
  let leftBackMaxU = 0;
  let rightBackMinU = 1;
  let leftFrontMaxU = 0;
  let rightFrontMinU = 1;

  for (const blade of blades) {
    for (let step = 0; step <= SEAWEED_BLADE_SEGMENTS; step += 1) {
      const s = step / SEAWEED_BLADE_SEGMENTS;
      const sample = evaluateSeaweedPoint(blade, s, time, options);
      if (blade.layer === "front") {
        if (blade.side === "left") {
          leftFrontMaxU = Math.max(leftFrontMaxU, sample.rightU);
        } else {
          rightFrontMinU = Math.min(rightFrontMinU, sample.leftU);
        }
      } else if (blade.side === "left") {
        leftBackMaxU = Math.max(leftBackMaxU, sample.rightU);
      } else {
        rightBackMinU = Math.min(rightBackMinU, sample.leftU);
      }
    }
  }

  const frontWidthFraction =
    Math.max(0, leftFrontMaxU) + Math.max(0, 1 - rightFrontMinU);

  return {
    leftBackMaxU,
    rightBackMinU,
    leftFrontMaxU,
    rightFrontMinU,
    frontWidthFraction,
    leftMaxU: Math.max(leftBackMaxU, leftFrontMaxU),
    rightMinU: Math.min(rightBackMinU, rightFrontMinU),
  };
}
