import type { ScreenRect, StagePhase } from "./stagecraft";

/** Minimum letter height as a fraction of viewport height (1.6% ≈ 17.3 px at 1080p). */
export const TAG_MIN_LETTER_HEIGHT_FRAC = 0.016;

/** Maximum letter height during normal swimming/leaving as a fraction of viewport height (4% ≈ 43.2 px at 1080p). */
export const TAG_MAX_LETTER_HEIGHT_FRAC = 0.04;

/** Maximum letter height during the big entrance as a fraction of viewport height (7% ≈ 75.6 px at 1080p). */
export const TAG_ENTRANCE_MAX_LETTER_HEIGHT_FRAC = 0.07;

/** Minimum opacity for any visible tag due to depth or overlap fading (55%). */
export const TAG_MIN_OPACITY = 0.55;

/** Minimum depth-only opacity at the farthest tank depth before overlap fading. */
export const TAG_FAR_DEPTH_OPACITY = 0.72;

/** Minimum time (seconds) an overlap or side-flip decision holds before changing again. */
export const TAG_HOLD_SECONDS = 1.1;

/** Visual height of a tag's ink box (letters + dark soft outline) relative to letter height. */
export const TAG_BOX_HEIGHT_RATIO = 1.25;

/** Alpha cutoff in [0, 255] used to measure an animal's real opaque vertical shape. */
export const TAG_ALPHA_THRESHOLD = 48;

/** Reference world-space letter height for a full-size swimming animal before clamping. */
const BASE_TAG_LETTER_WORLD_HEIGHT = 0.28;

/** Exponential easing time constant for vertical overlap shifts (seconds). */
const SHIFT_EASE_SECONDS = 0.14;

/** Exponential easing time constant for overlap fade transitions (seconds). */
const FADE_EASE_SECONDS = 0.18;

/** Padding (px) between two tag rects when checking for overlap. */
const OVERLAP_PAD_PX = 2;

/** Clearance margin (px) around the QR card so tags stay visually separate. */
const QR_TAG_MARGIN_PX = 8;

/** Extra spatial hysteresis (px) before returning a tag from above/hidden back near the QR card or bottom edge. */
const SIDE_HYSTERESIS_PX = 16;

/** Minimum clearance (px) from the top/left/right viewport edges. */
const VIEWPORT_EDGE_MARGIN_PX = 8;

/** Reference show scale from stagecraft (`SHOW_SCALE = 1.8`). */
const ENTRANCE_SHOW_SCALE = 1.8;

export type NameTagSide = "below" | "above";

export type NameTagAvoidMode = "none" | "shiftDown" | "fade";

export interface AlphaVerticalBounds {
  /** Normalized top of opaque pixels in [0, 1] (0 = top of image, 1 = bottom). */
  readonly topFrac: number;
  /** Normalized bottom of opaque pixels in [0, 1] (0 = top of image, 1 = bottom). */
  readonly bottomFrac: number;
}

export interface NameTagEnvironment {
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly cameraZ: number;
  readonly cameraFovDeg: number;
  readonly minDepthZ: number;
  readonly maxDepthZ: number;
  readonly qrRect: Readonly<ScreenRect> | null;
  readonly reducedMotion?: boolean;
}

export interface NameTagInput {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Unscaled base world width of the animal plane. */
  readonly width: number;
  /** Unscaled base world height of the animal plane. */
  readonly height: number;
  /** Current crowd scale multiplier (in [0.5, 1]). */
  readonly crowdScale: number;
  /** Current stage scale multiplier (1 normally, up to 1.8 during the big entrance). */
  readonly stageScale: number;
  readonly phase: StagePhase;
  readonly shapeBounds: Readonly<AlphaVerticalBounds>;
  /** Ratio of the tag's visual ink width to its letter height (fontSize). */
  readonly widthToLetterRatio: number;
  readonly stageVisible?: boolean;
  readonly stageOpacity?: number;
}

export interface NameTagPlacement {
  readonly id: string;
  readonly name: string;
  readonly screenX: number;
  readonly screenY: number;
  readonly width: number;
  readonly height: number;
  readonly letterHeight: number;
  readonly worldX: number;
  readonly worldY: number;
  readonly worldZ: number;
  readonly pxPerUnit: number;
  /** Final opacity after multiplying baseOpacity by the animal's own stage fade opacity. */
  readonly opacity: number;
  /** Opacity from depth + overlap avoidance alone (always in [0.55, 1]). */
  readonly baseOpacity: number;
  readonly visible: boolean;
  readonly side: NameTagSide;
  readonly avoidMode: NameTagAvoidMode;
  readonly shiftY: number;
}

export interface NameTagMemoryEntry {
  readonly side: NameTagSide;
  readonly sideHoldRemaining: number;
  readonly avoidMode: NameTagAvoidMode;
  readonly avoidHoldRemaining: number;
  readonly shiftFraction: number;
  readonly currentShiftY: number;
  readonly currentFadeAmount: number;
  readonly qrHidden: boolean;
  readonly qrHiddenHoldRemaining: number;
}

export interface NameTagState {
  readonly entries: ReadonlyMap<string, NameTagMemoryEntry>;
}

export interface StepNameTagsResult {
  readonly state: NameTagState;
  readonly placements: ReadonlyMap<string, NameTagPlacement>;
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

function easeToward(
  current: number,
  target: number,
  dt: number,
  tau: number,
): number {
  if (dt <= 0 || tau <= 0) {
    return current;
  }
  const factor = Math.exp(-dt / tau);
  const next = target + (current - target) * factor;
  return Math.abs(next - target) < 1e-4 ? target : next;
}

function makeRect(
  cx: number,
  cy: number,
  width: number,
  height: number,
): ScreenRect {
  const halfW = width * 0.5;
  const halfH = height * 0.5;
  return {
    left: cx - halfW,
    top: cy - halfH,
    right: cx + halfW,
    bottom: cy + halfH,
  };
}

function expandRect(rect: Readonly<ScreenRect>, pad: number): ScreenRect {
  return {
    left: rect.left - pad,
    top: rect.top - pad,
    right: rect.right + pad,
    bottom: rect.bottom + pad,
  };
}

function rectsOverlap(
  a: Readonly<ScreenRect>,
  b: Readonly<ScreenRect>,
): boolean {
  return (
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  );
}

/**
 * Finds the vertical opaque bounds of an animal drawing from its alpha grid.
 * Returns normalized `[topFrac, bottomFrac]` in `[0, 1]` (0 = top, 1 = bottom).
 * Falls back to full `[0, 1]` when the grid is empty or fully transparent.
 */
export function computeAlphaVerticalBounds(
  alpha: Uint8Array | Uint8ClampedArray,
  alphaWidth: number,
  alphaHeight: number,
  threshold: number = TAG_ALPHA_THRESHOLD,
): AlphaVerticalBounds {
  if (
    alphaWidth < 1 ||
    alphaHeight < 1 ||
    alpha.length < alphaWidth * alphaHeight
  ) {
    return { topFrac: 0, bottomFrac: 1 };
  }

  let minRow = alphaHeight;
  let maxRow = -1;

  for (let row = 0; row < alphaHeight; row += 1) {
    const offset = row * alphaWidth;
    for (let col = 0; col < alphaWidth; col += 1) {
      if (alpha[offset + col] >= threshold) {
        if (row < minRow) {
          minRow = row;
        }
        if (row > maxRow) {
          maxRow = row;
        }
        break;
      }
    }
  }

  if (maxRow < minRow) {
    return { topFrac: 0, bottomFrac: 1 };
  }

  return {
    topFrac: clamp01(minRow / alphaHeight),
    bottomFrac: clamp01((maxRow + 1) / alphaHeight),
  };
}

export function createNameTagState(): NameTagState {
  return {
    entries: new Map<string, NameTagMemoryEntry>(),
  };
}

export interface LetterHeightParams {
  readonly viewportHeight: number;
  readonly pxPerUnit: number;
  readonly crowdScale: number;
  readonly stageScale: number;
  readonly phase: StagePhase;
}

/**
 * Computes the tag's letter height in CSS pixels:
 * grows and shrinks smoothly with depth, stays in [1.6%, 4%] of screen height normally,
 * and allows up to 7% during the big entrance (easing smoothly back during join).
 */
export function computeTagLetterHeightPx(
  params: Readonly<LetterHeightParams>,
): number {
  const vh = Math.max(1, params.viewportHeight);
  const crowd = clamp(
    Number.isFinite(params.crowdScale) ? params.crowdScale : 1,
    0.5,
    1,
  );
  const stageScale =
    Number.isFinite(params.stageScale) && params.stageScale > 0
      ? params.stageScale
      : 1;

  const sizeFactor = (0.65 + 0.35 * crowd) * stageScale;
  const rawLetterPx =
    BASE_TAG_LETTER_WORLD_HEIGHT * sizeFactor * Math.max(0.01, params.pxPerUnit);

  const isBigEntrance =
    params.phase === "arriving" || params.phase === "showing";
  const joinBlend = clamp01((stageScale - 1) / (ENTRANCE_SHOW_SCALE - 1));
  const maxFrac = isBigEntrance
    ? TAG_ENTRANCE_MAX_LETTER_HEIGHT_FRAC
    : TAG_MAX_LETTER_HEIGHT_FRAC +
      (TAG_ENTRANCE_MAX_LETTER_HEIGHT_FRAC - TAG_MAX_LETTER_HEIGHT_FRAC) *
        joinBlend;

  const minPx = vh * TAG_MIN_LETTER_HEIGHT_FRAC;
  const maxPx = vh * maxFrac;
  return clamp(rawLetterPx, minPx, maxPx);
}

/**
 * Computes the depth-based base opacity in `[TAG_FAR_DEPTH_OPACITY, 1.0]`.
 */
export function computeTagDepthOpacity(
  z: number,
  minDepthZ: number,
  maxDepthZ: number,
): number {
  const span = Math.max(0.001, maxDepthZ - minDepthZ);
  const depthT = clamp01((z - minDepthZ) / span);
  return TAG_FAR_DEPTH_OPACITY + (1 - TAG_FAR_DEPTH_OPACITY) * depthT;
}

interface PreparedCandidate {
  readonly input: NameTagInput;
  readonly priorityRank: number;
  readonly pxPerUnit: number;
  readonly animalScreenX: number;
  readonly animalScreenY: number;
  readonly animalScreenWidth: number;
  readonly animalScreenHeight: number;
  readonly shapeTopY: number;
  readonly shapeBottomY: number;
  readonly letterHeight: number;
  readonly tagWidth: number;
  readonly tagHeight: number;
  readonly gapPx: number;
  readonly depthOpacity: number;
  readonly stageVisible: boolean;
  readonly stageOpacity: number;
}

function phasePriority(phase: StagePhase): number {
  switch (phase) {
    case "showing":
      return 3;
    case "arriving":
      return 2;
    case "swimming":
      return 1;
    case "leaving":
      return 0;
  }
}

function computeHorizontalCenter(
  animalScreenX: number,
  tagWidth: number,
  vw: number,
  phase: StagePhase,
): number {
  if (phase === "leaving") {
    return animalScreenX;
  }
  const minX = VIEWPORT_EDGE_MARGIN_PX + tagWidth * 0.5;
  const maxX = vw - VIEWPORT_EDGE_MARGIN_PX - tagWidth * 0.5;
  if (minX <= maxX) {
    return clamp(animalScreenX, minX, maxX);
  }
  return vw * 0.5;
}

function overlapsAny(
  rect: Readonly<ScreenRect>,
  placedRects: readonly ScreenRect[],
  pad: number,
): boolean {
  const expanded = pad > 0 ? expandRect(rect, pad) : rect;
  for (let i = 0; i < placedRects.length; i += 1) {
    if (rectsOverlap(expanded, placedRects[i])) {
      return true;
    }
  }
  return false;
}

function maxOverlapHeight(
  rect: Readonly<ScreenRect>,
  placedRects: readonly ScreenRect[],
): number {
  let worst = 0;
  for (let i = 0; i < placedRects.length; i += 1) {
    const other = placedRects[i];
    if (rectsOverlap(rect, other)) {
      const overlapY =
        Math.min(rect.bottom, other.bottom) - Math.max(rect.top, other.top);
      if (overlapY > worst) {
        worst = overlapY;
      }
    }
  }
  return worst;
}

function computeNeededDownShift(
  baseRect: Readonly<ScreenRect>,
  placedRects: readonly ScreenRect[],
): number {
  let maxNeeded = 0;
  const padded = expandRect(baseRect, OVERLAP_PAD_PX);
  for (let i = 0; i < placedRects.length; i += 1) {
    const other = placedRects[i];
    if (rectsOverlap(padded, other)) {
      const needed = other.bottom + OVERLAP_PAD_PX - baseRect.top;
      if (needed > maxNeeded) {
        maxNeeded = needed;
      }
    }
  }
  return maxNeeded;
}

/**
 * Pure placement step for all named animals in the aquarium.
 * Computes upright screen & world coordinates, handles shape-aware below/above placement,
 * QR card clearance, depth fade, and non-flickering overlap resolution.
 */
export function stepNameTags(
  state: Readonly<NameTagState>,
  inputs: readonly NameTagInput[],
  dt: number,
  env: Readonly<NameTagEnvironment>,
): StepNameTagsResult {
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const vw = Math.max(1, env.viewportWidth);
  const vh = Math.max(1, env.viewportHeight);
  const tanHalfFov = Math.tan((env.cameraFovDeg * Math.PI) / 360);
  const bottomEdgeMargin = Math.max(10, vh * 0.015);
  const topEdgeMargin = VIEWPORT_EDGE_MARGIN_PX;

  const hasQr =
    env.qrRect !== null &&
    env.qrRect.right > env.qrRect.left &&
    env.qrRect.bottom > env.qrRect.top;
  const qrRect: ScreenRect | null =
    hasQr && env.qrRect
      ? {
          left: env.qrRect.left,
          top: env.qrRect.top,
          right: env.qrRect.right,
          bottom: env.qrRect.bottom,
        }
      : null;
  const qrPadded = qrRect ? expandRect(qrRect, QR_TAG_MARGIN_PX) : null;
  const qrHysteresis = qrRect
    ? expandRect(qrRect, QR_TAG_MARGIN_PX + SIDE_HYSTERESIS_PX)
    : null;

  const candidates: PreparedCandidate[] = [];

  for (let i = 0; i < inputs.length; i += 1) {
    const input = inputs[i];
    const distance = Math.max(0.1, env.cameraZ - input.z);
    const pxPerUnit = vh / (2 * distance * tanHalfFov);

    const totalScale =
      (Number.isFinite(input.crowdScale) && input.crowdScale > 0
        ? input.crowdScale
        : 1) *
      (Number.isFinite(input.stageScale) && input.stageScale > 0
        ? input.stageScale
        : 1);

    const animalScreenX = vw * 0.5 + input.x * pxPerUnit;
    const animalScreenY = vh * 0.5 - input.y * pxPerUnit;
    const animalScreenWidth = Math.max(0, input.width * totalScale * pxPerUnit);
    const animalScreenHeight = Math.max(
      0,
      input.height * totalScale * pxPerUnit,
    );

    const topFrac = clamp01(input.shapeBounds.topFrac);
    const bottomFrac = clamp(input.shapeBounds.bottomFrac, topFrac, 1);

    const shapeTopY = animalScreenY + (topFrac - 0.5) * animalScreenHeight;
    const shapeBottomY =
      animalScreenY + (bottomFrac - 0.5) * animalScreenHeight;

    const letterHeight = computeTagLetterHeightPx({
      viewportHeight: vh,
      pxPerUnit,
      crowdScale: input.crowdScale,
      stageScale: input.stageScale,
      phase: input.phase,
    });

    const widthRatio =
      Number.isFinite(input.widthToLetterRatio) && input.widthToLetterRatio > 0
        ? input.widthToLetterRatio
        : 2.5;
    const tagHeight = letterHeight * TAG_BOX_HEIGHT_RATIO;
    const maxTagWidth = Math.max(letterHeight * 2, vw - 2 * VIEWPORT_EDGE_MARGIN_PX);
    const tagWidth = Math.min(maxTagWidth, Math.max(letterHeight * 0.8, letterHeight * widthRatio));
    const gapPx = Math.max(4, letterHeight * 0.28);

    const depthOpacity = computeTagDepthOpacity(
      input.z,
      env.minDepthZ,
      env.maxDepthZ,
    );
    const stageVisible = input.stageVisible ?? true;
    const stageOpacity = clamp01(input.stageOpacity ?? 1);

    candidates.push({
      input,
      priorityRank: phasePriority(input.phase),
      pxPerUnit,
      animalScreenX,
      animalScreenY,
      animalScreenWidth,
      animalScreenHeight,
      shapeTopY,
      shapeBottomY,
      letterHeight,
      tagWidth,
      tagHeight,
      gapPx,
      depthOpacity,
      stageVisible,
      stageOpacity,
    });
  }

  // Sort front-to-back so nearer (and showing/arriving) animals always get priority.
  candidates.sort((a, b) => {
    if (a.priorityRank !== b.priorityRank) {
      return b.priorityRank - a.priorityRank;
    }
    if (Math.abs(a.input.z - b.input.z) > 1e-4) {
      return b.input.z - a.input.z;
    }
    return a.input.id < b.input.id ? -1 : a.input.id > b.input.id ? 1 : 0;
  });

  const nextEntries = new Map<string, NameTagMemoryEntry>();
  const placements = new Map<string, NameTagPlacement>();
  const placedRects: ScreenRect[] = [];

  for (let i = 0; i < candidates.length; i += 1) {
    const c = candidates[i];
    const prev = state.entries.get(c.input.id);
    const isNew = prev === undefined;

    let sideHoldRemaining = prev
      ? Math.max(0, prev.sideHoldRemaining - safeDt)
      : 0;
    let avoidHoldRemaining = prev
      ? Math.max(0, prev.avoidHoldRemaining - safeDt)
      : 0;
    let qrHiddenHoldRemaining = prev
      ? Math.max(0, prev.qrHiddenHoldRemaining - safeDt)
      : 0;

    const baseCenterX = computeHorizontalCenter(
      c.animalScreenX,
      c.tagWidth,
      vw,
      c.input.phase,
    );

    const belowCenterY = c.shapeBottomY + c.gapPx + c.tagHeight * 0.5;
    const aboveCenterY = c.shapeTopY - c.gapPx - c.tagHeight * 0.5;

    const belowRect = makeRect(baseCenterX, belowCenterY, c.tagWidth, c.tagHeight);
    const aboveRect = makeRect(baseCenterX, aboveCenterY, c.tagWidth, c.tagHeight);

    const belowFitsBottom =
      c.input.phase === "leaving" ||
      belowRect.bottom <= vh - bottomEdgeMargin;
    const belowFitsBottomComfortable =
      c.input.phase === "leaving" ||
      belowRect.bottom <= vh - bottomEdgeMargin - SIDE_HYSTERESIS_PX;
    const aboveFitsTop =
      c.input.phase === "leaving" ||
      c.input.phase === "arriving" ||
      aboveRect.top >= topEdgeMargin;

    const belowHitsQr = qrPadded !== null && rectsOverlap(belowRect, qrPadded);
    const belowNearQr =
      qrHysteresis !== null && rectsOverlap(belowRect, qrHysteresis);
    const aboveHitsQr = qrPadded !== null && rectsOverlap(aboveRect, qrPadded);

    // 1. Choose below vs above with >= 1 s hold to prevent edge/QR flicker.
    let side: NameTagSide = prev?.side ?? "below";

    if (isNew) {
      if ((!belowFitsBottom || belowHitsQr) && aboveFitsTop && !aboveHitsQr) {
        side = "above";
      } else {
        side = "below";
      }
    } else if (side === "below") {
      if (
        sideHoldRemaining <= 0 &&
        (!belowFitsBottom || belowHitsQr) &&
        aboveFitsTop &&
        !aboveHitsQr
      ) {
        side = "above";
        sideHoldRemaining = TAG_HOLD_SECONDS;
      }
    } else {
      // Currently "above": only return to "below" once hold expires and below has comfortable room.
      if (
        sideHoldRemaining <= 0 &&
        belowFitsBottomComfortable &&
        !belowNearQr
      ) {
        side = "below";
        sideHoldRemaining = TAG_HOLD_SECONDS;
      }
    }

    let chosenX = baseCenterX;
    let chosenBaseY = side === "above" ? aboveCenterY : belowCenterY;

    // Keep tag vertically within viewport bounds during steady swimming and showing.
    if (c.input.phase === "swimming" || c.input.phase === "showing") {
      const minCenterY = topEdgeMargin + c.tagHeight * 0.5;
      const maxCenterY = vh - bottomEdgeMargin - c.tagHeight * 0.5;
      if (minCenterY <= maxCenterY) {
        chosenBaseY = clamp(chosenBaseY, minCenterY, maxCenterY);
      }
    }

    // 2. Check QR clearance on the chosen base position (never over the QR card).
    let qrHidden = prev?.qrHidden ?? false;
    const baseRectAtChosen = makeRect(
      chosenX,
      chosenBaseY,
      c.tagWidth,
      c.tagHeight,
    );

    const resolveQrForBase = (
      rect: Readonly<ScreenRect>,
      targetQr: Readonly<ScreenRect> | null,
    ): { clearedX: number; cleared: boolean } => {
      if (!targetQr || !rectsOverlap(rect, targetQr)) {
        return { clearedX: chosenX, cleared: true };
      }
      // Try a modest leftward nudge off the QR card while staying close to the animal.
      const leftNudgeX = targetQr.left - c.tagWidth * 0.5;
      const maxNudge = Math.max(c.animalScreenWidth * 0.65, c.tagWidth * 0.75);
      const minAllowedX = VIEWPORT_EDGE_MARGIN_PX + c.tagWidth * 0.5;
      if (
        leftNudgeX >= minAllowedX &&
        Math.abs(leftNudgeX - c.animalScreenX) <= maxNudge
      ) {
        const nudgedRect = makeRect(
          leftNudgeX,
          chosenBaseY,
          c.tagWidth,
          c.tagHeight,
        );
        if (!rectsOverlap(nudgedRect, targetQr)) {
          return { clearedX: leftNudgeX, cleared: true };
        }
      }
      return { clearedX: chosenX, cleared: false };
    };

    const strictQrCheck = resolveQrForBase(baseRectAtChosen, qrPadded);
    if (qrPadded === null) {
      qrHidden = false;
      qrHiddenHoldRemaining = 0;
    } else if (!strictQrCheck.cleared) {
      if (!qrHidden) {
        qrHidden = true;
        qrHiddenHoldRemaining = TAG_HOLD_SECONDS;
      }
    } else if (qrHidden) {
      // Only reveal again after hold expires and tag clears the hysteresis margin.
      const relaxedQrCheck = resolveQrForBase(baseRectAtChosen, qrHysteresis);
      if (qrHiddenHoldRemaining <= 0 && relaxedQrCheck.cleared) {
        qrHidden = false;
        qrHiddenHoldRemaining = TAG_HOLD_SECONDS;
        chosenX = relaxedQrCheck.clearedX;
      }
    } else {
      chosenX = strictQrCheck.clearedX;
    }

    // 3. Overlap resolution against nearer (already placed) tags with >= 1 s hold.
    const isEffectivelyVisible =
      c.stageVisible && c.stageOpacity > 0.001 && !qrHidden;
    const activeBaseRect = makeRect(
      chosenX,
      chosenBaseY,
      c.tagWidth,
      c.tagHeight,
    );

    let avoidMode: NameTagAvoidMode = prev?.avoidMode ?? "none";
    let shiftFraction = prev?.shiftFraction ?? 0;

    if (!isEffectivelyVisible) {
      // Hidden tags do not accumulate overlap state changes.
    } else if (c.input.phase !== "leaving") {
      const hasOverlap = overlapsAny(activeBaseRect, placedRects, OVERLAP_PAD_PX);

      const evaluateShiftDown = (): {
        canShift: boolean;
        fraction: number;
      } => {
        if (env.reducedMotion) {
          return { canShift: false, fraction: 0 };
        }
        const needed = computeNeededDownShift(activeBaseRect, placedRects);
        if (needed <= 0) {
          return { canShift: false, fraction: 0 };
        }
        const clampedShift = Math.min(needed, c.tagHeight);
        const shiftedRect = makeRect(
          chosenX,
          chosenBaseY + clampedShift,
          c.tagWidth,
          c.tagHeight,
        );
        if (shiftedRect.bottom > vh - bottomEdgeMargin) {
          return { canShift: false, fraction: 0 };
        }
        if (qrPadded !== null && rectsOverlap(shiftedRect, qrPadded)) {
          return { canShift: false, fraction: 0 };
        }
        // Allow up to 25% residual halo overlap when a slightly larger nearer tag sits directly above.
        if (maxOverlapHeight(shiftedRect, placedRects) > c.tagHeight * 0.25) {
          return { canShift: false, fraction: 0 };
        }
        return {
          canShift: true,
          fraction: clamp01(clampedShift / Math.max(1, c.tagHeight)),
        };
      };

      if (isNew) {
        if (hasOverlap) {
          const shiftEval = evaluateShiftDown();
          if (shiftEval.canShift) {
            avoidMode = "shiftDown";
            shiftFraction = shiftEval.fraction;
          } else {
            avoidMode = "fade";
            shiftFraction = 0;
          }
          avoidHoldRemaining = TAG_HOLD_SECONDS;
        } else {
          avoidMode = "none";
          shiftFraction = 0;
        }
      } else if (avoidHoldRemaining <= 0) {
        if (!hasOverlap) {
          if (avoidMode !== "none") {
            avoidMode = "none";
            shiftFraction = 0;
            avoidHoldRemaining = TAG_HOLD_SECONDS;
          }
        } else {
          const shiftEval = evaluateShiftDown();
          const desiredMode: NameTagAvoidMode = shiftEval.canShift
            ? "shiftDown"
            : "fade";
          if (desiredMode !== avoidMode) {
            avoidMode = desiredMode;
            shiftFraction = shiftEval.canShift ? shiftEval.fraction : 0;
            avoidHoldRemaining = TAG_HOLD_SECONDS;
          } else if (avoidMode === "shiftDown") {
            shiftFraction = shiftEval.fraction;
          }
        }
      } else if (avoidMode === "shiftDown" && hasOverlap) {
        // While holding shiftDown, gently keep tracking needed clearance within [0, 1].
        const needed = computeNeededDownShift(activeBaseRect, placedRects);
        if (needed > 0) {
          shiftFraction = clamp01(
            Math.min(needed, c.tagHeight) / Math.max(1, c.tagHeight),
          );
        }
      }
    }

    const targetShiftY =
      avoidMode === "shiftDown" ? shiftFraction * c.tagHeight : 0;
    const targetFadeAmount = avoidMode === "fade" ? 1 : 0;

    let currentShiftY = isNew
      ? targetShiftY
      : easeToward(
          prev.currentShiftY,
          targetShiftY,
          safeDt,
          SHIFT_EASE_SECONDS,
        );
    const currentFadeAmount = isNew
      ? targetFadeAmount
      : easeToward(
          prev.currentFadeAmount,
          targetFadeAmount,
          safeDt,
          FADE_EASE_SECONDS,
        );

    // Clamp rendered shiftY so it never exceeds tag height, bottom margin, or QR card.
    currentShiftY = clamp(currentShiftY, 0, c.tagHeight);
    if (c.input.phase !== "leaving") {
      const maxRoomBelow = Math.max(
        0,
        vh - bottomEdgeMargin - (chosenBaseY + c.tagHeight * 0.5),
      );
      currentShiftY = Math.min(currentShiftY, maxRoomBelow);
    }

    let finalY = chosenBaseY + currentShiftY;
    let finalRect = makeRect(chosenX, finalY, c.tagWidth, c.tagHeight);

    // Final hard guard: never let a shifted tag enter the QR card.
    if (qrRect !== null && rectsOverlap(finalRect, qrRect)) {
      currentShiftY = 0;
      finalY = chosenBaseY;
      finalRect = makeRect(chosenX, finalY, c.tagWidth, c.tagHeight);
      if (rectsOverlap(finalRect, qrRect)) {
        if (!qrHidden) {
          qrHidden = true;
          qrHiddenHoldRemaining = TAG_HOLD_SECONDS;
        }
      }
    }

    const visible = c.stageVisible && c.stageOpacity > 0.001 && !qrHidden;
    const baseOpacity = clamp(
      c.depthOpacity + (TAG_MIN_OPACITY - c.depthOpacity) * currentFadeAmount,
      TAG_MIN_OPACITY,
      1,
    );
    const opacity = visible ? clamp01(baseOpacity * c.stageOpacity) : 0;

    if (visible && c.input.phase !== "leaving") {
      placedRects.push(finalRect);
    }

    const worldX = (chosenX - vw * 0.5) / c.pxPerUnit;
    const worldY = (vh * 0.5 - finalY) / c.pxPerUnit;

    nextEntries.set(c.input.id, {
      side,
      sideHoldRemaining,
      avoidMode,
      avoidHoldRemaining,
      shiftFraction,
      currentShiftY,
      currentFadeAmount,
      qrHidden,
      qrHiddenHoldRemaining,
    });

    placements.set(c.input.id, {
      id: c.input.id,
      name: c.input.name,
      screenX: chosenX,
      screenY: finalY,
      width: c.tagWidth,
      height: c.tagHeight,
      letterHeight: c.letterHeight,
      worldX: worldX === 0 ? 0 : worldX,
      worldY: worldY === 0 ? 0 : worldY,
      worldZ: c.input.z,
      pxPerUnit: c.pxPerUnit,
      opacity,
      baseOpacity,
      visible,
      side,
      avoidMode,
      shiftY: currentShiftY,
    });
  }

  return {
    state: { entries: nextEntries },
    placements,
  };
}
