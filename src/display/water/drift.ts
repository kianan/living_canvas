import type { Scene } from "three";
import { createDrift, driftAt } from "./driftMath";
import { SoftSpots, type SpotOptions } from "./softSpots";
import type { WaterPalette, WaterViewport } from "./types";

export class DriftEffect extends SoftSpots {
  readonly name = "drift";
  private readonly dots;

  constructor(
    scene: Scene,
    palette: WaterPalette,
    view: WaterViewport,
    options: SpotOptions,
    id: string,
  ) {
    const dots = createDrift(id, options.random ?? Math.random);
    super(scene, palette.driftColor, dots.length, options);
    this.dots = dots;
    this.resize(view);
  }

  protected draw(time: number): void {
    for (const dot of this.dots) this.add(driftAt(dot, time));
  }
}
