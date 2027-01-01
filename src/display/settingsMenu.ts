import { noPasswordManager } from "../shared/noPasswordManager";
import type { Backdrop } from "../shared/types";
import { createBackdropPanel } from "./backdropPanel";
import { createFullscreenButton } from "./fullscreenButton";
import {
  ANIMALS_STAY_OPTIONS,
  MAX_AQUARIUM_NAME_LENGTH,
  type AnimalsStayChoice,
  type AnimalsStaySettingsStore,
  type DisplaySettingsStore,
  type ProtectSettingsStore,
  type ShowQrSettingsStore,
} from "./settings";
import {
  createGearVisibilityState,
  isGearVisible,
  recordGearActivity,
  remainingGearVisibleMs,
  setGearMenuOpen,
  SETTINGS_REVEAL_MS,
  type GearVisibilityState,
} from "./settingsVisibility";

const SVG_NS = "http://www.w3.org/2000/svg";
const MENU_ID = "display-settings-menu";
const TITLE_ID = "display-settings-title";
const NAME_INPUT_ID = "aquarium-name-input";
const STAY_LABEL_ID = "animals-stay-label";

export const CLEAR_CONFIRM_MS = 4_000;
export const CLEAR_BUTTON_LABEL = "Clear all animals";
export const CLEAR_BUTTON_CONFIRM_LABEL = "Tap again to clear";
export const UNPROTECT_CONFIRM_MS = 4_000;
export const PROTECT_BUTTON_LABEL = "Protect this aquarium";
export const PROTECT_BUTTON_CONFIRM_LABEL = "Tap again to unprotect";

export interface DisplaySettingsMenuOptions {
  readonly container: HTMLElement;
  readonly settings: DisplaySettingsStore;
  readonly showQrSettings?: ShowQrSettingsStore;
  readonly protectSettings?: ProtectSettingsStore;
  readonly staySettings?: AnimalsStaySettingsStore;
  readonly photoButton?: HTMLButtonElement;
  readonly animalCount?: HTMLElement;
  readonly account?: HTMLElement;
  readonly onOpen?: () => void;
  readonly onClose?: () => void;
  readonly onClearAllAnimals?: () => void;
  readonly revealDurationMs?: number;
  readonly clearConfirmDurationMs?: number;
  readonly unprotectConfirmDurationMs?: number;
}

export interface DisplaySettingsMenu {
  setBackdrops(theme: string, list: Backdrop[], current: Backdrop, onChoose: (item: Backdrop) => void): void;
  nextBackdrop(): void;
  isOpen(): boolean;
  isGearShown(): boolean;
  open(returnFocusTo?: HTMLElement | null): void;
  close(): void;
  toggle(): void;
  dispose(): void;
}

function createSvgElement<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Readonly<Record<string, string>>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, value);
  }
  return el;
}

function createGearIcon(): SVGSVGElement {
  const svg = createSvgElement("svg", {
    width: "24",
    height: "24",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
    focusable: "false",
  });

  svg.append(
    createSvgElement("circle", { cx: "12", cy: "12", r: "3" }),
    createSvgElement("path", {
      d: "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z",
    }),
  );

  return svg;
}

function createCloseIcon(): SVGSVGElement {
  const svg = createSvgElement("svg", {
    width: "22",
    height: "22",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2.4",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
    focusable: "false",
  });

  svg.append(
    createSvgElement("line", { x1: "18", y1: "6", x2: "6", y2: "18" }),
    createSvgElement("line", { x1: "6", y1: "6", x2: "18", y2: "18" }),
  );

  return svg;
}

function getFocusableElements(root: HTMLElement): HTMLElement[] {
  const selector =
    'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
  return Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => !el.hidden && el.tabIndex >= 0,
  );
}

export function createDisplaySettingsMenu(
  options: DisplaySettingsMenuOptions,
): DisplaySettingsMenu {
  const {
    container,
    settings,
    showQrSettings,
    protectSettings,
    staySettings,
    onClearAllAnimals,
  } = options;
  const revealDurationMs = options.revealDurationMs ?? SETTINGS_REVEAL_MS;
  const clearConfirmDurationMs =
    options.clearConfirmDurationMs ?? CLEAR_CONFIRM_MS;
  const unprotectConfirmDurationMs =
    options.unprotectConfirmDurationMs ?? UNPROTECT_CONFIRM_MS;

  let visibilityState: GearVisibilityState = createGearVisibilityState();
  let gearShown = false;
  let picker: ReturnType<typeof createBackdropPanel> | undefined;
  let hideTimerId: number | null = null;
  let clearConfirmTimerId: number | null = null;
  let clearConfirming = false;
  let unprotectConfirmTimerId: number | null = null;
  let unprotectConfirming = false;
  let returnFocusTarget: HTMLElement | null = null;
  let pointerDownInsideMenu = false;
  let disposed = false;

  const gearButton = document.createElement("button");
  gearButton.type = "button";
  gearButton.className = "settings-button";
  gearButton.dataset.testid = "settings-button";
  gearButton.setAttribute("aria-label", "Settings");
  gearButton.setAttribute("aria-haspopup", "dialog");
  gearButton.setAttribute("aria-expanded", "false");
  gearButton.setAttribute("aria-controls", MENU_ID);
  gearButton.setAttribute("aria-hidden", "true");
  gearButton.tabIndex = -1;
  gearButton.append(createGearIcon());

  const menu = document.createElement("section");
  menu.id = MENU_ID;
  menu.className = "settings-menu";
  menu.dataset.testid = "settings-menu";
  menu.setAttribute("role", "dialog");
  menu.setAttribute("aria-modal", "false");
  menu.setAttribute("aria-labelledby", TITLE_ID);
  menu.hidden = true;

  const header = document.createElement("div");
  header.className = "settings-menu-header";

  const title = document.createElement("h2");
  title.id = TITLE_ID;
  title.className = "settings-menu-title";
  title.textContent = "Settings";

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "settings-close-button";
  closeButton.dataset.testid = "settings-close";
  closeButton.setAttribute("aria-label", "Close settings");
  closeButton.append(createCloseIcon());

  header.append(title, closeButton);

  const nameField = document.createElement("div");
  nameField.className = "settings-field";

  const nameLabel = document.createElement("label");
  nameLabel.className = "settings-label";
  nameLabel.htmlFor = NAME_INPUT_ID;
  nameLabel.textContent = "Aquarium name";

  const nameInput = document.createElement("input");
  nameInput.id = NAME_INPUT_ID;
  nameInput.className = "settings-input";
  nameInput.dataset.testid = "aquarium-name-input";
  nameInput.type = "text";
  nameInput.maxLength = MAX_AQUARIUM_NAME_LENGTH;
  nameInput.placeholder = "Aquarium";
  noPasswordManager(nameInput);
  nameInput.spellcheck = false;
  nameInput.value = settings.get().aquariumName;

  nameField.append(nameLabel, nameInput);

  const showQrField = document.createElement("div");
  showQrField.className = "settings-field settings-switch-field";

  let localShowQr = showQrSettings ? showQrSettings.get().showQr : true;

  const showQrSwitch = document.createElement("button");
  showQrSwitch.type = "button";
  showQrSwitch.className = "settings-switch";
  showQrSwitch.dataset.testid = "show-qr";
  showQrSwitch.setAttribute("role", "switch");
  showQrSwitch.setAttribute("aria-checked", localShowQr ? "true" : "false");

  const showQrLabel = document.createElement("span");
  showQrLabel.className = "settings-switch-label";
  showQrLabel.textContent = "Show QR code";

  const showQrTrack = document.createElement("span");
  showQrTrack.className = "settings-switch-track";
  showQrTrack.setAttribute("aria-hidden", "true");

  const showQrThumb = document.createElement("span");
  showQrThumb.className = "settings-switch-thumb";
  showQrTrack.append(showQrThumb);

  showQrSwitch.append(showQrLabel, showQrTrack);
  showQrField.append(showQrSwitch);

  const syncShowQrSwitch = (checked: boolean): void => {
    localShowQr = checked;
    showQrSwitch.setAttribute("aria-checked", checked ? "true" : "false");
  };

  const handleShowQrClick = (): void => {
    if (disposed) {
      return;
    }
    const nextValue = !(showQrSettings
      ? showQrSettings.get().showQr
      : localShowQr);
    if (showQrSettings) {
      showQrSettings.update({ showQr: nextValue });
    } else {
      syncShowQrSwitch(nextValue);
    }
  };

  const protectField = document.createElement("div");
  protectField.className = "settings-field settings-switch-field";

  let localProtect = protectSettings ? protectSettings.get().protect : false;

  const protectSwitch = document.createElement("button");
  protectSwitch.type = "button";
  protectSwitch.className = "settings-switch";
  protectSwitch.dataset.testid = "protect";
  protectSwitch.setAttribute("role", "switch");
  protectSwitch.setAttribute("aria-checked", localProtect ? "true" : "false");

  const protectLabel = document.createElement("span");
  protectLabel.className = "settings-switch-label";
  protectLabel.textContent = PROTECT_BUTTON_LABEL;

  const protectTrack = document.createElement("span");
  protectTrack.className = "settings-switch-track";
  protectTrack.setAttribute("aria-hidden", "true");

  const protectThumb = document.createElement("span");
  protectThumb.className = "settings-switch-thumb";
  protectTrack.append(protectThumb);

  protectSwitch.append(protectLabel, protectTrack);
  protectField.append(protectSwitch);

  const syncProtectSwitch = (checked: boolean): void => {
    localProtect = checked;
    protectSwitch.setAttribute("aria-checked", checked ? "true" : "false");
  };

  const isProtected = (): boolean =>
    protectSettings ? protectSettings.get().protect : localProtect;

  const resetUnprotectConfirm = (): void => {
    if (unprotectConfirmTimerId !== null) {
      window.clearTimeout(unprotectConfirmTimerId);
      unprotectConfirmTimerId = null;
    }
    unprotectConfirming = false;
    protectLabel.textContent = PROTECT_BUTTON_LABEL;
    protectSwitch.classList.remove("is-confirming");
  };

  const stayField = document.createElement("div");
  stayField.className = "settings-field";

  const stayLabel = document.createElement("span");
  stayLabel.id = STAY_LABEL_ID;
  stayLabel.className = "settings-label";
  stayLabel.textContent = "Animals stay";

  const stayGroup = document.createElement("div");
  stayGroup.className = "settings-stay-options";
  stayGroup.dataset.testid = "animals-stay-group";
  stayGroup.setAttribute("role", "group");
  stayGroup.setAttribute("aria-labelledby", STAY_LABEL_ID);

  const stayButtons = new Map<AnimalsStayChoice, HTMLButtonElement>();
  const stayButtonHandlers: Array<{
    button: HTMLButtonElement;
    handler: () => void;
  }> = [];

  const syncStaySelection = (selected: AnimalsStayChoice): void => {
    for (const [value, button] of stayButtons) {
      const isSelected = value === selected;
      button.classList.toggle("is-selected", isSelected);
      button.setAttribute("aria-pressed", isSelected ? "true" : "false");
    }
  };

  for (const option of ANIMALS_STAY_OPTIONS) {
    const button = document.createElement("button");
    button.type = "button";
    button.className =
      option.value === "full"
        ? "settings-stay-option is-full-span"
        : "settings-stay-option";
    button.dataset.testid = `animals-stay-${String(option.value)}`;
    button.textContent = option.label;
    const handler = (): void => {
      if (disposed) {
        return;
      }
      if (staySettings) {
        staySettings.update({ animalsStay: option.value });
      } else {
        syncStaySelection(option.value);
      }
    };
    button.addEventListener("click", handler);
    stayButtons.set(option.value, button);
    stayButtonHandlers.push({ button, handler });
    stayGroup.append(button);
  }

  syncStaySelection(staySettings ? staySettings.get().animalsStay : "full");
  stayField.append(stayLabel, stayGroup);

  const actionsSection = document.createElement("div");
  actionsSection.className = "settings-actions";

  if (options.photoButton) actionsSection.append(options.photoButton);
  const fullscreen = createFullscreenButton(() => close());
  if (fullscreen) {
    actionsSection.append(fullscreen.button);
  }

  const clearButton = document.createElement("button");
  clearButton.type = "button";
  clearButton.className = "settings-danger-button";
  clearButton.dataset.testid = "clear-all-animals";
  clearButton.textContent = CLEAR_BUTTON_LABEL;
  actionsSection.append(clearButton);

  const columns = document.createElement("div");
  columns.className = "settings-menu-columns";

  const leftColumn = document.createElement("div");
  leftColumn.className = "settings-menu-column";
  leftColumn.append(nameField, showQrField, protectField, stayField);

  const rightColumn = document.createElement("div");
  rightColumn.className = "settings-menu-column";
  if (options.animalCount) rightColumn.append(options.animalCount);
  if (options.account) rightColumn.append(options.account);
  rightColumn.append(actionsSection);

  columns.append(leftColumn, rightColumn);
  menu.append(header, columns);
  container.append(gearButton, menu);

  const resetClearConfirm = (): void => {
    if (clearConfirmTimerId !== null) {
      window.clearTimeout(clearConfirmTimerId);
      clearConfirmTimerId = null;
    }
    clearConfirming = false;
    clearButton.textContent = CLEAR_BUTTON_LABEL;
    clearButton.classList.remove("is-confirming");
  };

  const syncClearButton = (): void => {
    if (isProtected()) {
      if (clearConfirmTimerId !== null) {
        window.clearTimeout(clearConfirmTimerId);
        clearConfirmTimerId = null;
      }
      clearConfirming = false;
      clearButton.disabled = true;
      clearButton.classList.remove("is-confirming");
      clearButton.textContent = CLEAR_BUTTON_LABEL;
      return;
    }
    clearButton.disabled = false;
    if (!clearConfirming) {
      clearButton.textContent = CLEAR_BUTTON_LABEL;
    }
  };

  syncClearButton();

  const handleProtectClick = (): void => {
    if (disposed) {
      return;
    }
    if (isProtected()) {
      if (!unprotectConfirming) {
        unprotectConfirming = true;
        protectLabel.textContent = PROTECT_BUTTON_CONFIRM_LABEL;
        protectSwitch.classList.add("is-confirming");
        unprotectConfirmTimerId = window.setTimeout(() => {
          unprotectConfirmTimerId = null;
          resetUnprotectConfirm();
        }, unprotectConfirmDurationMs);
        return;
      }
      resetUnprotectConfirm();
      if (protectSettings) {
        protectSettings.update({ protect: false });
      } else {
        syncProtectSwitch(false);
        syncClearButton();
      }
      return;
    }
    resetUnprotectConfirm();
    if (protectSettings) {
      protectSettings.update({ protect: true });
    } else {
      syncProtectSwitch(true);
      syncClearButton();
    }
  };

  const clearHideTimer = (): void => {
    if (hideTimerId !== null) {
      window.clearTimeout(hideTimerId);
      hideTimerId = null;
    }
  };

  const setButtonVisibility = (button: HTMLButtonElement): void => {
    button.classList.toggle("is-visible", gearShown);
    button.tabIndex = gearShown ? 0 : -1;
    if (gearShown) {
      button.removeAttribute("aria-hidden");
    } else {
      if (document.activeElement === button) button.blur();
      button.setAttribute("aria-hidden", "true");
    }
  };

  const syncGearVisibility = (): void => {
    clearHideTimer();
    if (disposed) return;

    const nowMs = performance.now();
    const pinned = picker?.isOpen();
    const shouldShow =
      pinned || isGearVisible(visibilityState, nowMs, revealDurationMs);
    if (shouldShow !== gearShown) {
      gearShown = shouldShow;
      setButtonVisibility(gearButton);
      if (picker) setButtonVisibility(picker.button);
    }

    if (gearShown && !pinned && !visibilityState.menuOpen) {
      const remaining = remainingGearVisibleMs(
        visibilityState,
        nowMs,
        revealDurationMs,
      );
      if (remaining > 0) {
        hideTimerId = window.setTimeout(() => {
          hideTimerId = null;
          syncGearVisibility();
        }, remaining);
      }
    }
  };

  const revealGear = (): void => {
    if (disposed) {
      return;
    }
    visibilityState = recordGearActivity(visibilityState, performance.now());
    syncGearVisibility();
  };

  const open = (returnFocusTo?: HTMLElement | null): void => {
    if (disposed || visibilityState.menuOpen) {
      return;
    }

    picker?.close();
    if (returnFocusTo !== undefined) {
      returnFocusTarget = returnFocusTo;
    } else {
      returnFocusTarget =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    }

    visibilityState = setGearMenuOpen(visibilityState, true);
    syncGearVisibility();

    menu.hidden = false;
    options.onOpen?.();
    gearButton.setAttribute("aria-expanded", "true");
    closeButton.focus();
  };

  const close = (): void => {
    if (disposed || !visibilityState.menuOpen) {
      return;
    }

    resetClearConfirm();
    resetUnprotectConfirm();

    const targetToRestore = returnFocusTarget;
    returnFocusTarget = null;
    const revealOnClose = targetToRestore === gearButton;

    visibilityState = setGearMenuOpen(
      visibilityState,
      false,
      performance.now(),
      revealOnClose,
    );
    syncGearVisibility();

    menu.hidden = true;
    options.onClose?.();
    gearButton.setAttribute("aria-expanded", "false");

    const canRestoreFocus =
      targetToRestore !== null &&
      targetToRestore.isConnected &&
      targetToRestore !== document.body &&
      targetToRestore !== document.documentElement &&
      targetToRestore.tabIndex >= 0 &&
      targetToRestore.closest('[inert], [aria-hidden="true"]') === null;

    if (canRestoreFocus) {
      targetToRestore.focus();
    } else if (
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
    ) {
      document.activeElement.blur();
    }
  };

  const toggle = (): void => {
    if (visibilityState.menuOpen) {
      close();
    } else {
      open();
    }
  };

  const handleGearClick = (): void => {
    if (disposed || !gearShown) {
      return;
    }
    if (visibilityState.menuOpen) {
      close();
    } else {
      open(gearButton);
    }
  };

  const handleCloseClick = (): void => {
    close();
  };

  const handleNameInput = (): void => {
    const nextName = nameInput.value.slice(0, MAX_AQUARIUM_NAME_LENGTH);
    if (nextName !== nameInput.value) {
      nameInput.value = nextName;
    }
    settings.update({ aquariumName: nextName });
  };

  const handleClearClick = (): void => {
    if (disposed || clearButton.disabled || isProtected()) {
      return;
    }
    if (!clearConfirming) {
      clearConfirming = true;
      clearButton.textContent = CLEAR_BUTTON_CONFIRM_LABEL;
      clearButton.classList.add("is-confirming");
      clearConfirmTimerId = window.setTimeout(() => {
        clearConfirmTimerId = null;
        resetClearConfirm();
      }, clearConfirmDurationMs);
      return;
    }

    resetClearConfirm();
    onClearAllAnimals?.();
  };

  const handleMouseActivity = (): void => {
    revealGear();
  };

  const handlePointerMove = (event: PointerEvent): void => {
    if (event.pointerType === "touch") {
      return;
    }
    revealGear();
  };

  const isTargetInsideQr = (target: EventTarget | null): boolean => {
    return (
      target instanceof Element && target.closest(".qr-card") !== null
    );
  };

  const handlePointerDown = (event: PointerEvent): void => {
    const target = event.target;
    pointerDownInsideMenu = target instanceof Node && menu.contains(target);

    if (
      event.pointerType === "touch" &&
      !visibilityState.menuOpen &&
      !isTargetInsideQr(target) &&
      !(target instanceof Node && gearButton.contains(target))
    ) {
      revealGear();
    }
  };

  const handlePointerUp = (event: PointerEvent): void => {
    if (event.pointerType !== "touch" || !visibilityState.menuOpen) {
      return;
    }
    const target = event.target;
    const startedInside = pointerDownInsideMenu;
    pointerDownInsideMenu = false;
    if (
      !startedInside &&
      !(target instanceof Node && menu.contains(target)) &&
      !(target instanceof Node && gearButton.contains(target))
    ) {
      close();
    }
  };

  const handleDocumentClick = (event: MouseEvent): void => {
    const startedInside = pointerDownInsideMenu;
    pointerDownInsideMenu = false;

    if (!visibilityState.menuOpen || startedInside) {
      return;
    }
    const target = event.target;
    if (
      target instanceof Node &&
      (menu.contains(target) || gearButton.contains(target))
    ) {
      return;
    }
    close();
  };

  const handleMenuKeyDown = (event: KeyboardEvent): void => {
    const arrow = event.key === "ArrowDown" || event.key === "ArrowUp";
    if (!visibilityState.menuOpen || (!arrow && event.key !== "Tab")) {
      return;
    }
    const focusable = getFocusableElements(menu);
    if (focusable.length === 0) {
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;

    if (arrow) {
      const index = focusable.findIndex((el) => el === active);
      const next =
        event.key === "ArrowDown"
          ? (index + 1) % focusable.length
          : index <= 0
            ? focusable.length - 1
            : index - 1;
      event.preventDefault();
      focusable[next].focus();
      return;
    }

    if (event.shiftKey && (active === first || !menu.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !menu.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  };

  const handlePageKeyDown = (event: KeyboardEvent): void => {
    if (visibilityState.menuOpen || event.defaultPrevented) {
      return;
    }
    if (event.key === "Tab") {
      revealGear();
    } else if (
      document.activeElement === document.body &&
      (event.key === "ArrowDown" || event.key === "ArrowUp")
    ) {
      event.preventDefault();
      revealGear();
      gearButton.focus();
    }
  };

  const unsubscribeSettings = settings.onChange((next) => {
    if (nameInput.value !== next.aquariumName) {
      nameInput.value = next.aquariumName;
    }
  });

  const unsubscribeShowQrSettings = showQrSettings?.onChange((next) => {
    syncShowQrSwitch(next.showQr);
  });

  const unsubscribeStaySettings = staySettings?.onChange((next) => {
    syncStaySelection(next.animalsStay);
  });

  const unsubscribeProtectSettings = protectSettings?.onChange((next) => {
    resetUnprotectConfirm();
    syncProtectSwitch(next.protect);
    syncClearButton();
  });

  gearButton.addEventListener("click", handleGearClick);
  closeButton.addEventListener("click", handleCloseClick);
  nameInput.addEventListener("input", handleNameInput);
  showQrSwitch.addEventListener("click", handleShowQrClick);
  protectSwitch.addEventListener("click", handleProtectClick);
  clearButton.addEventListener("click", handleClearClick);
  menu.addEventListener("keydown", handleMenuKeyDown);
  window.addEventListener("keydown", handlePageKeyDown);
  window.addEventListener("mousemove", handleMouseActivity, { passive: true });
  window.addEventListener("pointermove", handlePointerMove, { passive: true });
  window.addEventListener("mousedown", handleMouseActivity, { passive: true });
  window.addEventListener("pointerdown", handlePointerDown, { passive: true });
  window.addEventListener("pointerup", handlePointerUp, { passive: true });
  document.addEventListener("click", handleDocumentClick);

  return {
    setBackdrops(theme, list, current, onChoose) {
      picker?.dispose();
      picker = createBackdropPanel(gearButton, theme, list, current, onChoose, open => {
        if (open) close();
        revealGear();
      });
      setButtonVisibility(picker.button);
    },
    nextBackdrop() {
      picker?.next();
    },
    isOpen(): boolean {
      return visibilityState.menuOpen;
    },
    isGearShown(): boolean {
      return gearShown;
    },
    open,
    close,
    toggle,
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      clearHideTimer();
      resetClearConfirm();
      resetUnprotectConfirm();
      unsubscribeSettings();
      unsubscribeShowQrSettings?.();
      unsubscribeStaySettings?.();
      unsubscribeProtectSettings?.();
      fullscreen?.dispose();
      gearButton.removeEventListener("click", handleGearClick);
      closeButton.removeEventListener("click", handleCloseClick);
      nameInput.removeEventListener("input", handleNameInput);
      showQrSwitch.removeEventListener("click", handleShowQrClick);
      protectSwitch.removeEventListener("click", handleProtectClick);
      clearButton.removeEventListener("click", handleClearClick);
      for (const { button, handler } of stayButtonHandlers) {
        button.removeEventListener("click", handler);
      }
      menu.removeEventListener("keydown", handleMenuKeyDown);
      window.removeEventListener("keydown", handlePageKeyDown);
      window.removeEventListener("mousemove", handleMouseActivity);
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("mousedown", handleMouseActivity);
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("pointerup", handlePointerUp);
      document.removeEventListener("click", handleDocumentClick);
      picker?.dispose();
      gearButton.remove();
      menu.remove();
    },
  };
}
