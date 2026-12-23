import { describe, expect, it } from "vitest";
import {
  FLAP_MAX_BEAT_SECONDS,
  FLAP_MAX_SPEED,
  FLAP_MIN_BEAT_SECONDS,
  flapMotion,
} from "./flap";
import {
  createMotionState,
  readMotionQuery,
  resolveMotionKind,
  stepMotionState,
  type MotionArea,
} from "./index";

function makeSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

const TEST_AREA: MotionArea = {
  minX: -6.5,
  maxX: 6.5,
  minY: -2.4,
  maxY: 3.8,
  minZ: -6,
  maxZ: 2,
  floorY: -3.7,
  floorMaxY: -3.56,
};

const FIFTEEN_DEGREES_RAD = (15 * Math.PI) / 180;

describe("flap motion (manta ray) — tank-09 AC2", () => {
  it("over 2 minutes: stays in area, respects top speed, tilts <= 15 deg, uses >= 60% of width, and height changes <= 14%", () => {
    const dt = 1 / 30;
    const totalSteps = 120 * 30;
    const areaWidth = TEST_AREA.maxX - TEST_AREA.minX;

    for (const seed of [101, 202, 303, 404]) {
      let state = flapMotion.create(
        { area: TEST_AREA },
        makeSeededRandom(seed),
      );

      expect(state.beatDuration).toBeGreaterThanOrEqual(FLAP_MIN_BEAT_SECONDS);
      expect(state.beatDuration).toBeLessThanOrEqual(FLAP_MAX_BEAT_SECONDS);

      let minX = state.pose.x;
      let maxX = state.pose.x;
      let minSquashY = state.pose.squash.y;
      let maxSquashY = state.pose.squash.y;

      for (let i = 0; i < totalSteps; i += 1) {
        const prev = state.pose;
        state = flapMotion.step(state, dt, TEST_AREA);
        const next = state.pose;

        expect(Number.isFinite(next.x)).toBe(true);
        expect(Number.isFinite(next.y)).toBe(true);
        expect(Number.isFinite(next.z)).toBe(true);
        expect(next.x).toBeGreaterThanOrEqual(TEST_AREA.minX - 1e-6);
        expect(next.x).toBeLessThanOrEqual(TEST_AREA.maxX + 1e-6);
        expect(next.y).toBeGreaterThanOrEqual(TEST_AREA.minY - 1e-6);
        expect(next.y).toBeLessThanOrEqual(TEST_AREA.maxY + 1e-6);
        expect(next.z).toBeGreaterThanOrEqual(TEST_AREA.minZ - 1e-6);
        expect(next.z).toBeLessThanOrEqual(TEST_AREA.maxZ + 1e-6);

        expect(Math.abs(next.tilt)).toBeLessThanOrEqual(
          FIFTEEN_DEGREES_RAD + 1e-6,
        );

        const dist = Math.hypot(
          next.x - prev.x,
          next.y - prev.y,
          next.z - prev.z,
        );
        expect(dist).toBeLessThanOrEqual(FLAP_MAX_SPEED * dt + 1e-4);

        expect(Math.abs(next.squash.y - 1)).toBeLessThanOrEqual(0.14 + 1e-6);

        if (next.x < minX) minX = next.x;
        if (next.x > maxX) maxX = next.x;
        if (next.squash.y < minSquashY) minSquashY = next.squash.y;
        if (next.squash.y > maxSquashY) maxSquashY = next.squash.y;
      }

      const widthUsed = (maxX - minX) / areaWidth;
      expect(widthUsed).toBeGreaterThanOrEqual(0.6);

      // Height change stays smoothly within 14%, and the wings visibly beat.
      expect(maxSquashY - minSquashY).toBeLessThanOrEqual(0.14 + 1e-6);
      expect((maxSquashY - minSquashY) / minSquashY).toBeLessThanOrEqual(
        0.14 + 1e-6,
      );
      expect(maxSquashY - minSquashY).toBeGreaterThan(0.05);
    }
  });

  it("gives nearly the same result for one long step as several short steps", () => {
    for (const seed of [7, 42, 999]) {
      const initial = createMotionState(
        "flap",
        { area: TEST_AREA },
        makeSeededRandom(seed),
      );

      const totalDt = 0.6;
      const steps = 30;
      const oneLong = stepMotionState(initial, totalDt, TEST_AREA);
      let manyShort = initial;
      for (let i = 0; i < steps; i += 1) {
        manyShort = stepMotionState(manyShort, totalDt / steps, TEST_AREA);
      }

      expect(Math.abs(oneLong.pose.x - manyShort.pose.x)).toBeLessThan(0.05);
      expect(Math.abs(oneLong.pose.y - manyShort.pose.y)).toBeLessThan(0.05);
      expect(Math.abs(oneLong.pose.z - manyShort.pose.z)).toBeLessThan(0.05);
      expect(Math.abs(oneLong.pose.tilt - manyShort.pose.tilt)).toBeLessThan(
        0.05,
      );
      expect(Math.abs(oneLong.pose.turn - manyShort.pose.turn)).toBeLessThan(
        0.05,
      );
      expect(
        Math.abs(oneLong.pose.squash.y - manyShort.pose.squash.y),
      ).toBeLessThan(0.02);
    }
  });

  it("rises a little during each beat and glides evenly without beating under prefers-reduced-motion", () => {
    const base = flapMotion.create(
      {
        area: TEST_AREA,
        overrides: { x: 0, y: 0.5, heading: 1, bobAmplitude: 0 },
      },
      makeSeededRandom(123),
    );

    // Start at the beginning of a wing beat (beatTime = 0) with no large background curve.
    let beating = { ...base, beatTime: 0, curveAmplitude: 0 };
    const startY = beating.pose.y;
    const beatHalfDuration = beating.beatDuration * 0.42;
    const steps = 30;
    let minBeatSquashY = 1;
    for (let i = 0; i < steps; i += 1) {
      beating = flapMotion.step(
        beating,
        beatHalfDuration / steps,
        TEST_AREA,
      );
      if (beating.pose.squash.y < minBeatSquashY) {
        minBeatSquashY = beating.pose.squash.y;
      }
    }
    // Rises during the beat and wings beat smoothly.
    expect(beating.pose.y).toBeGreaterThan(startY + 0.05);
    expect(minBeatSquashY).toBeLessThan(0.95);

    // During the glide portion, wings stay extended at height 1.
    let gliding = beating;
    const glideDt = (gliding.beatDuration * 0.5) / 20;
    for (let i = 0; i < 20; i += 1) {
      gliding = flapMotion.step(gliding, glideDt, TEST_AREA);
      expect(gliding.pose.squash.y).toBeCloseTo(1, 5);
    }

    // Under prefers-reduced-motion: even glide without beating, tilt, or wave.
    let reduced = base;
    const startX = reduced.pose.x;
    for (let i = 0; i < 60; i += 1) {
      reduced = flapMotion.step(reduced, 0.05, TEST_AREA, {
        reducedMotion: true,
      });
      expect(reduced.pose.squash).toEqual({ x: 1, y: 1 });
      expect(reduced.pose.tilt).toBe(0);
      expect(reduced.pose.bodyWave.amplitude).toBe(0);
    }
    expect(Math.abs(reduced.pose.x - startX)).toBeGreaterThan(0.2);
  });

  it("resolves ?motion=flap query override cleanly", () => {
    expect(readMotionQuery("?motion=flap")).toBe("flap");
    expect(
      resolveMotionKind({
        queryMotion: readMotionQuery("?test=1&motion=flap"),
        templateMotion: "swim",
        themeMotion: "swim",
      }),
    ).toBe("flap");
  });
});
