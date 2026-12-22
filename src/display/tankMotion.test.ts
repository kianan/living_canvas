import { describe, expect, it } from "vitest";
import { crowdScale } from "./crowd";
import {
  createTankAnimal,
  getTankBoundsAtDepth,
  isAnimalInFrontQrArea,
  QR_FRONT_Z,
  stepTankAnimals,
  type TankAnimalState,
  type TankEnvironment,
} from "./tankMotion";
import { FLOOR_MAX_HEIGHT_FRACTION } from "./water/types";

function makeSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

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

function spawnCrowd(
  count: number,
  env: Readonly<TankEnvironment>,
  random: () => number,
  overridesFn?: (index: number) => {
    readonly x?: number;
    readonly y?: number;
    readonly z?: number;
    readonly heading?: 1 | -1;
  },
): TankAnimalState[] {
  const scale = crowdScale(count);
  const size = 3.2 * scale;
  const animals: TankAnimalState[] = [];

  for (let i = 0; i < count; i += 1) {
    animals.push(
      createTankAnimal(
        {
          id: `animal-${i}`,
          width: size,
          height: size * 0.72,
          env,
          minSpeed: 0.9,
          maxSpeed: 2.2,
          minBobAmplitude: 0.12,
          maxBobAmplitude: 0.3,
          minBobFrequency: 1.2,
          maxBobFrequency: 2.4,
          existingAnimals: animals,
          overrides: overridesFn?.(i),
        },
        random,
      ),
    );
  }
  return animals;
}

describe("tankMotion", () => {
  it("drifts smoothly in depth within [minDepthZ, maxDepthZ] and keeps animals off the sandy floor", () => {
    const random = makeSeededRandom(17);
    let animals = spawnCrowd(6, DESKTOP_ENV, random);
    const initialZs = animals.map((a) => a.swimmer.z);
    const minZs = [...initialZs];
    const maxZs = [...initialZs];

    const dt = 0.05;
    for (let step = 0; step < 300; step += 1) {
      animals = stepTankAnimals(animals, dt, DESKTOP_ENV);
      for (let i = 0; i < animals.length; i += 1) {
        const a = animals[i];
        expect(a.swimmer.z).toBeGreaterThanOrEqual(DESKTOP_ENV.minDepthZ);
        expect(a.swimmer.z).toBeLessThanOrEqual(DESKTOP_ENV.maxDepthZ);

        minZs[i] = Math.min(minZs[i], a.swimmer.z);
        maxZs[i] = Math.max(maxZs[i], a.swimmer.z);

        // Animal bottom edge stays above the bottom 12 % sandy floor.
        const distance = DESKTOP_ENV.cameraZ - a.swimmer.z;
        const halfH =
          distance * Math.tan((DESKTOP_ENV.cameraFovDeg * Math.PI) / 360);
        const floorTopY = -halfH + 2 * halfH * DESKTOP_ENV.floorFraction;
        expect(a.swimmer.y - a.height / 2).toBeGreaterThanOrEqual(
          floorTopY - 1e-6,
        );
      }
    }

    // Confirm animals genuinely drift in depth over 15 seconds.
    const movedInDepth = animals.filter((_, i) => maxZs[i] - minZs[i] > 0.25);
    expect(movedInDepth.length).toBe(animals.length);
  });

  it("AC1: over a simulated minute with 30 animals, none stays in the front QR area > 2 s and no width third averages > 60 %", () => {
    const scenarios: Array<{
      readonly name: string;
      readonly animals: TankAnimalState[];
    }> = [
      {
        name: "normal random spawn",
        animals: spawnCrowd(30, DESKTOP_ENV, makeSeededRandom(2026)),
      },
      {
        name: "clustered left + forced front-QR starts",
        animals: spawnCrowd(30, DESKTOP_ENV, makeSeededRandom(99), (i) => {
          if (i < 6) {
            // Deliberately drop 6 animals right inside the bottom-right QR card at the front!
            return { x: 4.9, y: -1.7, z: 2.0, heading: 1 };
          }
          // Bunch the remaining 24 animals into the left third, heading left.
          return { x: i % 2 === 0 ? -6.5 : -3.0, heading: -1 };
        }),
      },
    ];

    const dt = 1 / 30;
    const totalSeconds = 60;
    const totalSteps = Math.round(totalSeconds / dt);

    for (const scenario of scenarios) {
      let animals = scenario.animals;
      const qrStreakSeconds = new Float64Array(animals.length);
      const maxQrStreakSeconds = new Float64Array(animals.length);
      const thirdTotals = [0, 0, 0];

      for (let step = 0; step < totalSteps; step += 1) {
        animals = stepTankAnimals(animals, dt, DESKTOP_ENV);

        const stepThirds = [0, 0, 0];
        for (let i = 0; i < animals.length; i += 1) {
          const a = animals[i];
          const inQr = isAnimalInFrontQrArea(
            DESKTOP_ENV,
            {
              x: a.swimmer.x,
              y: a.swimmer.y,
              z: a.swimmer.z,
              width: a.width,
              height: a.height,
            },
            QR_FRONT_Z,
          );

          if (inQr) {
            qrStreakSeconds[i] += dt;
            if (qrStreakSeconds[i] > maxQrStreakSeconds[i]) {
              maxQrStreakSeconds[i] = qrStreakSeconds[i];
            }
          } else {
            qrStreakSeconds[i] = 0;
          }

          const bounds = getTankBoundsAtDepth(
            DESKTOP_ENV,
            a.swimmer.z,
            a.width,
            a.height,
          );
          const spanX = Math.max(0.001, bounds.maxX - bounds.minX);
          const u = Math.max(0, Math.min(1, (a.swimmer.x - bounds.minX) / spanX));
          const third = u < 1 / 3 ? 0 : u < 2 / 3 ? 1 : 2;
          stepThirds[third] += 1;
        }

        thirdTotals[0] += stepThirds[0] / animals.length;
        thirdTotals[1] += stepThirds[1] / animals.length;
        thirdTotals[2] += stepThirds[2] / animals.length;
      }

      const worstQrStreak = Math.max(...maxQrStreakSeconds);
      expect(
        worstQrStreak,
        `${scenario.name}: worst continuous front-QR streak`,
      ).toBeLessThanOrEqual(2.0);

      for (let t = 0; t < 3; t += 1) {
        const avgShare = thirdTotals[t] / totalSteps;
        expect(
          avgShare,
          `${scenario.name}: average share in width third ${t}`,
        ).toBeLessThanOrEqual(0.6);
      }
    }
  });

  it("gives nearly the same result for one long step as several short steps", () => {
    const initial = spawnCrowd(10, DESKTOP_ENV, makeSeededRandom(314));
    const totalDt = 0.6;

    const oneLong = stepTankAnimals(initial, totalDt, DESKTOP_ENV);
    let manyShort = initial;
    for (let i = 0; i < 12; i += 1) {
      manyShort = stepTankAnimals(manyShort, totalDt / 12, DESKTOP_ENV);
    }

    for (let i = 0; i < initial.length; i += 1) {
      expect(oneLong[i].swimmer.x).toBeCloseTo(manyShort[i].swimmer.x, 4);
      expect(oneLong[i].swimmer.y).toBeCloseTo(manyShort[i].swimmer.y, 4);
      expect(oneLong[i].swimmer.z).toBeCloseTo(manyShort[i].swimmer.z, 4);
      expect(oneLong[i].swimmer.heading).toBe(manyShort[i].swimmer.heading);
    }
  });

  it("is repeatable with an injected random function and calm under prefers-reduced-motion", () => {
    const a = spawnCrowd(5, DESKTOP_ENV, makeSeededRandom(888));
    const b = spawnCrowd(5, DESKTOP_ENV, makeSeededRandom(888));
    expect(a).toEqual(b);

    const reducedEnv: TankEnvironment = { ...DESKTOP_ENV, reducedMotion: true };
    const normalAfter = stepTankAnimals(a, 1.0, DESKTOP_ENV);
    const reducedAfter = stepTankAnimals(a, 1.0, reducedEnv);

    const normalTravel = Math.abs(normalAfter[0].swimmer.x - a[0].swimmer.x);
    const reducedTravel = Math.abs(reducedAfter[0].swimmer.x - a[0].swimmer.x);
    expect(reducedTravel).toBeGreaterThan(0);
    expect(reducedTravel).toBeLessThan(normalTravel);
  });
});
