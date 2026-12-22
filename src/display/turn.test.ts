import { describe, expect, it } from "vitest";
import type { SwimBounds } from "./swimmer";
import {
  TURN_DURATION,
  computeTurn,
  computeTurnAngle,
  createTurningSwimmer,
  stepTurningSwimmer,
  turnSpeedFactor,
  type TurningSwimmerState,
} from "./turn";

const DEFAULT_BOUNDS: SwimBounds = {
  minX: -5,
  maxX: 5,
  minY: -3,
  maxY: 3,
};

function makeTurningState(
  overrides: Partial<TurningSwimmerState> = {},
): TurningSwimmerState {
  const heading = overrides.heading ?? 1;
  const turnProgress = overrides.turnProgress ?? 1;
  return {
    x: 0,
    y: 0,
    z: -2,
    baseY: 0,
    heading,
    speed: 2,
    bobAmplitude: 0.25,
    bobFrequency: 2,
    phase: 0,
    turnProgress,
    turn: overrides.turn ?? computeTurn(heading, turnProgress),
    ...overrides,
  };
}

describe("stepTurningSwimmer", () => {
  it("rotates smoothly from 1 to -1 at the right edge without jumps in 0.5 to 0.9 s", () => {
    let state = makeTurningState({ x: DEFAULT_BOUNDS.maxX, heading: 1 });
    expect(state.turn).toBe(1);

    const dt = 0.01;
    const turns: number[] = [state.turn];
    let finishedAt: number | null = null;
    let thinLineSeconds = 0;

    for (let step = 1; step <= 120; step += 1) {
      const prevTurn = state.turn;
      state = stepTurningSwimmer(state, dt, DEFAULT_BOUNDS);
      turns.push(state.turn);

      // Monotonically decreasing from +1 to -1 without jumps.
      expect(state.turn).toBeLessThanOrEqual(prevTurn + 1e-12);
      expect(Math.abs(state.turn - prevTurn)).toBeLessThan(0.15);
      expect(state.turn).toBeGreaterThanOrEqual(-1);
      expect(state.turn).toBeLessThanOrEqual(1);

      // Never outside bounds during the turn.
      expect(state.x).toBeGreaterThanOrEqual(DEFAULT_BOUNDS.minX);
      expect(state.x).toBeLessThanOrEqual(DEFAULT_BOUNDS.maxX);

      if (Math.abs(state.turn) < 0.25) {
        thinLineSeconds += dt;
      }

      if (finishedAt === null && state.turn <= -0.999999) {
        finishedAt = step * dt;
      }
    }

    expect(TURN_DURATION).toBeGreaterThanOrEqual(0.5);
    expect(TURN_DURATION).toBeLessThanOrEqual(0.9);
    if (finishedAt === null) {
      throw new Error("Expected right-edge turn to complete within 1.2 s");
    }
    expect(finishedAt).toBeGreaterThanOrEqual(0.5);
    expect(finishedAt).toBeLessThanOrEqual(0.9);
    expect(state.turn).toBe(-1);
    expect(turns.some((value) => value > -0.5 && value < 0.5)).toBe(true);
    expect(thinLineSeconds).toBeLessThanOrEqual(0.15);
  });

  it("rotates smoothly from -1 to 1 at the left edge without jumps", () => {
    let state = makeTurningState({ x: DEFAULT_BOUNDS.minX, heading: -1 });
    expect(state.turn).toBe(-1);

    const dt = 0.02;
    let finishedAt: number | null = null;

    for (let step = 1; step <= 60; step += 1) {
      const prevTurn = state.turn;
      state = stepTurningSwimmer(state, dt, DEFAULT_BOUNDS);
      expect(state.turn).toBeGreaterThanOrEqual(prevTurn - 1e-12);
      expect(Math.abs(state.turn - prevTurn)).toBeLessThan(0.25);

      if (finishedAt === null && state.turn >= 0.999999) {
        finishedAt = step * dt;
      }
    }

    if (finishedAt === null) {
      throw new Error("Expected left-edge turn to complete within 1.2 s");
    }
    expect(finishedAt).toBeGreaterThanOrEqual(0.5);
    expect(finishedAt).toBeLessThanOrEqual(0.9);
    expect(state.turn).toBe(1);
    expect(computeTurnAngle(1, 1)).toBe(0);
    expect(computeTurnAngle(-1, 1)).toBeCloseTo(Math.PI, 10);
  });

  it("slows down while turning compared to cruising at full speed", () => {
    const speed = 2.4;
    const turningStart = makeTurningState({
      x: DEFAULT_BOUNDS.maxX,
      heading: 1,
      speed,
    });
    const afterTurn = stepTurningSwimmer(
      turningStart,
      TURN_DURATION,
      DEFAULT_BOUNDS,
    );

    const distanceDuringTurn = DEFAULT_BOUNDS.maxX - afterTurn.x;
    const cruiseDistance = speed * TURN_DURATION;

    expect(distanceDuringTurn).toBeGreaterThan(0);
    expect(distanceDuringTurn).toBeLessThan(cruiseDistance);
    expect(turnSpeedFactor(0)).toBeLessThan(1);
    expect(turnSpeedFactor(0.5)).toBeLessThan(1);
    expect(turnSpeedFactor(1)).toBe(1);
  });

  it("never leaves bounds even with very large dt or narrow bounds", () => {
    const start = makeTurningState({
      x: 1.25,
      baseY: 2.9,
      heading: 1,
      speed: 7.3,
      bobAmplitude: 1.5,
      bobFrequency: 3.1,
    });

    for (const largeDt of [10, 123.456, 10_000]) {
      const next = stepTurningSwimmer(start, largeDt, DEFAULT_BOUNDS);
      expect(next.x).toBeGreaterThanOrEqual(DEFAULT_BOUNDS.minX);
      expect(next.x).toBeLessThanOrEqual(DEFAULT_BOUNDS.maxX);
      expect(next.y).toBeGreaterThanOrEqual(DEFAULT_BOUNDS.minY);
      expect(next.y).toBeLessThanOrEqual(DEFAULT_BOUNDS.maxY);
      expect(next.turn).toBeGreaterThanOrEqual(-1);
      expect(next.turn).toBeLessThanOrEqual(1);
    }

    const narrowBounds: SwimBounds = {
      minX: -0.2,
      maxX: 0.2,
      minY: -1,
      maxY: 1,
    };
    const narrowNext = stepTurningSwimmer(
      makeTurningState({ x: 0.1, speed: 3 }),
      5,
      narrowBounds,
    );
    expect(narrowNext.x).toBeGreaterThanOrEqual(narrowBounds.minX);
    expect(narrowNext.x).toBeLessThanOrEqual(narrowBounds.maxX);
    expect(narrowNext.turn).toBeGreaterThanOrEqual(-1);
    expect(narrowNext.turn).toBeLessThanOrEqual(1);
  });

  it("produces the same result for one long step as several short ones", () => {
    const cases: Array<{
      state: TurningSwimmerState;
      totalDt: number;
      steps: number;
    }> = [
      // Cruising without hitting an edge
      {
        state: makeTurningState({ x: 0.5, heading: 1, speed: 2.2, phase: 0.4 }),
        totalDt: 0.5,
        steps: 25,
      },
      // Crossing the right edge and landing mid-turn
      {
        state: makeTurningState({ x: 4.7, heading: 1, speed: 2.0, phase: 1.1 }),
        totalDt: 0.5,
        steps: 50,
      },
      // Crossing the right edge, completing the entire turn, and resuming cruise
      {
        state: makeTurningState({ x: 4.8, heading: 1, speed: 2.4, phase: 2.0 }),
        totalDt: 1.6,
        steps: 80,
      },
      // Crossing multiple edges across several seconds
      {
        state: makeTurningState({ x: -3.5, heading: -1, speed: 3.1, phase: 0.2 }),
        totalDt: 6.4,
        steps: 160,
      },
    ];

    for (const { state, totalDt, steps } of cases) {
      const oneLongStep = stepTurningSwimmer(state, totalDt, DEFAULT_BOUNDS);

      let manyShortSteps = state;
      const smallDt = totalDt / steps;
      for (let i = 0; i < steps; i += 1) {
        manyShortSteps = stepTurningSwimmer(
          manyShortSteps,
          smallDt,
          DEFAULT_BOUNDS,
        );
      }

      expect(oneLongStep.x).toBeCloseTo(manyShortSteps.x, 8);
      expect(oneLongStep.y).toBeCloseTo(manyShortSteps.y, 8);
      expect(oneLongStep.heading).toBe(manyShortSteps.heading);
      expect(oneLongStep.turnProgress).toBeCloseTo(
        manyShortSteps.turnProgress,
        8,
      );
      expect(oneLongStep.turn).toBeCloseTo(manyShortSteps.turn, 8);
      expect(oneLongStep.phase).toBeCloseTo(manyShortSteps.phase, 8);
    }
  });

  it("does not mutate its input state or bounds", () => {
    const state = Object.freeze(
      makeTurningState({ x: 4.8, heading: 1, speed: 3, phase: 0.4 }),
    );
    const bounds = Object.freeze({ ...DEFAULT_BOUNDS });
    const snapshot = { ...state };
    const boundsSnapshot = { ...bounds };

    const next = stepTurningSwimmer(state, 0.35, bounds);

    expect(next).not.toBe(state);
    expect(state).toEqual(snapshot);
    expect(bounds).toEqual(boundsSnapshot);
  });

  it("creates repeatable initial swimmers when given a deterministic random function", () => {
    const values = [0.25, 0.5, 0.75, 0.3, 0.8, 0.1, 0.6, 0.4];
    const makeRandom = (): (() => number) => {
      let index = 0;
      return () => {
        const value = values[index % values.length];
        index += 1;
        return value;
      };
    };

    const params = {
      minDepthZ: -6,
      maxDepthZ: 2,
      minSpeed: 0.9,
      maxSpeed: 2.2,
      minBobAmplitude: 0.12,
      maxBobAmplitude: 0.3,
      minBobFrequency: 1.2,
      maxBobFrequency: 2.4,
      getBoundsAtDepth: () => DEFAULT_BOUNDS,
    };

    const first = createTurningSwimmer(params, makeRandom());
    const second = createTurningSwimmer(params, makeRandom());

    expect(first).toEqual(second);
    expect(first.turnProgress).toBe(1);
    expect(first.turn === 1 || first.turn === -1).toBe(true);
  });
});
