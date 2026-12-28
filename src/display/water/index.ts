import type * as THREE from "three";
import type { Backdrop } from "../../shared/types";
import { BubblesEffect } from "./bubbles";
import { DriftEffect } from "./drift";
import { GlowEffect } from "./glow";
import { TwinkleEffect } from "./twinkle";
import { FloorEffect } from "./floor";
import { RaysEffect } from "./rays";
import { SeaweedEffect } from "./seaweed";
import {
  deriveWaterPalette,
  parseHexRgb,
  type WaterPalette,
  FLOOR_MAX_HEIGHT_FRACTION,
  KNOWN_SCENERY,
  resolveSceneryList,
  type SceneryName,
  type WaterEffect,
  type WaterViewport,
} from "./types";

// A backdrop can be revisited many times, including on context restoration.
const warnedEffects = new Set<string>();
const waterLayers = new Set<SceneryName>(KNOWN_SCENERY);

function warnOnce(message: string): void {
  if (warnedEffects.has(message)) return;
  warnedEffects.add(message);
  console.warn(message);
}

export class WaterScenery {
  private readonly activeNames: readonly SceneryName[];
  private readonly effects: readonly WaterEffect[];
  private readonly raysEffect: RaysEffect | null;
  private readonly bubblesEffect: BubblesEffect | null;
  private readonly seaweedEffect: SeaweedEffect | null;
  private readonly hasFloorEffect: boolean;
  private reducedMotion: boolean;
  private disposed = false;

  constructor(
    scene: THREE.Scene,
    backdrop: Readonly<Backdrop>,
    view: Readonly<WaterViewport>,
    options: {
      readonly reducedMotion: boolean;
      readonly random?: () => number;
    },
  ) {
    this.reducedMotion = options.reducedMotion;
    this.activeNames = resolveSceneryList(backdrop.scenery, warnOnce).filter(
      (name) => !backdrop.image || (name !== "floor" && name !== "seaweed"),
    );
    const activeSet = new Set<SceneryName>(this.activeNames);
    this.hasFloorEffect = activeSet.has("floor");

    const palette = { ...deriveWaterPalette(backdrop.top, backdrop.bottom) };
    for (const [key, color] of Object.entries(backdrop.palette ?? {})) {
      palette[key as keyof WaterPalette] = parseHexRgb(color);
    }

    const effects: WaterEffect[] = [];
    let rays: RaysEffect | null = null;
    let bubbles: BubblesEffect | null = null;
    let seaweed: SeaweedEffect | null = null;

    for (const name of this.activeNames) {
      switch (name) {
        case "drift":
          effects.push(
            new DriftEffect(scene, palette, view, options, backdrop.id),
          );
          break;
        case "twinkle":
          effects.push(new TwinkleEffect(scene, palette, view, options));
          break;
        case "glow":
          effects.push(
            new GlowEffect(
              scene,
              palette,
              view,
              options,
              backdrop.lights ?? [],
            ),
          );
          break;
        case "rays":
          rays = new RaysEffect(scene, palette, view, {
            includeShimmer: this.hasFloorEffect,
            reducedMotion: this.reducedMotion,
            random: options.random,
          });
          effects.push(rays);
          break;
        case "floor":
          effects.push(new FloorEffect(scene, palette, view, options.random));
          break;
        case "seaweed":
          seaweed = new SeaweedEffect(scene, palette, view, {
            reducedMotion: this.reducedMotion,
            random: options.random,
          });
          effects.push(seaweed);
          break;
        case "bubbles":
          bubbles = new BubblesEffect(scene, palette, view, {
            reducedMotion: this.reducedMotion,
            random: options.random,
          });
          effects.push(bubbles);
          break;
      }
    }

    this.effects = effects;
    this.raysEffect = rays;
    this.bubblesEffect = bubbles;
    this.seaweedEffect = seaweed;
  }

  hasFloor(): boolean {
    return this.hasFloorEffect;
  }

  update(dt: number): void {
    if (this.disposed) {
      return;
    }
    for (const effect of this.effects) {
      effect.update(dt);
    }
  }

  resize(view: Readonly<WaterViewport>): void {
    if (this.disposed) {
      return;
    }
    for (const effect of this.effects) {
      effect.resize(view);
    }
  }

  setReducedMotion(reduced: boolean): void {
    if (this.disposed) {
      return;
    }
    this.reducedMotion = reduced;
    for (const effect of this.effects) {
      effect.setReducedMotion(reduced);
    }
  }

  setQuality(options: {
    readonly bubbleScale: number;
    readonly raysAndShimmer: boolean;
  }): void {
    if (this.disposed) {
      return;
    }
    this.bubblesEffect?.setDensityScale(options.bubbleScale);
    this.raysEffect?.setEnabled(options.raysAndShimmer);
  }

  maybeEmitAnimalBubble(x: number, y: number, z: number): void {
    if (this.disposed) {
      return;
    }
    this.bubblesEffect?.maybeEmitFromAnimal(x, y, z);
  }

  getInfo() {
    const coverage = this.seaweedEffect?.getCoverage() ?? null;
    return {
      active: this.activeNames.filter((name) => waterLayers.has(name)),
      effects: this.effects.map((effect) => effect.name),
      floorTopFraction: this.hasFloorEffect
        ? 1 - FLOOR_MAX_HEIGHT_FRACTION
        : null,
      floorBottomFraction: this.hasFloorEffect ? 1 : null,
      seaweedLeftMaxFraction: coverage ? coverage.leftMaxU : null,
      seaweedRightMinFraction: coverage ? coverage.rightMinU : null,
      seaweedFrontWidthFraction: coverage ? coverage.frontWidthFraction : null,
      reducedMotion: this.reducedMotion,
    };
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const effect of this.effects) {
      effect.dispose();
    }
  }
}

export {
  FLOOR_MAX_HEIGHT_FRACTION,
  KNOWN_SCENERY,
  resolveSceneryList,
  visibleSizeAtZ,
  type SceneryName,
  type WaterEffect,
  type WaterViewport,
} from "./types";
