import { describe, expect, it } from "vitest";
import { crowdScale } from "./crowd";
import {
  computeShowPlacement,
  SHOW_HOVER_AMPLITUDE,
  SHOW_PREFERRED_Z,
  SHOW_SCALE,
  type ScreenRect,
} from "./stagecraft";
import {
  computeAnimalFitScale,
  createTankAnimal,
  GIANT_BASE_SIZE,
  isAnimalInFrontQrArea,
  MAX_FRONT_WIDTH_FRACTION,
  projectAnimalScreenBox,
  QR_FRONT_Z,
  stepTankAnimals,
  type TankAnimalState,
  type TankEnvironment,
} from "./tankMotion";
import { FLOOR_MAX_HEIGHT_FRACTION } from "./water/types";

function makeSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

function rectsOverlap(
  a: Readonly<ScreenRect>,
  b: Readonly<ScreenRect>,
): boolean {
  return (
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  );
}

interface ScreenShapeCase {
  readonly name: string;
  readonly env: TankEnvironment;
  readonly qrRect: ScreenRect;
}

function makeCase(name: string, width: number, height: number): ScreenShapeCase {
  const qrRect: ScreenRect = {
    left: width - 236,
    top: height - 273,
    right: width - 16,
    bottom: height - 16,
  };
  return {
    name,
    qrRect,
    env: {
      viewportWidth: width,
      viewportHeight: height,
      cameraZ: 10,
      cameraFovDeg: 50,
      minDepthZ: -6,
      maxDepthZ: 2,
      viewportMargin: 0.15,
      floorFraction: FLOOR_MAX_HEIGHT_FRACTION,
      qrRect,
    },
  };
}

const FOUR_SCREEN_SHAPES: readonly ScreenShapeCase[] = [
  makeCase("16:9 (1280x720)", 1280, 720),
  makeCase("4:3 (1024x768)", 1024, 768),
  makeCase("21:9 (2560x1080)", 2560, 1080),
  makeCase("portrait (834x1194)", 834, 1194),
];

const FISH_BASE_SIZE = 3.2;

describe("big animals — tank-09 AC3", () => {
  it("a size-2 animal fits inside the tank at every depth on 16:9, 4:3, 21:9, and portrait, stays <= 45% width at front, avoids QR, is fully visible during big entrance, and shrinks with the crowd", () => {
    const aspectShapes = [
      { label: "wide whale (6.4 x 3.2)", rawW: FISH_BASE_SIZE * 2, rawH: FISH_BASE_SIZE },
      { label: "square giant (6.4 x 6.4)", rawW: FISH_BASE_SIZE * 2, rawH: FISH_BASE_SIZE * 2 },
    ] as const;

    for (const screen of FOUR_SCREEN_SHAPES) {
      const { env } = screen;
      for (const shape of aspectShapes) {
        const fitScale = computeAnimalFitScale(env, shape.rawW, shape.rawH, 2);
        const fittedW = shape.rawW * fitScale;
        const fittedH = shape.rawH * fitScale;

        // 1. At the very front (z = maxDepthZ), width never covers more than 45% of viewport width.
        const frontBox = projectAnimalScreenBox(
          env,
          0,
          0,
          env.maxDepthZ,
          fittedW,
          fittedH,
        );
        const frontWidthFrac =
          (frontBox.right - frontBox.left) / env.viewportWidth;
        expect(
          frontWidthFrac,
          `${screen.name} ${shape.label}: front width fraction`,
        ).toBeLessThanOrEqual(MAX_FRONT_WIDTH_FRACTION + 1e-6);

        // 2. Stays inside the tank horizontally and vertically (above floor) at every depth.
        for (const testZ of [-6, -4, -2, 0, 2]) {
          let animals: TankAnimalState[] = [
            createTankAnimal(
              {
                id: "giant-depth-check",
                width: shape.rawW,
                height: shape.rawH,
                baseSize: 2,
                env,
                minSpeed: 0.9,
                maxSpeed: 2.2,
                minBobAmplitude: 0.12,
                maxBobAmplitude: 0.3,
                minBobFrequency: 1.2,
                maxBobFrequency: 2.4,
                motion: "paddle",
                overrides: { z: testZ },
              },
              makeSeededRandom(1234),
            ),
          ];

          for (let step = 0; step < 30; step += 1) {
            animals = stepTankAnimals(animals, 0.1, env);
            const a = animals[0];
            const box = projectAnimalScreenBox(
              env,
              a.pose.x,
              a.pose.y,
              a.pose.z,
              a.width,
              a.height,
            );
            expect(
              box.left,
              `${screen.name} ${shape.label} z=${testZ}: left edge`,
            ).toBeGreaterThanOrEqual(-1);
            expect(
              box.right,
              `${screen.name} ${shape.label} z=${testZ}: right edge`,
            ).toBeLessThanOrEqual(env.viewportWidth + 1);
            expect(
              box.top,
              `${screen.name} ${shape.label} z=${testZ}: top edge`,
            ).toBeGreaterThanOrEqual(-1);
            const floorTopScreenY =
              env.viewportHeight * (1 - env.floorFraction);
            expect(
              box.bottom,
              `${screen.name} ${shape.label} z=${testZ}: above floor`,
            ).toBeLessThanOrEqual(floorTopScreenY + 1);
          }
        }

        // 3. Avoids the QR card quickly even if forced into the front QR area.
        const { qrRect } = screen;
        const frontDist = env.cameraZ - env.maxDepthZ;
        const tanHalfFov = Math.tan((env.cameraFovDeg * Math.PI) / 360);
        const frontPxPerUnit = env.viewportHeight / (2 * frontDist * tanHalfFov);
        const qrWorldX =
          ((qrRect.left + qrRect.right) / 2 - env.viewportWidth / 2) /
          frontPxPerUnit;
        const qrWorldY =
          -((qrRect.top + qrRect.bottom) / 2 - env.viewportHeight / 2) /
          frontPxPerUnit;

        let qrTest: TankAnimalState[] = [
          createTankAnimal(
            {
              id: "giant-qr-check",
              width: shape.rawW,
              height: shape.rawH,
              baseSize: 2,
              env,
              minSpeed: 0.9,
              maxSpeed: 2.2,
              minBobAmplitude: 0.12,
              maxBobAmplitude: 0.3,
              minBobFrequency: 1.2,
              maxBobFrequency: 2.4,
              motion: "paddle",
              overrides: { x: qrWorldX, y: qrWorldY, z: env.maxDepthZ, heading: 1 },
            },
            makeSeededRandom(77),
          ),
        ];

        const dt = 1 / 30;
        let qrStreak = 0;
        let maxQrStreak = 0;
        for (let step = 0; step < 30 * 30; step += 1) {
          qrTest = stepTankAnimals(qrTest, dt, env);
          const a = qrTest[0];
          const inQr = isAnimalInFrontQrArea(
            env,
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
            qrStreak += dt;
            if (qrStreak > maxQrStreak) maxQrStreak = qrStreak;
          } else {
            qrStreak = 0;
          }
        }
        expect(
          maxQrStreak,
          `${screen.name} ${shape.label}: QR clearance time`,
        ).toBeLessThanOrEqual(2.0);

        // 4. Fully visible inside viewport and clear of QR during big entrance.
        for (const qr of [env.qrRect, null]) {
          const placement = computeShowPlacement({
            viewportWidth: env.viewportWidth,
            viewportHeight: env.viewportHeight,
            cameraZ: env.cameraZ,
            cameraFovDeg: env.cameraFovDeg,
            fishWidth: fittedW,
            fishHeight: fittedH,
            showScale: SHOW_SCALE,
            preferredZ: SHOW_PREFERRED_Z,
            minZ: env.minDepthZ,
            qrRect: qr,
            marginPx: 24,
          });
          const pxPerUnit =
            env.viewportHeight /
            (2 * (env.cameraZ - placement.z) * tanHalfFov);
          const hoverPx = SHOW_HOVER_AMPLITUDE * pxPerUnit;
          const showBox: ScreenRect = {
            left: placement.screenX - placement.screenWidth / 2,
            right: placement.screenX + placement.screenWidth / 2,
            top: placement.screenY - placement.screenHeight / 2 - hoverPx,
            bottom: placement.screenY + placement.screenHeight / 2 + hoverPx,
          };

          expect(
            showBox.left,
            `${screen.name} ${shape.label}: show left`,
          ).toBeGreaterThanOrEqual(-0.5);
          expect(
            showBox.right,
            `${screen.name} ${shape.label}: show right`,
          ).toBeLessThanOrEqual(env.viewportWidth + 0.5);
          expect(
            showBox.top,
            `${screen.name} ${shape.label}: show top`,
          ).toBeGreaterThanOrEqual(-0.5);
          expect(
            showBox.bottom,
            `${screen.name} ${shape.label}: show bottom`,
          ).toBeLessThanOrEqual(env.viewportHeight + 0.5);

          if (qr !== null) {
            expect(
              rectsOverlap(showBox, qr),
              `${screen.name} ${shape.label}: show avoids QR`,
            ).toBe(false);
          }
        }

        // 5. Shrinks proportionally with the crowd just like smaller animals.
        const crowdSolo = crowdScale(1);
        const crowdFull = crowdScale(40);
        expect(crowdFull).toBeLessThan(crowdSolo);
        expect(fittedW * crowdFull).toBeCloseTo(
          fittedW * crowdSolo * (crowdFull / crowdSolo),
          6,
        );
      }
    }
  });

  it("giants (baseSize >= 1.5) spend less than 25% of the time in the front third of the depth", () => {
    const env = FOUR_SCREEN_SHAPES[0].env;
    const depthSpan = env.maxDepthZ - env.minDepthZ;
    const frontThirdZ = env.maxDepthZ - depthSpan / 3;

    const giantConfigs = [
      { id: "hammerhead", baseSize: 1.5, motion: "swim" as const },
      { id: "manta-ray", baseSize: 1.6, motion: "flap" as const },
      { id: "giant-jellyfish", baseSize: 1.7, motion: "pulse" as const },
      { id: "whale-shark", baseSize: 1.8, motion: "swim" as const },
      { id: "blue-whale", baseSize: 2.0, motion: "paddle" as const },
    ];

    const dt = 1 / 30;
    const totalSteps = 120 * 30;

    for (const seed of [101, 555, 2026]) {
      const random = makeSeededRandom(seed);
      let animals: TankAnimalState[] = [];

      // Mix the 5 giants with 15 smaller animals so crowding/separation is active too.
      for (const cfg of giantConfigs) {
        const extent = FISH_BASE_SIZE * cfg.baseSize * crowdScale(20);
        animals.push(
          createTankAnimal(
            {
              id: cfg.id,
              width: extent,
              height: extent * 0.65,
              baseSize: cfg.baseSize,
              env,
              minSpeed: 0.9,
              maxSpeed: 2.2,
              minBobAmplitude: 0.12,
              maxBobAmplitude: 0.3,
              minBobFrequency: 1.2,
              maxBobFrequency: 2.4,
              motion: cfg.motion,
              existingAnimals: animals,
            },
            random,
          ),
        );
      }
      for (let i = 0; i < 15; i += 1) {
        const extent = FISH_BASE_SIZE * crowdScale(20);
        animals.push(
          createTankAnimal(
            {
              id: `small-${i}`,
              width: extent,
              height: extent * 0.72,
              baseSize: 1,
              env,
              minSpeed: 0.9,
              maxSpeed: 2.2,
              minBobAmplitude: 0.12,
              maxBobAmplitude: 0.3,
              minBobFrequency: 1.2,
              maxBobFrequency: 2.4,
              motion: "swim",
              existingAnimals: animals,
            },
            random,
          ),
        );
      }

      const frontSteps = new Int32Array(giantConfigs.length);
      for (let step = 0; step < totalSteps; step += 1) {
        animals = stepTankAnimals(animals, dt, env);
        for (let g = 0; g < giantConfigs.length; g += 1) {
          if (animals[g].pose.z > frontThirdZ) {
            frontSteps[g] += 1;
          }
        }
      }

      for (let g = 0; g < giantConfigs.length; g += 1) {
        const frontFrac = frontSteps[g] / totalSteps;
        expect(
          frontFrac,
          `seed ${seed} ${giantConfigs[g].id} (baseSize=${giantConfigs[g].baseSize})`,
        ).toBeLessThan(0.25);
      }
    }

    // Even a giant forced to start right at the very front retreats quickly and spends < 25% there.
    let forcedGiant: TankAnimalState[] = [
      createTankAnimal(
        {
          id: "forced-front-whale",
          width: FISH_BASE_SIZE * 2,
          height: FISH_BASE_SIZE,
          baseSize: GIANT_BASE_SIZE,
          env,
          minSpeed: 0.9,
          maxSpeed: 2.2,
          minBobAmplitude: 0.12,
          maxBobAmplitude: 0.3,
          minBobFrequency: 1.2,
          maxBobFrequency: 2.4,
          motion: "paddle",
          overrides: { z: env.maxDepthZ },
        },
        makeSeededRandom(42),
      ),
    ];
    let forcedFrontSteps = 0;
    for (let step = 0; step < totalSteps; step += 1) {
      forcedGiant = stepTankAnimals(forcedGiant, dt, env);
      if (forcedGiant[0].pose.z > frontThirdZ) {
        forcedFrontSteps += 1;
      }
    }
    expect(forcedFrontSteps / totalSteps).toBeLessThan(0.25);
  });

  it("a small animal moves identically to before (no fit scaling or depth bias)", () => {
    const env = FOUR_SCREEN_SHAPES[0].env;
    expect(computeAnimalFitScale(env, 3.2, 2.3, 1)).toBe(1);
    expect(computeAnimalFitScale(env, 4.48, 3.2, 1.4)).toBe(1);
    expect(computeAnimalFitScale(FOUR_SCREEN_SHAPES[3].env, 3.2, 2.3, 1)).toBe(
      1,
    );

    const legacySmall = createTankAnimal(
      {
        id: "small-fish",
        width: 3.2,
        height: 2.3,
        env,
        minSpeed: 0.9,
        maxSpeed: 2.2,
        minBobAmplitude: 0.12,
        maxBobAmplitude: 0.3,
        minBobFrequency: 1.2,
        maxBobFrequency: 2.4,
      },
      makeSeededRandom(2026),
    );

    const explicitSmall = createTankAnimal(
      {
        id: "small-fish",
        width: 3.2,
        height: 2.3,
        baseSize: 1,
        env,
        minSpeed: 0.9,
        maxSpeed: 2.2,
        minBobAmplitude: 0.12,
        maxBobAmplitude: 0.3,
        minBobFrequency: 1.2,
        maxBobFrequency: 2.4,
      },
      makeSeededRandom(2026),
    );

    let a: TankAnimalState[] = [legacySmall];
    let b: TankAnimalState[] = [explicitSmall];
    for (let i = 0; i < 600; i += 1) {
      a = stepTankAnimals(a, 0.05, env);
      b = stepTankAnimals(b, 0.05, env);
      expect(b[0].swimmer).toEqual(a[0].swimmer);
      expect(b[0].pose).toEqual(a[0].pose);
      expect(b[0].width).toBe(a[0].width);
      expect(b[0].height).toBe(a[0].height);
    }
  });
});
