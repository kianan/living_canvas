import type { ColoringCanvas } from "../color/canvas/ColoringCanvas";

export interface LivingCanvasTestHooks {
  canvas?: ColoringCanvas;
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
