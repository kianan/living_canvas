export const KNOWN_SCENERY = ["rays", "floor", "seaweed", "bubbles"] as const;

const PICTURE_SCENERY = ["drift", "twinkle", "glow"] as const;
export type SceneryName =
  (typeof KNOWN_SCENERY)[number] | (typeof PICTURE_SCENERY)[number];

const KNOWN_SCENERY_SET: ReadonlySet<string> = new Set<string>([
  ...KNOWN_SCENERY,
  ...PICTURE_SCENERY,
]);

/** Maximum fraction of viewport height occupied by the sandy floor at the bottom. */
export const FLOOR_MAX_HEIGHT_FRACTION = 0.12;

export interface WaterViewport {
  readonly width: number;
  readonly height: number;
  readonly aspect: number;
  readonly crop?: ReturnType<typeof import("../backdrop").backdropCrop>;
  readonly cameraZ: number;
  readonly cameraFovDeg: number;
}

export interface WaterEffect {
  readonly name: SceneryName;
  update(dt: number): void;
  resize(view: Readonly<WaterViewport>): void;
  setReducedMotion(reduced: boolean): void;
  dispose(): void;
}

export interface RgbColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface WaterPalette {
  readonly rayColor: RgbColor;
  readonly shimmerColor: RgbColor;
  readonly sandTop: RgbColor;
  readonly sandBottom: RgbColor;
  readonly sandBack: RgbColor;
  readonly stoneLight: RgbColor;
  readonly stoneDark: RgbColor;
  readonly seaweedBackBase: RgbColor;
  readonly seaweedBackTip: RgbColor;
  readonly seaweedFrontBase: RgbColor;
  readonly seaweedFrontTip: RgbColor;
  readonly driftColor: RgbColor;
  readonly starColor: RgbColor;
  readonly glowColor: RgbColor;
  readonly bubbleRim: RgbColor;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

/**
 * Resolves `theme.scenery` into a deduplicated list of known scenery effect names.
 * Absent or empty lists return `[]`. Unknown names are ignored and reported via `warn`.
 */
export function resolveSceneryList(
  scenery: readonly string[] | undefined,
  warn: (message: string) => void = (message) => console.warn(message),
): SceneryName[] {
  if (!scenery || scenery.length === 0) {
    return [];
  }

  const resolved: SceneryName[] = [];
  const seen = new Set<SceneryName>();

  for (const rawName of scenery) {
    if (!KNOWN_SCENERY_SET.has(rawName)) {
      warn(`Ignoring unknown scenery effect "${rawName}"`);
      continue;
    }
    const name = rawName as SceneryName;
    if (!seen.has(name)) {
      seen.add(name);
      resolved.push(name);
    }
  }

  return resolved;
}

/**
 * Computes the visible world width and height of a perspective frustum at plane `z`.
 */
export function visibleSizeAtZ(
  view: Readonly<WaterViewport>,
  z: number,
): { readonly width: number; readonly height: number } {
  const distance = Math.max(0.1, view.cameraZ - z);
  const safeAspect =
    Number.isFinite(view.aspect) && view.aspect > 0 ? view.aspect : 16 / 9;
  const height = 2 * distance * Math.tan((view.cameraFovDeg * Math.PI) / 360);
  const width = height * safeAspect;
  return { width, height };
}

/**
 * Parses a `#rgb` or `#rrggbb` hex string into normalized `[0, 1]` RGB channels.
 */
export function parseHexRgb(hex: string): RgbColor {
  const trimmed = hex.trim();
  const body = trimmed.startsWith("#") ? trimmed.slice(1) : trimmed;
  if (body.length === 3) {
    const r = parseInt(body[0] + body[0], 16) / 255;
    const g = parseInt(body[1] + body[1], 16) / 255;
    const b = parseInt(body[2] + body[2], 16) / 255;
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return { r, g, b };
    }
  } else if (body.length === 6) {
    const r = parseInt(body.slice(0, 2), 16) / 255;
    const g = parseInt(body.slice(2, 4), 16) / 255;
    const b = parseInt(body.slice(4, 6), 16) / 255;
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return { r, g, b };
    }
  }
  return { r: 0.08, g: 0.28, b: 0.48 };
}

export function mixRgb(
  a: Readonly<RgbColor>,
  b: Readonly<RgbColor>,
  t: number,
): RgbColor {
  const u = clamp01(t);
  return {
    r: a.r + (b.r - a.r) * u,
    g: a.g + (b.g - a.g) * u,
    b: a.b + (b.b - a.b) * u,
  };
}

/**
 * Derives a calm underwater palette harmonized with the theme's background gradient
 * so children's drawings remain the brightest elements in the tank.
 */
export function deriveWaterPalette(
  topHex: string,
  bottomHex: string,
): WaterPalette {
  const top = parseHexRgb(topHex);
  const bottom = parseHexRgb(bottomHex);

  return {
    rayColor: mixRgb(top, { r: 0.9, g: 0.98, b: 1.0 }, 0.72),
    shimmerColor: mixRgb(top, { r: 0.88, g: 0.97, b: 1.0 }, 0.65),
    sandTop: mixRgb({ r: 0.82, g: 0.74, b: 0.56 }, bottom, 0.32),
    sandBottom: mixRgb({ r: 0.56, g: 0.51, b: 0.41 }, bottom, 0.52),
    sandBack: mixRgb({ r: 0.62, g: 0.58, b: 0.48 }, bottom, 0.56),
    stoneLight: mixRgb({ r: 0.6, g: 0.62, b: 0.6 }, top, 0.22),
    stoneDark: mixRgb({ r: 0.28, g: 0.32, b: 0.36 }, bottom, 0.5),
    seaweedBackBase: mixRgb({ r: 0.08, g: 0.36, b: 0.32 }, bottom, 0.45),
    seaweedBackTip: mixRgb({ r: 0.14, g: 0.52, b: 0.44 }, top, 0.22),
    seaweedFrontBase: mixRgb({ r: 0.1, g: 0.44, b: 0.34 }, bottom, 0.3),
    seaweedFrontTip: mixRgb({ r: 0.2, g: 0.62, b: 0.46 }, top, 0.18),
    driftColor: mixRgb(top, parseHexRgb("#ffffff"), 0.8),
    starColor: mixRgb(top, parseHexRgb("#fffaff"), 0.9),
    glowColor: parseHexRgb("#ffda94"),
    bubbleRim: mixRgb(top, { r: 0.92, g: 0.98, b: 1.0 }, 0.8),
  };
}
