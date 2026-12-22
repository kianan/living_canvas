import type { ColoringCanvas } from "../color/canvas/ColoringCanvas";
import type { DrawingTransport } from "./transport";

export interface LivingCanvasTestHooks {
  canvas?: ColoringCanvas;
  transport?: DrawingTransport;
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
