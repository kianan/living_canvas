/** Rolling window length (ms) for slowest-frame reporting in the `?stats=1` panel. */
export const STATS_SLOWEST_WINDOW_MS = 5_000;

/** Recent window length (ms) for FPS calculation. */
export const STATS_FPS_WINDOW_MS = 1_000;

const OVERLAY_UPDATE_INTERVAL_MS = 250;

export interface FrameSample {
  readonly timeMs: number;
  readonly durationMs: number;
}

export interface FrameWindowSummary {
  readonly fps: number;
  readonly slowestFrameMs: number;
  readonly sampleCount: number;
}

export interface DisplayStatsSnapshot {
  readonly fps: number;
  readonly slowestFrameMs: number;
  readonly animals: number;
  readonly geometries: number;
  readonly textures: number;
}

/** Returns true when `?stats=1` is present in the URL query string. */
export function isStatsEnabled(search: string): boolean {
  return new URLSearchParams(search).get("stats") === "1";
}

/**
 * Pure rolling 5-second frame tracker (no DOM, no Three.js).
 */
export class FrameWindow {
  private readonly samples: FrameSample[] = [];
  private readonly windowMs: number;
  private readonly fpsWindowMs: number;

  constructor(
    windowMs: number = STATS_SLOWEST_WINDOW_MS,
    fpsWindowMs: number = STATS_FPS_WINDOW_MS,
  ) {
    this.windowMs = windowMs;
    this.fpsWindowMs = fpsWindowMs;
  }

  record(timeMs: number, durationMs: number): void {
    if (
      !Number.isFinite(timeMs) ||
      !Number.isFinite(durationMs) ||
      durationMs <= 0
    ) {
      return;
    }

    // If the clock moved backwards, reset the window.
    if (
      this.samples.length > 0 &&
      timeMs < this.samples[this.samples.length - 1].timeMs
    ) {
      this.samples.length = 0;
    }

    this.samples.push({ timeMs, durationMs });
    this.prune(timeMs);
  }

  clear(): void {
    this.samples.length = 0;
  }

  summarize(nowMs?: number): FrameWindowSummary {
    if (this.samples.length === 0) {
      return { fps: 0, slowestFrameMs: 0, sampleCount: 0 };
    }

    const refTime =
      nowMs !== undefined && Number.isFinite(nowMs)
        ? nowMs
        : this.samples[this.samples.length - 1].timeMs;
    this.prune(refTime);

    if (this.samples.length === 0) {
      return { fps: 0, slowestFrameMs: 0, sampleCount: 0 };
    }

    let slowestFrameMs = 0;
    let totalAllMs = 0;
    let recentTotalMs = 0;
    let recentCount = 0;
    const fpsCutoff = refTime - this.fpsWindowMs;

    for (const sample of this.samples) {
      if (sample.durationMs > slowestFrameMs) {
        slowestFrameMs = sample.durationMs;
      }
      totalAllMs += sample.durationMs;
      if (sample.timeMs >= fpsCutoff) {
        recentTotalMs += sample.durationMs;
        recentCount += 1;
      }
    }

    const meanMs =
      recentCount >= 2
        ? recentTotalMs / recentCount
        : totalAllMs / this.samples.length;
    const fps = meanMs > 0 ? 1000 / meanMs : 0;

    return {
      fps,
      slowestFrameMs,
      sampleCount: this.samples.length,
    };
  }

  private prune(refTimeMs: number): void {
    const cutoff = refTimeMs - this.windowMs;
    let dropCount = 0;
    while (
      dropCount < this.samples.length &&
      this.samples[dropCount].timeMs < cutoff
    ) {
      dropCount += 1;
    }
    if (dropCount > 0) {
      this.samples.splice(0, dropCount);
    }
  }
}

export function formatStatsSnapshot(
  snapshot: Readonly<DisplayStatsSnapshot>,
): {
  readonly fps: string;
  readonly slowest: string;
  readonly animals: string;
  readonly geometries: string;
  readonly textures: string;
} {
  return {
    fps: `${Math.round(snapshot.fps)}`,
    slowest: `${snapshot.slowestFrameMs.toFixed(1)} ms`,
    animals: `${snapshot.animals}`,
    geometries: `${snapshot.geometries}`,
    textures: `${snapshot.textures}`,
  };
}

/**
 * Corner HUD panel shown only when `?stats=1` is set on the display page.
 */
export class StatsOverlay {
  private readonly root: HTMLElement;
  private readonly fpsEl: HTMLElement;
  private readonly slowestEl: HTMLElement;
  private readonly animalsEl: HTMLElement;
  private readonly geometriesEl: HTMLElement;
  private readonly texturesEl: HTMLElement;
  private lastRenderMs = -Infinity;
  private hasLiveTiming = false;
  private disposed = false;

  constructor(container: HTMLElement) {
    this.root = document.createElement("aside");
    this.root.className = "stats-panel";
    this.root.dataset.testid = "stats-panel";
    this.root.setAttribute("aria-label", "Display performance stats");

    const addRow = (label: string, testId: string): HTMLElement => {
      const row = document.createElement("div");
      row.className = "stats-row";

      const key = document.createElement("span");
      key.className = "stats-label";
      key.textContent = label;

      const value = document.createElement("span");
      value.className = "stats-value";
      value.dataset.testid = testId;
      value.textContent = "0";

      row.append(key, value);
      this.root.append(row);
      return value;
    };

    this.fpsEl = addRow("FPS", "stats-fps");
    this.slowestEl = addRow("Slowest (5s)", "stats-slowest");
    this.animalsEl = addRow("Animals", "stats-animals");
    this.geometriesEl = addRow("Geometries", "stats-geometries");
    this.texturesEl = addRow("Textures", "stats-textures");

    container.append(this.root);
  }

  update(
    snapshot: Readonly<DisplayStatsSnapshot>,
    nowMs: number,
    force = false,
  ): void {
    if (this.disposed) {
      return;
    }
    const firstLiveSample = !this.hasLiveTiming && snapshot.fps > 0;
    if (
      !force &&
      !firstLiveSample &&
      nowMs - this.lastRenderMs < OVERLAY_UPDATE_INTERVAL_MS
    ) {
      return;
    }
    this.lastRenderMs = nowMs;
    if (snapshot.fps > 0) {
      this.hasLiveTiming = true;
    }

    const formatted = formatStatsSnapshot(snapshot);
    this.fpsEl.textContent = formatted.fps;
    this.slowestEl.textContent = formatted.slowest;
    this.animalsEl.textContent = formatted.animals;
    this.geometriesEl.textContent = formatted.geometries;
    this.texturesEl.textContent = formatted.textures;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.root.remove();
  }
}
