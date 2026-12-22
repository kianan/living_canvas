import { describe, expect, it } from "vitest";
import { crowdScale, easeCrowdScale, MIN_CROWD_SCALE } from "./crowd";

describe("crowd size", () => {
  it("keeps full size with few animals, then shrinks without going too small", () => {
    expect([0, 1, 8].map(crowdScale)).toEqual([1, 1, 1]);
    let last = 1;
    for (let count = 9; count <= 200; count += 1) {
      const scale = crowdScale(count);
      expect(scale).toBeLessThanOrEqual(last);
      expect(scale).toBeGreaterThanOrEqual(MIN_CROWD_SCALE);
      last = scale;
    }
    expect(crowdScale(30)).toBeCloseTo(0.59, 2);
  });

  it("changes size smoothly, and equally for long and short steps", () => {
    const once = easeCrowdScale(1, 0.5, 0.4);
    const twice = easeCrowdScale(easeCrowdScale(1, 0.5, 0.2), 0.5, 0.2);
    expect(once).toBeCloseTo(twice, 10);
    expect(once).toBeGreaterThan(0.5);
    expect(once).toBeLessThan(1);
    expect(easeCrowdScale(1, 0.5, 60)).toBeCloseTo(0.5, 6);
  });
});
