import { describe, expect, it } from "vitest";
import {
  createReleaseState,
  evictOverflowAnimals,
  registerReleaseAnimal,
  RELEASE_SPACING_MS,
  resolveArrivalTimeMs,
  stepRelease,
  stepPlanOverflow,
  unregisterReleaseAnimal,
} from "./release";

const FIVE_MINUTES_MS = 5 * 60_000;
const FIFTEEN_MINUTES_MS = 15 * 60_000;
const ONE_HOUR_MS = 60 * 60_000;

describe("release rules", () => {
  it('releases nobody when "Until the tank is full" (null) is selected, while overflow eviction still makes room', () => {
    const t0 = Date.UTC(2026, 11, 23, 12, 0, 0);
    let state = createReleaseState();
    state = registerReleaseAnimal(
      state,
      { id: "fish-1", arrivedAtMs: t0, order: 1 },
      t0,
    );
    state = registerReleaseAnimal(
      state,
      { id: "fish-2", arrivedAtMs: t0 + 1_000, order: 2 },
      t0 + 1_000,
    );
    state = registerReleaseAnimal(
      state,
      { id: "fish-3", arrivedAtMs: t0 + 2_000, order: 3 },
      t0 + 2_000,
    );

    // Even 5 hours later, nobody leaves on a timer when stayDurationMs is null.
    const stepped = stepRelease(state, {
      nowMs: t0 + 5 * ONE_HOUR_MS,
      stayDurationMs: null,
    });
    expect(stepped.releaseId).toBeNull();
    expect(stepped.state.animals.map((a) => a.id)).toEqual([
      "fish-1",
      "fish-2",
      "fish-3",
    ]);

    // A full tank always makes room regardless of the stay setting.
    const overflow = evictOverflowAnimals(stepped.state, 2);
    expect(overflow.evictedIds).toEqual(["fish-1"]);
    expect(overflow.state.animals.map((a) => a.id)).toEqual([
      "fish-2",
      "fish-3",
    ]);
  });

  it("with 5 minutes, releases the right animals oldest first, 2 seconds apart, while keeping newer ones", () => {
    const t0 = Date.UTC(2026, 11, 23, 12, 0, 0);
    let state = createReleaseState();
    state = registerReleaseAnimal(
      state,
      { id: "oldest", arrivedAtMs: t0, order: 1 },
      t0,
    );
    state = registerReleaseAnimal(
      state,
      { id: "second", arrivedAtMs: t0 + 500, order: 2 },
      t0 + 500,
    );
    state = registerReleaseAnimal(
      state,
      { id: "newest", arrivedAtMs: t0 + 3 * 60_000, order: 3 },
      t0 + 3 * 60_000,
    );

    // Just before 5 minutes: nobody leaves.
    let res = stepRelease(state, {
      nowMs: t0 + FIVE_MINUTES_MS - 1,
      stayDurationMs: FIVE_MINUTES_MS,
    });
    state = res.state;
    expect(res.releaseId).toBeNull();

    // At 6 minutes: both "oldest" and "second" are overdue, but only "oldest" leaves first.
    const tCheck = t0 + 6 * 60_000;
    res = stepRelease(state, {
      nowMs: tCheck,
      stayDurationMs: FIVE_MINUTES_MS,
    });
    state = res.state;
    expect(res.releaseId).toBe("oldest");

    // 1.999 s later: still within 2 s spacing, so "second" waits.
    res = stepRelease(state, {
      nowMs: tCheck + RELEASE_SPACING_MS - 1,
      stayDurationMs: FIVE_MINUTES_MS,
    });
    state = res.state;
    expect(res.releaseId).toBeNull();

    // Exactly 2 s later: "second" leaves.
    res = stepRelease(state, {
      nowMs: tCheck + RELEASE_SPACING_MS,
      stayDurationMs: FIVE_MINUTES_MS,
    });
    state = res.state;
    expect(res.releaseId).toBe("second");

    // 2 s after that: "newest" is only ~3 min old and stays.
    res = stepRelease(state, {
      nowMs: tCheck + RELEASE_SPACING_MS * 2,
      stayDurationMs: FIVE_MINUTES_MS,
    });
    state = res.state;
    expect(res.releaseId).toBeNull();
    expect(state.animals.map((a) => a.id)).toEqual(["newest"]);

    // Once "newest" reaches 5 minutes from its arrival, it leaves too.
    res = stepRelease(state, {
      nowMs: t0 + 8 * 60_000,
      stayDurationMs: FIVE_MINUTES_MS,
    });
    expect(res.releaseId).toBe("newest");
    expect(res.state.animals).toEqual([]);
  });

  it("applies a changed setting at once, still releasing overdue animals one by one, and stops if raised", () => {
    const t0 = Date.UTC(2026, 11, 23, 12, 0, 0);
    let state = createReleaseState();
    state = registerReleaseAnimal(
      state,
      { id: "a", arrivedAtMs: t0, order: 1 },
      t0,
    );
    state = registerReleaseAnimal(
      state,
      { id: "b", arrivedAtMs: t0 + 2 * 60_000, order: 2 },
      t0 + 2 * 60_000,
    );
    state = registerReleaseAnimal(
      state,
      { id: "c", arrivedAtMs: t0 + 4 * 60_000, order: 3 },
      t0 + 4 * 60_000,
    );

    const t10 = t0 + 10 * 60_000;

    // While set to "Until the tank is full", nobody leaves at 10 minutes.
    let res = stepRelease(state, { nowMs: t10, stayDurationMs: null });
    state = res.state;
    expect(res.releaseId).toBeNull();

    // Switching to 5 minutes releases "a" immediately at t10 (10 min old).
    res = stepRelease(state, { nowMs: t10, stayDurationMs: FIVE_MINUTES_MS });
    state = res.state;
    expect(res.releaseId).toBe("a");

    // 1 s later, "b" (8 min old) still waits for the 2 s spacing.
    res = stepRelease(state, {
      nowMs: t10 + 1_000,
      stayDurationMs: FIVE_MINUTES_MS,
    });
    state = res.state;
    expect(res.releaseId).toBeNull();

    // User raises setting to 15 minutes before 2 s elapses: "b" (8 min) and "c" (6 min) stay!
    res = stepRelease(state, {
      nowMs: t10 + 2_500,
      stayDurationMs: FIFTEEN_MINUTES_MS,
    });
    state = res.state;
    expect(res.releaseId).toBeNull();
    expect(state.animals.map((a) => a.id)).toEqual(["b", "c"]);

    // Switching back to 5 minutes releases "b" immediately, then "c" 2 s later.
    res = stepRelease(state, {
      nowMs: t10 + 3_000,
      stayDurationMs: FIVE_MINUTES_MS,
    });
    state = res.state;
    expect(res.releaseId).toBe("b");

    res = stepRelease(state, {
      nowMs: t10 + 5_000,
      stayDurationMs: FIVE_MINUTES_MS,
    });
    state = res.state;
    expect(res.releaseId).toBe("c");
    expect(state.animals).toEqual([]);
  });

  it("handles a computer that slept for an hour by releasing overdue animals one by one, 2 s apart", () => {
    const t0 = Date.UTC(2026, 11, 23, 12, 0, 0);
    let state = createReleaseState();
    for (let i = 1; i <= 4; i += 1) {
      const arrival = t0 + i * 1_000;
      state = registerReleaseAnimal(
        state,
        { id: `sleeper-${i}`, arrivedAtMs: arrival, order: i },
        arrival,
      );
    }

    // Wake up 1 hour later: all 4 are overdue, only sleeper-1 leaves on wake-up.
    const wakeUp = t0 + ONE_HOUR_MS;
    const releasedOrder: Array<{ id: string; atMs: number }> = [];

    for (let elapsed = 0; elapsed <= 10_000; elapsed += 500) {
      const nowMs = wakeUp + elapsed;
      const res = stepRelease(state, {
        nowMs,
        stayDurationMs: FIVE_MINUTES_MS,
      });
      state = res.state;
      if (res.releaseId !== null) {
        releasedOrder.push({ id: res.releaseId, atMs: elapsed });
      }
    }

    expect(releasedOrder).toEqual([
      { id: "sleeper-1", atMs: 0 },
      { id: "sleeper-2", atMs: 2_000 },
      { id: "sleeper-3", atMs: 4_000 },
      { id: "sleeper-4", atMs: 6_000 },
    ]);
    expect(state.animals).toEqual([]);
  });

  it("handles a clock that jumps backwards without early release or stalled timers", () => {
    const t0 = Date.UTC(2026, 11, 23, 12, 0, 0);
    let state = createReleaseState();
    state = registerReleaseAnimal(
      state,
      { id: "fish-a", arrivedAtMs: t0, order: 1 },
      t0,
    );
    state = registerReleaseAnimal(
      state,
      { id: "fish-b", arrivedAtMs: t0 + 100, order: 2 },
      t0 + 100,
    );

    // Advance 4 minutes normally: nobody leaves yet.
    const t4 = t0 + 4 * 60_000;
    let res = stepRelease(state, {
      nowMs: t4,
      stayDurationMs: FIVE_MINUTES_MS,
    });
    state = res.state;
    expect(res.releaseId).toBeNull();

    // Clock jumps BACK by 1 hour!
    const jumpedBack = t4 - ONE_HOUR_MS;
    res = stepRelease(state, {
      nowMs: jumpedBack,
      stayDurationMs: FIVE_MINUTES_MS,
    });
    state = res.state;
    expect(res.releaseId).toBeNull();

    // 59 seconds later: still under 5 minutes of total stay.
    res = stepRelease(state, {
      nowMs: jumpedBack + 59_000,
      stayDurationMs: FIVE_MINUTES_MS,
    });
    state = res.state;
    expect(res.releaseId).toBeNull();

    // 1 minute after the jump (5 total minutes in tank): fish-a leaves on schedule!
    const tLeaveA = jumpedBack + 60_000;
    res = stepRelease(state, {
      nowMs: tLeaveA,
      stayDurationMs: FIVE_MINUTES_MS,
    });
    state = res.state;
    expect(res.releaseId).toBe("fish-a");

    // 1 second after fish-a left, clock jumps back ANOTHER 10 minutes!
    const tMidCooldown = tLeaveA + 1_000;
    res = stepRelease(state, {
      nowMs: tMidCooldown,
      stayDurationMs: FIVE_MINUTES_MS,
    });
    state = res.state;
    expect(res.releaseId).toBeNull();

    const secondJumpBack = tMidCooldown - 10 * 60_000;
    res = stepRelease(state, {
      nowMs: secondJumpBack,
      stayDurationMs: FIVE_MINUTES_MS,
    });
    state = res.state;
    // Still 1 second remaining in the 2 s cooldown.
    expect(res.releaseId).toBeNull();

    // 1 second later (2 total seconds since fish-a left): fish-b leaves without being stuck!
    res = stepRelease(state, {
      nowMs: secondJumpBack + 1_000,
      stayDurationMs: FIVE_MINUTES_MS,
    });
    state = res.state;
    expect(res.releaseId).toBe("fish-b");
    expect(state.animals).toEqual([]);
  });

  it("clamps future createdAt to nowMs for refreshed animals and uses screen clock for live arrivals", () => {
    const nowMs = Date.UTC(2026, 11, 23, 12, 0, 0);
    const futureCreatedAt = new Date(nowMs + 3 * ONE_HOUR_MS).toISOString();
    const pastCreatedAt = new Date(nowMs - 2 * 60_000).toISOString();

    // Existing animal with future createdAt is clamped to nowMs (never in the future).
    const clampedArrival = resolveArrivalTimeMs({
      arrival: "existing",
      createdAt: futureCreatedAt,
      nowMs,
    });
    expect(clampedArrival).toBe(nowMs);

    // Existing animal with valid past createdAt counts from createdAt.
    const pastArrival = resolveArrivalTimeMs({
      arrival: "existing",
      createdAt: pastCreatedAt,
      nowMs,
    });
    expect(pastArrival).toBe(nowMs - 2 * 60_000);

    // Existing animal with invalid createdAt falls back to nowMs.
    expect(
      resolveArrivalTimeMs({
        arrival: "existing",
        createdAt: "not-a-date",
        nowMs,
      }),
    ).toBe(nowMs);

    // Live arrival always uses this screen's clock, ignoring createdAt.
    expect(
      resolveArrivalTimeMs({
        arrival: "live",
        createdAt: pastCreatedAt,
        nowMs,
      }),
    ).toBe(nowMs);

    // Verify end-to-end: a future-timestamped refreshed animal leaves at nowMs + 5 min.
    let state = createReleaseState();
    state = registerReleaseAnimal(
      state,
      { id: "from-future", arrivedAtMs: clampedArrival, order: 1 },
      nowMs,
    );
    expect(
      stepRelease(state, {
        nowMs: nowMs + FIVE_MINUTES_MS - 1,
        stayDurationMs: FIVE_MINUTES_MS,
      }).releaseId,
    ).toBeNull();
    expect(
      stepRelease(state, {
        nowMs: nowMs + FIVE_MINUTES_MS,
        stayDurationMs: FIVE_MINUTES_MS,
      }).releaseId,
    ).toBe("from-future");
  });

  it("breaks equal arrivedAtMs ties by insertion order and supports unregistering", () => {
    const t0 = Date.UTC(2026, 11, 23, 12, 0, 0);
    let state = createReleaseState();
    state = registerReleaseAnimal(
      state,
      { id: "tie-2", arrivedAtMs: t0, order: 2 },
      t0,
    );
    state = registerReleaseAnimal(
      state,
      { id: "tie-1", arrivedAtMs: t0, order: 1 },
      t0,
    );
    state = registerReleaseAnimal(
      state,
      { id: "tie-3", arrivedAtMs: t0, order: 3 },
      t0,
    );

    const removed = unregisterReleaseAnimal(state, "tie-1");
    const step = stepRelease(removed, {
      nowMs: t0 + FIVE_MINUTES_MS,
      stayDurationMs: FIVE_MINUTES_MS,
    });
    expect(step.releaseId).toBe("tie-2");
  });
});

describe("plan capacity", () => {
  const initial = {
    ...createReleaseState(),
    animals: [
      { id: "third", arrivedAtMs: 12, order: 3 },
      { id: "second", arrivedAtMs: 10, order: 2 },
      { id: "first", arrivedAtMs: 10, order: 1 },
      { id: "last", arrivedAtMs: 14, order: 4 },
    ],
  };

  it("reduces one at a time, oldest first, with two seconds between exits", () => {
    const first = stepPlanOverflow(initial, 100, 40, 2);
    expect(first.releaseId).toBe("first");
    expect(stepPlanOverflow(first.state, 2099, 40, 2).releaseId).toBeNull();
    const second = stepPlanOverflow(first.state, 2100, 40, 2);
    expect(second.releaseId).toBe("second");
    expect(second.state.animals.map((a) => a.id)).toEqual(["third", "last"]);
    expect(stepPlanOverflow(second.state, 4100, 40, 2).releaseId).toBeNull();
  });

  it("uses the smaller theme cap and stops on an increase, unchanged fit or missing answer", () => {
    const first = stepPlanOverflow(initial, 100, 2, 10);
    expect(first.releaseId).toBe("first");
    for (const limit of [3, 7, null]) {
      const next = stepPlanOverflow(first.state, 2500, 40, limit);
      expect(next.releaseId).toBeNull();
      expect(next.state).toBe(first.state);
    }
  });
});
