import type { Scene } from "three";
import { createLights, glowAt, type Lights } from "./glowMath";
import { SoftSpots, type SpotOptions } from "./softSpots";
import type { WaterPalette, WaterViewport } from "./types";

export class GlowEffect extends SoftSpots {
  readonly name = "glow";
  private readonly lights;
  private crop: WaterViewport["crop"];

  constructor(
    scene: Scene,
    palette: WaterPalette,
    view: WaterViewport,
    options: SpotOptions,
    lights: Lights,
  ) {
    super(scene, palette.glowColor, 3, options);
    this.lights = createLights(lights, options.random ?? Math.random);
    this.resize(view);
  }

  override resize(view: WaterViewport): void {
    this.crop = view.crop;
    super.resize(view);
  }

  protected draw(time: number): void {
    for (const light of this.lights) {
      const spot = glowAt(light, this.crop, time);
      if (spot) this.add(spot);
    }
  }
}
