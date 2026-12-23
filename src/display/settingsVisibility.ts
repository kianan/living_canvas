import { POINTER_HIDE_DELAY_MS } from "./pointerHide";

/** Duration (ms) the settings gear remains visible after pointer or touch activity. */
export const SETTINGS_REVEAL_MS = POINTER_HIDE_DELAY_MS;

export interface GearVisibilityState {
  readonly lastActivityMs: number | null;
  readonly menuOpen: boolean;
}

export function createGearVisibilityState(): GearVisibilityState {
  return {
    lastActivityMs: null,
    menuOpen: false,
  };
}

export function recordGearActivity(
  state: Readonly<GearVisibilityState>,
  nowMs: number,
): GearVisibilityState {
  return {
    ...state,
    lastActivityMs: nowMs,
  };
}

export function setGearMenuOpen(
  state: Readonly<GearVisibilityState>,
  open: boolean,
  nowMs?: number,
  revealOnClose = false,
): GearVisibilityState {
  return {
    menuOpen: open,
    lastActivityMs:
      !open && revealOnClose && nowMs !== undefined
        ? nowMs
        : state.lastActivityMs,
  };
}

export function isGearVisible(
  state: Readonly<GearVisibilityState>,
  nowMs: number,
  revealDurationMs: number = SETTINGS_REVEAL_MS,
): boolean {
  if (state.menuOpen) {
    return true;
  }
  if (state.lastActivityMs === null) {
    return false;
  }
  const elapsed = nowMs - state.lastActivityMs;
  return elapsed >= 0 && elapsed < revealDurationMs;
}

export function remainingGearVisibleMs(
  state: Readonly<GearVisibilityState>,
  nowMs: number,
  revealDurationMs: number = SETTINGS_REVEAL_MS,
): number {
  if (state.menuOpen || state.lastActivityMs === null) {
    return 0;
  }
  const remaining = revealDurationMs - (nowMs - state.lastActivityMs);
  return remaining > 0 ? remaining : 0;
}

export interface EventTargetLike {
  readonly tagName?: string;
  readonly isContentEditable?: boolean;
  readonly getAttribute?: (name: string) => string | null;
}

const TYPING_TAG_NAMES = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/**
 * Returns true when an event target is an editable field where display keyboard
 * shortcuts (`N`, `L`, `F`, `S`, `Q`) must do nothing.
 */
export function isTypingTarget(
  target: EventTarget | EventTargetLike | null,
): boolean {
  if (!target || typeof target !== "object") {
    return false;
  }
  const el = target as EventTargetLike;
  if (typeof el.tagName === "string") {
    if (TYPING_TAG_NAMES.has(el.tagName.toUpperCase())) {
      return true;
    }
  }
  if (el.isContentEditable === true) {
    return true;
  }
  if (typeof el.getAttribute === "function") {
    const contentEditable = el.getAttribute("contenteditable");
    if (
      contentEditable !== null &&
      contentEditable.toLowerCase() !== "false"
    ) {
      return true;
    }
  }
  return false;
}
