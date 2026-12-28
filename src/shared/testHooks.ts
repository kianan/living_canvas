import type { ColoringCanvas } from "../color/canvas/ColoringCanvas";
import type { DrawingTransport } from "./transport";
import type { DisplayLook, Drawing } from "./types";

export interface DisplayRendererInfo {
  readonly geometries: number;
  readonly textures: number;
}

export interface DisplaySceneryInfo {
  readonly backdropId: string;
  readonly imageLoaded: boolean;
  readonly imageLoading: boolean;
  /** Original water layers, retained for callers inspecting the tank. */
  readonly active: readonly string[];
  /** All instantiated effects, including those on painted backdrops. */
  readonly effects: readonly string[];
  readonly floorTopFraction: number | null;
  readonly floorBottomFraction: number | null;
  readonly seaweedLeftMaxFraction: number | null;
  readonly seaweedRightMinFraction: number | null;
  readonly seaweedFrontWidthFraction: number | null;
  readonly reducedMotion: boolean;
}

export interface DisplayFrameStats {
  readonly averageMs: number;
  readonly lastMs: number;
  readonly samples: number;
}

export type DisplayFishPhase = "arriving" | "showing" | "swimming" | "leaving";

export type DisplayArrivalKind = "live" | "existing" | "instant";

export interface DisplayNameTagScreenRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly letterHeight: number;
  readonly opacity: number;
  readonly visible: boolean;
  readonly side: "below" | "above";
}

export interface DisplayFishPosition {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly turn: number;
  readonly width: number;
  readonly height: number;
  readonly heading: 1 | -1;
  readonly screenX: number;
  readonly screenY: number;
  readonly screenWidth: number;
  readonly screenHeight: number;
  readonly phase?: DisplayFishPhase;
  readonly motion?: string;
  readonly tilt?: number;
  readonly name?: string;
  readonly nameTag?: DisplayNameTagScreenRect;
}

export interface AddDrawingOptions {
  readonly x?: number;
  readonly y?: number;
  readonly z?: number;
  readonly heading?: 1 | -1;
  readonly speed?: number;
  readonly bobAmplitude?: number;
  readonly arrival?: DisplayArrivalKind;
  readonly fadeDelay?: number;
}

export interface DisplayTestHook {
  addDrawing(drawing: Drawing, options?: AddDrawingOptions): Promise<void>;
  clear(): void;
  setClock(ms: number): void;
  count(): number;
  ids(): string[];
  positions(): DisplayFishPosition[];
  look(): DisplayLook;
  rendererInfo(): DisplayRendererInfo;
  sceneryInfo(): DisplaySceneryInfo;
  frameStats(): DisplayFrameStats;
  isDisposed(): boolean;
}

export interface LivingCanvasTestHooks {
  canvas?: ColoringCanvas;
  display?: DisplayTestHook;
  transport?: DrawingTransport;
  loadTemplate?: (templateId: string) => Promise<void>;
}

declare global {
  interface Window {
    __lc?: LivingCanvasTestHooks;
  }
}

export function isTestMode(search: string = window.location.search): boolean {
  return new URLSearchParams(search).get("test") === "1";
}

export function registerTestHooks(
  hooks: Partial<LivingCanvasTestHooks>,
  search: string = window.location.search,
): void {
  if (!isTestMode(search)) {
    return;
  }

  window.__lc = {
    ...window.__lc,
    ...hooks,
  };
}
