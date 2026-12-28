import type { Backdrop } from "../../shared/types";
import type { WaterViewport } from "./types";

export type Lights = Readonly<NonNullable<Backdrop["lights"]>>;

export function createLights(lights: Lights, random: () => number) {
  return lights.slice(0, 3).map((light) => ({
    ...light,
    phase: random(),
    period: 4 + 3 * random(),
  }));
}

export function glowAt(
  light: ReturnType<typeof createLights>[number],
  crop: WaterViewport["crop"],
  time: number,
) {
  if (!crop) return null;
  const x = (light.x - crop.x) / crop.width;
  const y = 1 - (1 - light.y - crop.y) / crop.height;
  if (x < 0 || x > 1 || y < 0 || y > 1) return null;
  const wave = Math.sin(2 * Math.PI * (light.phase + time / light.period));
  return {
    x,
    y,
    radius: light.radius / crop.height,
    opacity: light.opacity * (0.9 + 0.1 * wave),
  };
}
