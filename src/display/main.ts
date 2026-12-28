import { readBackdrop, saveBackdrop } from "./backdrop";
import type { Backdrop } from "../shared/types";
import "./style.css";
import { toDataURL } from "qrcode";
import { startAnalytics } from "../shared/analytics";
import { getPageMeta } from "../shared/pages";
import {
  buildJoinUrl,
  getStoredSessionId,
  newSession,
  readSessionIdFromSearch,
  setSessionId,
  type SessionStorage,
} from "../shared/session";
import { registerTank } from "./registerTank";
import { decideSession } from "./openByLink";
import { isTestMode, registerTestHooks } from "../shared/testHooks";
import { loadTheme } from "../shared/theme";
import { getTransport } from "../shared/transport";
import { createPointerHider, toggleFullscreen } from "./pointerHide";
import { createReleasedStore } from "./releasedStore";
import {
  createDisplayScene,
  WEBGL_FALLBACK_MESSAGE,
  type DisplayScene,
} from "./scene";
import {
  createAnimalsStaySettingsStore,
  createDisplaySettingsStore,
  createProtectSettingsStore,
  createShowQrSettingsStore,
  getAnimalsStayDurationMs,
  resolveAquariumHeading,
} from "./settings";
import { createDisplaySettingsMenu } from "./settingsMenu";
import { isTypingTarget } from "./settingsVisibility";
import { signInShown, takeSignInTank } from "./showSignIn";
import { DisplayTankSync } from "./tankSync";
import { createWakeLockController } from "./wakeLock";

const cloud = import.meta.env.VITE_TRANSPORT === "cloud";
function takeCallback() {
  if (!cloud) return null;
  const params = new URLSearchParams(location.search);
  const hash = new URLSearchParams(location.hash.slice(1));
  if (
    !["code", "state", "error"].some((key) => params.has(key) || hash.has(key))
  )
    return null;
  history.replaceState(history.state, "", location.pathname);
  return {
    code: params.has("error") || hash.has("error") ? null : params.get("code"),
    flowId: params.get("sb_flow_id") ?? undefined,
  };
}
const callback = takeCallback();

const page = getPageMeta("display");
const app = document.querySelector<HTMLElement>("#app") ?? document.body;

const existingHeading = document.querySelector<HTMLHeadingElement>("h1");
const heading = existingHeading ?? document.createElement("h1");
if (!existingHeading) {
  app.prepend(heading);
}
heading.textContent = page.heading;

document.title = page.title;

let themeTitle = document.querySelector<HTMLElement>(
  '[data-testid="theme-title"]',
);
if (!themeTitle) {
  themeTitle = document.createElement("p");
  themeTitle.dataset.testid = "theme-title";
  app.append(themeTitle);
}

export const PROTECTED_MESSAGE_TEXT =
  "This aquarium is protected. You can change that in Settings.";
export const PROTECTED_MESSAGE_DURATION_MS = 3_000;
export const LINK_PROTECTED_MESSAGE_TEXT =
  "This screen is protected. Switch that off in Settings to open another aquarium.";
export const LINK_PROTECTED_MESSAGE_DURATION_MS = 5_000;

const protectedMessage = document.createElement("p");
protectedMessage.className = "protected-message";
protectedMessage.dataset.testid = "protected-message";
protectedMessage.setAttribute("role", "status");
protectedMessage.textContent = PROTECTED_MESSAGE_TEXT;
protectedMessage.hidden = true;
app.append(protectedMessage);

let protectedMessageTimerId: number | null = null;

function hideProtectedMessage(): void {
  if (protectedMessageTimerId !== null) {
    window.clearTimeout(protectedMessageTimerId);
    protectedMessageTimerId = null;
  }
  protectedMessage.hidden = true;
}

function showProtectedMessage(
  text: string = PROTECTED_MESSAGE_TEXT,
  durationMs: number = PROTECTED_MESSAGE_DURATION_MS,
): void {
  protectedMessage.textContent = text;
  protectedMessage.hidden = false;
  if (protectedMessageTimerId !== null) {
    window.clearTimeout(protectedMessageTimerId);
  }
  protectedMessageTimerId = window.setTimeout(() => {
    protectedMessageTimerId = null;
    protectedMessage.hidden = true;
  }, durationMs);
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

const storage = getSafeLocalStorage();
const settingsStore = createDisplaySettingsStore(storage);
const showQrSettingsStore = createShowQrSettingsStore(storage);
const protectSettingsStore = createProtectSettingsStore(storage);
const staySettingsStore = createAnimalsStaySettingsStore(storage);
const releasedStore = createReleasedStore({ storage });

let activeScene: DisplayScene | null = null;
let pageDisposed = false;
const tankSync = new DisplayTankSync(() => getTransport(), releasedStore);
const wakeLock = createWakeLockController();
const pointerHider = createPointerHider();

async function initTheme(target: HTMLElement): Promise<void> {
  try {
    const theme = await loadTheme("aquarium");
    if (pageDisposed) {
      return;
    }
    target.textContent = theme.title;
    // Keep legacy scenery overrides for the original, code-drawn lagoon.
    const lagoon = theme.backdrops?.find(item => item.id === "lagoon" && !item.image);
    if (lagoon && theme.scenery) lagoon.scenery = theme.scenery;
    const initial = readBackdrop(theme, storage);
    function paintPage(item: Backdrop) {
      document.body.style.background = `linear-gradient(180deg, ${item.top} 0%, ${item.bottom} 100%)`;
    }
    paintPage(initial);
    if (theme.backdrops) {
      settingsMenu.setBackdrops(theme.name, theme.backdrops, initial, item => {
        paintPage(item);
        activeScene?.setBackdrop(item);
        saveBackdrop(storage, item);
      });
    }

    activeScene?.dispose();
    activeScene = createDisplayScene(document.body, theme, initial, {
      stayDurationMs: getAnimalsStayDurationMs(
        staySettingsStore.get().animalsStay,
      ),
      onAnimalReleased: (ids) => {
        tankSync.recordReleased(ids);
      },
    });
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

function getOrCreateQrElements(): {
  qrCard: HTMLElement;
  qrLink: HTMLAnchorElement;
  qrImage: HTMLImageElement;
  joinUrlEl: HTMLAnchorElement;
} {
  let qrCard = document.querySelector<HTMLElement>(".qr-card");
  let qrLink = document.querySelector<HTMLAnchorElement>(
    '[data-testid="qr-link"]',
  );
  let qrImage = document.querySelector<HTMLImageElement>('[data-testid="qr"]');
  let joinUrlEl = document.querySelector<HTMLAnchorElement>(
    'a[data-testid="join-url"]',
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
  }

  if (!qrLink) {
    qrLink = document.createElement("a");
    qrLink.className = "qr-link";
    qrLink.dataset.testid = "qr-link";
    qrLink.target = "_blank";
    qrLink.rel = "noopener";
    qrLink.append(qrImage);
    qrCard.prepend(qrLink);
  } else {
    qrLink.target = "_blank";
    qrLink.rel = "noopener";
    if (!qrLink.contains(qrImage)) {
      qrLink.append(qrImage);
    }
  }

  if (!joinUrlEl) {
    const existingJoin = document.querySelector<HTMLElement>(
      '[data-testid="join-url"]',
    );
    joinUrlEl = document.createElement("a");
    joinUrlEl.className = "join-url";
    joinUrlEl.dataset.testid = "join-url";
    joinUrlEl.target = "_blank";
    joinUrlEl.rel = "noopener";
    joinUrlEl.tabIndex = 0;
    if (existingJoin) {
      existingJoin.replaceWith(joinUrlEl);
    } else {
      qrCard.append(joinUrlEl);
    }
  } else {
    joinUrlEl.target = "_blank";
    joinUrlEl.rel = "noopener";
    joinUrlEl.tabIndex = 0;
  }

  return { qrCard, qrLink, qrImage, joinUrlEl };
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

const applyAquariumHeading = (aquariumName: string): void => {
  heading.textContent = resolveAquariumHeading(aquariumName, page.heading);
};

applyAquariumHeading(settingsStore.get().aquariumName);
const unsubscribeSettings = settingsStore.onChange((next) => {
  applyAquariumHeading(next.aquariumName);
});

const unsubscribeStaySettings = staySettingsStore.onChange((next) => {
  activeScene?.setStayDurationMs(getAnimalsStayDurationMs(next.animalsStay));
});

const { qrCard, qrLink, qrImage, joinUrlEl } = getOrCreateQrElements();

const applyQrVisibility = (
  showQr: boolean,
  options?: { readonly immediate?: boolean },
): void => {
  if (showQr) {
    qrCard.classList.remove("is-hidden");
    qrCard.inert = false;
    qrCard.removeAttribute("aria-hidden");
    qrLink.removeAttribute("tabindex");
    joinUrlEl.tabIndex = 0;
    document.documentElement.classList.remove("qr-hidden");
  } else {
    const active = document.activeElement;
    if (active instanceof HTMLElement && qrCard.contains(active)) {
      active.blur();
    }
    qrCard.classList.add("is-hidden");
    qrCard.inert = true;
    qrCard.setAttribute("aria-hidden", "true");
    qrLink.tabIndex = -1;
    joinUrlEl.tabIndex = -1;
    if (options?.immediate) {
      // Commit the hidden state while html.qr-hidden suppresses transitions so reload never flashes.
      void qrCard.offsetWidth;
      document.documentElement.classList.remove("qr-hidden");
    }
  }
};

applyQrVisibility(showQrSettingsStore.get().showQr, { immediate: true });
const unsubscribeShowQrSettings = showQrSettingsStore.onChange((next) => {
  applyQrVisibility(next.showQr);
  activeScene?.invalidateQrRect();
});

const unsubscribeProtectSettings = protectSettingsStore.onChange((next) => {
  accountControls?.protect();
  if (!next.protect) {
    hideProtectedMessage();
  }
});

const showSignIn = cloud && signInShown(storage);
const account = cloud ? document.createElement("section") : undefined;
if (account) account.hidden = !showSignIn;
let accountLoaded = false;
let accountControls:
  ReturnType<typeof import("./account").mountAccount> | undefined;
function loadAccount() {
  if (!account || accountLoaded) return;
  accountLoaded = true;
  void import("./account")
    .then(({ mountAccount }) => {
      accountControls = mountAccount(
        account,
        callback,
        showSignIn,
        startNewTank,
        () => protectSettingsStore.get().protect,
        storage,
        () => app.dataset.sessionId!,
        (id) => {
          if (protectSettingsStore.get().protect) return;
          settingsMenu.close();
          if (id === app.dataset.sessionId) return;
          setSessionId(storage, id);
          void applySession(id);
          void accountControls?.change(false);
        },
      );
    })
    .catch(() => {
      accountLoaded = false;
      if (showSignIn) account.textContent = "Couldn't sign in. Try again.";
    });
}

const settingsMenu = createDisplaySettingsMenu({
  account,
  onOpen: showSignIn || callback ? loadAccount : undefined,
  onClose: () => accountControls?.reset(),
  container: document.body,
  settings: settingsStore,
  showQrSettings: showQrSettingsStore,
  protectSettings: protectSettingsStore,
  staySettings: staySettingsStore,
  onClearAllAnimals: () => {
    tankSync.clearCurrentTank();
  },
});

let qrRenderToken = 0;

async function applySession(
  sessionId: string,
  options?: { readonly newTank?: boolean },
): Promise<void> {
  app.dataset.sessionId = sessionId;
  const joinUrl = buildJoinUrl(window.location.origin, sessionId);
  joinUrlEl.textContent = joinUrl;
  joinUrlEl.href = joinUrl;
  qrLink.href = joinUrl;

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

function createTank(): string {
  const id = newSession(storage);
  if (cloud && !accountControls) void registerTank(storage, id, true);
  return id;
}

export function startNewTank(): Promise<void> {
  const nextSessionId = createTank();
  const applied = applySession(nextSessionId, { newTank: true });
  void accountControls?.change(true);
  return applied;
}

if (isTestMode()) {
  registerTestHooks({ transport: getTransport() });
}

function stripSessionParamFromAddress(): void {
  const params = new URLSearchParams(window.location.search);
  if (!params.has("s")) {
    return;
  }
  params.delete("s");
  const query = params.toString();
  const url =
    window.location.pathname +
    (query ? `?${query}` : "") +
    window.location.hash;
  window.history.replaceState(null, "", url);
}

function resolveInitialSessionId(): string {
  const hasSessionParam = new URLSearchParams(window.location.search).has("s");
  // The server's folders use small letters; a link may have been typed in capitals.
  const linkId =
    readSessionIdFromSearch(window.location.search)?.toLowerCase() ?? null;
  if (hasSessionParam) {
    stripSessionParamFromAddress();
  }
  // Discard abandoned sign-ins on ordinary visits. A callback resumes the
  // visible aquarium without changing another tab's stored selection.
  const pendingId = cloud ? takeSignInTank() : null;
  const storedId = (callback && pendingId) ?? getStoredSessionId(storage);
  const decision = decideSession({
    linkId,
    storedId,
    isProtected: protectSettingsStore.get().protect,
  });
  if (decision.sessionId === null) {
    return createTank();
  }
  if (decision.sessionId !== storedId) {
    setSessionId(storage, decision.sessionId);
  }
  if (decision.showProtectedMessage) {
    showProtectedMessage(
      LINK_PROTECTED_MESSAGE_TEXT,
      LINK_PROTECTED_MESSAGE_DURATION_MS,
    );
  }
  if (import.meta.env.VITE_TRANSPORT === "cloud")
    void registerTank(storage, decision.sessionId, false);
  return decision.sessionId;
}

void applySession(resolveInitialSessionId());
if (callback) settingsMenu.open();
else if (cloud) {
  try {
    if (storage.getItem("lc.auth")) loadAccount();
  } catch {
    // The menu can still open when storage is blocked.
  }
}

const handleKeyDown = (event: KeyboardEvent): void => {
  if (event.key === "Escape" && settingsMenu.isOpen()) {
    event.preventDefault();
    settingsMenu.close();
    return;
  }
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) {
    return;
  }
  if (event.isComposing || isTypingTarget(event.target)) {
    return;
  }
  const key = event.key.toLowerCase();
  if (key === "n" && !event.shiftKey) {
    if (protectSettingsStore.get().protect) {
      showProtectedMessage();
      return;
    }
    void startNewTank();
  } else if (key === "b") {
    settingsMenu.nextBackdrop();
  } else if (key === "l") {
    activeScene?.toggleLook();
  } else if (key === "f") {
    void toggleFullscreen();
  } else if (key === "s") {
    event.preventDefault();
    settingsMenu.toggle();
  } else if (key === "q") {
    showQrSettingsStore.update({ showQr: !showQrSettingsStore.get().showQr });
  }
};

const handlePageHide = (): void => {
  if (pageDisposed) {
    return;
  }
  pageDisposed = true;
  window.removeEventListener("keydown", handleKeyDown);
  window.removeEventListener("pagehide", handlePageHide);
  unsubscribeSettings();
  unsubscribeShowQrSettings();
  unsubscribeProtectSettings();
  unsubscribeStaySettings();
  hideProtectedMessage();
  settingsMenu.dispose();
  pointerHider.dispose();
  wakeLock.dispose();
  tankSync.dispose();
  activeScene?.dispose();
  activeScene = null;
};

window.addEventListener("keydown", handleKeyDown);
window.addEventListener("pagehide", handlePageHide);
startAnalytics();
