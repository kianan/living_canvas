import "./style.css";
import { toDataURL } from "qrcode";
import { getPageMeta } from "../shared/pages";
import {
  buildJoinUrl,
  getOrCreateSessionId,
  newSession,
  type SessionStorage,
} from "../shared/session";
import { isTestMode, registerTestHooks } from "../shared/testHooks";
import { loadTheme } from "../shared/theme";
import { getTransport } from "../shared/transport";
import { createPointerHider, toggleFullscreen } from "./pointerHide";
import {
  createDisplayScene,
  WEBGL_FALLBACK_MESSAGE,
  type DisplayScene,
} from "./scene";
import { DisplayTankSync } from "./tankSync";
import { createWakeLockController } from "./wakeLock";

const page = getPageMeta("display");
const app = document.querySelector<HTMLElement>("#app") ?? document.body;

const heading = document.querySelector("h1");
if (heading) {
  heading.textContent = page.heading;
} else {
  const h1 = document.createElement("h1");
  h1.textContent = page.heading;
  app.prepend(h1);
}

document.title = page.title;

let themeTitle = document.querySelector<HTMLElement>(
  '[data-testid="theme-title"]',
);
if (!themeTitle) {
  themeTitle = document.createElement("p");
  themeTitle.dataset.testid = "theme-title";
  app.append(themeTitle);
}

function showWebGLFallback(): void {
  let fallback = document.querySelector<HTMLElement>(
    '[data-testid="webgl-fallback"]',
  );
  if (!fallback) {
    fallback = document.createElement("p");
    fallback.className = "webgl-fallback";
    fallback.dataset.testid = "webgl-fallback";
    app.append(fallback);
  }
  fallback.textContent = WEBGL_FALLBACK_MESSAGE;
}

let activeScene: DisplayScene | null = null;
let pageDisposed = false;
const tankSync = new DisplayTankSync(() => getTransport());
const wakeLock = createWakeLockController();
const pointerHider = createPointerHider();

async function initTheme(target: HTMLElement): Promise<void> {
  try {
    const theme = await loadTheme("aquarium");
    if (pageDisposed) {
      return;
    }
    target.textContent = theme.title;
    document.body.style.background = `linear-gradient(180deg, ${theme.background.top} 0%, ${theme.background.bottom} 100%)`;

    activeScene?.dispose();
    activeScene = createDisplayScene(document.body, theme);
    if (activeScene) {
      registerTestHooks({ display: activeScene.getTestHook() });
      tankSync.attachTarget(activeScene);
    } else {
      tankSync.attachTarget(null);
      showWebGLFallback();
    }
  } catch {
    tankSync.attachTarget(null);
    target.textContent = "Could not load the theme";
  }
}

void initTheme(themeTitle);

function getSafeLocalStorage(): SessionStorage {
  try {
    return window.localStorage;
  } catch {
    return {
      getItem: () => null,
      setItem: () => {
        // Ignore when localStorage is inaccessible.
      },
    };
  }
}

function getOrCreateQrElements(): {
  qrImage: HTMLImageElement;
  joinUrlEl: HTMLElement;
} {
  let qrCard = document.querySelector<HTMLElement>(".qr-card");
  let qrImage = document.querySelector<HTMLImageElement>('[data-testid="qr"]');
  let joinUrlEl = document.querySelector<HTMLElement>(
    '[data-testid="join-url"]',
  );

  if (!qrCard) {
    qrCard = document.createElement("aside");
    qrCard.className = "qr-card";
    qrCard.setAttribute("aria-label", "Join tank");
    app.append(qrCard);
  }

  if (!qrImage) {
    qrImage = document.createElement("img");
    qrImage.className = "qr-image";
    qrImage.dataset.testid = "qr";
    qrImage.width = 180;
    qrImage.height = 180;
    qrImage.alt = "QR code to open the coloring page for this tank";
    qrCard.prepend(qrImage);
  }

  if (!joinUrlEl) {
    joinUrlEl = document.createElement("p");
    joinUrlEl.className = "join-url";
    joinUrlEl.dataset.testid = "join-url";
    qrCard.append(joinUrlEl);
  }

  return { qrImage, joinUrlEl };
}

export type SessionChangeListener = (sessionId: string) => void;

const sessionChangeListeners: SessionChangeListener[] = [];

export function onSessionChange(listener: SessionChangeListener): () => void {
  sessionChangeListeners.push(listener);
  return () => {
    const index = sessionChangeListeners.indexOf(listener);
    if (index !== -1) {
      sessionChangeListeners.splice(index, 1);
    }
  };
}

const storage = getSafeLocalStorage();
const { qrImage, joinUrlEl } = getOrCreateQrElements();
let qrRenderToken = 0;

async function applySession(
  sessionId: string,
  options?: { readonly newTank?: boolean },
): Promise<void> {
  app.dataset.sessionId = sessionId;
  const joinUrl = buildJoinUrl(window.location.origin, sessionId);
  joinUrlEl.textContent = joinUrl;

  tankSync.connect(sessionId, options);

  for (const listener of sessionChangeListeners) {
    listener(sessionId);
  }

  const renderToken = ++qrRenderToken;
  try {
    const dataUrl = await toDataURL(joinUrl, {
      width: 180,
      margin: 2,
    });
    if (renderToken === qrRenderToken) {
      qrImage.src = dataUrl;
    }
  } catch {
    // Keep the display page error-free if canvas QR rendering fails.
  }
}

export function startNewTank(): Promise<void> {
  const nextSessionId = newSession(storage);
  return applySession(nextSessionId, { newTank: true });
}

if (isTestMode()) {
  registerTestHooks({ transport: getTransport() });
}

void applySession(getOrCreateSessionId(storage));

const handleKeyDown = (event: KeyboardEvent): void => {
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) {
    return;
  }
  const key = event.key.toLowerCase();
  if (key === "n" && !event.shiftKey) {
    void startNewTank();
  } else if (key === "l") {
    activeScene?.toggleLook();
  } else if (key === "f") {
    void toggleFullscreen();
  }
};

const handlePageHide = (): void => {
  if (pageDisposed) {
    return;
  }
  pageDisposed = true;
  window.removeEventListener("keydown", handleKeyDown);
  window.removeEventListener("pagehide", handlePageHide);
  pointerHider.dispose();
  wakeLock.dispose();
  tankSync.dispose();
  activeScene?.dispose();
  activeScene = null;
};

window.addEventListener("keydown", handleKeyDown);
window.addEventListener("pagehide", handlePageHide);
