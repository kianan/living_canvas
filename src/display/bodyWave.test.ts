import { describe, expect, it } from "vitest";
import {
  BODY_WAVE_SPATIAL_FREQ,
  bodyWave,
  bodyWaveAngularFrequency,
  bodyWaveFrequency,
  stepWavePhase,
} from "./bodyWave";

function peakAmplitudeAt(s: number, bend: number, speed: number): number {
  const period = 1 / bodyWaveFrequency(speed);
  const samples = 200;
  let maxAbs = 0;
  for (let i = 0; i < samples; i += 1) {
    const t = (i / samples) * period;
    maxAbs = Math.max(maxAbs, Math.abs(bodyWave(s, t, bend, speed)));
  }
  return maxAbs;
}

describe("bodyWave", () => {
  it("keeps the nose still or nearly still while the tail moves the most", () => {
    const bend = 0.25;
    const speed = 1.5;

    const nosePeak = peakAmplitudeAt(0, bend, speed);
    const nearNosePeak = peakAmplitudeAt(0.05, bend, speed);
    const midPeak = peakAmplitudeAt(0.5, bend, speed);
    const tailPeak = peakAmplitudeAt(1, bend, speed);

    expect(nosePeak).toBe(0);
    expect(nearNosePeak).toBeLessThan(0.01 * bend);
    expect(midPeak).toBeGreaterThan(nearNosePeak);
    expect(tailPeak).toBeCloseTo(bend, 3);
    expect(tailPeak).toBeGreaterThan(midPeak * 3);
  });

  it("returns 0 everywhere when bend is 0", () => {
    for (const s of [0, 0.25, 0.5, 0.75, 1]) {
      for (const t of [0, 0.13, 0.42, 1.25, 3.7]) {
        expect(bodyWave(s, t, 0, 1.8)).toBe(0);
      }
    }
  });

  it("scales linearly and doubles when bend doubles", () => {
    const speed = 1.4;
    for (const s of [0.2, 0.5, 0.85, 1]) {
      for (const t of [0.1, 0.37, 0.91]) {
        const single = bodyWave(s, t, 0.2, speed);
        const doubled = bodyWave(s, t, 0.4, speed);
        expect(doubled).toBeCloseTo(single * 2, 10);
      }
    }
  });

  it("repeats periodically in time", () => {
    const speed = 1.6;
    const bend = 0.3;
    const period = 1 / bodyWaveFrequency(speed);

    for (const s of [0.25, 0.6, 1]) {
      for (const t of [0, 0.17, 0.53]) {
        const atT = bodyWave(s, t, bend, speed);
        const atOnePeriod = bodyWave(s, t + period, bend, speed);
        const atThreePeriods = bodyWave(s, t + period * 3, bend, speed);

        expect(atOnePeriod).toBeCloseTo(atT, 10);
        expect(atThreePeriods).toBeCloseTo(atT, 10);
      }
    }
  });

  it("propagates wave crests from nose toward tail", () => {
    const speed = 1.5;
    const bend = 0.25;
    const omega = bodyWaveAngularFrequency(speed);

    // Choose time when s1 = 0.4 is at a positive wave crest (sin = +1).
    const s1 = 0.4;
    const s2 = 0.9;
    const t1 = (Math.PI / 2 + BODY_WAVE_SPATIAL_FREQ * s1) / omega;
    const travelDelay = (BODY_WAVE_SPATIAL_FREQ * (s2 - s1)) / omega;
    const t2 = t1 + travelDelay;

    expect(travelDelay).toBeGreaterThan(0);
    expect(bodyWave(s1, t1, bend, speed)).toBeCloseTo(bend * s1 * s1, 10);
    expect(bodyWave(s2, t2, bend, speed)).toBeCloseTo(bend * s2 * s2, 10);
  });

  it("beats faster when swimming faster", () => {
    const slowSpeed = 0.5;
    const fastSpeed = 2.5;

    expect(bodyWaveFrequency(fastSpeed)).toBeGreaterThan(
      bodyWaveFrequency(slowSpeed),
    );
    expect(bodyWaveAngularFrequency(fastSpeed)).toBeGreaterThan(
      bodyWaveAngularFrequency(slowSpeed),
    );
  });

  it("advances wave phase identically for one long step or several short ones", () => {
    const speed = 1.75;
    const initialPhase = 0.45;
    const totalDt = 0.5;
    const steps = 25;

    const single = stepWavePhase(initialPhase, speed, totalDt);
    let stepped = initialPhase;
    for (let i = 0; i < steps; i += 1) {
      stepped = stepWavePhase(stepped, speed, totalDt / steps);
    }

    expect(stepped).toBeCloseTo(single, 9);
    expect(bodyWave(1, 0, 0.3, speed, stepped)).toBeCloseTo(
      bodyWave(1, totalDt, 0.3, speed, initialPhase),
      9,
    );
  });
});
