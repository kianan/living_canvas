import { afterEach, describe, expect, it, vi } from "vitest";
import { createPointerHider, toggleFullscreen } from "./pointerHide";
import {
  attemptContextLostReload,
  CONTEXT_LOST_RELOAD_COOLDOWN_MS,
  CONTEXT_LOST_RELOAD_STORAGE_KEY,
  shouldReloadAfterContextLoss,
  type ReloadTimestampStorage,
} from "./recovery";
import { formatStatsSnapshot, FrameWindow, isStatsEnabled } from "./stats";
import { computeScaledTextureDimensions, MAX_TEXTURE_SIDE } from "./textureScale";
import {
  canUseWakeLock,
  createWakeLockController,
  type WakeLockLike,
  type WakeLockSentinelLike,
} from "./wakeLock";

describe("computeScaledTextureDimensions", () => {
  it("keeps images within 512 px unchanged and never upscales", () => {
    expect(computeScaledTextureDimensions(128, 64)).toEqual({
      width: 128,
      height: 64,
    });
    expect(computeScaledTextureDimensions(512, 512)).toEqual({
      width: 512,
      height: 512,
    });
    expect(computeScaledTextureDimensions(1, 1)).toEqual({
      width: 1,
      height: 1,
    });
  });

  it("caps the long side at 512 px while preserving aspect ratio", () => {
    expect(computeScaledTextureDimensions(1024, 512)).toEqual({
      width: MAX_TEXTURE_SIDE,
      height: 256,
    });
    expect(computeScaledTextureDimensions(600, 1200)).toEqual({
      width: 256,
      height: MAX_TEXTURE_SIDE,
    });
    expect(computeScaledTextureDimensions(1024, 1024)).toEqual({
      width: MAX_TEXTURE_SIDE,
      height: MAX_TEXTURE_SIDE,
    });
  });
});

describe("stats helpers", () => {
  it("enables stats only when ?stats=1 is set", () => {
    expect(isStatsEnabled("?stats=1")).toBe(true);
    expect(isStatsEnabled("?test=1&stats=1")).toBe(true);
    expect(isStatsEnabled("")).toBe(false);
    expect(isStatsEnabled("?test=1")).toBe(false);
    expect(isStatsEnabled("?stats=0")).toBe(false);
    expect(isStatsEnabled("?stats=true")).toBe(false);
  });

  it("tracks FPS and slowest frame over a rolling 5-second window", () => {
    const win = new FrameWindow(5_000, 1_000);
    expect(win.summarize()).toEqual({
      fps: 0,
      slowestFrameMs: 0,
      sampleCount: 0,
    });

    // Spike at t = 1000 ms, then steady 16 ms frames up to t = 4000 ms.
    win.record(1_000, 42);
    for (let t = 1_020; t <= 4_000; t += 16) {
      win.record(t, 16);
    }

    const withSpike = win.summarize(4_000);
    expect(withSpike.slowestFrameMs).toBe(42);
    expect(withSpike.fps).toBeCloseTo(62.5, 1);

    // Once t = 6_500 ms arrives, the spike at t = 1_000 ms is older than 5 s and dropped.
    for (let t = 4_016; t <= 6_500; t += 16) {
      win.record(t, 16);
    }
    const afterExpiry = win.summarize(6_500);
    expect(afterExpiry.slowestFrameMs).toBe(16);
    expect(afterExpiry.fps).toBeCloseTo(62.5, 1);
  });

  it("formats stats values cleanly", () => {
    expect(
      formatStatsSnapshot({
        fps: 59.6,
        slowestFrameMs: 18.44,
        animals: 40,
        geometries: 47,
        textures: 41,
      }),
    ).toEqual({
      fps: "60",
      slowest: "18.4 ms",
      animals: "40",
      geometries: "47",
      textures: "41",
    });
  });
});

describe("context-loss reload cooldown", () => {
  it("allows reload at most once every 5 minutes", () => {
    expect(shouldReloadAfterContextLoss(null, 1_000_000)).toBe(true);
    expect(
      shouldReloadAfterContextLoss(
        1_000_000,
        1_000_000 + CONTEXT_LOST_RELOAD_COOLDOWN_MS - 1,
      ),
    ).toBe(false);
    expect(
      shouldReloadAfterContextLoss(
        1_000_000,
        1_000_000 + CONTEXT_LOST_RELOAD_COOLDOWN_MS,
      ),
    ).toBe(true);
  });

  it("records reload timestamp in storage and suppresses repeat reloads within 5 minutes", () => {
    const map = new Map<string, string>();
    const storage: ReloadTimestampStorage = {
      getItem: (key) => map.get(key) ?? null,
      setItem: (key, value) => {
        map.set(key, value);
      },
    };
    const reload = vi.fn();

    const first = attemptContextLostReload(storage, 1_000_000, reload);
    expect(first).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(map.get(CONTEXT_LOST_RELOAD_STORAGE_KEY)).toBe("1000000");

    const secondTooSoon = attemptContextLostReload(
      storage,
      1_000_000 + 60_000,
      reload,
    );
    expect(secondTooSoon).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    const thirdAfterCooldown = attemptContextLostReload(
      storage,
      1_000_000 + CONTEXT_LOST_RELOAD_COOLDOWN_MS,
      reload,
    );
    expect(thirdAfterCooldown).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});

describe("wakeLock controller", () => {
  function createFakeDoc(initialState: DocumentVisibilityState = "visible") {
    let visibilityState = initialState;
    const listeners = new Map<string, Set<EventListener>>();

    return {
      get visibilityState(): DocumentVisibilityState {
        return visibilityState;
      },
      setVisibilityState(next: DocumentVisibilityState): void {
        visibilityState = next;
        for (const fn of listeners.get("visibilitychange") ?? []) {
          fn(new Event("visibilitychange"));
        }
      },
      addEventListener(type: string, listener: EventListener): void {
        let set = listeners.get(type);
        if (!set) {
          set = new Set();
          listeners.set(type, set);
        }
        set.add(listener);
      },
      removeEventListener(type: string, listener: EventListener): void {
        listeners.get(type)?.delete(listener);
      },
      listenerCount(type: string): number {
        return listeners.get(type)?.size ?? 0;
      },
    };
  }

  it("ignores insecure http contexts and missing wakeLock silently", () => {
    const request = vi.fn();
    expect(
      canUseWakeLock({
        isSecureContext: false,
        protocol: "http:",
        wakeLock: { request },
      }),
    ).toBe(false);
    expect(
      canUseWakeLock({
        isSecureContext: true,
        protocol: "https:",
        wakeLock: undefined,
      }),
    ).toBe(false);

    const doc = createFakeDoc();
    const ctrl = createWakeLockController({
      isSecureContext: false,
      protocol: "http:",
      wakeLock: { request },
      doc,
    });
    expect(request).not.toHaveBeenCalled();
    expect(doc.listenerCount("visibilitychange")).toBe(0);
    ctrl.dispose();
  });

  it("re-acquires on visibilitychange, ignores refusals silently, and releases on dispose", async () => {
    const releaseListeners = new Set<() => void>();
    const release = vi.fn(async () => {
      for (const fn of releaseListeners) {
        fn();
      }
    });
    const sentinel: WakeLockSentinelLike = {
      release,
      addEventListener: (_type, fn) => {
        releaseListeners.add(fn);
      },
      removeEventListener: (_type, fn) => {
        releaseListeners.delete(fn);
      },
    };

    let callCount = 0;
    const wakeLock: WakeLockLike = {
      request: vi.fn(async () => {
        callCount += 1;
        if (callCount === 1) {
          throw new Error("Refused");
        }
        return sentinel;
      }),
    };

    const doc = createFakeDoc("visible");
    const ctrl = createWakeLockController({
      isSecureContext: true,
      protocol: "https:",
      wakeLock,
      doc,
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(wakeLock.request).toHaveBeenCalledTimes(1);

    // Becoming visible again retries after refusal.
    doc.setVisibilityState("hidden");
    doc.setVisibilityState("visible");
    await Promise.resolve();
    await Promise.resolve();
    expect(wakeLock.request).toHaveBeenCalledTimes(2);

    // Dispose releases sentinel and removes visibilitychange listener.
    ctrl.dispose();
    expect(release).toHaveBeenCalledTimes(1);
    expect(doc.listenerCount("visibilitychange")).toBe(0);
  });
});

describe("pointerHide and fullscreen", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("hides cursor after 3 seconds of inactivity and shows it on mousemove", () => {
    vi.useFakeTimers();

    const listeners = new Map<string, Set<EventListener>>();
    const classes = new Set<string>();
    const fakeClassList = {
      toggle: (cls: string, force?: boolean) => {
        if (force) {
          classes.add(cls);
        } else {
          classes.delete(cls);
        }
        return force ?? false;
      },
    };

    const fakeWin = {
      addEventListener: (type: string, fn: EventListener) => {
        let set = listeners.get(type);
        if (!set) {
          set = new Set();
          listeners.set(type, set);
        }
        set.add(fn);
      },
      removeEventListener: (type: string, fn: EventListener) => {
        listeners.get(type)?.delete(fn);
      },
      setTimeout: (cb: () => void, ms: number) =>
        globalThis.setTimeout(cb, ms) as unknown as number,
      clearTimeout: (id: number) => {
        globalThis.clearTimeout(id as unknown as ReturnType<typeof setTimeout>);
      },
    };

    const fakeDoc = {
      documentElement: { classList: fakeClassList },
      body: { classList: fakeClassList },
    };

    const hider = createPointerHider({ win: fakeWin, doc: fakeDoc });
    expect(hider.isHidden()).toBe(false);

    vi.advanceTimersByTime(2_999);
    expect(hider.isHidden()).toBe(false);

    vi.advanceTimersByTime(1);
    expect(hider.isHidden()).toBe(true);
    expect(classes.has("cursor-hidden")).toBe(true);

    // Touch pointermove does not restore mouse cursor.
    for (const fn of listeners.get("pointermove") ?? []) {
      fn({ pointerType: "touch" } as unknown as Event);
    }
    expect(hider.isHidden()).toBe(true);

    // Mouse move restores cursor immediately and resets timer.
    for (const fn of listeners.get("mousemove") ?? []) {
      fn(new Event("mousemove"));
    }
    expect(hider.isHidden()).toBe(false);
    expect(classes.has("cursor-hidden")).toBe(false);

    vi.advanceTimersByTime(3_000);
    expect(hider.isHidden()).toBe(true);

    hider.dispose();
    expect(hider.isHidden()).toBe(false);
    expect(listeners.get("mousemove")?.size ?? 0).toBe(0);
  });

  it("toggles fullscreen and ignores errors silently", async () => {
    const requestFullscreen = vi.fn(async () => {
      // noop
    });
    const exitFullscreen = vi.fn(async () => {
      // noop
    });
    const fakeEl = { requestFullscreen };

    await toggleFullscreen({
      fullscreenElement: null,
      exitFullscreen,
      documentElement: fakeEl,
    });
    expect(requestFullscreen).toHaveBeenCalledTimes(1);

    await toggleFullscreen({
      fullscreenElement: {} as Element,
      exitFullscreen,
      documentElement: fakeEl,
    });
    expect(exitFullscreen).toHaveBeenCalledTimes(1);

    const rejectingDoc = {
      fullscreenElement: null,
      exitFullscreen,
      documentElement: {
        requestFullscreen: vi.fn(async () => {
          throw new Error("Refused");
        }),
      },
    };
    await expect(toggleFullscreen(rejectingDoc)).resolves.toBeUndefined();
  });
});
