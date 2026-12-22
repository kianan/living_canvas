export interface WakeLockSentinelLike {
  readonly released?: boolean;
  release(): Promise<void>;
  addEventListener?(type: "release", listener: () => void): void;
  removeEventListener?(type: "release", listener: () => void): void;
}

export interface WakeLockLike {
  request(type: "screen"): Promise<WakeLockSentinelLike>;
}

export interface WakeLockController {
  dispose(): void;
}

export interface WakeLockDocumentLike {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
}

export interface WakeLockEnvironment {
  readonly isSecureContext: boolean;
  readonly protocol: string;
  readonly wakeLock: WakeLockLike | undefined;
  readonly doc: WakeLockDocumentLike;
}

/**
 * Screen Wake Lock is only permitted on secure contexts (HTTPS, plus localhost in dev/tests).
 */
export function canUseWakeLock(
  env: Pick<WakeLockEnvironment, "isSecureContext" | "protocol" | "wakeLock">,
): boolean {
  if (!env.isSecureContext && env.protocol !== "https:") {
    return false;
  }
  return Boolean(env.wakeLock && typeof env.wakeLock.request === "function");
}

function getDefaultEnvironment(): WakeLockEnvironment {
  const nav = navigator as unknown as { readonly wakeLock?: WakeLockLike };
  return {
    isSecureContext: Boolean(window.isSecureContext),
    protocol: window.location.protocol,
    wakeLock: nav.wakeLock,
    doc: document,
  };
}

/**
 * Keeps the screen awake via `navigator.wakeLock` when supported on secure contexts,
 * re-acquiring the lock whenever the page becomes visible again.
 * Missing API or refused requests are ignored silently.
 */
export function createWakeLockController(
  env: WakeLockEnvironment = getDefaultEnvironment(),
): WakeLockController {
  if (!canUseWakeLock(env)) {
    return {
      dispose(): void {
        // Nothing acquired.
      },
    };
  }

  let disposed = false;
  let requesting = false;
  let sentinel: WakeLockSentinelLike | null = null;

  const handleRelease = (): void => {
    sentinel?.removeEventListener?.("release", handleRelease);
    sentinel = null;
  };

  const requestLock = async (): Promise<void> => {
    if (
      disposed ||
      requesting ||
      sentinel !== null ||
      env.doc.visibilityState === "hidden" ||
      !env.wakeLock
    ) {
      return;
    }

    requesting = true;
    try {
      const acquired = await env.wakeLock.request("screen");
      if (disposed) {
        void acquired.release().catch(() => {
          // Ignore release errors during teardown.
        });
        return;
      }
      sentinel = acquired;
      acquired.addEventListener?.("release", handleRelease);
    } catch {
      // Missing permission, unsupported platform, or battery saver refusal: ignore silently.
    } finally {
      requesting = false;
    }
  };

  const handleVisibilityChange = (): void => {
    if (disposed) {
      return;
    }
    if (env.doc.visibilityState === "visible") {
      void requestLock();
    }
  };

  env.doc.addEventListener("visibilitychange", handleVisibilityChange);
  void requestLock();

  return {
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      env.doc.removeEventListener("visibilitychange", handleVisibilityChange);
      const current = sentinel;
      sentinel = null;
      if (current) {
        current.removeEventListener?.("release", handleRelease);
        void current.release().catch(() => {
          // Ignore release errors during teardown.
        });
      }
    },
  };
}
