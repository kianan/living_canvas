import type { DisplayArrivalKind } from "../shared/testHooks";

/** Minimum spacing (ms) between consecutive timed releases so animals leave one by one. */
export const RELEASE_SPACING_MS = 2_000;

export interface ReleaseAnimal {
  readonly id: string;
  readonly arrivedAtMs: number;
  readonly order: number;
}

export interface ReleaseState {
  readonly lastNowMs: number | null;
  readonly lastReleaseMs: number | null;
  readonly animals: readonly ReleaseAnimal[];
}

export interface ResolveArrivalTimeInput {
  readonly arrival: DisplayArrivalKind;
  readonly createdAt?: string;
  readonly nowMs: number;
}

export interface StepReleaseOptions {
  readonly nowMs: number;
  readonly stayDurationMs: number | null;
  readonly spacingMs?: number;
}

export interface StepReleaseResult {
  readonly state: ReleaseState;
  readonly releaseId: string | null;
}

export interface OverflowEvictionResult {
  readonly state: ReleaseState;
  readonly evictedIds: readonly string[];
}

export function createReleaseState(): ReleaseState {
  return {
    lastNowMs: null,
    lastReleaseMs: null,
    animals: [],
  };
}

/**
 * Resolves an animal's arrival timestamp (epoch ms):
 * - For an animal found after a refresh (`"existing"`), uses `createdAt` clamped so it
 *   is never in the future relative to `nowMs`.
 * - For a live arrival (or direct instant add, or unparseable `createdAt`), uses `nowMs`.
 */
export function resolveArrivalTimeMs(
  input: Readonly<ResolveArrivalTimeInput>,
): number {
  const { arrival, createdAt, nowMs } = input;
  if (arrival === "existing" && typeof createdAt === "string") {
    const parsed = Date.parse(createdAt);
    if (Number.isFinite(parsed)) {
      return Math.min(parsed, nowMs);
    }
  }
  return nowMs;
}

function compareOldestFirst(
  a: Readonly<ReleaseAnimal>,
  b: Readonly<ReleaseAnimal>,
): number {
  if (a.arrivedAtMs !== b.arrivedAtMs) {
    return a.arrivedAtMs - b.arrivedAtMs;
  }
  return a.order - b.order;
}

/**
 * Normalizes tracked timestamps when the wall clock jumps backwards so animals neither
 * leave prematurely nor stay stuck waiting out the backward jump, and release spacing
 * continues smoothly.
 */
function normalizeClock(
  state: Readonly<ReleaseState>,
  nowMs: number,
): ReleaseState {
  if (!Number.isFinite(nowMs)) {
    return state;
  }

  if (state.lastNowMs !== null && nowMs < state.lastNowMs) {
    const backwardJumpMs = state.lastNowMs - nowMs;
    return {
      lastNowMs: nowMs,
      lastReleaseMs:
        state.lastReleaseMs !== null
          ? state.lastReleaseMs - backwardJumpMs
          : null,
      animals: state.animals.map((animal) => ({
        ...animal,
        arrivedAtMs: animal.arrivedAtMs - backwardJumpMs,
      })),
    };
  }

  if (state.lastNowMs === nowMs) {
    return state;
  }

  return {
    ...state,
    lastNowMs: nowMs,
  };
}

export function registerReleaseAnimal(
  state: Readonly<ReleaseState>,
  animal: Readonly<ReleaseAnimal>,
  nowMs: number,
): ReleaseState {
  const normalized = normalizeClock(state, nowMs);
  if (normalized.animals.some((existing) => existing.id === animal.id)) {
    return normalized;
  }

  const safeNowMs = Number.isFinite(nowMs) ? nowMs : 0;
  const safeArrivedAtMs = Number.isFinite(animal.arrivedAtMs)
    ? Math.min(animal.arrivedAtMs, safeNowMs)
    : safeNowMs;

  return {
    ...normalized,
    animals: [
      ...normalized.animals,
      {
        id: animal.id,
        arrivedAtMs: safeArrivedAtMs,
        order: animal.order,
      },
    ],
  };
}

export function unregisterReleaseAnimal(
  state: Readonly<ReleaseState>,
  id: string,
): ReleaseState {
  const index = state.animals.findIndex((animal) => animal.id === id);
  if (index === -1) {
    return state;
  }
  return {
    ...state,
    animals: [
      ...state.animals.slice(0, index),
      ...state.animals.slice(index + 1),
    ],
  };
}

/**
 * Evicts the oldest animals immediately whenever the tank exceeds `maxOnScreen`.
 * Runs regardless of the "Animals stay" time setting.
 */
export function evictOverflowAnimals(
  state: Readonly<ReleaseState>,
  maxOnScreen: number,
): OverflowEvictionResult {
  const safeMax = Number.isFinite(maxOnScreen)
    ? Math.max(0, Math.floor(maxOnScreen))
    : 0;
  if (state.animals.length <= safeMax) {
    return { state, evictedIds: [] };
  }

  const overflowCount = state.animals.length - safeMax;
  const sorted = [...state.animals].sort(compareOldestFirst);
  const evictedIds = sorted.slice(0, overflowCount).map((animal) => animal.id);
  const evictedSet = new Set(evictedIds);

  return {
    state: {
      ...state,
      animals: state.animals.filter((animal) => !evictedSet.has(animal.id)),
    },
    evictedIds,
  };
}

/**
 * Steps the timed-release rules at `nowMs`.
 * - With `stayDurationMs === null` ("Until the tank is full"), nobody leaves.
 * - Otherwise releases at most one overdue animal per call, oldest first, spaced at
 *   least `spacingMs` (default 2 s) after the previous timed release.
 */
export function stepRelease(
  state: Readonly<ReleaseState>,
  options: Readonly<StepReleaseOptions>,
): StepReleaseResult {
  const { nowMs, stayDurationMs } = options;
  if (!Number.isFinite(nowMs)) {
    return { state, releaseId: null };
  }

  const normalized = normalizeClock(state, nowMs);

  if (
    stayDurationMs === null ||
    !Number.isFinite(stayDurationMs) ||
    stayDurationMs <= 0
  ) {
    return { state: normalized, releaseId: null };
  }

  const spacingMs =
    options.spacingMs !== undefined &&
    Number.isFinite(options.spacingMs) &&
    options.spacingMs >= 0
      ? options.spacingMs
      : RELEASE_SPACING_MS;

  if (
    normalized.lastReleaseMs !== null &&
    nowMs - normalized.lastReleaseMs < spacingMs
  ) {
    return { state: normalized, releaseId: null };
  }

  let oldestOverdue: ReleaseAnimal | null = null;
  for (const animal of normalized.animals) {
    if (nowMs - animal.arrivedAtMs < stayDurationMs) {
      continue;
    }
    if (
      oldestOverdue === null ||
      compareOldestFirst(animal, oldestOverdue) < 0
    ) {
      oldestOverdue = animal;
    }
  }

  if (oldestOverdue === null) {
    return { state: normalized, releaseId: null };
  }

  const releaseId = oldestOverdue.id;
  return {
    state: {
      ...normalized,
      lastReleaseMs: nowMs,
      animals: normalized.animals.filter((animal) => animal.id !== releaseId),
    },
    releaseId,
  };
}

// Re-evaluate against the current cap each frame. A larger cap cancels any
// remaining departures without having to cancel timers or re-add animals.
export function stepPlanOverflow(
  state: ReleaseState,
  nowMs: number,
  themeMax: number,
  planMax: number | null,
): StepReleaseResult {
  if (
    planMax === null ||
    state.animals.length <= Math.min(themeMax, planMax) ||
    (state.lastReleaseMs !== null &&
      nowMs - state.lastReleaseMs < RELEASE_SPACING_MS)
  )
    return { state, releaseId: null };

  const overflow = evictOverflowAnimals(state, state.animals.length - 1);
  return {
    state: { ...overflow.state, lastReleaseMs: nowMs },
    releaseId: overflow.evictedIds[0],
  };
}
