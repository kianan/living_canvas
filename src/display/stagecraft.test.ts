import { describe, expect, it } from "vitest";
import {
  ARRIVE_DROP_SECONDS,
  computeExistingFadeDelays,
  computeShowPlacement,
  createStagecraft,
  enqueueArrival,
  evaluateStagePose,
  EXISTING_SPREAD_SECONDS,
  FADE_IN_SECONDS,
  isStagecraftCalm,
  JOIN_DURATION_SECONDS,
  LEAVE_DURATION_SECONDS,
  MAX_CONCURRENT_LEAVING,
  MAX_WAITING_LINE,
  nearestExitDirection,
  QUEUE_SPACING_SECONDS,
  QUICK_ARRIVE_SECONDS,
  REDUCED_LEAVE_SECONDS,
  setStagecraftReducedMotion,
  SHOW_DURATION_SECONDS,
  SHOW_HOVER_AMPLITUDE,
  SHOW_SCALE,
  startLeaving,
  stepStagecraft,
  triggerNewTank,
  type ScreenRect,
  type ShowPlacement,
  type StageItem,
} from "./stagecraft";

function findActive(
  active: readonly StageItem[],
  id: string,
): StageItem {
  const found = active.find((item) => item.id === id);
  if (!found) {
    throw new Error(`Expected active item "${id}"`);
  }
  return found;
}

const DEFAULT_SHOW: ShowPlacement = {
  x: 0,
  y: 0,
  z: 2.1,
  surfaceY: 3.7,
  screenX: 640,
  screenY: 360,
  screenWidth: 550,
  screenHeight: 550,
};

const DEFAULT_SWIM = {
  x: -2,
  y: -1,
  z: -2,
  scale: 1,
  rotationY: Math.PI,
};

function rectsOverlap(a: Readonly<ScreenRect>, b: Readonly<ScreenRect>): boolean {
  return (
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  );
}

describe("stagecraft phases and waiting line", () => {
  it("progresses a live arrival through arriving -> showing -> swimming with ~1.8x show scale", () => {
    let state = createStagecraft();
    const added = enqueueArrival(state, "fish-1", { kind: "live" });
    state = added.state;

    expect(added.launchedSplash).toBe(true);
    expect(added.item.phase).toBe("arriving");
    expect(added.item.waiting).toBe(false);
    expect(state.active).toHaveLength(1);
    expect(isStagecraftCalm(state)).toBe(false);

    // Mid-drop: still arriving, visible, scaling up toward SHOW_SCALE, facing viewer (rotationY = 0).
    state = stepStagecraft(state, ARRIVE_DROP_SECONDS * 0.5).state;
    const midDrop = findActive(state.active, "fish-1");
    expect(midDrop.phase).toBe("arriving");
    const dropPose = evaluateStagePose({
      item: midDrop,
      swimPose: DEFAULT_SWIM,
      showTarget: DEFAULT_SHOW,
      fishHeight: 3.2,
      joinFrom: null,
      leaveStart: null,
      leaveTargetX: 0,
      exitRotationY: 0,
    });
    expect(dropPose.visible).toBe(true);
    expect(dropPose.rotationY).toBe(0);
    expect(dropPose.scaleMultiplier).toBeGreaterThan(1.0);
    expect(dropPose.scaleMultiplier).toBeLessThan(SHOW_SCALE);

    // Finish drop -> enters showing at full SHOW_SCALE (1.8x).
    state = stepStagecraft(state, ARRIVE_DROP_SECONDS * 0.5 + 0.01).state;
    const showing = findActive(state.active, "fish-1");
    expect(showing.phase).toBe("showing");
    const showPose = evaluateStagePose({
      item: showing,
      swimPose: DEFAULT_SWIM,
      showTarget: DEFAULT_SHOW,
      fishHeight: 3.2,
      joinFrom: null,
      leaveStart: null,
      leaveTargetX: 0,
      exitRotationY: 0,
    });
    expect(showPose.scaleMultiplier).toBeCloseTo(SHOW_SCALE, 6);
    expect(showPose.rotationY).toBe(0);

    // Still showing after 1.5 s into show, then joins swimming after SHOW_DURATION_SECONDS.
    state = stepStagecraft(state, SHOW_DURATION_SECONDS - 0.5).state;
    expect(findActive(state.active, "fish-1").phase).toBe("showing");

    const joinStep = stepStagecraft(state, 0.55);
    state = joinStep.state;
    expect(joinStep.joinedInstanceIds).toEqual([added.item.instanceId]);
    const joining = findActive(state.active, "fish-1");
    expect(joining.phase).toBe("swimming");
    expect(joining.joinDuration).toBe(JOIN_DURATION_SECONDS);

    // After join completes, back to normal 1.0x scale and calm.
    state = stepStagecraft(state, JOIN_DURATION_SECONDS + 0.05).state;
    const settled = findActive(state.active, "fish-1");
    const swimPose = evaluateStagePose({
      item: settled,
      swimPose: DEFAULT_SWIM,
      showTarget: DEFAULT_SHOW,
      fishHeight: 3.2,
      joinFrom: { x: 0, y: 0, z: 2.1, scale: SHOW_SCALE, rotationY: 0 },
      leaveStart: null,
      leaveTargetX: 0,
      exitRotationY: 0,
    });
    expect(swimPose.scaleMultiplier).toBe(1);
    expect(isStagecraftCalm(state)).toBe(true);
  });

  it("queues simultaneous live arrivals in FIFO order spaced 1.2 s apart", () => {
    let state = createStagecraft();
    const launchTimes = new Map<string, number>();

    for (const id of ["f1", "f2", "f3", "f4"]) {
      const res = enqueueArrival(state, id, { kind: "live" });
      state = res.state;
      if (res.launchedSplash) {
        launchTimes.set(id, 0);
      }
    }

    // All 4 are active immediately (included in count() and ids()).
    expect(state.active.map((item) => item.id)).toEqual([
      "f1",
      "f2",
      "f3",
      "f4",
    ]);
    expect(state.waitingQueue).toHaveLength(3);
    expect(findActive(state.active, "f1").waiting).toBe(false);
    expect(findActive(state.active, "f2").waiting).toBe(true);
    expect(findActive(state.active, "f3").waiting).toBe(true);
    expect(findActive(state.active, "f4").waiting).toBe(true);

    // Step in small increments and record exact launch order and times.
    let elapsed = 0;
    const launchOrder = ["f1"];
    for (let i = 0; i < 450; i += 1) {
      const stepped = stepStagecraft(state, 0.01);
      state = stepped.state;
      elapsed += 0.01;
      for (const id of stepped.splashIds) {
        launchOrder.push(id);
        launchTimes.set(id, elapsed);
      }
    }

    expect(launchOrder).toEqual(["f1", "f2", "f3", "f4"]);
    expect(launchTimes.get("f1")).toBe(0);
    expect(launchTimes.get("f2")).toBeCloseTo(QUEUE_SPACING_SECONDS, 1);
    expect(launchTimes.get("f3")).toBeCloseTo(QUEUE_SPACING_SECONDS * 2, 1);
    expect(launchTimes.get("f4")).toBeCloseTo(QUEUE_SPACING_SECONDS * 3, 1);
  });

  it("sends extras in quickly without the show when more than 5 are waiting, and settles within 15 s", () => {
    let state = createStagecraft();
    const splashedIds: string[] = [];

    for (let i = 1; i <= 12; i += 1) {
      const res = enqueueArrival(state, `burst-${i}`, { kind: "live" });
      state = res.state;
      if (res.launchedSplash) {
        splashedIds.push(`burst-${i}`);
      }
    }

    // 1 launched immediately, 5 waiting in line, 6 overflow quick arrivals.
    expect(state.active).toHaveLength(12);
    expect(state.waitingQueue).toHaveLength(MAX_WAITING_LINE);
    expect(splashedIds).toEqual(["burst-1"]);

    for (let i = 2; i <= 6; i += 1) {
      const queued = findActive(state.active, `burst-${i}`);
      expect(queued.waiting).toBe(true);
      expect(queued.quick).toBe(false);
    }

    for (let i = 7; i <= 12; i += 1) {
      const quick = findActive(state.active, `burst-${i}`);
      expect(quick.waiting).toBe(false);
      expect(quick.quick).toBe(true);
      const quickPose = evaluateStagePose({
        item: quick,
        swimPose: DEFAULT_SWIM,
        showTarget: DEFAULT_SHOW,
        fishHeight: 3.2,
        joinFrom: null,
        leaveStart: null,
        leaveTargetX: 0,
        exitRotationY: 0,
      });
      expect(quickPose.scaleMultiplier).toBe(1);
    }

    // After QUICK_ARRIVE_SECONDS, burst-7..12 are already swimming without ever showing.
    const afterQuick = stepStagecraft(state, QUICK_ARRIVE_SECONDS + 0.05);
    state = afterQuick.state;
    for (let i = 7; i <= 12; i += 1) {
      const item = findActive(state.active, `burst-${i}`);
      expect(item.phase).toBe("swimming");
      expect(item.joinDuration).toBe(0);
    }

    // Track remaining splashes over the next 11 seconds (total < 12 s, well under 15 s).
    for (let step = 0; step < 110; step += 1) {
      const res = stepStagecraft(state, 0.1);
      state = res.state;
      splashedIds.push(...res.splashIds);
    }

    // Only the first 6 got the splash/show entrance; the other 6 skipped the show.
    expect(splashedIds).toEqual([
      "burst-1",
      "burst-2",
      "burst-3",
      "burst-4",
      "burst-5",
      "burst-6",
    ]);
    expect(state.active).toHaveLength(12);
    expect(isStagecraftCalm(state)).toBe(true);
  });

  it("handles leaving: excludes from active immediately, caps at 5 concurrent leavers, and removes after 1.5 s", () => {
    let state = createStagecraft();
    const ids: number[] = [];
    for (let i = 0; i < 8; i += 1) {
      const res = enqueueArrival(state, `fish-${i}`, { kind: "instant" });
      state = res.state;
      ids.push(res.item.instanceId);
    }

    expect(state.active).toHaveLength(8);
    expect(nearestExitDirection(-1.5, -5, 5)).toBe(-1);
    expect(nearestExitDirection(2.0, -5, 5)).toBe(1);

    // Evict 7 items: first 5 animate off-screen, 6th and 7th are removed at once.
    const immediateRemovals: boolean[] = [];
    for (let i = 0; i < 7; i += 1) {
      const dir = i % 2 === 0 ? -1 : 1;
      const res = startLeaving(state, ids[i], dir);
      state = res.state;
      immediateRemovals.push(res.removedImmediately);
    }

    expect(immediateRemovals).toEqual([
      false,
      false,
      false,
      false,
      false,
      true,
      true,
    ]);
    expect(state.active.map((item) => item.id)).toEqual(["fish-7"]);
    expect(state.leaving).toHaveLength(MAX_CONCURRENT_LEAVING);
    expect(state.leaving.every((item) => item.phase === "leaving")).toBe(true);

    // Midway through leaving: still 5 leaving, moving toward exit edge.
    const mid = stepStagecraft(state, LEAVE_DURATION_SECONDS * 0.5);
    state = mid.state;
    expect(mid.removedIds).toEqual([]);
    expect(state.leaving).toHaveLength(MAX_CONCURRENT_LEAVING);

    // After full leave duration: all 5 complete and are reported in removedIds.
    const done = stepStagecraft(state, LEAVE_DURATION_SECONDS * 0.5 + 0.05);
    state = done.state;
    expect(done.removedIds).toEqual([
      "fish-0",
      "fish-1",
      "fish-2",
      "fish-3",
      "fish-4",
    ]);
    expect(state.leaving).toHaveLength(0);
    expect(state.active.map((item) => item.id)).toEqual(["fish-7"]);
  });

  it("handles New Tank in the middle of an arrival: active count is 0 immediately, queue resets, visible fish swim off in 1.5 s, new fish arrives right away", () => {
    let state = createStagecraft();

    // Add 3 existing swimming fish and 3 live arrivals (1 dropping, 2 queued).
    for (const id of ["old-swim-1", "old-swim-2", "old-swim-3"]) {
      state = enqueueArrival(state, id, { kind: "instant" }).state;
    }
    state = enqueueArrival(state, "old-live-1", { kind: "live" }).state;
    state = enqueueArrival(state, "old-live-2", { kind: "live" }).state;
    state = enqueueArrival(state, "old-live-3", { kind: "live" }).state;

    // Advance into the middle of old-live-1's drop.
    state = stepStagecraft(state, 0.3).state;
    expect(findActive(state.active, "old-live-1").phase).toBe("arriving");
    expect(state.waitingQueue).toHaveLength(2);
    expect(state.launchCooldown).toBeGreaterThan(0);

    // Trigger New Tank (N)!
    const newTank = triggerNewTank(state, () => 1);
    state = newTank.state;

    // Active is empty at once (count === 0), queue and cooldown reset.
    expect(state.active).toHaveLength(0);
    expect(state.waitingQueue).toHaveLength(0);
    expect(state.launchCooldown).toBe(0);

    // Invisible queued fish are removed immediately; all 4 visible fish swim off.
    expect(newTank.removedIds).toEqual(["old-live-2", "old-live-3"]);
    expect(state.leaving.map((item) => item.id)).toEqual([
      "old-swim-1",
      "old-swim-2",
      "old-swim-3",
      "old-live-1",
    ]);

    // A new fish in the new tank launches IMMEDIATELY with zero cooldown delay!
    const fresh = enqueueArrival(state, "new-fish-1", { kind: "live" });
    state = fresh.state;
    expect(fresh.launchedSplash).toBe(true);
    expect(fresh.item.phase).toBe("arriving");
    expect(fresh.item.waiting).toBe(false);
    expect(state.active.map((item) => item.id)).toEqual(["new-fish-1"]);

    // After 1.5 s, all old fish finish leaving while new-fish-1 is showing.
    const afterLeave = stepStagecraft(state, LEAVE_DURATION_SECONDS + 0.05);
    state = afterLeave.state;
    expect(afterLeave.removedIds).toEqual([
      "old-swim-1",
      "old-swim-2",
      "old-swim-3",
      "old-live-1",
    ]);
    expect(state.leaving).toHaveLength(0);
    expect(findActive(state.active, "new-fish-1").phase).toBe("showing");
  });

  it("fades in existing drawings spread over ~2 seconds without a splash or big show", () => {
    const delays = computeExistingFadeDelays(5);
    expect(delays).toHaveLength(5);
    expect(delays[0]).toBe(0);
    expect(delays[4]).toBeCloseTo(EXISTING_SPREAD_SECONDS, 6);
    expect(delays[4] + FADE_IN_SECONDS).toBeCloseTo(2.0, 6);

    let state = createStagecraft();
    for (let i = 0; i < 5; i += 1) {
      const res = enqueueArrival(state, `stored-${i}`, {
        kind: "existing",
        fadeDelay: delays[i],
      });
      state = res.state;
      expect(res.launchedSplash).toBe(false);
      expect(res.item.phase).toBe("swimming");
    }

    // First fish fades in before last fish starts.
    state = stepStagecraft(state, 0.5).state;
    const firstPose = evaluateStagePose({
      item: findActive(state.active, "stored-0"),
      swimPose: DEFAULT_SWIM,
      showTarget: DEFAULT_SHOW,
      fishHeight: 3.2,
      joinFrom: null,
      leaveStart: null,
      leaveTargetX: 0,
      exitRotationY: 0,
    });
    const lastPose = evaluateStagePose({
      item: findActive(state.active, "stored-4"),
      swimPose: DEFAULT_SWIM,
      showTarget: DEFAULT_SHOW,
      fishHeight: 3.2,
      joinFrom: null,
      leaveStart: null,
      leaveTargetX: 0,
      exitRotationY: 0,
    });
    expect(firstPose.opacity).toBeGreaterThan(0.5);
    expect(firstPose.scaleMultiplier).toBe(1);
    expect(lastPose.opacity).toBe(0);
    expect(lastPose.scaleMultiplier).toBe(1);

    // After 2.05 s total, all 5 are fully opaque and calm.
    state = stepStagecraft(state, 1.55).state;
    expect(isStagecraftCalm(state)).toBe(true);
    for (const item of state.active) {
      const pose = evaluateStagePose({
        item,
        swimPose: DEFAULT_SWIM,
        showTarget: DEFAULT_SHOW,
        fishHeight: 3.2,
        joinFrom: null,
        leaveStart: null,
        leaveTargetX: 0,
        exitRotationY: 0,
      });
      expect(pose.opacity).toBe(1);
      expect(pose.scaleMultiplier).toBe(1);
    }
  });

  it("matches one long step to many short steps (step-size invariance)", () => {
    let oneStepState = createStagecraft();
    let multiStepState = createStagecraft();

    for (const id of ["a", "b", "c"]) {
      oneStepState = enqueueArrival(oneStepState, id, { kind: "live" }).state;
      multiStepState = enqueueArrival(multiStepState, id, {
        kind: "live",
      }).state;
    }

    const totalTime = 4.2;
    const oneRes = stepStagecraft(oneStepState, totalTime);

    const multiSplashes: string[] = [];
    const multiJoined: number[] = [];
    for (let i = 0; i < 420; i += 1) {
      const res = stepStagecraft(multiStepState, 0.01);
      multiStepState = res.state;
      multiSplashes.push(...res.splashIds);
      multiJoined.push(...res.joinedInstanceIds);
    }

    expect(oneRes.splashIds).toEqual(multiSplashes);
    expect(oneRes.joinedInstanceIds).toEqual(multiJoined);
    expect(oneRes.state.waitingQueue).toEqual(multiStepState.waitingQueue);
    expect(oneRes.state.launchCooldown).toBeCloseTo(
      multiStepState.launchCooldown,
      5,
    );

    for (let i = 0; i < oneRes.state.active.length; i += 1) {
      const a = oneRes.state.active[i];
      const b = multiStepState.active[i];
      expect(a.phase).toBe(b.phase);
      expect(a.waiting).toBe(b.waiting);
      expect(a.phaseElapsed).toBeCloseTo(b.phaseElapsed, 5);
      expect(a.joinElapsed).toBeCloseTo(b.joinElapsed, 5);
    }
  });

  it("uses fade-in and fade-out only under prefers-reduced-motion", () => {
    let state = createStagecraft({ reducedMotion: true });
    const added = enqueueArrival(state, "calm-1", { kind: "live" });
    state = added.state;

    expect(added.launchedSplash).toBe(false);
    expect(added.item.phase).toBe("swimming");
    expect(added.item.fadeDuration).toBe(FADE_IN_SECONDS);

    // Finish fade in.
    state = stepStagecraft(state, FADE_IN_SECONDS + 0.05).state;
    expect(isStagecraftCalm(state)).toBe(true);

    // Leaving fades out smoothly in REDUCED_LEAVE_SECONDS.
    const leave = startLeaving(state, added.item.instanceId, 1);
    state = leave.state;
    expect(leave.item?.leaveMode).toBe("fade");
    expect(leave.item?.leaveDuration).toBe(REDUCED_LEAVE_SECONDS);

    const midLeave = stepStagecraft(state, REDUCED_LEAVE_SECONDS * 0.5).state;
    const midPose = evaluateStagePose({
      item: midLeave.leaving[0],
      swimPose: DEFAULT_SWIM,
      showTarget: DEFAULT_SHOW,
      fishHeight: 3.2,
      joinFrom: null,
      leaveStart: null,
      leaveTargetX: 12,
      exitRotationY: 0,
    });
    expect(midPose.opacity).toBeGreaterThan(0.1);
    expect(midPose.opacity).toBeLessThan(0.9);
    expect(midPose.x).toBe(DEFAULT_SWIM.x);

    const endLeave = stepStagecraft(midLeave, REDUCED_LEAVE_SECONDS * 0.5 + 0.05);
    expect(endLeave.removedIds).toEqual(["calm-1"]);

    // Toggling reducedMotion on mid-show immediately calms the show.
    let activeMotion = createStagecraft({ reducedMotion: false });
    activeMotion = enqueueArrival(activeMotion, "mid-1", { kind: "live" }).state;
    activeMotion = enqueueArrival(activeMotion, "mid-2", { kind: "live" }).state;
    activeMotion = stepStagecraft(activeMotion, 0.9).state;
    expect(findActive(activeMotion.active, "mid-1").phase).toBe("showing");

    const calmed = setStagecraftReducedMotion(activeMotion, true);
    expect(calmed.waitingQueue).toEqual([]);
    expect(calmed.active.every((item) => item.phase === "swimming")).toBe(true);
    expect(isStagecraftCalm(calmed)).toBe(true);
  });

  it("places the show fish clear of the QR card on desktop, iPad portrait, and small viewports", () => {
    const viewports = [
      {
        name: "desktop-1280x720",
        width: 1280,
        height: 720,
        qrRect: { left: 1044, top: 447, right: 1264, bottom: 704 },
      },
      {
        name: "ipad-834x1194",
        width: 834,
        height: 1194,
        qrRect: { left: 598, top: 921, right: 818, bottom: 1178 },
      },
      {
        name: "small-640x480",
        width: 640,
        height: 480,
        qrRect: { left: 404, top: 207, right: 624, bottom: 464 },
      },
    ];

    for (const vp of viewports) {
      for (const size of [3.2, 4.48]) {
        const placement = computeShowPlacement({
          viewportWidth: vp.width,
          viewportHeight: vp.height,
          cameraZ: 10,
          cameraFovDeg: 50,
          fishWidth: size,
          fishHeight: size,
          qrRect: vp.qrRect,
        });

        const pxPerUnit =
          vp.height /
          (2 * (10 - placement.z) * Math.tan((50 * Math.PI) / 360));
        const hoverPx = SHOW_HOVER_AMPLITUDE * pxPerUnit;

        const fishBox: ScreenRect = {
          left: placement.screenX - placement.screenWidth / 2,
          right: placement.screenX + placement.screenWidth / 2,
          top: placement.screenY - placement.screenHeight / 2 - hoverPx,
          bottom: placement.screenY + placement.screenHeight / 2 + hoverPx,
        };

        expect(
          rectsOverlap(fishBox, vp.qrRect),
          `Expected ${vp.name} (size=${size}) show box not to overlap QR card`,
        ).toBe(false);

        // Even compared to the closest normal swim depth z=2, screenWidth stays >= 1.5x.
        const closestNormalPxPerUnit =
          vp.height / (2 * (10 - 2) * Math.tan((50 * Math.PI) / 360));
        const closestNormalScreenWidth = size * closestNormalPxPerUnit;
        expect(placement.screenWidth / closestNormalScreenWidth).toBeGreaterThanOrEqual(
          1.5,
        );
      }
    }
  });
});
