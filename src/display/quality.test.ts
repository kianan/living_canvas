import { describe, expect, it } from "vitest";
import {
  canStepUp,
  createQualityState,
  getQualitySettings,
  MAX_LEVEL_FAILURES,
  MAX_QUALITY_LEVEL,
  QUALITY_LEVELS,
  SLOW_FRAME_THRESHOLD_MS,
  STEP_DOWN_SECONDS,
  STEP_UP_SECONDS,
  stepQuality,
  type QualityState,
} from "./quality";

function runConstant(
  initial: QualityState,
  frameMs: number,
  totalSeconds: number,
  stepDt: number,
): QualityState {
  let state = initial;
  const steps = Math.round(totalSeconds / stepDt);
  for (let i = 0; i < steps; i += 1) {
    state = stepQuality(state, frameMs, stepDt);
  }
  return state;
}

describe("quality adaptation", () => {
  it("defines the exact step-down order: pixel ratio 2 -> 1.5 -> 1, fewer bubbles, no rays and shimmer", () => {
    expect(QUALITY_LEVELS.map((q) => q.maxPixelRatio)).toEqual([
      2, 1.5, 1, 1, 1,
    ]);
    expect(QUALITY_LEVELS.map((q) => q.bubbles)).toEqual([
      "full",
      "full",
      "full",
      "reduced",
      "reduced",
    ]);
    expect(QUALITY_LEVELS.map((q) => q.raysAndShimmer)).toEqual([
      true,
      true,
      true,
      true,
      false,
    ]);

    let state = createQualityState();
    expect(getQualitySettings(state)).toEqual(QUALITY_LEVELS[0]);

    for (let expectedLevel = 1; expectedLevel <= MAX_QUALITY_LEVEL; expectedLevel += 1) {
      state = stepQuality(state, 28, STEP_DOWN_SECONDS);
      expect(state.level).toBe(expectedLevel);
      expect(getQualitySettings(state)).toEqual(QUALITY_LEVELS[expectedLevel]);
    }

    // Never steps below the lowest level (animals are never removed for speed).
    state = stepQuality(state, 40, STEP_DOWN_SECONDS * 4);
    expect(state.level).toBe(MAX_QUALITY_LEVEL);
    expect(getQualitySettings(state)).toEqual(QUALITY_LEVELS[MAX_QUALITY_LEVEL]);
  });

  it("steps down after 5 slow seconds (> 22 ms average) and not before", () => {
    let state = createQualityState();

    // 4.9 s at 25 ms is not enough yet.
    state = runConstant(state, 25, 4.9, 0.1);
    expect(state.level).toBe(0);

    // Reaching 5.0 s steps down once.
    state = stepQuality(state, 25, 0.1);
    expect(state.level).toBe(1);
    expect(state.failures[0]).toBe(1);

    // Exactly 22 ms is not longer than 22 ms, so it never steps down.
    const atThreshold = runConstant(
      createQualityState(),
      SLOW_FRAME_THRESHOLD_MS,
      30,
      0.1,
    );
    expect(atThreshold.level).toBe(0);
  });

  it("handles noisy frame times around 22 ms and ignores brief stutters", () => {
    // Alternating 26 ms and 20 ms averages 23 ms (> 22 ms) -> steps down after 5 s.
    let slowNoisy = createQualityState();
    for (let i = 0; i < 200; i += 1) {
      const frameMs = i % 2 === 0 ? 26 : 20;
      slowNoisy = stepQuality(slowNoisy, frameMs, 0.025);
    }
    expect(slowNoisy.level).toBe(1);

    // Alternating 24 ms and 18 ms averages 21 ms (<= 22 ms) -> stays at level 0.
    let okNoisy = createQualityState();
    for (let i = 0; i < 400; i += 1) {
      const frameMs = i % 2 === 0 ? 24 : 18;
      okNoisy = stepQuality(okNoisy, frameMs, 0.025);
    }
    expect(okNoisy.level).toBe(0);

    // Brief 100 ms stutter followed by normal 16 ms frames does not step down.
    let stutter = createQualityState();
    stutter = stepQuality(stutter, 16, 10);
    stutter = stepQuality(stutter, 60, 0.1);
    stutter = runConstant(stutter, 16, 10, 0.05);
    expect(stutter.level).toBe(0);
  });

  it("steps up one level after 60 good seconds and not before", () => {
    let state = createQualityState();
    // Step down twice: 0 -> 1 -> 2.
    state = stepQuality(state, 26, STEP_DOWN_SECONDS * 2);
    expect(state.level).toBe(2);

    // 59.9 good seconds stays at level 2.
    state = runConstant(state, 16, STEP_UP_SECONDS - 0.1, 0.1);
    expect(state.level).toBe(2);

    // Reaching 60 good seconds steps up one level (2 -> 1).
    state = stepQuality(state, 16, 0.1);
    expect(state.level).toBe(1);

    // Another 60 good seconds steps up one more level (1 -> 0).
    state = runConstant(state, 16, STEP_UP_SECONDS, 0.5);
    expect(state.level).toBe(0);
  });

  it("resets the good-seconds timer if frames turn slow before 60 seconds", () => {
    let state = stepQuality(createQualityState(), 28, STEP_DOWN_SECONDS);
    expect(state.level).toBe(1);

    // 40 s good, then 2 s slow (not enough to drop to level 2, but interrupts good stretch),
    // then 40 s good -> still should not have stepped up to level 0.
    state = runConstant(state, 16, 40, 0.5);
    state = runConstant(state, 26, 2, 0.5);
    state = runConstant(state, 16, 40, 0.5);
    expect(state.level).toBe(1);

    // After another 20 s good (60 consecutive good seconds after recovery), steps up.
    state = runConstant(state, 16, 20, 0.5);
    expect(state.level).toBe(0);
  });

  it("never retries a step that failed twice (no going back and forth)", () => {
    let state = createQualityState();

    // Fail level 0 once -> level 1.
    state = stepQuality(state, 26, STEP_DOWN_SECONDS);
    expect(state.level).toBe(1);
    expect(state.failures[0]).toBe(1);
    expect(canStepUp(state)).toBe(true);

    // 60 good seconds -> retry level 0.
    state = stepQuality(state, 16, STEP_UP_SECONDS);
    expect(state.level).toBe(0);

    // Fail level 0 a second time -> level 1, now level 0 is permanently retired.
    state = stepQuality(state, 26, STEP_DOWN_SECONDS);
    expect(state.level).toBe(1);
    expect(state.failures[0]).toBe(MAX_LEVEL_FAILURES);
    expect(canStepUp(state)).toBe(false);

    // Even after 10 minutes of fast frames, stays at level 1 and does not oscillate.
    state = runConstant(state, 12, STEP_UP_SECONDS * 10, 1);
    expect(state.level).toBe(1);
    expect(canStepUp(state)).toBe(false);

    // If level 1 fails once -> level 2, it can still recover back up to level 1,
    // and then stops at level 1 without ever retrying level 0.
    state = stepQuality(state, 26, STEP_DOWN_SECONDS);
    expect(state.level).toBe(2);
    expect(canStepUp(state)).toBe(true);

    state = runConstant(state, 12, STEP_UP_SECONDS * 5, 1);
    expect(state.level).toBe(1);
    expect(canStepUp(state)).toBe(false);
  });

  it("gives the same result for one long step as for several short steps", () => {
    const downOneLong = stepQuality(createQualityState(), 25, 12);
    const downManyShort = runConstant(createQualityState(), 25, 12, 0.025);
    expect(downOneLong.level).toBe(downManyShort.level);
    expect(downOneLong.failures).toEqual(downManyShort.failures);
    expect(downOneLong.slowSeconds).toBeCloseTo(downManyShort.slowSeconds, 6);

    const startForUp = stepQuality(
      createQualityState(),
      28,
      STEP_DOWN_SECONDS * 2,
    );
    expect(startForUp.level).toBe(2);

    const upOneLong = stepQuality(startForUp, 16, 125);
    const upManyShort = runConstant(startForUp, 16, 125, 0.05);
    expect(upOneLong.level).toBe(0);
    expect(upManyShort.level).toBe(0);
    expect(upOneLong.failures).toEqual(upManyShort.failures);

    // Recovering from a brief slow stretch into a 60 s good stretch matches for 1 step vs many.
    const afterBriefSlow = stepQuality(
      stepQuality(createQualityState(), 28, STEP_DOWN_SECONDS),
      26,
      2,
    );
    const recoverOneLong = stepQuality(afterBriefSlow, 16, STEP_UP_SECONDS);
    const recoverManyShort = runConstant(
      afterBriefSlow,
      16,
      STEP_UP_SECONDS,
      0.5,
    );
    expect(recoverOneLong.level).toBe(0);
    expect(recoverManyShort.level).toBe(0);
    expect(recoverOneLong.goodSeconds).toBeCloseTo(
      recoverManyShort.goodSeconds,
      6,
    );
  });

  it("ignores non-positive or non-finite inputs", () => {
    const start = createQualityState();
    expect(stepQuality(start, 25, 0)).toBe(start);
    expect(stepQuality(start, 25, -5)).toBe(start);
    expect(stepQuality(start, 25, Number.NaN)).toBe(start);
    expect(stepQuality(start, Number.NaN, 5)).toBe(start);
    expect(stepQuality(start, -1, 5)).toBe(start);
    expect(stepQuality(start, Number.POSITIVE_INFINITY, 5)).toBe(start);
  });
});
