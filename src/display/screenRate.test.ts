import { describe, expect, it } from "vitest";
import { createQualityState, MAX_QUALITY_LEVEL, stepQuality } from "./quality";
import { createScreenRateState, stepScreenRate } from "./screenRate";

/** Runs the display's own rule; frame time depends on the quality level. */
function run(seconds: number, frameMs: (level: number) => number) {
  let quality = createQualityState();
  let screen = createScreenRateState();
  let lowest = 0;
  for (let t = 0; t < seconds; ) {
    const ms = frameMs(quality.level);
    const dt = ms / 1000;
    screen = stepScreenRate(screen, quality.level, ms, dt);
    quality = screen.limitedByScreen
      ? createQualityState()
      : stepQuality(quality, ms, dt);
    lowest = Math.max(lowest, quality.level);
    t += dt;
  }
  return { level: quality.level, lowest, limited: screen.limitedByScreen };
}

describe("slow screen or slow computer?", () => {
  it("returns to full quality on a 30 Hz projector and stays there", () => {
    expect(run(40, () => 33.3)).toMatchObject({ level: 0, limited: true });
    expect(run(600, () => 33.3)).toMatchObject({ level: 0, limited: true });
  });

  it("keeps the lower quality when that really helps", () => {
    const slowComputer = (level: number) => [60, 45, 34, 30, 25][level];
    expect(run(120, slowComputer)).toMatchObject({
      level: MAX_QUALITY_LEVEL,
      limited: false,
    });
  });

  it("changes nothing on a fast computer", () => {
    expect(run(60, () => 16.7)).toEqual({ level: 0, lowest: 0, limited: false });
  });
});
