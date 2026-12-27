import { Mesh, Scene, type InstancedBufferGeometry } from "three";
import { expect, it } from "vitest";
import aquarium from "../../../public/themes/aquarium/theme.json";
import { themeManifestSchema } from "../../shared/types";
import { backdropCrop } from "../backdrop";
import { DriftEffect } from "./drift";
import { createDrift, driftAt } from "./driftMath";
import { GlowEffect } from "./glow";
import { createLights, glowAt } from "./glowMath";
import { TwinkleEffect } from "./twinkle";
import { createSky, starAt, shootingStarAt, TRAIL_LENGTH } from "./twinkleMath";
import { deriveWaterPalette } from "./types";
import type { Spot } from "./softSpots";

const backdrops = themeManifestSchema.parse(aquarium).backdrops!;
const lights = backdrops.flatMap((b) => b.lights ?? []);
const view = {
  width: 1280,
  height: 720,
  aspect: 16 / 9,
  cameraZ: 10,
  cameraFovDeg: 45,
  crop: backdropCrop(16 / 9, 16 / 9),
};
const palette = deriveWaterPalette("#fff", "#123");

function randomSource() {
  let seed = 23;
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

function bounded(
  { x, y, radius, opacity }: Spot,
  maxRadius: number,
  maxOpacity: number,
) {
  return (
    x >= 0 &&
    x <= 1 &&
    y >= 0 &&
    y <= 1 &&
    radius > 0 &&
    radius <= maxRadius &&
    opacity >= 0 &&
    opacity <= maxOpacity
  );
}

it.each(["ice", "candy", "wreck"])(
  "%s drifts gently in the right direction for a minute",
  (id) => {
    const dots = createDrift(id, randomSource());
    expect(dots.length).toBeGreaterThanOrEqual(60);
    expect(dots.length).toBeLessThanOrEqual(90);
    if (id === "wreck")
      expect(dots.length).toBeLessThan(
        createDrift("candy", randomSource()).length,
      );
    for (const dot of dots) {
      let prev = driftAt(dot, 0);
      for (let frame = 1; frame <= 3600; frame++) {
        const next = driftAt(dot, frame / 60);
        const dy = (next.y - prev.y) * (id === "ice" ? 1 : -1);
        if (
          !bounded(next, 0.0085, 0.65) ||
          dy === 0 ||
          (dy + 1) % 1 > 0.02 / 60 ||
          Math.abs(next.opacity - prev.opacity) > 0.4 / 60
        )
          throw Error("drift limit at frame " + frame);
        prev = next;
      }
    }
  },
);

it("twinkles within the brightness limit for a minute with one soft trail", () => {
  const sky = createSky(randomSource());
  expect(sky.stars.length).toBeGreaterThanOrEqual(40);
  expect(sky.stars.length).toBeLessThanOrEqual(60);
  expect(sky.interval).toBeGreaterThanOrEqual(40);
  expect(sky.interval).toBeLessThanOrEqual(90);
  for (const star of sky.stars) {
    expect(star.period).toBeGreaterThanOrEqual(3);
    expect(star.period).toBeLessThanOrEqual(6);
    let prev = starAt(star, 0);
    for (let frame = 1; frame <= 3600; frame++) {
      const next = starAt(star, frame / 60);
      if (
        !bounded(next, 0.006, 0.6) ||
        next.opacity < 0.42 ||
        Math.abs(next.opacity - prev.opacity) > (prev.opacity * 0.4) / 60
      )
        throw Error("star limit at frame " + frame);
      prev = next;
    }
  }
  let runs = 0,
    previous = 0;
  for (let frame = 0; frame <= 3600; frame++) {
    const time = sky.interval - 40 + frame / 60;
    const head = shootingStarAt(sky, time, 0);
    const opacity = head?.opacity ?? 0;
    if (opacity > 0 && !previous) runs++;
    // One small trail that swells and fades over 2.5 s: soft, not a flash.
    if (Math.abs(opacity - previous) > 0.65 / 60)
      throw Error("trail brightness");
    previous = opacity;
    if (head)
      for (let i = 0; i < TRAIL_LENGTH; i++) {
        const spot = shootingStarAt(sky, time, i)!;
        if (!bounded(spot, 0.006, head.opacity)) throw Error("trail bounds");
      }
  }
  expect(runs).toBe(1);
  expect(shootingStarAt(sky, 2 * sky.interval + 1, 0)?.opacity).toBeGreaterThan(
    0,
  );
});

it("breathes at most three warm lights per painting over a minute", () => {
  expect(lights.map(({ x, y }) => [x, y])).toEqual([
    [0.825, 0.763],
    [0.846, 0.772],
    [0.122, 0.84],
    [0.09, 0.24],
    [0.195, 0.12],
  ]);
  expect(createLights(lights, randomSource())).toHaveLength(3);
  for (const backdrop of backdrops) {
    for (const light of createLights(backdrop.lights ?? [], randomSource())) {
      expect(light.period).toBeGreaterThanOrEqual(4);
      expect(light.period).toBeLessThanOrEqual(7);
      const values = Array.from({ length: 3601 }, (_, frame) =>
        glowAt(light, view.crop, frame / 60)!,
      );
      expect(values.every((s) => bounded(s, 0.3, light.opacity))).toBe(true);
      const alpha = values.map((s) => s.opacity);
      expect(Math.max(...alpha)).toBeGreaterThan(Math.min(...alpha));
      expect(Math.max(...alpha) / Math.min(...alpha)).toBeLessThanOrEqual(1.25);
    }
  }
});

it.each([
  [16, 9],
  [4, 3],
  [21, 9],
  [9, 16],
])(
  "anchors lights to the bottom-aligned painting at %i:%i and omits cropped centers",
  (width, height) => {
    const aspect = width / height;
    const crop = backdropCrop(16 / 9, aspect);
    const paintingHeight = Math.max(height, (width * 9) / 16);
    const paintingWidth = (paintingHeight * 16) / 9;
    for (const light of [
      ...lights,
      { x: 0.51, y: 0.65, radius: 0.1, opacity: 0.2 },
    ]) {
      const [spec] = createLights([light], randomSource());
      const spot = glowAt(spec, crop, 0);
      const x = width / 2 + (light.x - 0.5) * paintingWidth;
      const y = height - (1 - light.y) * paintingHeight;
      if (x < 0 || x > width || y < 0 || y > height) expect(spot).toBeNull();
      else {
        expect(spot!.x * width).toBeCloseTo(x);
        expect(spot!.y * height).toBeCloseTo(y);
        expect(spot!.radius * height).toBeCloseTo(
          light.radius * paintingHeight,
        );
      }
    }
    const scene = new Scene();
    const glow = new GlowEffect(
      scene,
      palette,
      { ...view, aspect, crop },
      { reducedMotion: true },
      lights.slice(0, 3),
    );
    expect(scene.children[0].visible).toBe(aspect !== 9 / 16);
    glow.resize({ ...view, crop: undefined });
    expect(scene.children[0].visible).toBe(false);
    glow.dispose();
  },
);

it.each(["drift", "twinkle", "glow"])(
  "%s agrees across step sizes and freezes with reduced motion",
  (name) => {
    function setup() {
      const scene = new Scene();
      const options = { reducedMotion: false, random: randomSource() };
      const effect =
        name === "drift"
          ? new DriftEffect(scene, palette, view, options, "ice")
          : name === "twinkle"
            ? new TwinkleEffect(scene, palette, view, options)
            : new GlowEffect(scene, palette, view, options, lights);
      const mesh = scene.children[0] as Mesh<InstancedBufferGeometry>;
      const snapshot = () =>
        Array.from(
          mesh.geometry
            .getAttribute("spot")
            .array.slice(0, mesh.geometry.instanceCount * 4),
        );
      return { scene, effect, snapshot };
    }
    const short = setup(),
      long = setup();
    const start = short.snapshot();
    for (let i = 0; i < 3600; i++) short.effect.update(1 / 60);
    long.effect.update(60);
    expect(short.snapshot()).not.toEqual(start);
    expect(short.snapshot()).toEqual(long.snapshot());
    short.effect.setReducedMotion(true);
    for (let i = 0; i < 3600; i++) short.effect.update(1 / 60);
    short.effect.resize(view);
    expect(short.snapshot()).toEqual(long.snapshot());
    for (const { effect, scene } of [short, long]) {
      effect.dispose();
      expect(scene.children).toHaveLength(0);
    }
  },
);

it("keeps twinkling stars off the planet and the moon's ground", () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 40; i++) {
    for (const { x, y } of createSky(random).stars) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1);
      expect(y).toBeLessThanOrEqual(0.8);
      expect(x < 0.31 && y > 0.06 && y < 0.46).toBe(false);
    }
  }
});
