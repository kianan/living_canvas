import { describe, expect, it } from "vitest";
import {
  createGearVisibilityState,
  isGearVisible,
  isTypingTarget,
  recordGearActivity,
  remainingGearVisibleMs,
  setGearMenuOpen,
  SETTINGS_REVEAL_MS,
} from "./settingsVisibility";

describe("gear visibility state machine", () => {
  it("starts hidden before any pointer or touch activity", () => {
    const state = createGearVisibilityState();
    expect(isGearVisible(state, 0)).toBe(false);
    expect(isGearVisible(state, 1_000)).toBe(false);
    expect(remainingGearVisibleMs(state, 0)).toBe(0);
  });

  it("shows on activity and hides after SETTINGS_REVEAL_MS (3 s)", () => {
    const initial = createGearVisibilityState();
    const active = recordGearActivity(initial, 1_000);

    expect(isGearVisible(active, 1_000)).toBe(true);
    expect(isGearVisible(active, 1_000 + SETTINGS_REVEAL_MS - 1)).toBe(true);
    expect(isGearVisible(active, 1_000 + SETTINGS_REVEAL_MS)).toBe(false);
    expect(remainingGearVisibleMs(active, 1_500)).toBe(
      SETTINGS_REVEAL_MS - 500,
    );
    expect(remainingGearVisibleMs(active, 1_000 + SETTINGS_REVEAL_MS)).toBe(0);
  });

  it("extends visibility when more activity arrives", () => {
    let state = recordGearActivity(createGearVisibilityState(), 1_000);
    state = recordGearActivity(state, 3_500);

    expect(isGearVisible(state, 4_500)).toBe(true);
    expect(isGearVisible(state, 6_499)).toBe(true);
    expect(isGearVisible(state, 6_500)).toBe(false);
  });

  it("stays visible indefinitely while the menu is open", () => {
    const opened = setGearMenuOpen(createGearVisibilityState(), true);

    expect(isGearVisible(opened, 0)).toBe(true);
    expect(isGearVisible(opened, 60_000)).toBe(true);
    expect(remainingGearVisibleMs(opened, 60_000)).toBe(0);
  });

  it("hides when closing without recent activity unless revealOnClose is set", () => {
    const opened = setGearMenuOpen(createGearVisibilityState(), true);

    const closedQuietly = setGearMenuOpen(opened, false, 10_000, false);
    expect(isGearVisible(closedQuietly, 10_000)).toBe(false);

    const closedWithReveal = setGearMenuOpen(opened, false, 10_000, true);
    expect(isGearVisible(closedWithReveal, 10_000)).toBe(true);
    expect(
      isGearVisible(closedWithReveal, 10_000 + SETTINGS_REVEAL_MS - 1),
    ).toBe(true);
    expect(isGearVisible(closedWithReveal, 10_000 + SETTINGS_REVEAL_MS)).toBe(
      false,
    );
  });
});

describe("isTypingTarget", () => {
  it("returns true for input, textarea, select, and contenteditable targets", () => {
    expect(isTypingTarget({ tagName: "INPUT" })).toBe(true);
    expect(isTypingTarget({ tagName: "input" })).toBe(true);
    expect(isTypingTarget({ tagName: "TEXTAREA" })).toBe(true);
    expect(isTypingTarget({ tagName: "SELECT" })).toBe(true);
    expect(isTypingTarget({ tagName: "DIV", isContentEditable: true })).toBe(
      true,
    );
    expect(
      isTypingTarget({
        tagName: "DIV",
        getAttribute: (name) => (name === "contenteditable" ? "true" : null),
      }),
    ).toBe(true);
    expect(
      isTypingTarget({
        tagName: "DIV",
        getAttribute: (name) => (name === "contenteditable" ? "" : null),
      }),
    ).toBe(true);
  });

  it("returns false for non-editable targets and null", () => {
    expect(isTypingTarget(null)).toBe(false);
    expect(isTypingTarget({ tagName: "BUTTON" })).toBe(false);
    expect(isTypingTarget({ tagName: "A" })).toBe(false);
    expect(isTypingTarget({ tagName: "CANVAS" })).toBe(false);
    expect(isTypingTarget({ tagName: "BODY" })).toBe(false);
    expect(
      isTypingTarget({
        tagName: "DIV",
        isContentEditable: false,
        getAttribute: (name) => (name === "contenteditable" ? "false" : null),
      }),
    ).toBe(false);
  });
});
