/** Milliseconds of mouse inactivity before hiding the pointer on the display. */
export const POINTER_HIDE_DELAY_MS = 3_000;

export const CURSOR_HIDDEN_CLASS = "cursor-hidden";

export interface PointerHider {
  isHidden(): boolean;
  dispose(): void;
}

export interface PointerWindowLike {
  addEventListener(
    type: string,
    listener: EventListener,
    options?: AddEventListenerOptions | boolean,
  ): void;
  removeEventListener(type: string, listener: EventListener): void;
  setTimeout(handler: () => void, timeout: number): number;
  clearTimeout(id: number): void;
}

export interface PointerDocumentLike {
  readonly documentElement: {
    readonly classList: {
      toggle(token: string, force?: boolean): boolean;
    };
  } | null;
  readonly body: {
    readonly classList: {
      toggle(token: string, force?: boolean): boolean;
    };
  } | null;
}

export interface FullscreenDocumentLike {
  readonly fullscreenEnabled?: boolean;
  readonly fullscreenElement?: Element | null;
  readonly webkitFullscreenEnabled?: boolean;
  readonly webkitFullscreenElement?: Element | null;
  exitFullscreen?: () => Promise<void>;
  webkitExitFullscreen?: () => void | Promise<void>;
  readonly documentElement: {
    requestFullscreen?: () => Promise<void>;
    webkitRequestFullscreen?: () => void | Promise<void>;
  } | null;
}

export interface PointerHiderOptions {
  readonly delayMs?: number;
  readonly win?: PointerWindowLike;
  readonly doc?: PointerDocumentLike;
}

function getDefaultWindow(): PointerWindowLike {
  return {
    addEventListener: (type, listener, opts) =>
      window.addEventListener(type, listener, opts),
    removeEventListener: (type, listener) =>
      window.removeEventListener(type, listener),
    setTimeout: (handler, timeout) => window.setTimeout(handler, timeout),
    clearTimeout: (id) => window.clearTimeout(id),
  };
}

/**
 * Hides the mouse pointer after `delayMs` (default 3 s) without movement,
 * and shows it again as soon as the pointer moves.
 */
export function createPointerHider(
  options: PointerHiderOptions = {},
): PointerHider {
  const delayMs = options.delayMs ?? POINTER_HIDE_DELAY_MS;
  const win = options.win ?? getDefaultWindow();
  const doc = options.doc ?? document;

  let disposed = false;
  let hidden = false;
  let timerId: number | null = null;

  const setHidden = (nextHidden: boolean): void => {
    if (hidden === nextHidden) {
      return;
    }
    hidden = nextHidden;
    doc.documentElement?.classList.toggle(CURSOR_HIDDEN_CLASS, hidden);
    doc.body?.classList.toggle(CURSOR_HIDDEN_CLASS, hidden);
  };

  const clearTimer = (): void => {
    if (timerId !== null) {
      win.clearTimeout(timerId);
      timerId = null;
    }
  };

  const scheduleHide = (): void => {
    clearTimer();
    if (disposed) {
      return;
    }
    timerId = win.setTimeout(() => {
      timerId = null;
      if (!disposed) {
        setHidden(true);
      }
    }, delayMs);
  };

  const handleActivity = (): void => {
    if (disposed) {
      return;
    }
    setHidden(false);
    scheduleHide();
  };

  const handlePointerMove = (event: Event): void => {
    const pointerEvent = event as PointerEvent;
    if (pointerEvent.pointerType === "touch") {
      return;
    }
    handleActivity();
  };

  win.addEventListener("mousemove", handleActivity, { passive: true });
  win.addEventListener("pointermove", handlePointerMove, { passive: true });
  win.addEventListener("mousedown", handleActivity, { passive: true });
  scheduleHide();

  return {
    isHidden(): boolean {
      return hidden;
    },
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      clearTimer();
      win.removeEventListener("mousemove", handleActivity);
      win.removeEventListener("pointermove", handlePointerMove);
      win.removeEventListener("mousedown", handleActivity);
      setHidden(false);
    },
  };
}

export function isFullscreen(doc: FullscreenDocumentLike): boolean {
  return Boolean(doc.fullscreenElement ?? doc.webkitFullscreenElement);
}

/**
 * Toggles document full screen from Settings or the `F` shortcut.
 * Missing API or rejected requests (e.g. headless / iPad) are ignored silently.
 */
export async function toggleFullscreen(
  doc: FullscreenDocumentLike = document,
): Promise<void> {
  try {
    if (isFullscreen(doc)) {
      const exitFullscreen = doc.exitFullscreen ?? doc.webkitExitFullscreen;
      await exitFullscreen?.call(doc);
    } else {
      const root = doc.documentElement;
      const requestFullscreen =
        root?.requestFullscreen ?? root?.webkitRequestFullscreen;
      await requestFullscreen?.call(root);
    }
  } catch {
    // Fullscreen may be refused or unsupported on this device; ignore silently.
  }
}
