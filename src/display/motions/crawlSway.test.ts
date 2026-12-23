import { describe, expect, it } from "vitest";
import {
  chooserGridSize,
  resolveTemplateCardName,
} from "../../color/fishChooser";
import { themeManifestSchema } from "../../shared/types";
import { bodyWave, bodyWaveCoordinate } from "../bodyWave";
import {
  createTankAnimal,
  projectAnimalScreenBox,
  stepTankAnimals,
  type TankAnimalState,
  type TankEnvironment,
} from "../tankMotion";
import { FLOOR_MAX_HEIGHT_FRACTION } from "../water/types";
import {
  CRAWL_MAX_SPEED,
  CRAWL_MAX_SQUASH,
  CRAWL_MIN_SPEED,
  crawlMotion,
} from "./crawl";
import {
  SWAY_MAX_GLIDE_DISTANCE,
  SWAY_MAX_SPEED,
  SWAY_MIN_DUCK_SCALE_Y,
  swayMotion,
} from "./sway";
import type { MotionArea } from "./types";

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

function rectsOverlap(
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
): boolean {
  return (
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  );
}

describe("crawl motion — AC2 (2-minute invariants, turns, squash, reduced motion)", () => {
  it("stays on the floor, respects speed and <= 6 % squash, turns gently, and never stops for good over 2 minutes", () => {
    const dt = 1 / 30;
    const totalSeconds = 120;
    const totalSteps = Math.round(totalSeconds / dt);
    const windowSeconds = 15;
    const windowCount = totalSeconds / windowSeconds;

    for (const seed of [17, 42, 99]) {
      let state = crawlMotion.create(
        { area: TEST_AREA, overrides: { y: 2.8 } },
        makeSeededRandom(seed),
      );
      expect(crawlMotion.staysOnFloor).toBe(true);
      expect(state.crawlSpeed).toBeGreaterThanOrEqual(CRAWL_MIN_SPEED);
      expect(state.crawlSpeed).toBeLessThanOrEqual(CRAWL_MAX_SPEED);

      const windowTravel = new Float64Array(windowCount);
      const seenHeadings = new Set<1 | -1>();
      let sawIntermediateTurn = false;
      let sawSquashChange = false;

      for (let step = 0; step < totalSteps; step += 1) {
        const prev = state.pose;
        state = crawlMotion.step(state, dt, TEST_AREA);
        const next = state.pose;

        expect(next.y).toBe(TEST_AREA.floorY);
        expect(next.x).toBeGreaterThanOrEqual(TEST_AREA.minX - 1e-6);
        expect(next.x).toBeLessThanOrEqual(TEST_AREA.maxX + 1e-6);
        expect(next.z).toBeGreaterThanOrEqual(TEST_AREA.minZ - 1e-6);
        expect(next.z).toBeLessThanOrEqual(TEST_AREA.maxZ + 1e-6);
        expect(next.anchorBottom).toBe(true);
        expect(next.tilt).toBe(0);

        expect(Math.abs(next.squash.x - 1)).toBeLessThanOrEqual(
          CRAWL_MAX_SQUASH + 1e-6,
        );
        expect(Math.abs(next.squash.y - 1)).toBeLessThanOrEqual(
          CRAWL_MAX_SQUASH + 1e-6,
        );
        if (Math.abs(next.squash.x - 1) > 0.01) {
          sawSquashChange = true;
        }

        const dist = Math.hypot(
          next.x - prev.x,
          next.y - prev.y,
          next.z - prev.z,
        );
        expect(dist).toBeLessThanOrEqual(CRAWL_MAX_SPEED * dt + 1e-4);

        seenHeadings.add(next.heading);
        if (Math.abs(next.turn) < 0.85) {
          sawIntermediateTurn = true;
        }

        const wIdx = Math.min(
          windowCount - 1,
          Math.floor((step * dt) / windowSeconds),
        );
        windowTravel[wIdx] += dist;
      }

      for (let w = 0; w < windowCount; w += 1) {
        expect(windowTravel[w], `seed ${seed} window ${w}`).toBeGreaterThan(
          0.5,
        );
      }
      expect(sawSquashChange).toBe(true);
      expect(seenHeadings.has(1)).toBe(true);
      expect(seenHeadings.has(-1)).toBe(true);
      expect(sawIntermediateTurn).toBe(true);
    }
  });

  it("gives nearly the same result for one long step as several short steps", () => {
    for (const seed of [12, 345, 9001]) {
      const initial = crawlMotion.create(
        { area: TEST_AREA },
        makeSeededRandom(seed),
      );
      const totalDt = 0.6;
      const steps = 30;

      const oneLong = crawlMotion.step(initial, totalDt, TEST_AREA);
      let manyShort = initial;
      for (let i = 0; i < steps; i += 1) {
        manyShort = crawlMotion.step(manyShort, totalDt / steps, TEST_AREA);
      }

      expect(Math.abs(oneLong.pose.x - manyShort.pose.x)).toBeLessThan(0.02);
      expect(Math.abs(oneLong.pose.y - manyShort.pose.y)).toBeLessThan(1e-6);
      expect(Math.abs(oneLong.pose.z - manyShort.pose.z)).toBeLessThan(1e-6);
      expect(Math.abs(oneLong.pose.turn - manyShort.pose.turn)).toBeLessThan(
        0.02,
      );
    }
  });

  it("moves slowly and evenly without squashing under prefers-reduced-motion", () => {
    let state = crawlMotion.create(
      { area: TEST_AREA, overrides: { x: 0, heading: 1 } },
      makeSeededRandom(55),
    );
    const startX = state.pose.x;

    for (let i = 0; i < 60; i += 1) {
      state = crawlMotion.step(state, 0.1, TEST_AREA, { reducedMotion: true });
      expect(state.pose.y).toBe(TEST_AREA.floorY);
      expect(state.pose.squash).toEqual({ x: 1, y: 1 });
      expect(state.pose.tilt).toBe(0);
      expect(state.pose.bodyWave.amplitude).toBe(0);
    }

    expect(state.pose.x).toBeGreaterThan(startX + 0.3);
  });
});

describe("sway motion — AC2 (2-minute invariants, bottom-fixed sway/duck, QR exit <= 6s)", () => {
  it("stays on the floor, respects max speed, ducks >= 55 %, glides <= 1.5 u, never mirrors, and never stops for good over 2 minutes", () => {
    const dt = 1 / 30;
    const totalSeconds = 120;
    const totalSteps = Math.round(totalSeconds / dt);
    const windowSeconds = 15;
    const windowCount = totalSeconds / windowSeconds;

    for (const seed of [19, 88, 2026]) {
      let state = swayMotion.create(
        { area: TEST_AREA, overrides: { y: 3.0 } },
        makeSeededRandom(seed),
      );
      expect(swayMotion.staysOnFloor).toBe(true);

      const windowPhaseAdvance = new Float64Array(windowCount);
      let minSquashY = Infinity;
      let totalTravelX = 0;
      let glideCount = 0;
      let glideStartX = state.pose.x;
      let wasGliding = false;

      for (let step = 0; step < totalSteps; step += 1) {
        const prev = state.pose;
        const prevPhase = prev.bodyWave.phase;
        state = swayMotion.step(state, dt, TEST_AREA);
        const next = state.pose;

        expect(next.y).toBe(TEST_AREA.floorY);
        expect(next.x).toBeGreaterThanOrEqual(TEST_AREA.minX - 1e-6);
        expect(next.x).toBeLessThanOrEqual(TEST_AREA.maxX + 1e-6);
        expect(next.z).toBeGreaterThanOrEqual(TEST_AREA.minZ - 1e-6);
        expect(next.z).toBeLessThanOrEqual(TEST_AREA.maxZ + 1e-6);
        expect(next.turn).toBe(1);
        expect(next.tilt).toBe(0);
        expect(next.anchorBottom).toBe(true);
        expect(next.bodyWave.anchorBottom).toBe(true);

        expect(next.squash.y).toBeGreaterThanOrEqual(
          SWAY_MIN_DUCK_SCALE_Y - 1e-6,
        );
        expect(next.squash.y).toBeLessThanOrEqual(1 + 1e-6);
        minSquashY = Math.min(minSquashY, next.squash.y);

        const dist = Math.hypot(
          next.x - prev.x,
          next.y - prev.y,
          next.z - prev.z,
        );
        expect(dist).toBeLessThanOrEqual(SWAY_MAX_SPEED * dt + 1e-4);
        totalTravelX += Math.abs(next.x - prev.x);

        if (state.mode === "glide" && !wasGliding) {
          wasGliding = true;
          glideStartX = prev.x;
        } else if (state.mode !== "glide" && wasGliding) {
          wasGliding = false;
          glideCount += 1;
          expect(Math.abs(prev.x - glideStartX)).toBeLessThanOrEqual(
            SWAY_MAX_GLIDE_DISTANCE + 1e-3,
          );
        }

        const twoPi = Math.PI * 2;
        const dPhase =
          (next.bodyWave.phase - prevPhase + twoPi) % twoPi;
        const wIdx = Math.min(
          windowCount - 1,
          Math.floor((step * dt) / windowSeconds),
        );
        windowPhaseAdvance[wIdx] += dPhase;
      }

      // Keeps swaying throughout every 15s window and ducks/glides multiple times.
      for (let w = 0; w < windowCount; w += 1) {
        expect(windowPhaseAdvance[w]).toBeGreaterThan(10);
      }
      expect(minSquashY).toBeCloseTo(SWAY_MIN_DUCK_SCALE_Y, 2);
      expect(glideCount).toBeGreaterThanOrEqual(2);
      expect(totalTravelX).toBeGreaterThan(1.0);
    }
  });

  it("gives nearly the same result for one long step as several short steps", () => {
    for (const seed of [7, 123, 888]) {
      const initial = swayMotion.create(
        { area: TEST_AREA },
        makeSeededRandom(seed),
      );
      const totalDt = 0.6;
      const steps = 30;

      const oneLong = swayMotion.step(initial, totalDt, TEST_AREA);
      let manyShort = initial;
      for (let i = 0; i < steps; i += 1) {
        manyShort = swayMotion.step(manyShort, totalDt / steps, TEST_AREA);
      }

      expect(Math.abs(oneLong.pose.x - manyShort.pose.x)).toBeLessThan(1e-4);
      expect(Math.abs(oneLong.pose.y - manyShort.pose.y)).toBeLessThan(1e-6);
      expect(Math.abs(oneLong.pose.z - manyShort.pose.z)).toBeLessThan(1e-6);
      expect(
        Math.abs(oneLong.pose.squash.y - manyShort.pose.squash.y),
      ).toBeLessThan(1e-4);
      expect(oneLong.pose.turn).toBe(1);
    }
  });

  it("keeps its bottom still while the top sways and stays bottom-anchored while ducking", () => {
    const width = 3.2;
    const height = 3.68;
    const bend = 0.25;

    // Bottom of mesh is y = -height/2 -> s = 0 (strictly still).
    const sBottom = bodyWaveCoordinate(
      "y",
      0,
      -height / 2,
      width,
      height,
      1,
      "bottom",
    );
    const sMid = bodyWaveCoordinate("y", 0, 0, width, height, 1, "bottom");
    const sTop = bodyWaveCoordinate(
      "y",
      0,
      height / 2,
      width,
      height,
      1,
      "bottom",
    );

    expect(sBottom).toBe(0);
    expect(sMid).toBeCloseTo(0.5, 6);
    expect(sTop).toBe(1);

    let state = swayMotion.create(
      { area: TEST_AREA, overrides: { x: 0 } },
      makeSeededRandom(31),
    );
    let maxTopDisplacement = 0;
    const expectedBottomY = TEST_AREA.floorY - 0.5 * height;

    for (let i = 0; i < 60 * 30; i += 1) {
      state = swayMotion.step(state, 1 / 30, TEST_AREA);
      const { phase, amplitude } = state.pose.bodyWave;

      const bottomWave = bodyWave(sBottom, 0, bend * amplitude, 1, phase);
      const topWave = bodyWave(sTop, 0, bend * amplitude, 1, phase);
      expect(bottomWave).toBe(0);
      maxTopDisplacement = Math.max(maxTopDisplacement, Math.abs(topWave));

      // Verify bottom-anchored squash formula keeps the bottom edge strictly fixed.
      const meshY = state.pose.y - 0.5 * height * (1 - state.pose.squash.y);
      const visualBottomY = meshY - 0.5 * height * state.pose.squash.y;
      expect(visualBottomY).toBeCloseTo(expectedBottomY, 10);
    }

    expect(maxTopDisplacement).toBeGreaterThan(bend * 0.9);
  });

  it("leaves the QR card area within 6 seconds (front, back, and under prefers-reduced-motion)", () => {
    const cases: Array<{
      readonly label: string;
      readonly z: number;
      readonly x: number;
      readonly reducedMotion: boolean;
    }> = [
      { label: "front normal", z: 1.8, x: 4.8, reducedMotion: false },
      { label: "back normal", z: -4.0, x: 8.2, reducedMotion: false },
      { label: "front reduced motion", z: 1.8, x: 4.8, reducedMotion: true },
    ];

    for (const c of cases) {
      const env: TankEnvironment = {
        ...DESKTOP_ENV,
        reducedMotion: c.reducedMotion,
      };
      const animal = createTankAnimal(
        {
          id: `eels-${c.label}`,
          width: 3.2 * 1.15,
          height: 3.2 * 1.15,
          env,
          minSpeed: 0.9,
          maxSpeed: 2.2,
          minBobAmplitude: 0.12,
          maxBobAmplitude: 0.3,
          minBobFrequency: 1.2,
          maxBobFrequency: 2.4,
          motion: "sway",
          overrides: { x: c.x, z: c.z },
        },
        makeSeededRandom(404),
      );

      const qrRect = env.qrRect;
      expect(qrRect).not.toBeNull();
      if (!qrRect) {
        continue;
      }

      const initialBox = projectAnimalScreenBox(
        env,
        animal.pose.x,
        animal.pose.y,
        animal.pose.z,
        animal.width,
        animal.height,
      );
      expect(
        rectsOverlap(initialBox, qrRect),
        `${c.label}: starts inside QR rect`,
      ).toBe(true);

      let animals: TankAnimalState[] = [animal];
      let sawDuck = false;
      let clearAtSeconds: number | null = null;
      const dt = 1 / 30;

      for (let step = 1; step <= 6 * 30; step += 1) {
        animals = stepTankAnimals(animals, dt, env);
        const cur = animals[0];
        if (cur.pose.squash.y < 0.85) {
          sawDuck = true;
        }
        const box = projectAnimalScreenBox(
          env,
          cur.pose.x,
          cur.pose.y,
          cur.pose.z,
          cur.width,
          cur.height,
        );
        if (!rectsOverlap(box, qrRect)) {
          clearAtSeconds = step * dt;
          break;
        }
      }

      expect(sawDuck, `${c.label}: ducked immediately`).toBe(true);
      expect(
        clearAtSeconds,
        `${c.label}: cleared QR card within 6 seconds`,
      ).not.toBeNull();
      expect(clearAtSeconds ?? 999).toBeLessThanOrEqual(6.0);
    }
  });

  it("under prefers-reduced-motion keeps only a small slow sway and never ducks when clear of QR", () => {
    let state = swayMotion.create(
      { area: TEST_AREA, overrides: { x: -2.0 } },
      makeSeededRandom(77),
    );
    const startX = state.pose.x;
    const startPhase = state.pose.bodyWave.phase;

    for (let i = 0; i < 120 * 10; i += 1) {
      state = swayMotion.step(state, 0.1, TEST_AREA, { reducedMotion: true });
      expect(state.pose.x).toBe(startX);
      expect(state.pose.squash).toEqual({ x: 1, y: 1 });
      expect(state.pose.bodyWave.amplitude).toBeGreaterThan(0);
      expect(state.pose.bodyWave.amplitude).toBeLessThan(0.5);
    }

    expect(state.pose.bodyWave.phase).not.toBe(startPhase);
  });
});

describe("chooser grid sizing, template names, and theme schema", () => {
  it("computes square grid dimensions cleanly for up to 9, 16, 25, and beyond", () => {
    expect(chooserGridSize(4)).toBe(3);
    expect(chooserGridSize(9)).toBe(3);
    expect(chooserGridSize(10)).toBe(4);
    expect(chooserGridSize(16)).toBe(4);
    expect(chooserGridSize(17)).toBe(5);
    expect(chooserGridSize(25)).toBe(5);
    expect(chooserGridSize(26)).toBe(6);
  });

  it("resolves custom template names and falls back to Fish N", () => {
    const names = { clownfish: "Clownfish", "garden-eels": "Garden eels" };
    expect(resolveTemplateCardName("fish-basic", 0, names)).toBe("Fish 1");
    expect(resolveTemplateCardName("crab", 8, names)).toBe("Fish 9");
    expect(resolveTemplateCardName("clownfish", 9, names)).toBe("Clownfish");
    expect(resolveTemplateCardName("garden-eels", 15, names)).toBe(
      "Garden eels",
    );
  });

  it("validates optional names record in themeManifestSchema", () => {
    const base = {
      name: "aquarium",
      title: "Aquarium",
      background: { top: "#1b7fbd", bottom: "#08294d" },
      maxOnScreen: 40,
      motion: "swim",
      templates: ["fish-basic", "clownfish"],
    };

    expect(
      themeManifestSchema.safeParse({
        ...base,
        names: { clownfish: "Clownfish" },
      }).success,
    ).toBe(true);

    expect(
      themeManifestSchema.safeParse({
        ...base,
        names: { clownfish: "" },
      }).success,
    ).toBe(false);

    expect(
      themeManifestSchema.safeParse({
        ...base,
        names: { "Invalid Key": "Clownfish" },
      }).success,
    ).toBe(false);
  });
});
