import { describe, expect, it, vi } from "vitest";
import { templateMetaSchema } from "../../shared/types";
import { bodyWaveCoordinate } from "../bodyWave";
import { crowdScale } from "../crowd";
import {
  createTankAnimal,
  getTankBoundsAtDepth,
  getTankMotionAreaAtDepth,
  isAnimalInFrontQrArea,
  QR_FRONT_Z,
  stepTankAnimals,
  type TankAnimalState,
  type TankEnvironment,
} from "../tankMotion";
import { FLOOR_MAX_HEIGHT_FRACTION } from "../water/types";
import {
  createMotionState,
  getMotionModule,
  KNOWN_MOTIONS,
  readMotionQuery,
  resolveMotionKind,
  stepMotionState,
  type MotionArea,
  type MotionKind,
} from "./index";
import { evaluateJetSpeed, jetMotion } from "./jet";
import { bobMotion } from "./bob";
import { pulseMotion } from "./pulse";
import { walkMotion } from "./walk";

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

const DESKTOP_ENV: TankEnvironment = {
  viewportWidth: 1280,
  viewportHeight: 720,
  cameraZ: 10,
  cameraFovDeg: 50,
  minDepthZ: -6,
  maxDepthZ: 2,
  viewportMargin: 0.15,
  floorFraction: FLOOR_MAX_HEIGHT_FRACTION,
  qrRect: { left: 1044, top: 447, right: 1264, bottom: 704 },
};

const FIFTEEN_DEGREES_RAD = (15 * Math.PI) / 180;

const ROAMING_MOTIONS: readonly MotionKind[] = KNOWN_MOTIONS.filter(
  (kind) => kind !== "sway",
);

describe("motions — AC1: 2-minute invariants for every kind", () => {
  for (const kind of ROAMING_MOTIONS) {
    it(`${kind}: stays in area, respects max speed, and never stops for good over 2 minutes`, () => {
      const mod = getMotionModule(kind);
      const random = makeSeededRandom(1000 + KNOWN_MOTIONS.indexOf(kind) * 97);
      let state = createMotionState(kind, { area: TEST_AREA }, random);

      const dt = 1 / 30;
      const totalSeconds = 120;
      const totalSteps = Math.round(totalSeconds / dt);
      const windowSeconds = 15;
      const windowCount = totalSeconds / windowSeconds;
      const windowTravel = new Float64Array(windowCount);

      const assertInArea = (x: number, y: number, z: number): void => {
        expect(Number.isFinite(x)).toBe(true);
        expect(Number.isFinite(y)).toBe(true);
        expect(Number.isFinite(z)).toBe(true);
        expect(x).toBeGreaterThanOrEqual(TEST_AREA.minX - 1e-6);
        expect(x).toBeLessThanOrEqual(TEST_AREA.maxX + 1e-6);
        expect(z).toBeGreaterThanOrEqual(TEST_AREA.minZ - 1e-6);
        expect(z).toBeLessThanOrEqual(TEST_AREA.maxZ + 1e-6);
        if (mod.staysOnFloor) {
          expect(y).toBeGreaterThanOrEqual(TEST_AREA.floorY - 1e-6);
          expect(y).toBeLessThanOrEqual(TEST_AREA.floorMaxY + 1e-6);
        } else {
          expect(y).toBeGreaterThanOrEqual(TEST_AREA.minY - 1e-6);
          expect(y).toBeLessThanOrEqual(TEST_AREA.maxY + 1e-6);
        }
      };

      assertInArea(state.pose.x, state.pose.y, state.pose.z);

      for (let step = 0; step < totalSteps; step += 1) {
        const prev = state.pose;
        state = stepMotionState(state, dt, TEST_AREA);
        const next = state.pose;

        assertInArea(next.x, next.y, next.z);
        expect(next.turn).toBeGreaterThanOrEqual(-1);
        expect(next.turn).toBeLessThanOrEqual(1);
        expect(next.squash.x).toBeGreaterThan(0.5);
        expect(next.squash.x).toBeLessThan(1.5);
        expect(next.squash.y).toBeGreaterThan(0.5);
        expect(next.squash.y).toBeLessThan(1.5);

        const dist = Math.hypot(
          next.x - prev.x,
          next.y - prev.y,
          next.z - prev.z,
        );
        expect(dist).toBeLessThanOrEqual(mod.maxSpeed * dt + 1e-4);

        const windowIdx = Math.min(
          windowCount - 1,
          Math.floor((step * dt) / windowSeconds),
        );
        windowTravel[windowIdx] += dist;
      }

      // Must keep moving throughout the full 2 minutes (never stops for good).
      for (let w = 0; w < windowCount; w += 1) {
        expect(
          windowTravel[w],
          `${kind}: travel in 15s window ${w}`,
        ).toBeGreaterThan(0.5);
      }
    });

    it(`${kind}: gives nearly the same result for one long step as several short steps`, () => {
      const seeds = [42, 777, 2026];
      for (const seed of seeds) {
        const initial = createMotionState(
          kind,
          { area: TEST_AREA },
          makeSeededRandom(seed),
        );

        const totalDt = 0.6;
        const steps = 30;
        const smallDt = totalDt / steps;

        const oneLong = stepMotionState(initial, totalDt, TEST_AREA);
        let manyShort = initial;
        for (let i = 0; i < steps; i += 1) {
          manyShort = stepMotionState(manyShort, smallDt, TEST_AREA);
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
      }
    });

    it(`${kind}: is repeatable with injected random, pure, and calm under prefers-reduced-motion`, () => {
      const first = createMotionState(
        kind,
        { area: TEST_AREA },
        makeSeededRandom(555),
      );
      const second = createMotionState(
        kind,
        { area: TEST_AREA },
        makeSeededRandom(555),
      );
      expect(first).toEqual(second);

      const frozenState = Object.freeze(first);
      const frozenArea = Object.freeze({ ...TEST_AREA });
      const snapshot = structuredClone(first);
      const stepped = stepMotionState(frozenState, 0.2, frozenArea);
      expect(stepped).not.toBe(frozenState);
      expect(frozenState).toEqual(snapshot);

      const reduced = stepMotionState(first, 0.5, TEST_AREA, {
        reducedMotion: true,
      });
      expect(reduced.pose.tilt).toBe(0);
      expect(reduced.pose.squash).toEqual({ x: 1, y: 1 });
      expect(reduced.pose.bodyWave.amplitude).toBe(0);
    });
  }
});

describe("motions — AC2: species-specific constraints", () => {
  it("walk never leaves the floor and never turns around over 2 minutes", () => {
    for (const seed of [11, 22, 33]) {
      let state = walkMotion.create(
        {
          area: TEST_AREA,
          // Even an explicit y override above the floor cannot lift a crab off the floor.
          overrides: { y: 2.5 },
        },
        makeSeededRandom(seed),
      );

      let minY = Infinity;
      let maxY = -Infinity;
      const seenHeadings = new Set<1 | -1>();

      const dt = 1 / 30;
      for (let i = 0; i < 120 * 30; i += 1) {
        expect(state.pose.y).toBeGreaterThanOrEqual(TEST_AREA.floorY - 1e-6);
        expect(state.pose.y).toBeLessThanOrEqual(TEST_AREA.floorMaxY + 1e-6);
        expect(state.pose.turn).toBe(1);
        minY = Math.min(minY, state.pose.y);
        maxY = Math.max(maxY, state.pose.y);
        seenHeadings.add(state.pose.heading);
        state = walkMotion.step(state, dt, TEST_AREA);
      }

      // Touches down on the floor during pauses and does tiny hops while running.
      expect(minY).toBeCloseTo(TEST_AREA.floorY, 4);
      expect(maxY).toBeGreaterThan(TEST_AREA.floorY + 0.02);
      expect(maxY).toBeLessThanOrEqual(TEST_AREA.floorMaxY + 1e-6);
      // Walks both directions without ever turning around.
      expect(seenHeadings.has(1)).toBe(true);
      expect(seenHeadings.has(-1)).toBe(true);
    }
  });

  it("pulse and bob never tilt more than 15 degrees", () => {
    const dt = 1 / 30;
    const totalSteps = 120 * 30;

    for (const seed of [101, 202, 303]) {
      let pulse = pulseMotion.create(
        { area: TEST_AREA },
        makeSeededRandom(seed),
      );
      let bob = bobMotion.create({ area: TEST_AREA }, makeSeededRandom(seed));

      for (let i = 0; i < totalSteps; i += 1) {
        expect(Math.abs(pulse.pose.tilt)).toBeLessThanOrEqual(
          FIFTEEN_DEGREES_RAD,
        );
        expect(Math.abs(bob.pose.tilt)).toBeLessThanOrEqual(
          FIFTEEN_DEGREES_RAD,
        );

        pulse = pulseMotion.step(pulse, dt, TEST_AREA);
        bob = bobMotion.step(bob, dt, TEST_AREA);
      }
    }
  });

  it("jet is fastest right after its push and slows down during the glide", () => {
    // 1. Direct analytical check of the jet speed curve.
    const pushDuration = 0.35;
    const glideDuration = 2.5;
    const minGlide = 0.4;
    const peak = 3.2;

    const rightAfterPush = evaluateJetSpeed(
      pushDuration,
      pushDuration,
      glideDuration,
      minGlide,
      peak,
    );
    const midPush = evaluateJetSpeed(
      pushDuration * 0.5,
      pushDuration,
      glideDuration,
      minGlide,
      peak,
    );
    const earlyGlide = evaluateJetSpeed(
      pushDuration + 0.5,
      pushDuration,
      glideDuration,
      minGlide,
      peak,
    );
    const lateGlide = evaluateJetSpeed(
      pushDuration + 2.0,
      pushDuration,
      glideDuration,
      minGlide,
      peak,
    );

    expect(rightAfterPush).toBeCloseTo(peak, 6);
    expect(rightAfterPush).toBeGreaterThan(midPush);
    expect(rightAfterPush).toBeGreaterThan(earlyGlide);
    expect(earlyGlide).toBeGreaterThan(lateGlide);

    // 2. Empirical displacement speed over a full simulated cycle starting at push onset.
    const wideArea: MotionArea = {
      ...TEST_AREA,
      minX: -20,
      maxX: 20,
      minY: -10,
      maxY: 10,
    };
    const base = jetMotion.create(
      { area: wideArea, overrides: { x: 0, y: 0, heading: 1 } },
      makeSeededRandom(42),
    );
    let state = { ...base, cycleTime: 0 };

    const dt = 0.02;
    const totalCycle = state.pushDuration + state.glideDuration;
    let peakSampleSpeed = 0;
    let peakSampleTime = 0;
    let postPushSum = 0;
    let postPushCount = 0;
    let lateGlideSum = 0;
    let lateGlideCount = 0;

    for (let t = 0; t < totalCycle - dt; t += dt) {
      const prev = state.pose;
      state = jetMotion.step(state, dt, wideArea);
      const speed = Math.hypot(
        state.pose.x - prev.x,
        state.pose.y - prev.y,
      ) / dt;
      const midT = t + dt * 0.5;

      if (speed > peakSampleSpeed) {
        peakSampleSpeed = speed;
        peakSampleTime = midT;
      }
      if (midT >= base.pushDuration && midT <= base.pushDuration + 0.3) {
        postPushSum += speed;
        postPushCount += 1;
      }
      if (midT >= base.pushDuration + 1.2 && midT <= totalCycle - 0.1) {
        lateGlideSum += speed;
        lateGlideCount += 1;
      }
    }

    // Peak speed occurs right around push completion (within 0.1s).
    expect(Math.abs(peakSampleTime - base.pushDuration)).toBeLessThanOrEqual(
      0.1,
    );
    expect(postPushCount).toBeGreaterThan(0);
    expect(lateGlideCount).toBeGreaterThan(0);
    expect(postPushSum / postPushCount).toBeGreaterThan(
      (lateGlideSum / lateGlideCount) * 2,
    );
  });
});

describe("motions — AC3: defaults, unknown fallback, facing/swimAxis, and tank integration", () => {
  it("template without motion resolves to theme motion and moves identically to before", () => {
    const warn = vi.fn();
    expect(
      resolveMotionKind({ templateMotion: undefined, themeMotion: "swim" }, warn),
    ).toBe("swim");
    expect(warn).not.toHaveBeenCalled();

    const metaWithoutMotion = templateMetaSchema.parse({
      facing: "right",
      swimAxis: "x",
      baseSize: 1,
      bend: 0.25,
    });
    expect(metaWithoutMotion.motion).toBeUndefined();

    const resolvedMotion = resolveMotionKind(
      { templateMotion: metaWithoutMotion.motion, themeMotion: "swim" },
      warn,
    );
    expect(resolvedMotion).toBe("swim");
    expect(warn).not.toHaveBeenCalled();

    const baseline = createTankAnimal(
      {
        id: "fish-default",
        width: 3.2,
        height: 2.3,
        env: DESKTOP_ENV,
        minSpeed: 0.9,
        maxSpeed: 2.2,
        minBobAmplitude: 0.12,
        maxBobAmplitude: 0.3,
        minBobFrequency: 1.2,
        maxBobFrequency: 2.4,
      },
      makeSeededRandom(1234),
    );
    const withResolved = createTankAnimal(
      {
        id: "fish-default",
        width: 3.2,
        height: 2.3,
        env: DESKTOP_ENV,
        minSpeed: 0.9,
        maxSpeed: 2.2,
        minBobAmplitude: 0.12,
        maxBobAmplitude: 0.3,
        minBobFrequency: 1.2,
        maxBobFrequency: 2.4,
        motion: resolvedMotion,
      },
      makeSeededRandom(1234),
    );

    let a: TankAnimalState[] = [baseline];
    let b: TankAnimalState[] = [withResolved];
    for (let i = 0; i < 600; i += 1) {
      a = stepTankAnimals(a, 0.05, DESKTOP_ENV);
      b = stepTankAnimals(b, 0.05, DESKTOP_ENV);
    }

    expect(b[0].swimmer).toEqual(a[0].swimmer);
    expect(b[0].pose.x).toBe(a[0].swimmer.x);
    expect(b[0].pose.y).toBe(a[0].swimmer.y);
    expect(b[0].pose.z).toBe(a[0].swimmer.z);
    expect(b[0].pose.turn).toBe(a[0].swimmer.turn);
    expect(b[0].pose.tilt).toBe(0);
    expect(b[0].pose.squash).toEqual({ x: 1, y: 1 });
  });

  it("unknown motion falls back to swim with one console.warn, and ?motion= overrides template motion", () => {
    const warn = vi.fn();
    expect(
      resolveMotionKind(
        { templateMotion: "teleport", themeMotion: "swim" },
        warn,
      ),
    ).toBe("swim");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("teleport");

    const queryWarn = vi.fn();
    expect(readMotionQuery("?motion=pulse")).toBe("pulse");
    expect(readMotionQuery("?test=1&motion=walk")).toBe("walk");
    expect(readMotionQuery("?test=1")).toBeNull();
    expect(
      resolveMotionKind(
        {
          queryMotion: readMotionQuery("?motion=pulse"),
          templateMotion: "walk",
          themeMotion: "swim",
        },
        queryWarn,
      ),
    ).toBe("pulse");
    expect(queryWarn).not.toHaveBeenCalled();

    expect(
      resolveMotionKind(
        {
          queryMotion: readMotionQuery("?motion=unknown-dance"),
          templateMotion: "pulse",
          themeMotion: "swim",
        },
        queryWarn,
      ),
    ).toBe("swim");
    expect(queryWarn).toHaveBeenCalledTimes(1);
  });

  it("templateMetaSchema accepts facing: 'front' and optional motion", () => {
    const parsed = templateMetaSchema.parse({
      facing: "front",
      swimAxis: "y",
      baseSize: 1.1,
      bend: 0.3,
      motion: "pulse",
    });
    expect(parsed.facing).toBe("front");
    expect(parsed.swimAxis).toBe("y");
    expect(parsed.motion).toBe("pulse");
  });

  it("bodyWaveCoordinate bends nose-to-tail for swimAxis 'x' and top-to-bottom for swimAxis 'y'", () => {
    // swimAxis: "x", facing right (nose at +width/2, tail at -width/2)
    expect(bodyWaveCoordinate("x", 2, 0, 4, 2, 1)).toBeCloseTo(0, 6);
    expect(bodyWaveCoordinate("x", 0, 0, 4, 2, 1)).toBeCloseTo(0.5, 6);
    expect(bodyWaveCoordinate("x", -2, 0, 4, 2, 1)).toBeCloseTo(1, 6);

    // swimAxis: "x", facing left (nose at -width/2, tail at +width/2)
    expect(bodyWaveCoordinate("x", -2, 0, 4, 2, -1)).toBeCloseTo(0, 6);
    expect(bodyWaveCoordinate("x", 2, 0, 4, 2, -1)).toBeCloseTo(1, 6);

    // swimAxis: "y", top at +height/2 (s=0), bottom at -height/2 (s=1)
    expect(bodyWaveCoordinate("y", 0, 1.5, 2, 3, 1)).toBeCloseTo(0, 6);
    expect(bodyWaveCoordinate("y", 0, 0, 2, 3, 1)).toBeCloseTo(0.5, 6);
    expect(bodyWaveCoordinate("y", 0, -1.5, 2, 3, 1)).toBeCloseTo(1, 6);
  });

  it("spreading and front QR avoidance work for every motion kind, and walk stays on the floor", () => {
    const kindsToCheck: readonly MotionKind[] = [
      "pulse",
      "jet",
      "paddle",
      "flap",
      "bob",
      "walk",
      "crawl",
      "sway",
    ];
    const dt = 1 / 30;
    const totalSteps = 60 * 30;

    for (const kind of kindsToCheck) {
      const random = makeSeededRandom(400 + kindsToCheck.indexOf(kind) * 53);
      const count = 18;
      const scale = crowdScale(count);
      const size = 3.2 * scale;
      let animals: TankAnimalState[] = [];

      for (let i = 0; i < count; i += 1) {
        const forceInQr = i < 4;
        animals.push(
          createTankAnimal(
            {
              id: `${kind}-${i}`,
              width: size,
              height: size * 0.72,
              env: DESKTOP_ENV,
              minSpeed: 0.9,
              maxSpeed: 2.2,
              minBobAmplitude: 0.12,
              maxBobAmplitude: 0.3,
              minBobFrequency: 1.2,
              maxBobFrequency: 2.4,
              motion: kind,
              existingAnimals: animals,
              overrides: forceInQr
                ? { x: 4.8, y: -1.6, z: 2.0, heading: 1 }
                : undefined,
            },
            random,
          ),
        );
      }

      const qrStreak = new Float64Array(count);
      const maxQrStreak = new Float64Array(count);
      const thirdTotals = [0, 0, 0];

      for (let step = 0; step < totalSteps; step += 1) {
        animals = stepTankAnimals(animals, dt, DESKTOP_ENV);
        const stepThirds = [0, 0, 0];

        for (let i = 0; i < count; i += 1) {
          const a = animals[i];
          const inQr = isAnimalInFrontQrArea(
            DESKTOP_ENV,
            {
              x: a.pose.x,
              y: a.pose.y,
              z: a.pose.z,
              width: a.width,
              height: a.height,
            },
            QR_FRONT_Z,
          );
          if (inQr) {
            qrStreak[i] += dt;
            if (qrStreak[i] > maxQrStreak[i]) {
              maxQrStreak[i] = qrStreak[i];
            }
          } else {
            qrStreak[i] = 0;
          }

          if (kind === "walk") {
            const area = getTankMotionAreaAtDepth(
              DESKTOP_ENV,
              a.pose.z,
              a.width,
              a.height,
            );
            expect(a.pose.y).toBeGreaterThanOrEqual(area.floorY - 1e-5);
            expect(a.pose.y).toBeLessThanOrEqual(area.floorMaxY + 1e-5);
            expect(a.pose.turn).toBe(1);
          }

          const bounds = getTankBoundsAtDepth(
            DESKTOP_ENV,
            a.pose.z,
            a.width,
            a.height,
          );
          const spanX = Math.max(0.001, bounds.maxX - bounds.minX);
          const u = Math.max(
            0,
            Math.min(1, (a.pose.x - bounds.minX) / spanX),
          );
          const third = u < 1 / 3 ? 0 : u < 2 / 3 ? 1 : 2;
          stepThirds[third] += 1;
        }

        thirdTotals[0] += stepThirds[0] / count;
        thirdTotals[1] += stepThirds[1] / count;
        thirdTotals[2] += stepThirds[2] / count;
      }

      expect(
        Math.max(...maxQrStreak),
        `${kind}: worst continuous front-QR streak`,
      ).toBeLessThanOrEqual(2.0);
      for (let t = 0; t < 3; t += 1) {
        expect(
          thirdTotals[t] / totalSteps,
          `${kind}: average share in width third ${t}`,
        ).toBeLessThanOrEqual(0.6);
      }
    }
  });
});
