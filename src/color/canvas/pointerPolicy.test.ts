import { describe, expect, it } from "vitest";
import {
  DEFAULT_PRESSURE,
  MAX_PRESSURE_SCALE,
  MIN_PRESSURE_SCALE,
  PALM_SIZE_THRESHOLD_PX,
  PEN_TOUCH_COOLDOWN_MS,
  PointerPolicy,
  PressureSmoother,
  isPalmTouch,
  normalizePressure,
  pressureToWidth,
  smoothPressure,
  strokeWidthForPointer,
  type PointerPolicyEvent,
} from "./pointerPolicy";

function makeEvent(
  overrides: Partial<PointerPolicyEvent> & {
    pointerId: number;
    pointerType: string;
    timeStamp: number;
  },
): PointerPolicyEvent {
  return {
    width: 1,
    height: 1,
    button: 0,
    ...overrides,
  };
}

describe("PointerPolicy", () => {
  it("finger only: first finger draws and simultaneous extra fingers are ignored", () => {
    const policy = new PointerPolicy();
    const first = makeEvent({
      pointerId: 1,
      pointerType: "touch",
      timeStamp: 100,
      width: 24,
      height: 24,
    });
    const second = makeEvent({
      pointerId: 2,
      pointerType: "touch",
      timeStamp: 120,
      width: 24,
      height: 24,
    });

    expect(policy.onPointerDown(first)).toBe("start");
    expect(policy.hasActivePointer()).toBe(true);
    expect(policy.isActive(first)).toBe(true);

    expect(policy.onPointerDown(second)).toBe("ignore");
    expect(policy.isActive(second)).toBe(false);
    expect(policy.onPointerUp({ ...second, timeStamp: 140 })).toBe(false);
    expect(policy.isActive(first)).toBe(true);

    expect(policy.onPointerUp({ ...first, timeStamp: 200 })).toBe(true);
    expect(policy.hasActivePointer()).toBe(false);

    const next = makeEvent({
      pointerId: 3,
      pointerType: "touch",
      timeStamp: 250,
      width: 24,
      height: 24,
    });
    expect(policy.onPointerDown(next)).toBe("start");
    expect(policy.isActive(next)).toBe(true);
  });

  it("ignores touches while the Pencil is down", () => {
    const policy = new PointerPolicy();
    const pen = makeEvent({
      pointerId: 10,
      pointerType: "pen",
      timeStamp: 100,
    });
    const touch = makeEvent({
      pointerId: 11,
      pointerType: "touch",
      timeStamp: 150,
      width: 20,
      height: 20,
    });

    expect(policy.onPointerDown(pen)).toBe("start");
    expect(policy.onPointerDown(touch)).toBe("ignore");
    expect(policy.onPointerUp({ ...touch, timeStamp: 180 })).toBe(false);
    expect(policy.isActive(pen)).toBe(true);
    expect(policy.onPointerUp({ ...pen, timeStamp: 200 })).toBe(true);
  });

  it("ignores touches 0.9 s after Pencil lifts and accepts touches 1.1 s after", () => {
    expect(PEN_TOUCH_COOLDOWN_MS).toBe(1000);
    const policy = new PointerPolicy();
    const pen = makeEvent({
      pointerId: 10,
      pointerType: "pen",
      timeStamp: 1000,
    });

    expect(policy.onPointerDown(pen)).toBe("start");
    expect(policy.onPointerUp({ ...pen, timeStamp: 1200 })).toBe(true);

    const at09s = makeEvent({
      pointerId: 11,
      pointerType: "touch",
      timeStamp: 2100, // 900 ms after pen up
      width: 20,
      height: 20,
    });
    expect(policy.onPointerDown(at09s)).toBe("ignore");
    expect(policy.hasActivePointer()).toBe(false);

    const at11s = makeEvent({
      pointerId: 12,
      pointerType: "touch",
      timeStamp: 2300, // 1100 ms after pen up
      width: 20,
      height: 20,
    });
    expect(policy.onPointerDown(at11s)).toBe("start");
    expect(policy.isActive(at11s)).toBe(true);
  });

  it("also starts the 1 s touch cooldown when a Pencil stroke is cancelled", () => {
    const policy = new PointerPolicy();
    const pen = makeEvent({
      pointerId: 10,
      pointerType: "pen",
      timeStamp: 500,
    });

    expect(policy.onPointerDown(pen)).toBe("start");
    expect(policy.onPointerCancel({ ...pen, timeStamp: 600 })).toBe(true);

    expect(
      policy.onPointerDown(
        makeEvent({
          pointerId: 11,
          pointerType: "touch",
          timeStamp: 1500, // 0.9 s after cancel
        }),
      ),
    ).toBe("ignore");

    expect(
      policy.onPointerDown(
        makeEvent({
          pointerId: 12,
          pointerType: "touch",
          timeStamp: 1700, // 1.1 s after cancel
        }),
      ),
    ).toBe("start");
  });

  it("clearPenCooldown ends the post-Pencil touch cooldown without interrupting an active Pencil stroke", () => {
    const policy = new PointerPolicy();
    const pen = makeEvent({
      pointerId: 10,
      pointerType: "pen",
      timeStamp: 1000,
    });

    expect(policy.onPointerDown(pen)).toBe("start");
    policy.clearPenCooldown();

    // While the Pencil is still down, touches remain ignored.
    expect(
      policy.onPointerDown(
        makeEvent({
          pointerId: 11,
          pointerType: "touch",
          timeStamp: 1050,
        }),
      ),
    ).toBe("ignore");

    // Lifting the Pencil starts the 1 s cooldown normally.
    expect(policy.onPointerUp({ ...pen, timeStamp: 1200 })).toBe(true);
    expect(
      policy.onPointerDown(
        makeEvent({
          pointerId: 12,
          pointerType: "touch",
          timeStamp: 1500,
        }),
      ),
    ).toBe("ignore");

    // Explicitly clearing the cooldown allows a touch immediately.
    policy.clearPenCooldown();
    const touch = makeEvent({
      pointerId: 13,
      pointerType: "touch",
      timeStamp: 1550,
    });
    expect(policy.onPointerDown(touch)).toBe("start");
    expect(policy.isActive(touch)).toBe(true);
  });

  it("replaces an active touch stroke when the Pencil comes down", () => {
    const policy = new PointerPolicy();
    const touch = makeEvent({
      pointerId: 1,
      pointerType: "touch",
      timeStamp: 100,
      width: 30,
      height: 30,
    });
    const pen = makeEvent({
      pointerId: 2,
      pointerType: "pen",
      timeStamp: 200,
    });

    expect(policy.onPointerDown(touch)).toBe("start");
    expect(policy.onPointerDown(pen)).toBe("replace");
    expect(policy.isActive(touch)).toBe(false);
    expect(policy.isActive(pen)).toBe(true);

    // Lifting the replaced touch does not end the active Pencil stroke.
    expect(policy.onPointerUp({ ...touch, timeStamp: 250 })).toBe(false);
    expect(policy.isActive(pen)).toBe(true);

    expect(policy.onPointerUp({ ...pen, timeStamp: 400 })).toBe(true);
    expect(policy.hasActivePointer()).toBe(false);

    // Cooldown applies after the replacing Pencil lifts.
    expect(
      policy.onPointerDown(
        makeEvent({
          pointerId: 3,
          pointerType: "touch",
          timeStamp: 1300, // 0.9 s later
        }),
      ),
    ).toBe("ignore");
    expect(
      policy.onPointerDown(
        makeEvent({
          pointerId: 4,
          pointerType: "touch",
          timeStamp: 1500, // 1.1 s later
        }),
      ),
    ).toBe("start");
  });

  it("handles Pencil replacing touch even when synthetic events reuse the same pointerId", () => {
    const policy = new PointerPolicy();
    const touch = makeEvent({
      pointerId: 1,
      pointerType: "touch",
      timeStamp: 100,
    });
    const pen = makeEvent({
      pointerId: 1,
      pointerType: "pen",
      timeStamp: 150,
    });

    expect(policy.onPointerDown(touch)).toBe("start");
    expect(policy.onPointerDown(pen)).toBe("replace");
    expect(policy.isActive(touch)).toBe(false);
    expect(policy.isActive(pen)).toBe(true);
  });

  it("ignores palm touches wider or taller than 80 CSS px, and accepts 80 px and smaller", () => {
    expect(PALM_SIZE_THRESHOLD_PX).toBe(80);
    const policy = new PointerPolicy();

    const widePalm = makeEvent({
      pointerId: 1,
      pointerType: "touch",
      timeStamp: 100,
      width: 100,
      height: 20,
    });
    const tallPalm = makeEvent({
      pointerId: 2,
      pointerType: "touch",
      timeStamp: 120,
      width: 20,
      height: 81,
    });

    expect(isPalmTouch(widePalm)).toBe(true);
    expect(isPalmTouch(tallPalm)).toBe(true);
    expect(policy.onPointerDown(widePalm)).toBe("ignore");
    expect(policy.onPointerDown(tallPalm)).toBe("ignore");
    expect(policy.hasActivePointer()).toBe(false);

    const edgeTouch = makeEvent({
      pointerId: 3,
      pointerType: "touch",
      timeStamp: 140,
      width: 80,
      height: 80,
    });
    expect(isPalmTouch(edgeTouch)).toBe(false);
    expect(policy.onPointerDown(edgeTouch)).toBe("start");
    expect(policy.onPointerUp({ ...edgeTouch, timeStamp: 160 })).toBe(true);

    const fingerTouch = makeEvent({
      pointerId: 4,
      pointerType: "touch",
      timeStamp: 180,
      width: 30,
      height: 30,
    });
    expect(policy.onPointerDown(fingerTouch)).toBe("start");
  });

  it("accepts touches whose contact size is 0, 1, or omitted", () => {
    const policy = new PointerPolicy();

    const zeroSize = makeEvent({
      pointerId: 1,
      pointerType: "touch",
      timeStamp: 100,
      width: 0,
      height: 0,
    });
    expect(isPalmTouch(zeroSize)).toBe(false);
    expect(policy.onPointerDown(zeroSize)).toBe("start");
    expect(policy.onPointerUp({ ...zeroSize, timeStamp: 150 })).toBe(true);

    const oneSize = makeEvent({
      pointerId: 2,
      pointerType: "touch",
      timeStamp: 200,
      width: 1,
      height: 1,
    });
    expect(isPalmTouch(oneSize)).toBe(false);
    expect(policy.onPointerDown(oneSize)).toBe("start");
    expect(policy.onPointerUp({ ...oneSize, timeStamp: 250 })).toBe(true);

    const omittedSize: PointerPolicyEvent = {
      pointerId: 3,
      pointerType: "touch",
      timeStamp: 300,
    };
    expect(isPalmTouch(omittedSize)).toBe(false);
    expect(policy.onPointerDown(omittedSize)).toBe("start");
  });

  it("ignores secondary mouse buttons and allows primary mouse clicks", () => {
    const policy = new PointerPolicy();
    expect(
      policy.onPointerDown(
        makeEvent({
          pointerId: 1,
          pointerType: "mouse",
          timeStamp: 100,
          button: 2,
        }),
      ),
    ).toBe("ignore");
    expect(
      policy.onPointerDown(
        makeEvent({
          pointerId: 1,
          pointerType: "mouse",
          timeStamp: 120,
          button: 0,
        }),
      ),
    ).toBe("start");
  });
});

describe("pressure to width and smoothing", () => {
  it("normalizes 0 and missing pressure to 0.5 and clamps upper bound to 1", () => {
    expect(DEFAULT_PRESSURE).toBe(0.5);
    expect(normalizePressure(0)).toBe(0.5);
    expect(normalizePressure(undefined)).toBe(0.5);
    expect(normalizePressure(-0.2)).toBe(0.5);
    expect(normalizePressure(Number.NaN)).toBe(0.5);
    expect(normalizePressure(0.5)).toBe(0.5);
    expect(normalizePressure(1)).toBe(1);
    expect(normalizePressure(1.5)).toBe(1);
    expect(normalizePressure(0.1)).toBe(0.1);
  });

  it("maps Pencil pressure from 40% to 130% of chosen size with 0 and missing matching 0.5", () => {
    expect(MIN_PRESSURE_SCALE).toBe(0.4);
    expect(MAX_PRESSURE_SCALE).toBe(1.3);

    const baseSize = 100;
    const widthAtHalf = pressureToWidth(baseSize, 0.5);

    expect(widthAtHalf).toBeCloseTo(85, 6);
    expect(pressureToWidth(baseSize, 0)).toBeCloseTo(widthAtHalf, 6);
    expect(pressureToWidth(baseSize, undefined)).toBeCloseTo(widthAtHalf, 6);
    expect(pressureToWidth(baseSize, 1)).toBeCloseTo(130, 6);

    const lightWidth = pressureToWidth(baseSize, 0.001);
    expect(lightWidth).toBeGreaterThan(40);
    expect(lightWidth).toBeLessThan(40.2);

    expect(pressureToWidth(baseSize, 0.1)).toBeLessThan(widthAtHalf);
    expect(widthAtHalf).toBeLessThan(pressureToWidth(baseSize, 1));
  });

  it("keeps an even line for finger and mouse while varying width for Pencil", () => {
    expect(strokeWidthForPointer(36, "touch", 0.1)).toBe(36);
    expect(strokeWidthForPointer(36, "touch", 1)).toBe(36);
    expect(strokeWidthForPointer(36, "mouse", 0.1)).toBe(36);
    expect(strokeWidthForPointer(36, "mouse", 1)).toBe(36);
    expect(strokeWidthForPointer(36, "pen", 0.1)).toBeLessThan(36);
    expect(strokeWidthForPointer(36, "pen", 1)).toBeCloseTo(36 * 1.3, 6);
  });

  it("smooths sudden pressure changes without jumping or overshooting", () => {
    const first = smoothPressure(null, 0.1);
    expect(first).toBeCloseTo(0.1, 6);

    const afterJump = smoothPressure(first, 1.0);
    expect(afterJump).toBeGreaterThan(0.1);
    expect(afterJump).toBeLessThan(1.0);

    const smoother = new PressureSmoother(0.35);
    const samples: number[] = [smoother.next(0.1)];
    for (let i = 0; i < 8; i += 1) {
      samples.push(smoother.next(1.0));
    }

    // Strictly rising toward 1.0 without ever jumping directly or overshooting.
    for (let i = 1; i < samples.length; i += 1) {
      expect(samples[i]).toBeGreaterThan(samples[i - 1]);
      expect(samples[i]).toBeLessThanOrEqual(1.0);
    }
    expect(samples[1]).toBeLessThan(0.6);
    expect(samples[samples.length - 1]).toBeGreaterThan(0.95);

    // Sudden drop also moves smoothly downward.
    const drop = smoother.next(0.1);
    expect(drop).toBeLessThan(samples[samples.length - 1]);
    expect(drop).toBeGreaterThan(0.1);

    // Resetting starts the next stroke cleanly without carryover.
    smoother.reset();
    expect(smoother.value()).toBeNull();
    expect(smoother.next(0.8)).toBeCloseTo(0.8, 6);
  });
});
