import type { Scene } from "three";
import { createSky, starAt, shootingStarAt, TRAIL_LENGTH } from "./twinkleMath";
import { SoftSpots, type SpotOptions } from "./softSpots";
import type { WaterPalette, WaterViewport } from "./types";

export class TwinkleEffect extends SoftSpots {
  readonly name = "twinkle";
  private readonly sky;

  constructor(
    scene: Scene,
    palette: WaterPalette,
    view: WaterViewport,
    options: SpotOptions,
  ) {
    const sky = createSky(options.random ?? Math.random);
    super(scene, palette.starColor, sky.stars.length + TRAIL_LENGTH, options);
    this.sky = sky;
    this.resize(view);
  }

  protected draw(time: number): void {
    for (const star of this.sky.stars) this.add(starAt(star, time));
    for (let i = 0; i < TRAIL_LENGTH; i++) {
      const spot = shootingStarAt(this.sky, time, i);
      if (!spot) break;
      this.add(spot);
    }
  }
}
