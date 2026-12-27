import { describe, expect, it } from "vitest";
import { cleanName } from "./animalName";
import { BLOCKED_NAME_WORDS, isBlockedName } from "./blockedNames";

describe("BLOCKED_NAME_WORDS", () => {
  it("is exactly the starter list, in order, lowercase", () => {
    expect(BLOCKED_NAME_WORDS).toEqual([
      "poop",
      "poo",
      "stupid",
      "idiot",
      "dumb",
      "ugly",
      "fart",
      "butt",
    ]);
  });
});

describe("isBlockedName", () => {
  it("blocks every starter word, regardless of letter case", () => {
    for (const word of BLOCKED_NAME_WORDS) {
      expect(isBlockedName(word)).toBe(true);
      expect(isBlockedName(word.toUpperCase())).toBe(true);
      expect(isBlockedName(word.charAt(0).toUpperCase() + word.slice(1))).toBe(
        true,
      );
    }
  });

  it("blocks a blocked word used as a whole word in a longer name", () => {
    expect(isBlockedName("Poop")).toBe(true);
    expect(isBlockedName("  STUPID ")).toBe(true);
    expect(isBlockedName("idiot fish")).toBe(true);
    expect(isBlockedName("fish poop")).toBe(true);
  });

  it("does not block a blocked word inside a longer word", () => {
    expect(isBlockedName("Scooby")).toBe(false);
    expect(isBlockedName("Buttercup")).toBe(false);
  });

  it("blocks single letters spaced apart and words followed by punctuation", () => {
    expect(isBlockedName("p o o p")).toBe(true);
    expect(isBlockedName("P O O P")).toBe(true);
    expect(isBlockedName("p o o")).toBe(true);
    expect(isBlockedName("poop!")).toBe(true);
    expect(isBlockedName("poop.")).toBe(true);
  });

  it("does not block ordinary names or empty input", () => {
    expect(isBlockedName("")).toBe(false);
    expect(isBlockedName("   ")).toBe(false);
    expect(isBlockedName("Fish")).toBe(false);
    expect(isBlockedName("Nemo")).toBe(false);
    expect(isBlockedName("Blue Fish")).toBe(false);
  });
});

describe("cleanName with blocked names", () => {
  it("returns undefined for blocked names, regardless of case or surrounding space", () => {
    expect(cleanName("Poop")).toBeUndefined();
    expect(cleanName("  STUPID ")).toBeUndefined();
    expect(cleanName("idiot fish")).toBeUndefined();
  });

  it("keeps names that only contain a blocked word inside a longer word", () => {
    expect(cleanName("Scooby")).toBe("Scooby");
    expect(cleanName("Buttercup")).toBe("Buttercup");
  });

  it("returns undefined when letters are spaced apart or punctuation is attached", () => {
    expect(cleanName("p o o p")).toBeUndefined();
    expect(cleanName("poop!")).toBeUndefined();
  });

  it("returns undefined for every starter word", () => {
    for (const word of BLOCKED_NAME_WORDS) {
      expect(cleanName(word)).toBeUndefined();
      expect(cleanName(word.toUpperCase())).toBeUndefined();
    }
  });
});
