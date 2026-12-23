import { bobMotion, type BobMotionState } from "./bob";
import { crawlMotion, type CrawlMotionState } from "./crawl";
import { flapMotion, type FlapMotionState } from "./flap";
import { jetMotion, type JetMotionState } from "./jet";
import { paddleMotion, type PaddleMotionState } from "./paddle";
import { pulseMotion, type PulseMotionState } from "./pulse";
import { swayMotion, type SwayMotionState } from "./sway";
import { swimMotion, type SwimMotionState } from "./swim";
import {
  isMotionKind,
  KNOWN_MOTIONS,
  type MotionArea,
  type MotionCreateParams,
  type MotionKind,
  type MotionModule,
  type MotionPose,
  type MotionStepOptions,
} from "./types";
import { walkMotion, type WalkMotionState } from "./walk";

export type AnyMotionState =
  | SwimMotionState
  | PulseMotionState
  | JetMotionState
  | PaddleMotionState
  | FlapMotionState
  | BobMotionState
  | WalkMotionState
  | CrawlMotionState
  | SwayMotionState;

export const MOTION_MODULES = {
  swim: swimMotion,
  pulse: pulseMotion,
  jet: jetMotion,
  paddle: paddleMotion,
  flap: flapMotion,
  bob: bobMotion,
  walk: walkMotion,
  crawl: crawlMotion,
  sway: swayMotion,
} as const;

export type MotionModuleFor<K extends MotionKind> = (typeof MOTION_MODULES)[K];

export function getMotionModule<K extends MotionKind>(
  kind: K,
): MotionModuleFor<K> {
  return MOTION_MODULES[kind];
}

/**
 * Reads an optional `?motion=<kind>` override from a URL query string.
 */
export function readMotionQuery(search: string): string | null {
  const params = new URLSearchParams(search);
  if (!params.has("motion")) {
    return null;
  }
  const raw = params.get("motion")?.trim() ?? "";
  return raw.length > 0 ? raw : null;
}

export interface ResolveMotionParams {
  readonly queryMotion?: string | null;
  readonly templateMotion?: string | null;
  readonly themeMotion?: string | null;
}

/**
 * Resolves the active motion kind:
 * 1. `?motion=<kind>` query override (if present and non-empty).
 * 2. Template `.json` `motion` (if present).
 * 3. Theme `theme.json` `motion` (default).
 * Any unknown motion name falls back to `"swim"` with a single `warn(...)` call.
 */
export function resolveMotionKind(
  params: Readonly<ResolveMotionParams>,
  warn: (message: string) => void = (message) => console.warn(message),
): MotionKind {
  const query = params.queryMotion?.trim();
  const template = params.templateMotion?.trim();
  const theme = params.themeMotion?.trim();

  const candidate =
    query && query.length > 0
      ? query
      : template && template.length > 0
        ? template
        : theme && theme.length > 0
          ? theme
          : "swim";

  if (isMotionKind(candidate)) {
    return candidate;
  }

  warn(`Unknown motion "${candidate}"; falling back to "swim"`);
  return "swim";
}

export function createMotionState(
  kind: MotionKind,
  params: Readonly<MotionCreateParams>,
  random: () => number = Math.random,
): AnyMotionState {
  switch (kind) {
    case "swim":
      return swimMotion.create(params, random);
    case "pulse":
      return pulseMotion.create(params, random);
    case "jet":
      return jetMotion.create(params, random);
    case "paddle":
      return paddleMotion.create(params, random);
    case "flap":
      return flapMotion.create(params, random);
    case "bob":
      return bobMotion.create(params, random);
    case "walk":
      return walkMotion.create(params, random);
    case "crawl":
      return crawlMotion.create(params, random);
    case "sway":
      return swayMotion.create(params, random);
  }
}

export function stepMotionState(
  state: Readonly<AnyMotionState>,
  dt: number,
  area: Readonly<MotionArea>,
  options?: Readonly<MotionStepOptions>,
): AnyMotionState {
  switch (state.kind) {
    case "swim":
      return swimMotion.step(state, dt, area, options);
    case "pulse":
      return pulseMotion.step(state, dt, area, options);
    case "jet":
      return jetMotion.step(state, dt, area, options);
    case "paddle":
      return paddleMotion.step(state, dt, area, options);
    case "flap":
      return flapMotion.step(state, dt, area, options);
    case "bob":
      return bobMotion.step(state, dt, area, options);
    case "walk":
      return walkMotion.step(state, dt, area, options);
    case "crawl":
      return crawlMotion.step(state, dt, area, options);
    case "sway":
      return swayMotion.step(state, dt, area, options);
  }
}

export {
  bobMotion,
  crawlMotion,
  flapMotion,
  isMotionKind,
  jetMotion,
  KNOWN_MOTIONS,
  paddleMotion,
  pulseMotion,
  swayMotion,
  swimMotion,
  walkMotion,
};

export type {
  BobMotionState,
  CrawlMotionState,
  FlapMotionState,
  JetMotionState,
  MotionArea,
  MotionCreateParams,
  MotionKind,
  MotionModule,
  MotionPose,
  MotionStepOptions,
  PaddleMotionState,
  PulseMotionState,
  SwayMotionState,
  SwimMotionState,
  WalkMotionState,
};
