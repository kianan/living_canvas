import { describe, expect, it } from "vitest";
import {
  createSplashSpec,
  evaluateSplash,
  SPLASH_BUBBLE_COUNT,
  SPLASH_DROP_COUNT,
  SPLASH_RING_COUNT,
  stepSplashAge,
} from "./splash";

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

describe("splash kinematics", () => {
  it("creates repeatable specs with rings, drops, and bubbles from an injected random function", () => {
    const a = createSplashSpec(
      { x: -1.2, surfaceY: 3.5, z: 2.0, scale: 1.1 },
      createSeededRandom(42),
    );
    const b = createSplashSpec(
      { x: -1.2, surfaceY: 3.5, z: 2.0, scale: 1.1 },
      createSeededRandom(42),
    );

    expect(a).toEqual(b);
    expect(a.rings).toHaveLength(SPLASH_RING_COUNT);
    expect(a.drops).toHaveLength(SPLASH_DROP_COUNT);
    expect(a.bubbles).toHaveLength(SPLASH_BUBBLE_COUNT);
    expect(a.duration).toBeGreaterThan(0.8);
    expect(a.duration).toBeLessThan(2.0);
  });

  it("expands rings at the surface, arcs drops upward, and rises bubbles below the surface", () => {
    const spec = createSplashSpec(
      { x: 0.5, surfaceY: 4.0, z: 2.0 },
      createSeededRandom(7),
    );

    const early = evaluateSplash(spec, 0.15);
    const mid = evaluateSplash(spec, 0.45);
    const end = evaluateSplash(spec, spec.duration + 0.01);

    expect(early.done).toBe(false);
    expect(early.rings[0].visible).toBe(true);
    expect(early.rings[0].y).toBeCloseTo(4.0, 6);
    expect(mid.rings[0].radius).toBeGreaterThan(early.rings[0].radius);

    // At least some drops arc above the surface early on.
    const visibleDrops = early.drops.filter((d) => d.visible);
    expect(visibleDrops.length).toBeGreaterThan(0);
    expect(visibleDrops.some((d) => d.y > spec.surfaceY)).toBe(true);

    // Bubbles start below the surface and stay below the surface while rising.
    const midBubbles = mid.bubbles.filter((b) => b.visible);
    expect(midBubbles.length).toBeGreaterThan(0);
    for (const bubble of midBubbles) {
      expect(bubble.y).toBeLessThan(spec.surfaceY);
    }

    // Check bubble rises over time.
    const later = evaluateSplash(spec, 0.7);
    const risingBubbleIndex = spec.bubbles.findIndex(
      (b) => 0.45 > b.delay && 0.7 < b.delay + b.duration,
    );
    expect(risingBubbleIndex).toBeGreaterThanOrEqual(0);
    expect(later.bubbles[risingBubbleIndex].y).toBeGreaterThan(
      mid.bubbles[risingBubbleIndex].y,
    );

    // Once finished, everything is invisible and done is true.
    expect(end.done).toBe(true);
    expect(end.rings.every((r) => !r.visible && r.opacity === 0)).toBe(true);
    expect(end.drops.every((d) => !d.visible && d.opacity === 0)).toBe(true);
    expect(end.bubbles.every((b) => !b.visible && b.opacity === 0)).toBe(true);
  });

  it("gives the exact same result for one long step as for many short steps", () => {
    const spec = createSplashSpec(
      { x: 0, surfaceY: 3.8, z: 2.0 },
      createSeededRandom(99),
    );

    const oneStepAge = stepSplashAge(0, 0.6);
    let multiStepAge = 0;
    for (let i = 0; i < 60; i += 1) {
      multiStepAge = stepSplashAge(multiStepAge, 0.01);
    }

    const fromOne = evaluateSplash(spec, oneStepAge);
    const fromMany = evaluateSplash(spec, multiStepAge);

    expect(fromOne.done).toBe(fromMany.done);
    for (let i = 0; i < fromOne.rings.length; i += 1) {
      expect(fromOne.rings[i].radius).toBeCloseTo(fromMany.rings[i].radius, 6);
      expect(fromOne.rings[i].opacity).toBeCloseTo(
        fromMany.rings[i].opacity,
        6,
      );
    }
    for (let i = 0; i < fromOne.drops.length; i += 1) {
      expect(fromOne.drops[i].x).toBeCloseTo(fromMany.drops[i].x, 6);
      expect(fromOne.drops[i].y).toBeCloseTo(fromMany.drops[i].y, 6);
      expect(fromOne.drops[i].opacity).toBeCloseTo(
        fromMany.drops[i].opacity,
        6,
      );
    }
    for (let i = 0; i < fromOne.bubbles.length; i += 1) {
      expect(fromOne.bubbles[i].x).toBeCloseTo(fromMany.bubbles[i].x, 6);
      expect(fromOne.bubbles[i].y).toBeCloseTo(fromMany.bubbles[i].y, 6);
      expect(fromOne.bubbles[i].opacity).toBeCloseTo(
        fromMany.bubbles[i].opacity,
        6,
      );
    }
  });
});
