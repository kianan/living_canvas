import { describe, expect, it, vi } from "vitest";
import {
  createAnimalBubble,
  createBubbleStreams,
  evaluateAnimalBubble,
  evaluateStreamBubble,
  stepAnimalBubbles,
  stepBubbleTime,
} from "./bubblesMath";
import {
  backFloorHeightFraction,
  computeStonePlacements,
  createStoneSpecs,
  floorHeightFraction,
} from "./floorMath";
import {
  createLightRays,
  evaluateLightRay,
  evaluateShimmerPhases,
  stepRaysTime,
} from "./raysMath";
import {
  createSeaweedBlades,
  evaluateSeaweedPoint,
  MAX_FRONT_SEAWEED_WIDTH_FRACTION,
  measureSeaweedCoverage,
  SEAWEED_BLADE_SEGMENTS,
  stepSeaweedTime,
} from "./seaweedMath";
import {
  deriveWaterPalette,
  FLOOR_MAX_HEIGHT_FRACTION,
  KNOWN_SCENERY,
  resolveSceneryList,
  visibleSizeAtZ,
} from "./types";

function makeSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

describe("resolveSceneryList", () => {
  it("returns an empty list when scenery is omitted or empty without warnings", () => {
    const warn = vi.fn();
    expect(resolveSceneryList(undefined, warn)).toEqual([]);
    expect(resolveSceneryList([], warn)).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("keeps known scenery names, deduplicates them, and warns on unknown names", () => {
    const warn = vi.fn();
    const resolved = resolveSceneryList(
      ["rays", "volcano", "floor", "rays", "coral-castle", "seaweed", "bubbles"],
      warn,
    );

    expect(resolved).toEqual([...KNOWN_SCENERY]);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0][0]).toContain("volcano");
    expect(warn.mock.calls[1][0]).toContain("coral-castle");
  });
});

describe("deriveWaterPalette", () => {
  it("produces calm, valid RGB channels from theme hex colors", () => {
    const palette = deriveWaterPalette("#1b7fbd", "#08294d");
    for (const color of Object.values(palette)) {
      expect(color.r).toBeGreaterThanOrEqual(0);
      expect(color.r).toBeLessThanOrEqual(1);
      expect(color.g).toBeGreaterThanOrEqual(0);
      expect(color.g).toBeLessThanOrEqual(1);
      expect(color.b).toBeGreaterThanOrEqual(0);
      expect(color.b).toBeLessThanOrEqual(1);
    }
  });
});

describe("floorMath", () => {
  it("keeps the uneven sandy floor edge inside the bottom 12 % and varies gently across width", () => {
    const samples: number[] = [];
    for (let i = 0; i <= 100; i += 1) {
      const u = i / 100;
      const h = floorHeightFraction(u);
      const backH = backFloorHeightFraction(u);
      expect(h).toBeGreaterThan(0.05);
      expect(h).toBeLessThanOrEqual(FLOOR_MAX_HEIGHT_FRACTION);
      expect(backH).toBeGreaterThan(0.05);
      expect(backH).toBeLessThanOrEqual(FLOOR_MAX_HEIGHT_FRACTION);
      samples.push(h);
    }
    const minH = Math.min(...samples);
    const maxH = Math.max(...samples);
    expect(maxH - minH).toBeGreaterThan(0.02);
  });

  it("keeps all rounded stones inside the bottom 12 % across 16:9, 4:3, 21:9, and portrait", () => {
    const stones = createStoneSpecs(makeSeededRandom(42));
    expect(stones.length).toBeGreaterThanOrEqual(4);
    expect(stones).toEqual(createStoneSpecs(makeSeededRandom(42)));

    const aspects = [16 / 9, 4 / 3, 21 / 9, 9 / 16];
    for (const aspect of aspects) {
      const vis = visibleSizeAtZ(
        {
          width: 1000,
          height: Math.round(1000 / aspect),
          aspect,
          cameraZ: 10,
          cameraFovDeg: 50,
        },
        -6.5,
      );
      const placements = computeStonePlacements(stones, vis.width, vis.height);
      const bottomY = -vis.height / 2;
      const floorLimitY = bottomY + vis.height * FLOOR_MAX_HEIGHT_FRACTION;

      for (const stone of placements) {
        expect(stone.radiusX).toBeGreaterThan(0);
        expect(stone.radiusY).toBeGreaterThan(0);
        expect(stone.y + stone.radiusY).toBeLessThanOrEqual(
          floorLimitY + 1e-6,
        );
        expect(stone.x - stone.radiusX).toBeGreaterThanOrEqual(
          -vis.width / 2,
        );
        expect(stone.x + stone.radiusX).toBeLessThanOrEqual(vis.width / 2);
      }
    }
  });
});

describe("seaweedMath", () => {
  it("creates 4 side groups (back and front), repeatable with seeded random", () => {
    const first = createSeaweedBlades(makeSeededRandom(101));
    const second = createSeaweedBlades(makeSeededRandom(101));
    expect(first).toEqual(second);

    const groups = new Set(first.map((b) => b.groupId));
    expect(groups.size).toBe(4);
    expect(first.some((b) => b.layer === "front")).toBe(true);
    expect(first.some((b) => b.layer === "back")).toBe(true);
    expect(first.some((b) => b.side === "left")).toBe(true);
    expect(first.some((b) => b.side === "right")).toBe(true);
  });

  it("keeps swaying blades inside their assigned side areas and front coverage <= 15 % across all aspect ratios", () => {
    const blades = createSeaweedBlades(makeSeededRandom(7));
    const aspects = [16 / 9, 4 / 3, 21 / 9, 9 / 16];

    for (const aspect of aspects) {
      for (let step = 0; step <= 60; step += 1) {
        const time = step * 0.5;
        for (const blade of blades) {
          const root = evaluateSeaweedPoint(blade, 0, time, { aspect });
          const tip = evaluateSeaweedPoint(blade, 1, time, { aspect });

          // Root stays anchored near anchorU while tip sways smoothly.
          expect(Math.abs(root.centerU - blade.anchorU)).toBeLessThan(0.005);
          expect(tip.v).toBeGreaterThan(root.v);

          for (let seg = 0; seg <= SEAWEED_BLADE_SEGMENTS; seg += 1) {
            const s = seg / SEAWEED_BLADE_SEGMENTS;
            const pt = evaluateSeaweedPoint(blade, s, time, { aspect });
            expect(pt.leftU).toBeGreaterThanOrEqual(blade.areaMinU - 1e-9);
            expect(pt.rightU).toBeLessThanOrEqual(blade.areaMaxU + 1e-9);
            expect(pt.v).toBeGreaterThanOrEqual(0);
            expect(pt.v).toBeLessThanOrEqual(1);
          }
        }

        const coverage = measureSeaweedCoverage(blades, time, { aspect });
        expect(coverage.frontWidthFraction).toBeLessThanOrEqual(
          MAX_FRONT_SEAWEED_WIDTH_FRACTION,
        );
        expect(coverage.leftMaxU).toBeLessThanOrEqual(0.15);
        expect(coverage.rightMinU).toBeGreaterThanOrEqual(0.85);
      }
    }
  });

  it("produces identical sway for one long step as many short steps", () => {
    const blades = createSeaweedBlades(makeSeededRandom(9));
    const oneStepTime = stepSeaweedTime(0, 3.2);
    let manyStepsTime = 0;
    for (let i = 0; i < 160; i += 1) {
      manyStepsTime = stepSeaweedTime(manyStepsTime, 0.02);
    }

    for (const blade of blades) {
      const a = evaluateSeaweedPoint(blade, 1, oneStepTime);
      const b = evaluateSeaweedPoint(blade, 1, manyStepsTime);
      expect(a.centerU).toBeCloseTo(b.centerU, 9);
      expect(a.v).toBeCloseTo(b.v, 9);
    }
  });
});

describe("bubblesMath", () => {
  it("keeps floor bubble streams inside their wobble area and rising within [floor, surface]", () => {
    const streams = createBubbleStreams(makeSeededRandom(55));
    expect(streams).toEqual(createBubbleStreams(makeSeededRandom(55)));
    expect(streams.length).toBeGreaterThanOrEqual(3);

    for (const stream of streams) {
      const minFloorV = floorHeightFraction(stream.anchorU) * 0.78;
      for (const bubble of stream.bubbles) {
        const uValues: number[] = [];
        for (let step = 0; step <= 80; step += 1) {
          const t = step * 0.25;
          const ev = evaluateStreamBubble(stream, bubble, t);
          expect(ev.u).toBeGreaterThanOrEqual(stream.areaMinU - 1e-9);
          expect(ev.u).toBeLessThanOrEqual(stream.areaMaxU + 1e-9);
          expect(ev.v).toBeGreaterThanOrEqual(minFloorV - 1e-9);
          expect(ev.v).toBeLessThanOrEqual(1);
          expect(ev.opacity).toBeGreaterThanOrEqual(0);
          expect(ev.opacity).toBeLessThanOrEqual(1);
          uValues.push(ev.u);
        }
        // Confirm bubbles actually wobble horizontally as they rise.
        expect(Math.max(...uValues) - Math.min(...uValues)).toBeGreaterThan(
          0.002,
        );
      }
    }
  });

  it("gives the same stream and animal bubble positions for one long step as many short steps", () => {
    const streams = createBubbleStreams(makeSeededRandom(12));
    const oneT = stepBubbleTime(0, 4.0);
    let manyT = 0;
    for (let i = 0; i < 200; i += 1) {
      manyT = stepBubbleTime(manyT, 0.02);
    }
    const streamA = evaluateStreamBubble(streams[0], streams[0].bubbles[0], oneT);
    const streamB = evaluateStreamBubble(streams[0], streams[0].bubbles[0], manyT);
    expect(streamA.u).toBeCloseTo(streamB.u, 9);
    expect(streamA.v).toBeCloseTo(streamB.v, 9);

    const origin = { x: 1.5, y: -1.0, z: -2.0, topY: 4.5 };
    const start = createAnimalBubble(origin, makeSeededRandom(77));
    const oneStep = stepAnimalBubbles([start], 1.5);
    let manySteps = [start];
    for (let i = 0; i < 75; i += 1) {
      manySteps = stepAnimalBubbles(manySteps, 0.02);
    }

    expect(oneStep).toHaveLength(1);
    expect(manySteps).toHaveLength(1);
    const evalOne = evaluateAnimalBubble(oneStep[0]);
    const evalMany = evaluateAnimalBubble(manySteps[0]);
    expect(evalOne.x).toBeCloseTo(evalMany.x, 8);
    expect(evalOne.y).toBeCloseTo(evalMany.y, 8);
    expect(evalOne.x).toBeGreaterThanOrEqual(origin.x - start.wobbleAmp - 1e-9);
    expect(evalOne.x).toBeLessThanOrEqual(origin.x + start.wobbleAmp + 1e-9);
    expect(evalOne.y).toBeGreaterThan(origin.y);
    expect(evalOne.y).toBeLessThanOrEqual(origin.topY);

    // Eventually expires cleanly after reaching the surface.
    const expired = stepAnimalBubbles([start], start.maxAge + 1);
    expect(expired).toHaveLength(0);
  });
});

describe("raysMath", () => {
  it("moves light rays and floor shimmer smoothly with step-size invariance and no flicker", () => {
    const rays = createLightRays(makeSeededRandom(33));
    expect(rays).toEqual(createLightRays(makeSeededRandom(33)));

    const oneT = stepRaysTime(0, 5.0);
    let manyT = 0;
    for (let i = 0; i < 250; i += 1) {
      manyT = stepRaysTime(manyT, 0.02);
    }

    for (const ray of rays) {
      expect(ray.swayFreq).toBeLessThan(0.5);
      expect(ray.intensityFreq).toBeLessThan(0.5);
      const a = evaluateLightRay(ray, oneT);
      const b = evaluateLightRay(ray, manyT);
      expect(a.centerU).toBeCloseTo(b.centerU, 9);
      expect(a.alpha).toBeCloseTo(b.alpha, 9);
      expect(a.alpha).toBeGreaterThan(0);
      expect(a.alpha).toBeLessThan(0.2);
    }

    const shimmerA = evaluateShimmerPhases(oneT);
    const shimmerB = evaluateShimmerPhases(manyT);
    expect(shimmerA.phaseA).toBeCloseTo(shimmerB.phaseA, 9);
    expect(shimmerA.phaseB).toBeCloseTo(shimmerB.phaseB, 9);
  });
});
