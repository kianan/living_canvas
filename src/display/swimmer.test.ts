import { describe, expect, it } from "vitest";
import { stepSwimmer, type SwimBounds, type SwimmerState } from "./swimmer";

const DEFAULT_BOUNDS: SwimBounds = {
  minX: -5,
  maxX: 5,
  minY: -3,
  maxY: 3,
};

function makeState(overrides: Partial<SwimmerState> = {}): SwimmerState {
  return {
    x: 0,
    y: 0,
    z: -2,
    baseY: 0,
    heading: 1,
    speed: 2,
    bobAmplitude: 0.25,
    bobFrequency: 2,
    phase: 0,
    ...overrides,
  };
}

describe("stepSwimmer", () => {
  it("moves right when heading is +1 and left when heading is -1, while bobbing", () => {
    const movingRight = makeState({ heading: 1, x: 0, speed: 2, phase: 0 });
    const afterRight = stepSwimmer(movingRight, 0.5, DEFAULT_BOUNDS);
    expect(afterRight.x).toBeCloseTo(1, 6);
    expect(afterRight.heading).toBe(1);
    expect(afterRight.y).toBeCloseTo(Math.sin(1) * 0.25, 6);

    const movingLeft = makeState({ heading: -1, x: 0, speed: 2, phase: 0 });
    const afterLeft = stepSwimmer(movingLeft, 0.5, DEFAULT_BOUNDS);
    expect(afterLeft.x).toBeCloseTo(-1, 6);
    expect(afterLeft.heading).toBe(-1);
    expect(afterLeft.y).toBeCloseTo(Math.sin(1) * 0.25, 6);
  });

  it("turns around at the right edge and stays within bounds", () => {
    const nearRight = makeState({ x: 4.5, heading: 1, speed: 2 });
    const next = stepSwimmer(nearRight, 0.5, DEFAULT_BOUNDS);

    expect(next.heading).toBe(-1);
    expect(next.x).toBeCloseTo(4.5, 6);
    expect(next.x).toBeGreaterThanOrEqual(DEFAULT_BOUNDS.minX);
    expect(next.x).toBeLessThanOrEqual(DEFAULT_BOUNDS.maxX);
  });

  it("turns around at the left edge and stays within bounds", () => {
    const nearLeft = makeState({ x: -4.5, heading: -1, speed: 2 });
    const next = stepSwimmer(nearLeft, 0.5, DEFAULT_BOUNDS);

    expect(next.heading).toBe(1);
    expect(next.x).toBeCloseTo(-4.5, 6);
    expect(next.x).toBeGreaterThanOrEqual(DEFAULT_BOUNDS.minX);
    expect(next.x).toBeLessThanOrEqual(DEFAULT_BOUNDS.maxX);
  });

  it("never leaves the bounds even with a very large dt", () => {
    const start = makeState({
      x: 1.25,
      baseY: 2.9,
      heading: 1,
      speed: 7.3,
      bobAmplitude: 1.5,
      bobFrequency: 3.1,
    });

    for (const largeDt of [10, 123.456, 10_000]) {
      const next = stepSwimmer(start, largeDt, DEFAULT_BOUNDS);
      expect(next.x).toBeGreaterThanOrEqual(DEFAULT_BOUNDS.minX);
      expect(next.x).toBeLessThanOrEqual(DEFAULT_BOUNDS.maxX);
      expect(next.y).toBeGreaterThanOrEqual(DEFAULT_BOUNDS.minY);
      expect(next.y).toBeLessThanOrEqual(DEFAULT_BOUNDS.maxY);
      expect(next.heading === 1 || next.heading === -1).toBe(true);
    }
  });

  it("produces the same result for one 32 ms step as two 16 ms steps", () => {
    const cases: SwimmerState[] = [
      makeState({ x: 0.5, heading: 1, speed: 2.4, phase: 0.7 }),
      makeState({ x: 4.97, heading: 1, speed: 2.4, phase: 1.2 }),
      makeState({ x: -4.97, heading: -1, speed: 2.4, phase: 2.5 }),
    ];

    for (const initial of cases) {
      const oneStep = stepSwimmer(initial, 0.032, DEFAULT_BOUNDS);
      const twoSteps = stepSwimmer(
        stepSwimmer(initial, 0.016, DEFAULT_BOUNDS),
        0.016,
        DEFAULT_BOUNDS,
      );

      expect(oneStep.x).toBeCloseTo(twoSteps.x, 9);
      expect(oneStep.y).toBeCloseTo(twoSteps.y, 9);
      expect(oneStep.z).toBeCloseTo(twoSteps.z, 9);
      expect(oneStep.heading).toBe(twoSteps.heading);
      expect(oneStep.phase).toBeCloseTo(twoSteps.phase, 9);
    }
  });

  it("does not mutate its input state or bounds", () => {
    const state = Object.freeze(
      makeState({ x: 4.8, heading: 1, speed: 3, phase: 0.4 }),
    );
    const bounds = Object.freeze({ ...DEFAULT_BOUNDS });
    const snapshot = { ...state };
    const boundsSnapshot = { ...bounds };

    const next = stepSwimmer(state, 0.25, bounds);

    expect(next).not.toBe(state);
    expect(state).toEqual(snapshot);
    expect(bounds).toEqual(boundsSnapshot);
  });
});
