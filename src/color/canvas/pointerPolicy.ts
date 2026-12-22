export const PEN_TOUCH_COOLDOWN_MS = 1000;
export const PALM_SIZE_THRESHOLD_PX = 80;
export const DEFAULT_PRESSURE = 0.5;
export const MIN_PRESSURE_SCALE = 0.4;
export const MAX_PRESSURE_SCALE = 1.3;
export const DEFAULT_PRESSURE_SMOOTHING = 0.35;

export type PointerDecision = "start" | "ignore" | "replace";

export interface PointerPolicyEvent {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly timeStamp: number;
  readonly width?: number;
  readonly height?: number;
  readonly button?: number;
}

export interface PointerEndEvent {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly timeStamp: number;
}

/**
 * Returns true when a touch contact area exceeds the palm rejection threshold.
 * Devices reporting 0, 1, or omitting dimensions are treated as normal touches.
 */
export function isPalmTouch(
  event: Pick<PointerPolicyEvent, "pointerType" | "width" | "height">,
): boolean {
  if (event.pointerType !== "touch") {
    return false;
  }
  const { width, height } = event;
  return (
    (typeof width === "number" &&
      Number.isFinite(width) &&
      width > PALM_SIZE_THRESHOLD_PX) ||
    (typeof height === "number" &&
      Number.isFinite(height) &&
      height > PALM_SIZE_THRESHOLD_PX)
  );
}

/**
 * Normalizes a PointerEvent pressure reading into (0, 1].
 * Missing, non-finite, or <= 0 pressure counts as 0.5.
 */
export function normalizePressure(pressure?: number): number {
  if (
    typeof pressure !== "number" ||
    !Number.isFinite(pressure) ||
    pressure <= 0
  ) {
    return DEFAULT_PRESSURE;
  }
  if (pressure >= 1) {
    return 1;
  }
  return pressure;
}

/**
 * Maps Pencil pressure to stroke width between 40% and 130% of the chosen size.
 */
export function pressureToWidth(baseSize: number, pressure?: number): number {
  const normalized = normalizePressure(pressure);
  const scale =
    MIN_PRESSURE_SCALE +
    normalized * (MAX_PRESSURE_SCALE - MIN_PRESSURE_SCALE);
  return baseSize * scale;
}

/**
 * Computes stroke width for any pointer type.
 * Pencil varies with pressure; finger and mouse keep an even line.
 */
export function strokeWidthForPointer(
  baseSize: number,
  pointerType: string,
  pressure?: number,
): number {
  if (pointerType !== "pen") {
    return baseSize;
  }
  return pressureToWidth(baseSize, pressure);
}

/**
 * Exponential smoothing step for pressure values so width does not jump.
 */
export function smoothPressure(
  previous: number | null,
  rawPressure: number | undefined,
  alpha: number = DEFAULT_PRESSURE_SMOOTHING,
): number {
  const target = normalizePressure(rawPressure);
  if (previous === null || !Number.isFinite(previous)) {
    return target;
  }
  const factor = Number.isFinite(alpha)
    ? Math.min(1, Math.max(0, alpha))
    : DEFAULT_PRESSURE_SMOOTHING;
  return previous + factor * (target - previous);
}

/**
 * Stateful exponential smoother for a single Pencil stroke.
 */
export class PressureSmoother {
  private readonly alpha: number;
  private current: number | null = null;

  constructor(alpha: number = DEFAULT_PRESSURE_SMOOTHING) {
    this.alpha = Number.isFinite(alpha)
      ? Math.min(1, Math.max(0, alpha))
      : DEFAULT_PRESSURE_SMOOTHING;
  }

  public next(rawPressure?: number): number {
    this.current = smoothPressure(this.current, rawPressure, this.alpha);
    return this.current;
  }

  public value(): number | null {
    return this.current;
  }

  public reset(): void {
    this.current = null;
  }
}

/**
 * Pure pointer acceptance and palm-rejection policy.
 * Uses timestamps from incoming events so tests require no real-time waiting.
 */
export class PointerPolicy {
  private readonly penTouchCooldownMs: number;
  private activePointerId: number | null = null;
  private activePointerType: string | null = null;
  private lastPenUpTime: number | null = null;

  constructor(penTouchCooldownMs: number = PEN_TOUCH_COOLDOWN_MS) {
    this.penTouchCooldownMs = Math.max(0, penTouchCooldownMs);
  }

  public onPointerDown(event: PointerPolicyEvent): PointerDecision {
    if (
      event.pointerType === "mouse" &&
      event.button !== undefined &&
      event.button !== 0
    ) {
      return "ignore";
    }

    if (isPalmTouch(event)) {
      return "ignore";
    }

    if (event.pointerType === "pen") {
      if (this.activePointerId === null) {
        this.activePointerId = event.pointerId;
        this.activePointerType = "pen";
        return "start";
      }
      if (this.activePointerType === "touch") {
        this.activePointerId = event.pointerId;
        this.activePointerType = "pen";
        return "replace";
      }
      return "ignore";
    }

    if (event.pointerType === "touch") {
      if (this.activePointerId !== null) {
        return "ignore";
      }
      if (
        this.lastPenUpTime !== null &&
        event.timeStamp - this.lastPenUpTime < this.penTouchCooldownMs
      ) {
        return "ignore";
      }
      this.activePointerId = event.pointerId;
      this.activePointerType = "touch";
      return "start";
    }

    if (this.activePointerId !== null) {
      return "ignore";
    }
    this.activePointerId = event.pointerId;
    this.activePointerType = event.pointerType;
    return "start";
  }

  public onPointerUp(event: PointerEndEvent): boolean {
    return this.finishPointer(event);
  }

  public onPointerCancel(event: PointerEndEvent): boolean {
    return this.finishPointer(event);
  }

  public isActive(
    event: Pick<PointerPolicyEvent, "pointerId" | "pointerType">,
  ): boolean {
    return (
      this.activePointerId === event.pointerId &&
      this.activePointerType === event.pointerType
    );
  }

  public hasActivePointer(): boolean {
    return this.activePointerId !== null;
  }

  public getActivePointerId(): number | null {
    return this.activePointerId;
  }

  public getActivePointerType(): string | null {
    return this.activePointerType;
  }

  public releaseActive(timeStamp?: number): void {
    if (
      this.activePointerType === "pen" &&
      typeof timeStamp === "number" &&
      Number.isFinite(timeStamp)
    ) {
      this.lastPenUpTime = timeStamp;
    }
    this.activePointerId = null;
    this.activePointerType = null;
  }

  public clearPenCooldown(): void {
    this.lastPenUpTime = null;
  }

  public reset(): void {
    this.activePointerId = null;
    this.activePointerType = null;
    this.lastPenUpTime = null;
  }

  private finishPointer(event: PointerEndEvent): boolean {
    if (!this.isActive(event)) {
      return false;
    }
    if (this.activePointerType === "pen" && Number.isFinite(event.timeStamp)) {
      this.lastPenUpTime = event.timeStamp;
    }
    this.activePointerId = null;
    this.activePointerType = null;
    return true;
  }
}
