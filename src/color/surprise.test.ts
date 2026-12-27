import { describe, expect, it } from "vitest";
import { pickSurprise } from "./surprise";

describe("pickSurprise", () => {
  const ids = ["fish", "turtle", "crab", "shark"] as const;

  it("excludes the current animal and reaches every other animal over 200 picks", () => {
    const seen = new Set<string | null>();
    for (let i = 0; i < 200; i++) {
      const pick = pickSurprise(ids, "turtle", () => i / 200);
      expect(pick).not.toBe("turtle");
      seen.add(pick);
    }
    expect(seen).toEqual(new Set(["fish", "crab", "shark"]));
  });

  it("selects the first and last available choices at the boundaries", () => {
    expect(pickSurprise(ids, "fish", () => 0)).toBe("turtle");
    expect(pickSurprise(ids, "shark", () => 0.9999)).toBe("crab");
  });

  it("requires at least two ids", () => {
    expect(pickSurprise([], "fish")).toBeNull();
    expect(pickSurprise(["fish"], "fish")).toBeNull();
    expect(pickSurprise(["fish"], "crab")).toBeNull();
  });

  it("keeps the full list when the current id is missing", () => {
    expect(pickSurprise(ids, "eel", () => 0)).toBe("fish");
    expect(pickSurprise(ids, "eel", () => 0.9999)).toBe("shark");
  });
});
