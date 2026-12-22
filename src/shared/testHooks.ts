import type { ColoringCanvas } from "../color/canvas/ColoringCanvas";
import type { DrawingTransport } from "./transport";
import type { Drawing } from "./types";

export interface DisplayFishPosition {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface DisplayTestHook {
  addDrawing(drawing: Drawing): Promise<void>;
  clear(): void;
  count(): number;
  ids(): string[];
  positions(): DisplayFishPosition[];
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
