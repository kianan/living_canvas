import { smoothstep } from "./turn";

export type StagePhase = "arriving" | "showing" | "swimming" | "leaving";

export type ArrivalKind = "live" | "existing" | "instant";

export type LeaveMode = "swim" | "fade";

/** Maximum number of live arrivals waiting in the show line before extras come in quickly. */
export const MAX_WAITING_LINE = 5;

/** Seconds between consecutive launches from the arrival waiting line. */
export const QUEUE_SPACING_SECONDS = 1.2;

/** Duration of the drop-in from top surface to the front show position (seconds). */
export const ARRIVE_DROP_SECONDS = 0.75;

/** Duration of the front-and-center show pose (seconds). */
export const SHOW_DURATION_SECONDS = 2.0;

/** Duration of the smooth glide from show pose into normal swimming (seconds). */
export const JOIN_DURATION_SECONDS = 0.8;

/** Scale multiplier during the front-and-center show. */
export const SHOW_SCALE = 1.8;

/** Gentle vertical hover amplitude during the show (world units). */
export const SHOW_HOVER_AMPLITUDE = 0.06;

/** Duration of a quick overflow arrival (> 5 waiting, no big show) in seconds. */
export const QUICK_ARRIVE_SECONDS = 0.65;

/** Spread window across which existing drawings start fading in after a refresh (seconds). */
export const EXISTING_SPREAD_SECONDS = 1.4;

/** Fade-in duration for existing drawings and reduced-motion arrivals (seconds). */
export const FADE_IN_SECONDS = 0.6;

/** Swim-off duration when leaving over maxOnScreen or on New Tank (seconds). */
export const LEAVE_DURATION_SECONDS = 1.5;

/** Fade-out duration when leaving under prefers-reduced-motion (seconds). */
export const REDUCED_LEAVE_SECONDS = 0.6;

/** Maximum number of animals animating off-screen at once when evicting over maxOnScreen. */
export const MAX_CONCURRENT_LEAVING = 5;

/** Preferred depth for the front-and-center show (in front of swimming depths [-6, 2]). */
export const SHOW_PREFERRED_Z = 2.1;

/** Minimum depth when pulling back slightly on narrow screens to keep >= 1.5x screen size. */
export const SHOW_MIN_Z = 0.8;

const TIME_EPSILON = 1e-9;
const MAX_STEP_ITERATIONS = 1000;
const LEAVE_TURN_SECONDS = 0.35;

export interface ScreenRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface ShowPlacementParams {
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly cameraZ: number;
  readonly cameraFovDeg: number;
  readonly fishWidth: number;
  readonly fishHeight: number;
  readonly showScale?: number;
  readonly preferredZ?: number;
  readonly minZ?: number;
  readonly qrRect: Readonly<ScreenRect> | null;
  readonly marginPx?: number;
}

export interface ShowPlacement {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly surfaceY: number;
  readonly screenX: number;
  readonly screenY: number;
  readonly screenWidth: number;
  readonly screenHeight: number;
}

export interface StagePoseSnapshot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Multiplier on top of normal crowd scale (`1` = normal, `1.8` = show). */
  readonly scale: number;
  readonly rotationY: number;
}

export interface StagePose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scaleMultiplier: number;
  readonly rotationY: number;
  readonly opacity: number;
  readonly visible: boolean;
}

export interface StageItem {
  readonly id: string;
  readonly instanceId: number;
  readonly phase: StagePhase;
  readonly phaseElapsed: number;
  readonly waiting: boolean;
  readonly quick: boolean;
  readonly joinElapsed: number;
  readonly joinDuration: number;
  readonly fadeDelay: number;
  readonly fadeDuration: number;
  readonly fadeElapsed: number;
  readonly leaveDuration: number;
  readonly leaveMode: LeaveMode;
  readonly exitDirection: 1 | -1;
}

export interface StagecraftState {
  readonly nextInstanceId: number;
  readonly reducedMotion: boolean;
  readonly launchCooldown: number;
  readonly waitingQueue: readonly number[];
  readonly active: readonly StageItem[];
  readonly leaving: readonly StageItem[];
}

export interface EnqueueArrivalOptions {
  readonly kind: ArrivalKind;
  readonly fadeDelay?: number;
}

export interface EnqueueArrivalResult {
  readonly state: StagecraftState;
  readonly item: StageItem;
  readonly launchedSplash: boolean;
}

export interface StepStagecraftResult {
  readonly state: StagecraftState;
  readonly splashIds: readonly string[];
  readonly splashInstanceIds: readonly number[];
  readonly joinedInstanceIds: readonly number[];
  readonly removedIds: readonly string[];
  readonly removedInstanceIds: readonly number[];
}

export interface StartLeavingResult {
  readonly state: StagecraftState;
  readonly removedImmediately: boolean;
  readonly item: StageItem | null;
}

export interface NewTankResult {
  readonly state: StagecraftState;
  readonly leavingItems: readonly StageItem[];
  readonly removedIds: readonly string[];
  readonly removedInstanceIds: readonly number[];
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value === 0 ? 0 : value;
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

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function rectsOverlap(a: Readonly<ScreenRect>, b: Readonly<ScreenRect>): boolean {
  return (
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  );
}

function viewportOverflow(
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  vw: number,
  vh: number,
): number {
  const overLeft = Math.max(0, halfW - cx);
  const overRight = Math.max(0, cx + halfW - vw);
  const overTop = Math.max(0, halfH - cy);
  const overBottom = Math.max(0, cy + halfH - vh);
  return overLeft + overRight + overTop + overBottom;
}

export function createStagecraft(options?: {
  readonly reducedMotion?: boolean;
}): StagecraftState {
  return {
    nextInstanceId: 1,
    reducedMotion: options?.reducedMotion ?? false,
    launchCooldown: 0,
    waitingQueue: [],
    active: [],
    leaving: [],
  };
}

/**
 * Computes evenly spread fade-in delays (in seconds) for existing drawings
 * restored after a page refresh.
 */
export function computeExistingFadeDelays(count: number): number[] {
  if (count <= 0) {
    return [];
  }
  if (count === 1) {
    return [0];
  }
  const delays: number[] = [];
  for (let i = 0; i < count; i += 1) {
    delays.push((i / (count - 1)) * EXISTING_SPREAD_SECONDS);
  }
  return delays;
}

/**
 * Picks the horizontal exit direction toward the nearest side edge.
 */
export function nearestExitDirection(
  x: number,
  minX: number,
  maxX: number,
): 1 | -1 {
  const low = Math.min(minX, maxX);
  const high = Math.max(minX, maxX);
  const distLeft = x - low;
  const distRight = high - x;
  return distLeft < distRight ? -1 : 1;
}

/**
 * Registers a newly loaded drawing in stagecraft.
 * - `"live"` enters the arrival show (or queues if another recently launched, or
 *   comes in quickly without the show when 5 are already waiting).
 * - `"existing"` enters swimming directly with a gentle fade-in and no splash.
 * - `"instant"` enters swimming immediately at full opacity (for direct hook calls).
 * Under `prefers-reduced-motion`, `"live"` fades in smoothly without drop/splash/show.
 */
export function enqueueArrival(
  state: Readonly<StagecraftState>,
  id: string,
  options: Readonly<EnqueueArrivalOptions>,
): EnqueueArrivalResult {
  const instanceId = state.nextInstanceId;
  const nextInstanceId = instanceId + 1;

  if (options.kind === "instant") {
    const item: StageItem = {
      id,
      instanceId,
      phase: "swimming",
      phaseElapsed: 0,
      waiting: false,
      quick: false,
      joinElapsed: 0,
      joinDuration: 0,
      fadeDelay: 0,
      fadeDuration: 0,
      fadeElapsed: 0,
      leaveDuration: 0,
      leaveMode: "swim",
      exitDirection: 1,
    };
    return {
      state: {
        ...state,
        nextInstanceId,
        active: [...state.active, item],
      },
      item,
      launchedSplash: false,
    };
  }

  if (options.kind === "existing" || state.reducedMotion) {
    const safeDelay =
      options.kind === "existing" &&
      options.fadeDelay !== undefined &&
      Number.isFinite(options.fadeDelay) &&
      options.fadeDelay > 0
        ? options.fadeDelay
        : 0;
    const item: StageItem = {
      id,
      instanceId,
      phase: "swimming",
      phaseElapsed: 0,
      waiting: false,
      quick: false,
      joinElapsed: 0,
      joinDuration: 0,
      fadeDelay: safeDelay,
      fadeDuration: FADE_IN_SECONDS,
      fadeElapsed: 0,
      leaveDuration: 0,
      leaveMode: "fade",
      exitDirection: 1,
    };
    return {
      state: {
        ...state,
        nextInstanceId,
        active: [...state.active, item],
      },
      item,
      launchedSplash: false,
    };
  }

  // Live arrival with full motion enabled.
  if (state.launchCooldown <= TIME_EPSILON && state.waitingQueue.length === 0) {
    const item: StageItem = {
      id,
      instanceId,
      phase: "arriving",
      phaseElapsed: 0,
      waiting: false,
      quick: false,
      joinElapsed: 0,
      joinDuration: 0,
      fadeDelay: 0,
      fadeDuration: 0,
      fadeElapsed: 0,
      leaveDuration: 0,
      leaveMode: "swim",
      exitDirection: 1,
    };
    return {
      state: {
        ...state,
        nextInstanceId,
        launchCooldown: QUEUE_SPACING_SECONDS,
        active: [...state.active, item],
      },
      item,
      launchedSplash: true,
    };
  }

  if (state.waitingQueue.length < MAX_WAITING_LINE) {
    const item: StageItem = {
      id,
      instanceId,
      phase: "arriving",
      phaseElapsed: 0,
      waiting: true,
      quick: false,
      joinElapsed: 0,
      joinDuration: 0,
      fadeDelay: 0,
      fadeDuration: 0,
      fadeElapsed: 0,
      leaveDuration: 0,
      leaveMode: "swim",
      exitDirection: 1,
    };
    return {
      state: {
        ...state,
        nextInstanceId,
        waitingQueue: [...state.waitingQueue, instanceId],
        active: [...state.active, item],
      },
      item,
      launchedSplash: false,
    };
  }

  // More than 5 waiting: come in quickly and without the show.
  const item: StageItem = {
    id,
    instanceId,
    phase: "arriving",
    phaseElapsed: 0,
    waiting: false,
    quick: true,
    joinElapsed: 0,
    joinDuration: 0,
    fadeDelay: 0,
    fadeDuration: 0,
    fadeElapsed: 0,
    leaveDuration: 0,
    leaveMode: "swim",
    exitDirection: 1,
  };
  return {
    state: {
      ...state,
      nextInstanceId,
      active: [...state.active, item],
    },
    item,
    launchedSplash: false,
  };
}

/**
 * Transitions an active item into `"leaving"`, removing it immediately from `active`
 * (so `count()` and `ids()` exclude it right away).
 * At most `MAX_CONCURRENT_LEAVING` (5) items leave at once unless `ignoreCap` is set;
 * overflow items (and hidden queued items) are removed immediately.
 */
export function startLeaving(
  state: Readonly<StagecraftState>,
  instanceId: number,
  exitDirection: 1 | -1,
  options?: { readonly ignoreCap?: boolean },
): StartLeavingResult {
  const index = state.active.findIndex(
    (entry) => entry.instanceId === instanceId,
  );
  if (index === -1) {
    return { state, removedImmediately: false, item: null };
  }

  const target = state.active[index];
  const nextActive = [
    ...state.active.slice(0, index),
    ...state.active.slice(index + 1),
  ];
  const nextQueue = state.waitingQueue.filter((queued) => queued !== instanceId);

  if (
    target.waiting ||
    (!options?.ignoreCap && state.leaving.length >= MAX_CONCURRENT_LEAVING)
  ) {
    return {
      state: {
        ...state,
        active: nextActive,
        waitingQueue: nextQueue,
      },
      removedImmediately: true,
      item: target,
    };
  }

  const leavingItem: StageItem = {
    ...target,
    phase: "leaving",
    phaseElapsed: 0,
    waiting: false,
    quick: false,
    leaveDuration: state.reducedMotion
      ? REDUCED_LEAVE_SECONDS
      : LEAVE_DURATION_SECONDS,
    leaveMode: state.reducedMotion ? "fade" : "swim",
    exitDirection,
  };

  return {
    state: {
      ...state,
      active: nextActive,
      waitingQueue: nextQueue,
      leaving: [...state.leaving, leavingItem],
    },
    removedImmediately: false,
    item: leavingItem,
  };
}

/**
 * Starts a New Tank: cancels queued arrivals, resets launch spacing so the new tank
 * begins straight away, moves all visible animals to `"leaving"` (swims off in ~1.5 s
 * or fades out under reduced motion), and empties `active` immediately (`count() === 0`).
 */
export function triggerNewTank(
  state: Readonly<StagecraftState>,
  getExitDirection: (item: Readonly<StageItem>) => 1 | -1,
): NewTankResult {
  const leavingItems: StageItem[] = [];
  const removedIds: string[] = [];
  const removedInstanceIds: number[] = [];

  for (const item of state.active) {
    if (item.waiting) {
      removedIds.push(item.id);
      removedInstanceIds.push(item.instanceId);
    } else {
      leavingItems.push({
        ...item,
        phase: "leaving",
        phaseElapsed: 0,
        waiting: false,
        quick: false,
        leaveDuration: state.reducedMotion
          ? REDUCED_LEAVE_SECONDS
          : LEAVE_DURATION_SECONDS,
        leaveMode: state.reducedMotion ? "fade" : "swim",
        exitDirection: getExitDirection(item),
      });
    }
  }

  return {
    state: {
      ...state,
      launchCooldown: 0,
      waitingQueue: [],
      active: [],
      leaving: [...state.leaving, ...leavingItems],
    },
    leavingItems,
    removedIds,
    removedInstanceIds,
  };
}

/**
 * Updates the reduced-motion flag; when enabled, immediately calms any active
 * arrival/show into gentle swimming and switches leavers to fade-out.
 */
export function setStagecraftReducedMotion(
  state: Readonly<StagecraftState>,
  reducedMotion: boolean,
): StagecraftState {
  if (state.reducedMotion === reducedMotion) {
    return state;
  }

  if (!reducedMotion) {
    return {
      ...state,
      reducedMotion: false,
    };
  }

  const nextActive: StageItem[] = state.active.map((item) => {
    if (item.phase === "arriving" || item.phase === "showing") {
      return {
        ...item,
        phase: "swimming",
        phaseElapsed: 0,
        waiting: false,
        quick: false,
        joinElapsed: 0,
        joinDuration: 0,
        fadeDelay: 0,
        fadeDuration: 0,
        fadeElapsed: 0,
      };
    }
    return {
      ...item,
      joinElapsed: item.joinDuration,
    };
  });

  const nextLeaving: StageItem[] = state.leaving.map((item) => ({
    ...item,
    leaveMode: "fade",
    leaveDuration: Math.min(item.leaveDuration, REDUCED_LEAVE_SECONDS),
  }));

  return {
    ...state,
    reducedMotion: true,
    launchCooldown: 0,
    waitingQueue: [],
    active: nextActive,
    leaving: nextLeaving,
  };
}

/**
 * Advances all stagecraft timers and transitions by `dt` seconds using exact
 * event-driven sub-stepping so one long step matches several short steps.
 */
export function stepStagecraft(
  state: Readonly<StagecraftState>,
  dt: number,
): StepStagecraftResult {
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  if (safeDt === 0) {
    return {
      state,
      splashIds: [],
      splashInstanceIds: [],
      joinedInstanceIds: [],
      removedIds: [],
      removedInstanceIds: [],
    };
  }

  let launchCooldown = state.launchCooldown;
  const waitingQueue = [...state.waitingQueue];
  let active = state.active.map((item) => ({ ...item }));
  let leaving = state.leaving.map((item) => ({ ...item }));

  const splashIds: string[] = [];
  const splashInstanceIds: number[] = [];
  const joinedInstanceIds: number[] = [];
  const removedIds: string[] = [];
  const removedInstanceIds: number[] = [];

  let remainingDt = safeDt;
  let iterations = 0;

  while (remainingDt > TIME_EPSILON && iterations < MAX_STEP_ITERATIONS) {
    iterations += 1;

    let step = remainingDt;

    if (launchCooldown > TIME_EPSILON) {
      step = Math.min(step, launchCooldown);
    } else if (waitingQueue.length > 0) {
      step = 0;
    }

    for (const item of active) {
      if (item.phase === "arriving" && !item.waiting) {
        const dur = item.quick ? QUICK_ARRIVE_SECONDS : ARRIVE_DROP_SECONDS;
        const rem = dur - item.phaseElapsed;
        step = rem > TIME_EPSILON ? Math.min(step, rem) : 0;
      } else if (item.phase === "showing") {
        const rem = SHOW_DURATION_SECONDS - item.phaseElapsed;
        step = rem > TIME_EPSILON ? Math.min(step, rem) : 0;
      }
    }

    for (const item of leaving) {
      const rem = item.leaveDuration - item.phaseElapsed;
      step = rem > TIME_EPSILON ? Math.min(step, rem) : 0;
    }

    // 1. Advance continuous timers by `step`.
    if (step > 0) {
      launchCooldown = Math.max(0, launchCooldown - step);
      for (const item of active) {
        if (item.phase === "arriving" && !item.waiting) {
          item.phaseElapsed += step;
        } else if (item.phase === "showing") {
          item.phaseElapsed += step;
        } else if (item.phase === "swimming") {
          item.phaseElapsed += step;
          if (item.joinDuration > 0 && item.joinElapsed < item.joinDuration) {
            item.joinElapsed = Math.min(
              item.joinDuration,
              item.joinElapsed + step,
            );
          }
          if (item.fadeDuration > 0) {
            const fadeEnd = item.fadeDelay + item.fadeDuration;
            if (item.fadeElapsed < fadeEnd) {
              item.fadeElapsed = Math.min(fadeEnd, item.fadeElapsed + step);
            }
          }
        }
      }
      for (const item of leaving) {
        item.phaseElapsed += step;
      }
      remainingDt = Math.max(0, remainingDt - step);
    }

    // 2. Process phase transitions at this instant.
    const newlyShowingIds = new Set<number>();

    for (const item of active) {
      if (item.phase === "arriving" && !item.waiting) {
        if (item.quick) {
          if (item.phaseElapsed >= QUICK_ARRIVE_SECONDS - TIME_EPSILON) {
            item.phase = "swimming";
            item.phaseElapsed = 0;
            item.quick = false;
            item.joinElapsed = 0;
            item.joinDuration = 0;
          }
        } else if (item.phaseElapsed >= ARRIVE_DROP_SECONDS - TIME_EPSILON) {
          item.phase = "showing";
          item.phaseElapsed = 0;
          newlyShowingIds.add(item.instanceId);
        }
      }
    }

    for (const item of active) {
      if (item.phase === "showing" && !newlyShowingIds.has(item.instanceId)) {
        const yielded = newlyShowingIds.size > 0;
        const finished =
          item.phaseElapsed >= SHOW_DURATION_SECONDS - TIME_EPSILON;
        if (yielded || finished) {
          item.phase = "swimming";
          item.phaseElapsed = 0;
          item.joinElapsed = 0;
          item.joinDuration = JOIN_DURATION_SECONDS;
          joinedInstanceIds.push(item.instanceId);
        }
      }
    }

    // 3. Pop next queued arrival if cooldown has elapsed.
    if (launchCooldown <= TIME_EPSILON && waitingQueue.length > 0) {
      const nextId = waitingQueue.shift();
      if (nextId !== undefined) {
        const queuedItem = active.find((entry) => entry.instanceId === nextId);
        if (queuedItem && queuedItem.waiting) {
          queuedItem.waiting = false;
          queuedItem.phase = "arriving";
          queuedItem.phaseElapsed = 0;
          launchCooldown = QUEUE_SPACING_SECONDS;
          splashIds.push(queuedItem.id);
          splashInstanceIds.push(queuedItem.instanceId);
        }
      }
    }

    // 4. Remove completed leavers.
    const stillLeaving: typeof leaving = [];
    for (const item of leaving) {
      if (item.phaseElapsed >= item.leaveDuration - TIME_EPSILON) {
        removedIds.push(item.id);
        removedInstanceIds.push(item.instanceId);
      } else {
        stillLeaving.push(item);
      }
    }
    leaving = stillLeaving;

    // Normalize array reference if needed.
    active = active.slice();
  }

  return {
    state: {
      nextInstanceId: state.nextInstanceId,
      reducedMotion: state.reducedMotion,
      launchCooldown,
      waitingQueue,
      active,
      leaving,
    },
    splashIds,
    splashInstanceIds,
    joinedInstanceIds,
    removedIds,
    removedInstanceIds,
  };
}

/**
 * Returns true when no arrivals, shows, joins, fade-ins, or leavers remain in progress.
 */
export function isStagecraftCalm(state: Readonly<StagecraftState>): boolean {
  if (state.waitingQueue.length > 0 || state.leaving.length > 0) {
    return false;
  }
  for (const item of state.active) {
    if (item.phase !== "swimming") {
      return false;
    }
    if (item.joinDuration > 0 && item.joinElapsed < item.joinDuration - TIME_EPSILON) {
      return false;
    }
    if (
      item.fadeDuration > 0 &&
      item.fadeElapsed < item.fadeDelay + item.fadeDuration - TIME_EPSILON
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Pure helper computing a front-and-center show position that stays clear of the QR card
 * on desktop, iPad portrait, and resized viewports while maintaining >= 1.5x visual scale.
 */
export function computeShowPlacement(
  params: Readonly<ShowPlacementParams>,
): ShowPlacement {
  const vw = Math.max(1, params.viewportWidth);
  const vh = Math.max(1, params.viewportHeight);
  const showScale = params.showScale ?? SHOW_SCALE;
  const preferredZ = params.preferredZ ?? SHOW_PREFERRED_Z;
  const minZ = params.minZ ?? SHOW_MIN_Z;
  const marginPx = params.marginPx ?? 24;

  const tanHalfFov = Math.tan((params.cameraFovDeg * Math.PI) / 360);
  const pxPerUnitAtZ = (z: number): number => {
    const distance = Math.max(0.1, params.cameraZ - z);
    return vh / (2 * distance * tanHalfFov);
  };

  const hasQr =
    params.qrRect !== null &&
    params.qrRect.right > params.qrRect.left &&
    params.qrRect.bottom > params.qrRect.top;

  const forbidden: ScreenRect | null =
    hasQr && params.qrRect
      ? {
          left: params.qrRect.left - marginPx,
          top: params.qrRect.top - marginPx,
          right: params.qrRect.right + marginPx,
          bottom: params.qrRect.bottom + marginPx,
        }
      : null;

  const worldShowW = Math.max(0.01, params.fishWidth * showScale);
  const worldShowH = Math.max(0.01, params.fishHeight * showScale);

  // Choose the safe region (left of QR or above QR) that best fits the fish.
  const leftRegionW = forbidden
    ? Math.max(1, forbidden.left - marginPx)
    : Math.max(1, vw - 2 * marginPx);
  const leftRegionH = Math.max(1, vh - 2 * marginPx);

  const aboveRegionW = Math.max(1, vw - 2 * marginPx);
  const aboveRegionH = forbidden
    ? Math.max(1, forbidden.top - marginPx)
    : Math.max(1, vh - 2 * marginPx);

  const leftFit = Math.min(leftRegionW / worldShowW, leftRegionH / worldShowH);
  const aboveFit = Math.min(
    aboveRegionW / worldShowW,
    aboveRegionH / worldShowH,
  );
  const bestFitPxPerUnit = Math.max(leftFit, aboveFit);

  let z = preferredZ;
  const preferredPxPerUnit = pxPerUnitAtZ(preferredZ);
  if (preferredPxPerUnit > bestFitPxPerUnit && bestFitPxPerUnit > 0) {
    const neededDistance = vh / (2 * tanHalfFov * bestFitPxPerUnit);
    const neededZ = params.cameraZ - neededDistance;
    z = clamp(neededZ, minZ, preferredZ);
  }

  const pxPerUnit = pxPerUnitAtZ(z);
  const screenWidth = worldShowW * pxPerUnit;
  const screenHeight = worldShowH * pxPerUnit;
  const halfW = screenWidth / 2;
  const halfH = screenHeight / 2;

  let screenX = vw / 2;
  let screenY = vh / 2;

  if (forbidden) {
    const centeredBox: ScreenRect = {
      left: screenX - halfW,
      top: screenY - halfH,
      right: screenX + halfW,
      bottom: screenY + halfH,
    };

    if (rectsOverlap(centeredBox, forbidden)) {
      // Candidate A: place clear to the left of the QR card.
      const leftX = forbidden.left - halfW;
      const leftY =
        halfH * 2 + marginPx * 2 <= vh
          ? clamp(screenY, halfH + marginPx, vh - halfH - marginPx)
          : vh / 2;
      const leftOverflow = viewportOverflow(leftX, leftY, halfW, halfH, vw, vh);

      // Candidate B: place clear above the QR card.
      const aboveX =
        halfW * 2 + marginPx * 2 <= vw
          ? clamp(screenX, halfW + marginPx, vw - halfW - marginPx)
          : vw / 2;
      const aboveY = forbidden.top - halfH;
      const aboveOverflow = viewportOverflow(
        aboveX,
        aboveY,
        halfW,
        halfH,
        vw,
        vh,
      );

      if (leftOverflow < aboveOverflow) {
        screenX = leftX;
        screenY = leftY;
      } else if (aboveOverflow < leftOverflow) {
        screenX = aboveX;
        screenY = aboveY;
      } else {
        const leftDist = Math.hypot(leftX - vw / 2, leftY - vh / 2);
        const aboveDist = Math.hypot(aboveX - vw / 2, aboveY - vh / 2);
        if (leftDist <= aboveDist) {
          screenX = leftX;
          screenY = leftY;
        } else {
          screenX = aboveX;
          screenY = aboveY;
        }
      }
    }
  }

  const worldX = (screenX - vw / 2) / pxPerUnit;
  const worldY = -(screenY - vh / 2) / pxPerUnit;
  const surfaceY = vh / 2 / pxPerUnit;

  return {
    x: worldX === 0 ? 0 : worldX,
    y: worldY === 0 ? 0 : worldY,
    z,
    surfaceY,
    screenX,
    screenY,
    screenWidth,
    screenHeight,
  };
}

export interface EvaluateStagePoseParams {
  readonly item: Readonly<StageItem>;
  readonly swimPose: Readonly<StagePoseSnapshot>;
  readonly showTarget: Readonly<ShowPlacement>;
  readonly fishHeight: number;
  readonly joinFrom: Readonly<StagePoseSnapshot> | null;
  readonly leaveStart: Readonly<StagePoseSnapshot> | null;
  readonly leaveTargetX: number;
  readonly exitRotationY: number;
  /** True for floor-walking animals (crab): sinks to the floor on arrival and scuttles along it when leaving. */
  readonly isFloorAnimal?: boolean;
}

/**
 * Pure pose evaluation for a stagecraft item at its current phase and timers.
 */
export function evaluateStagePose(
  params: Readonly<EvaluateStagePoseParams>,
): StagePose {
  const {
    item,
    swimPose,
    showTarget,
    fishHeight,
    joinFrom,
    leaveStart,
    leaveTargetX,
    exitRotationY,
  } = params;

  if (item.phase === "arriving") {
    if (item.waiting) {
      return {
        x: showTarget.x,
        y: showTarget.surfaceY + fishHeight * 0.65,
        z: showTarget.z,
        scaleMultiplier: 1,
        rotationY: 0,
        opacity: 0,
        visible: false,
      };
    }

    if (item.quick) {
      const u = clamp01(item.phaseElapsed / QUICK_ARRIVE_SECONDS);
      const ease = 1 - (1 - u) ** 3;
      const startY = showTarget.surfaceY + fishHeight * 0.5;
      const opacity = smoothstep(clamp01(u * 2.5));
      return {
        x: swimPose.x,
        y: lerp(startY, swimPose.y, ease),
        z: swimPose.z,
        scaleMultiplier: 1,
        rotationY: swimPose.rotationY,
        opacity,
        visible: opacity > 0.001,
      };
    }

    const u = clamp01(item.phaseElapsed / ARRIVE_DROP_SECONDS);
    const ease = 1 - (1 - u) ** 3;
    const startY = showTarget.surfaceY + fishHeight * 0.65;
    return {
      x: showTarget.x,
      y: lerp(startY, showTarget.y, ease),
      z: showTarget.z,
      scaleMultiplier: lerp(1, SHOW_SCALE, smoothstep(u)),
      rotationY: 0,
      opacity: 1,
      visible: true,
    };
  }

  if (item.phase === "showing") {
    const hoverY = Math.sin(item.phaseElapsed * 2.2) * SHOW_HOVER_AMPLITUDE;
    return {
      x: showTarget.x,
      y: showTarget.y + hoverY,
      z: showTarget.z,
      scaleMultiplier: SHOW_SCALE,
      rotationY: 0,
      opacity: 1,
      visible: true,
    };
  }

  if (item.phase === "leaving") {
    const u =
      item.leaveDuration > 0
        ? clamp01(item.phaseElapsed / item.leaveDuration)
        : 1;
    if (item.leaveMode === "fade") {
      const opacity = 1 - smoothstep(u);
      return {
        x: swimPose.x,
        y: swimPose.y,
        z: swimPose.z,
        scaleMultiplier: 1,
        rotationY: swimPose.rotationY,
        opacity,
        visible: opacity > 0.001,
      };
    }

    const start = leaveStart ?? swimPose;
    const travelEase = u * (0.35 + 0.65 * u);
    const turnEase = smoothstep(clamp01(item.phaseElapsed / LEAVE_TURN_SECONDS));
    const scaleEase = smoothstep(clamp01(u * 2));
    const leaveY = params.isFloorAnimal
      ? start.y + 0.5 * (1 - Math.cos(item.phaseElapsed * 12.0)) * 0.08
      : start.y + Math.sin(item.phaseElapsed * 3.0) * 0.14;
    return {
      x: lerp(start.x, leaveTargetX, travelEase),
      y: leaveY,
      z: start.z,
      scaleMultiplier: lerp(start.scale, 1, scaleEase),
      rotationY: lerp(start.rotationY, exitRotationY, turnEase),
      opacity: 1,
      visible: true,
    };
  }

  // Swimming phase (possibly joining from a show or fading in after refresh).
  let opacity = 1;
  if (
    item.fadeDuration > 0 &&
    item.fadeElapsed < item.fadeDelay + item.fadeDuration
  ) {
    if (item.fadeElapsed <= item.fadeDelay) {
      opacity = 0;
    } else {
      const fadeU = clamp01(
        (item.fadeElapsed - item.fadeDelay) / item.fadeDuration,
      );
      opacity = smoothstep(fadeU);
    }
  }

  if (
    joinFrom !== null &&
    item.joinDuration > 0 &&
    item.joinElapsed < item.joinDuration
  ) {
    const e = smoothstep(clamp01(item.joinElapsed / item.joinDuration));
    return {
      x: lerp(joinFrom.x, swimPose.x, e),
      y: lerp(joinFrom.y, swimPose.y, e),
      z: lerp(joinFrom.z, swimPose.z, e),
      scaleMultiplier: lerp(joinFrom.scale, 1, e),
      rotationY: lerp(joinFrom.rotationY, swimPose.rotationY, e),
      opacity,
      visible: opacity > 0.001,
    };
  }

  return {
    x: swimPose.x,
    y: swimPose.y,
    z: swimPose.z,
    scaleMultiplier: 1,
    rotationY: swimPose.rotationY,
    opacity,
    visible: opacity > 0.001,
  };
}
