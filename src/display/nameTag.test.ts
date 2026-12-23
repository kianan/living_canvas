import { describe, expect, it } from "vitest";
import { crowdScale } from "./crowd";
import {
  computeAlphaVerticalBounds,
  computeTagDepthOpacity,
  computeTagLetterHeightPx,
  createNameTagState,
  stepNameTags,
  TAG_ENTRANCE_MAX_LETTER_HEIGHT_FRAC,
  TAG_MAX_LETTER_HEIGHT_FRAC,
  TAG_MIN_LETTER_HEIGHT_FRAC,
  TAG_MIN_OPACITY,
  type AlphaVerticalBounds,
  type NameTagAvoidMode,
  type NameTagEnvironment,
  type NameTagInput,
  type NameTagSide,
} from "./nameTag";
import type { ScreenRect } from "./stagecraft";
import {
  createTankAnimal,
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

const DESKTOP_QR: ScreenRect = {
  left: 1044,
  top: 447,
  right: 1264,
  bottom: 704,
};

const ENV_1080P: NameTagEnvironment = {
  viewportWidth: 1920,
  viewportHeight: 1080,
  cameraZ: 10,
  cameraFovDeg: 50,
  minDepthZ: -6,
  maxDepthZ: 2,
  qrRect: { left: 1684, top: 807, right: 1904, bottom: 1064 },
};

const ENV_720P: NameTagEnvironment = {
  viewportWidth: 1280,
  viewportHeight: 720,
  cameraZ: 10,
  cameraFovDeg: 50,
  minDepthZ: -6,
  maxDepthZ: 2,
  qrRect: DESKTOP_QR,
};

const TANK_ENV_720P: TankEnvironment = {
  viewportWidth: 1280,
  viewportHeight: 720,
  cameraZ: 10,
  cameraFovDeg: 50,
  minDepthZ: -6,
  maxDepthZ: 2,
  viewportMargin: 0.15,
  floorFraction: FLOOR_MAX_HEIGHT_FRACTION,
  qrRect: DESKTOP_QR,
};

function makeInput(overrides: Partial<NameTagInput> = {}): NameTagInput {
  return {
    id: "fish-1",
    name: "Nemo",
    x: 0,
    y: 0,
    z: -1,
    width: 3.2,
    height: 3.2,
    crowdScale: 1,
    stageScale: 1,
    phase: "swimming",
    shapeBounds: { topFrac: 0.15, bottomFrac: 0.85 },
    widthToLetterRatio: 3.0,
    stageVisible: true,
    stageOpacity: 1,
    ...overrides,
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

describe("nameTag placement", () => {
  it("extracts vertical opaque shape bounds accurately and falls back for empty grids", () => {
    const w = 16;
    const h = 20;
    const alpha = new Uint8Array(w * h);

    // Paint rows 4..13 (inclusive) -> topFrac = 4/20 = 0.2, bottomFrac = 14/20 = 0.7.
    for (let y = 4; y <= 13; y += 1) {
      alpha[y * w + 7] = 255;
    }
    expect(computeAlphaVerticalBounds(alpha, w, h)).toEqual({
      topFrac: 0.2,
      bottomFrac: 0.7,
    });

    // Empty or degenerate grids fall back to full [0, 1].
    expect(computeAlphaVerticalBounds(new Uint8Array(0), 0, 0)).toEqual({
      topFrac: 0,
      bottomFrac: 1,
    });
    expect(computeAlphaVerticalBounds(new Uint8Array(16), 4, 4)).toEqual({
      topFrac: 0,
      bottomFrac: 1,
    });
  });

  it("places tags just below each animal's real shape (tall seahorse vs flat shark)", () => {
    const seahorseBounds: AlphaVerticalBounds = {
      topFrac: 0.08,
      bottomFrac: 0.92,
    };
    const sharkBounds: AlphaVerticalBounds = {
      topFrac: 0.24,
      bottomFrac: 0.76,
    };

    const seahorseResult = stepNameTags(
      createNameTagState(),
      [
        makeInput({
          id: "seahorse",
          name: "Pip",
          x: -2,
          y: 0.5,
          z: 0,
          width: 3.2,
          height: 3.2,
          shapeBounds: seahorseBounds,
        }),
      ],
      0,
      ENV_1080P,
    );
    const sharkResult = stepNameTags(
      createNameTagState(),
      [
        makeInput({
          id: "shark",
          name: "Jaws",
          x: 2,
          y: 0.5,
          z: 0,
          width: 3.2,
          height: 3.2,
          shapeBounds: sharkBounds,
        }),
      ],
      0,
      ENV_1080P,
    );

    const seahorseTag = seahorseResult.placements.get("seahorse");
    const sharkTag = sharkResult.placements.get("shark");
    expect(seahorseTag).toBeDefined();
    expect(sharkTag).toBeDefined();
    if (!seahorseTag || !sharkTag) {
      return;
    }

    const animalScreenY =
      ENV_1080P.viewportHeight * 0.5 - 0.5 * seahorseTag.pxPerUnit;
    const animalScreenH = 3.2 * seahorseTag.pxPerUnit;

    const seahorseRealBottom =
      animalScreenY + (seahorseBounds.bottomFrac - 0.5) * animalScreenH;
    const sharkRealBottom =
      animalScreenY + (sharkBounds.bottomFrac - 0.5) * animalScreenH;

    const seahorseGap =
      seahorseTag.screenY - seahorseTag.height / 2 - seahorseRealBottom;
    const sharkGap = sharkTag.screenY - sharkTag.height / 2 - sharkRealBottom;

    expect(seahorseTag.side).toBe("below");
    expect(sharkTag.side).toBe("below");
    expect(seahorseGap).toBeGreaterThan(2);
    expect(seahorseGap).toBeLessThan(seahorseTag.letterHeight * 0.8);
    expect(sharkGap).toBeGreaterThan(2);
    expect(sharkGap).toBeLessThan(sharkTag.letterHeight * 0.8);

    // Because the shark is flatter, its tag sits noticeably closer to its vertical center than the seahorse's.
    expect(sharkTag.screenY).toBeLessThan(seahorseTag.screenY - 25);
  });

  it("enforces letter size limits across depth, crowd size, viewports, and big entrance", () => {
    const viewports = [480, 720, 1080, 1440];
    const depths = [-6, -4, -2, 0, 2];
    const crowds = [1, crowdScale(15), crowdScale(40)];

    for (const vh of viewports) {
      const tanHalfFov = Math.tan((50 * Math.PI) / 360);
      for (const crowd of crowds) {
        let prevSize = 0;
        for (const z of depths) {
          const pxPerUnit = vh / (2 * (10 - z) * tanHalfFov);
          const letterPx = computeTagLetterHeightPx({
            viewportHeight: vh,
            pxPerUnit,
            crowdScale: crowd,
            stageScale: 1,
            phase: "swimming",
          });
          expect(letterPx).toBeGreaterThanOrEqual(
            vh * TAG_MIN_LETTER_HEIGHT_FRAC - 1e-6,
          );
          expect(letterPx).toBeLessThanOrEqual(
            vh * TAG_MAX_LETTER_HEIGHT_FRAC + 1e-6,
          );
          expect(letterPx).toBeGreaterThanOrEqual(prevSize - 1e-6);
          prevSize = letterPx;
        }
      }

      // Verify genuine depth growth from back (-6) to front (+2) at full crowd scale.
      const farPx = computeTagLetterHeightPx({
        viewportHeight: vh,
        pxPerUnit: vh / (2 * 16 * tanHalfFov),
        crowdScale: 1,
        stageScale: 1,
        phase: "swimming",
      });
      const nearPx = computeTagLetterHeightPx({
        viewportHeight: vh,
        pxPerUnit: vh / (2 * 8 * tanHalfFov),
        crowdScale: 1,
        stageScale: 1,
        phase: "swimming",
      });
      expect(nearPx).toBeGreaterThan(farPx * 1.4);

      // During big entrance, letters can grow past 4% up to 7% of screen height.
      const showPx = computeTagLetterHeightPx({
        viewportHeight: vh,
        pxPerUnit: vh / (2 * (10 - 2.1) * tanHalfFov),
        crowdScale: 1,
        stageScale: 1.8,
        phase: "showing",
      });
      expect(showPx).toBeGreaterThan(vh * TAG_MAX_LETTER_HEIGHT_FRAC);
      expect(showPx).toBeLessThanOrEqual(
        vh * TAG_ENTRANCE_MAX_LETTER_HEIGHT_FRAC + 1e-6,
      );
    }
  });

  it("places a crab's tag above its body when there is no room near the bottom edge", () => {
    const tanHalfFov = Math.tan((ENV_720P.cameraFovDeg * Math.PI) / 360);
    const z = 1.0;
    const halfVisibleH = (ENV_720P.cameraZ - z) * tanHalfFov;
    const crabHeight = 2.88;
    // Place the crab right on the bottom edge of the screen.
    const bottomCrabY = -halfVisibleH + crabHeight * 0.48;

    const nearBottom = stepNameTags(
      createNameTagState(),
      [
        makeInput({
          id: "crab-1",
          name: "Pinchy",
          x: -2,
          y: bottomCrabY,
          z,
          width: crabHeight,
          height: crabHeight,
          shapeBounds: { topFrac: 0.16, bottomFrac: 0.92 },
        }),
      ],
      0,
      ENV_720P,
    );

    const tagAbove = nearBottom.placements.get("crab-1");
    expect(tagAbove).toBeDefined();
    if (!tagAbove) {
      return;
    }

    const crabScreenY =
      ENV_720P.viewportHeight * 0.5 - bottomCrabY * tagAbove.pxPerUnit;
    const crabScreenH = crabHeight * tagAbove.pxPerUnit;
    const crabRealTop = crabScreenY + (0.16 - 0.5) * crabScreenH;

    expect(tagAbove.side).toBe("above");
    expect(tagAbove.visible).toBe(true);
    expect(tagAbove.screenY + tagAbove.height / 2).toBeLessThan(crabRealTop);
    expect(tagAbove.screenY - tagAbove.height / 2).toBeGreaterThanOrEqual(0);

    // Higher up in the tank, the same crab gets its tag below.
    const higherUp = stepNameTags(
      createNameTagState(),
      [
        makeInput({
          id: "crab-2",
          name: "Pinchy",
          x: -2,
          y: 0.5,
          z,
          width: crabHeight,
          height: crabHeight,
          shapeBounds: { topFrac: 0.16, bottomFrac: 0.92 },
        }),
      ],
      0,
      ENV_720P,
    );
    expect(higherUp.placements.get("crab-2")?.side).toBe("below");
  });

  it("shifts the farther of two overlapping tags down by up to its own height, or fades never below 55%", () => {
    // Case A: plenty of room below -> farther tag shifts down smoothly.
    const nearFish = makeInput({
      id: "near",
      name: "Front",
      x: 0,
      y: 1.12, // both tags end up at about the same height
      z: 1.0,
    });
    const farFish = makeInput({
      id: "far",
      name: "Back",
      x: 0,
      y: 1.12, // both tags end up at about the same height
      z: 0.2,
    });

    let state = createNameTagState();
    let res = stepNameTags(state, [nearFish, farFish], 0, ENV_1080P);
    state = res.state;
    // Step smoothly for 0.6 s so easing settles.
    for (let i = 0; i < 18; i += 1) {
      res = stepNameTags(state, [nearFish, farFish], 1 / 30, ENV_1080P);
      state = res.state;
    }

    const nearTag = res.placements.get("near");
    const farTag = res.placements.get("far");
    expect(nearTag).toBeDefined();
    expect(farTag).toBeDefined();
    if (!nearTag || !farTag) {
      return;
    }

    expect(nearTag.avoidMode).toBe("none");
    expect(nearTag.shiftY).toBe(0);
    expect(farTag.avoidMode).toBe("shiftDown");
    expect(farTag.shiftY).toBeGreaterThan(0);
    expect(farTag.shiftY).toBeLessThanOrEqual(farTag.height + 1e-6);
    expect(farTag.screenY).toBeGreaterThan(nearTag.screenY);
    expect(farTag.baseOpacity).toBeGreaterThanOrEqual(TAG_MIN_OPACITY);

    // Case B: blocked below (big entrance tag directly over a smaller background tag) -> farther tag fades, never < 55%.
    const heroFish = makeInput({
      id: "hero",
      name: "BigHero",
      x: 0,
      y: 0,
      z: 2.1,
      stageScale: 1.8,
      phase: "showing",
      widthToLetterRatio: 4.5,
    });
    const behindHero = makeInput({
      id: "behind",
      name: "Tiny",
      x: 0,
      y: -1.8,
      z: -5.5,
      stageScale: 1,
      phase: "swimming",
      widthToLetterRatio: 3.0,
    });

    // Align behindHero's tag directly inside heroFish's tall tag box.
    const heroOnly = stepNameTags(
      createNameTagState(),
      [heroFish],
      0,
      ENV_1080P,
    ).placements.get("hero");
    expect(heroOnly).toBeDefined();
    if (!heroOnly) {
      return;
    }

    const tanHalfFov = Math.tan((ENV_1080P.cameraFovDeg * Math.PI) / 360);
    const farPxPerUnit =
      ENV_1080P.viewportHeight / (2 * (ENV_1080P.cameraZ - behindHero.z) * tanHalfFov);
    const desiredCenterY = heroOnly.screenY - 5;
    const farShapeHalfOffset = (0.85 - 0.5) * behindHero.height * farPxPerUnit;
    const farAnimalScreenY = desiredCenterY - farShapeHalfOffset - 20;
    const alignedFarY =
      (ENV_1080P.viewportHeight * 0.5 - farAnimalScreenY) / farPxPerUnit;

    const alignedBehind = { ...behindHero, y: alignedFarY };
    let fadeState = createNameTagState();
    let fadeRes = stepNameTags(fadeState, [heroFish, alignedBehind], 0, ENV_1080P);
    fadeState = fadeRes.state;
    for (let i = 0; i < 30; i += 1) {
      fadeRes = stepNameTags(
        fadeState,
        [heroFish, alignedBehind],
        1 / 30,
        ENV_1080P,
      );
      fadeState = fadeRes.state;
    }

    const behindTag = fadeRes.placements.get("behind");
    expect(behindTag).toBeDefined();
    if (!behindTag) {
      return;
    }
    expect(behindTag.avoidMode).toBe("fade");
    expect(behindTag.baseOpacity).toBeGreaterThanOrEqual(TAG_MIN_OPACITY);
    expect(behindTag.baseOpacity).toBeLessThan(
      computeTagDepthOpacity(alignedBehind.z, -6, 2),
    );

    // Depth-only opacity at the very back is softer than front and never below 55%.
    const backDepthOpacity = computeTagDepthOpacity(-6, -6, 2);
    const frontDepthOpacity = computeTagDepthOpacity(2, -6, 2);
    expect(backDepthOpacity).toBeLessThan(frontDepthOpacity);
    expect(backDepthOpacity).toBeGreaterThanOrEqual(TAG_MIN_OPACITY);
  });

  it("never places a visible tag over the QR card", () => {
    const tanHalfFov = Math.tan((ENV_720P.cameraFovDeg * Math.PI) / 360);
    const z = -2;
    const pxPerUnit =
      ENV_720P.viewportHeight / (2 * (ENV_720P.cameraZ - z) * tanHalfFov);

    // Test a grid of positions around and behind the QR card.
    const testScreenPoints: Array<[number, number]> = [
      [1150, 575], // directly behind QR center
      [1150, 410], // just above QR top (below-tag would hit QR)
      [1010, 560], // just left of QR (wide tag would touch QR)
      [1220, 680], // bottom-right corner behind QR
    ];

    for (let i = 0; i < testScreenPoints.length; i += 1) {
      const [sx, sy] = testScreenPoints[i];
      const wx = (sx - ENV_720P.viewportWidth * 0.5) / pxPerUnit;
      const wy = (ENV_720P.viewportHeight * 0.5 - sy) / pxPerUnit;

      const res = stepNameTags(
        createNameTagState(),
        [
          makeInput({
            id: `qr-probe-${i}`,
            name: "Goldfish",
            x: wx,
            y: wy,
            z,
            width: 2.2,
            height: 2.2,
            widthToLetterRatio: 4.5,
          }),
        ],
        0,
        ENV_720P,
      );

      const tag = res.placements.get(`qr-probe-${i}`);
      expect(tag).toBeDefined();
      if (tag && tag.visible) {
        const tagRect: ScreenRect = {
          left: tag.screenX - tag.width / 2,
          top: tag.screenY - tag.height / 2,
          right: tag.screenX + tag.width / 2,
          bottom: tag.screenY + tag.height / 2,
        };
        expect(rectsOverlap(tagRect, DESKTOP_QR)).toBe(false);
      }
    }
  });

  it("has no flicker (decisions hold >= 1 s), never hits QR, and respects size/opacity over a simulated minute with 40 animals", () => {
    const random = makeSeededRandom(202605);
    const count = 40;
    const crowd = crowdScale(count);
    const baseSize = 3.2 * crowd;

    const shapes: AlphaVerticalBounds[] = [];
    const animals: TankAnimalState[] = [];
    const names: string[] = [];

    for (let i = 0; i < count; i += 1) {
      const isCrab = i % 10 === 0;
      const isSeahorse = i % 5 === 1;
      const isShark = i % 5 === 2;
      const shape: AlphaVerticalBounds = isSeahorse
        ? { topFrac: 0.08, bottomFrac: 0.92 }
        : isShark
          ? { topFrac: 0.22, bottomFrac: 0.76 }
          : { topFrac: 0.16, bottomFrac: 0.84 };
      shapes.push(shape);
      names.push(`Fish${i % 25}`);

      animals.push(
        createTankAnimal(
          {
            id: `animal-${i}`,
            width: baseSize,
            height: baseSize,
            env: TANK_ENV_720P,
            minSpeed: 0.9,
            maxSpeed: 2.2,
            minBobAmplitude: 0.12,
            maxBobAmplitude: 0.3,
            minBobFrequency: 1.2,
            maxBobFrequency: 2.4,
            motion: isCrab ? "walk" : isSeahorse ? "bob" : "swim",
            existingAnimals: animals,
          },
          random,
        ),
      );
    }

    const dt = 1 / 30;
    const totalSeconds = 60;
    const totalSteps = Math.round(totalSeconds / dt);

    let simAnimals = animals;
    let tagState = createNameTagState();

    const lastSide = new Map<string, NameTagSide>();
    const lastSideChangeTime = new Map<string, number>();
    const lastAvoid = new Map<string, NameTagAvoidMode>();
    const lastAvoidChangeTime = new Map<string, number>();

    let observedAvoidTransitions = 0;

    for (let step = 0; step < totalSteps; step += 1) {
      const simTime = step * dt;
      if (step > 0) {
        simAnimals = stepTankAnimals(simAnimals, dt, TANK_ENV_720P);
      }

      const inputs: NameTagInput[] = simAnimals.map((animal, idx) => ({
        id: animal.id,
        name: names[idx],
        x: animal.pose.x,
        y: animal.pose.y,
        z: animal.pose.z,
        width: 3.2,
        height: 3.2,
        crowdScale: crowd,
        stageScale: 1,
        phase: "swimming",
        shapeBounds: shapes[idx],
        widthToLetterRatio: 3.2,
        stageVisible: true,
        stageOpacity: 1,
      }));

      const res = stepNameTags(tagState, inputs, step === 0 ? 0 : dt, ENV_720P);
      tagState = res.state;

      for (const animal of simAnimals) {
        const tag = res.placements.get(animal.id);
        expect(tag).toBeDefined();
        if (!tag) {
          continue;
        }

        // Size limits strictly enforced on every frame.
        expect(tag.letterHeight).toBeGreaterThanOrEqual(
          ENV_720P.viewportHeight * TAG_MIN_LETTER_HEIGHT_FRAC - 1e-6,
        );
        expect(tag.letterHeight).toBeLessThanOrEqual(
          ENV_720P.viewportHeight * TAG_MAX_LETTER_HEIGHT_FRAC + 1e-6,
        );

        // Shift never exceeds own height, baseOpacity never below 55%.
        expect(tag.shiftY).toBeGreaterThanOrEqual(0);
        expect(tag.shiftY).toBeLessThanOrEqual(tag.height + 1e-6);
        expect(tag.baseOpacity).toBeGreaterThanOrEqual(TAG_MIN_OPACITY - 1e-6);
        expect(tag.baseOpacity).toBeLessThanOrEqual(1 + 1e-6);

        // Visible tag never overlaps the QR card.
        if (tag.visible) {
          const rect: ScreenRect = {
            left: tag.screenX - tag.width / 2,
            top: tag.screenY - tag.height / 2,
            right: tag.screenX + tag.width / 2,
            bottom: tag.screenY + tag.height / 2,
          };
          expect(rectsOverlap(rect, DESKTOP_QR)).toBe(false);
        }

        // Track side transitions: every decision holds >= 1.0 s.
        const prevSide = lastSide.get(animal.id);
        if (prevSide !== undefined && prevSide !== tag.side) {
          const prevAt = lastSideChangeTime.get(animal.id);
          if (prevAt !== undefined) {
            expect(simTime - prevAt).toBeGreaterThanOrEqual(1.0 - 1e-6);
          }
          lastSideChangeTime.set(animal.id, simTime);
        }
        lastSide.set(animal.id, tag.side);

        // Track overlap avoidance transitions: every decision holds >= 1.0 s.
        const prevAvoid = lastAvoid.get(animal.id);
        if (prevAvoid !== undefined && prevAvoid !== tag.avoidMode) {
          observedAvoidTransitions += 1;
          const prevAt = lastAvoidChangeTime.get(animal.id);
          if (prevAt !== undefined) {
            expect(simTime - prevAt).toBeGreaterThanOrEqual(1.0 - 1e-6);
          }
          lastAvoidChangeTime.set(animal.id, simTime);
        }
        lastAvoid.set(animal.id, tag.avoidMode);
      }
    }

    // Confirm overlaps actually occurred and were resolved during the 40-animal minute.
    expect(observedAvoidTransitions).toBeGreaterThan(0);
  });

  it("works calmly under prefers-reduced-motion by fading overlapping tags instead of shifting", () => {
    const reducedEnv: NameTagEnvironment = {
      ...ENV_1080P,
      reducedMotion: true,
    };
    const nearFish = makeInput({ id: "a", name: "Alpha", x: 0, y: 0.4, z: 1 });
    const farFish = makeInput({ id: "b", name: "Beta", x: 0, y: 0.4, z: -1 });

    const res = stepNameTags(
      createNameTagState(),
      [nearFish, farFish],
      0,
      reducedEnv,
    );
    const farTag = res.placements.get("b");
    expect(farTag?.avoidMode).toBe("fade");
    expect(farTag?.shiftY).toBe(0);
    expect(farTag?.baseOpacity).toBeGreaterThanOrEqual(TAG_MIN_OPACITY);
  });
});
