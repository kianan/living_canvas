import { cleanName, MAX_ANIMAL_NAME_CHARS } from "../shared/animalName";
import { noPasswordManager } from "../shared/noPasswordManager";
import type { ColoringCanvas } from "./canvas/ColoringCanvas";
import { createCheckIcon, createCloseIcon, createTagIcon } from "./icons";
import type { NameSuggestionsStore } from "./nameSuggestions";

export interface NameTagOptions {
  readonly app: HTMLElement;
  readonly canvas: ColoringCanvas;
  readonly suggestions: NameSuggestionsStore;
  readonly isLocked: () => boolean;
  readonly getCurrentName: () => string | undefined;
  readonly onCommitName: (name: string | undefined) => void;
}

export interface NameTagController {
  readonly button: HTMLButtonElement;
  syncName(name: string | undefined): void;
  syncLocked(locked: boolean): void;
  close(): void;
}

/** Longer names get smaller letters, so that they still fit on the tag. */
const LARGE_LETTERS_MAX_CHARS = 6;

let cachedSegmenter: Intl.Segmenter | null = null;

function countVisibleChars(value: string): number {
  const cleaned = cleanName(value);
  if (!cleaned) {
    return 0;
  }
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    if (!cachedSegmenter) {
      cachedSegmenter = new Intl.Segmenter(undefined, {
        granularity: "grapheme",
      });
    }
    return Array.from(cachedSegmenter.segment(cleaned)).length;
  }
  return Array.from(cleaned).length;
}

function getFocusableElements(root: HTMLElement): HTMLElement[] {
  const selector =
    'input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => !el.hidden && el.tabIndex >= 0,
  );
}

export function createNameTag({
  app,
  canvas,
  suggestions,
  isLocked,
  getCurrentName,
  onCommitName,
}: NameTagOptions): NameTagController {
  let activeOverlay: HTMLElement | null = null;
  let cleanupListeners: (() => void) | null = null;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "tool-btn name-tag-btn";
  button.dataset.testid = "name-tag";
  button.setAttribute("aria-label", "Name tag");
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-expanded", "false");

  const icon = createTagIcon();

  const dotsEl = document.createElement("span");
  dotsEl.className = "name-tag-dots";
  dotsEl.setAttribute("aria-hidden", "true");

  const nameTextEl = document.createElement("span");
  nameTextEl.className = "name-tag-text";
  nameTextEl.dataset.testid = "name-tag-value";
  nameTextEl.hidden = true;

  button.append(icon, dotsEl, nameTextEl);

  const syncName = (name: string | undefined): void => {
    const cleaned = cleanName(name);
    if (cleaned !== undefined) {
      button.classList.add("has-name");
      nameTextEl.textContent = cleaned;
      nameTextEl.classList.toggle(
        "is-long",
        countVisibleChars(cleaned) > LARGE_LETTERS_MAX_CHARS,
      );
      nameTextEl.hidden = false;
      dotsEl.hidden = true;
    } else {
      button.classList.remove("has-name");
      nameTextEl.textContent = "";
      nameTextEl.hidden = true;
      dotsEl.hidden = false;
    }
  };

  const closePanel = (restoreFocus: boolean): void => {
    if (!activeOverlay) {
      return;
    }
    activeOverlay.remove();
    activeOverlay = null;

    cleanupListeners?.();
    cleanupListeners = null;

    button.setAttribute("aria-expanded", "false");
    app.inert = false;
    app.removeAttribute("aria-hidden");
    if (!isLocked()) {
      canvas.setEnabled(true);
    }

    if (restoreFocus && !button.disabled) {
      button.focus();
    }
  };

  const commitName = (rawValue: string): void => {
    const cleaned = cleanName(rawValue);
    if (cleaned !== undefined) {
      suggestions.add(cleaned);
    }
    onCommitName(cleaned);
    syncName(cleaned);
    closePanel(true);
  };

  const openPanel = (): void => {
    if (isLocked()) {
      return;
    }
    if (activeOverlay) {
      closePanel(false);
    }

    const overlay = document.createElement("div");
    overlay.className = "name-panel-overlay";
    overlay.dataset.testid = "name-panel";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Name tag");

    const card = document.createElement("div");
    card.className = "name-panel-card";

    const form = document.createElement("form");
    form.className = "name-panel-form";
    form.noValidate = true;

    const row = document.createElement("div");
    row.className = "name-panel-row";

    const inputWrap = document.createElement("div");
    inputWrap.className = "name-input-wrap";

    const input = document.createElement("input");
    input.type = "text";
    input.className = "name-panel-input";
    input.dataset.testid = "name-input";
    input.maxLength = MAX_ANIMAL_NAME_CHARS;
    noPasswordManager(input);
    input.setAttribute("autocapitalize", "words");
    input.spellcheck = false;
    input.setAttribute("spellcheck", "false");
    input.setAttribute("enterkeyhint", "done");
    input.setAttribute("aria-label", "Animal name");
    input.value = getCurrentName() ?? "";

    const limitBadge = document.createElement("span");
    limitBadge.className = "name-panel-limit";
    limitBadge.dataset.testid = "name-limit";
    limitBadge.setAttribute("aria-hidden", "true");

    const syncLimit = (): void => {
      const count = countVisibleChars(input.value);
      limitBadge.textContent = `${count}/${MAX_ANIMAL_NAME_CHARS}`;
    };
    syncLimit();
    input.addEventListener("input", syncLimit);

    inputWrap.append(input, limitBadge);

    const confirmButton = document.createElement("button");
    confirmButton.type = "submit";
    confirmButton.className = "tool-btn name-panel-confirm";
    confirmButton.dataset.testid = "name-confirm";
    confirmButton.setAttribute("aria-label", "Done");
    confirmButton.append(createCheckIcon());

    const cancelButton = document.createElement("button");
    cancelButton.type = "button";
    cancelButton.className = "tool-btn name-panel-cancel";
    cancelButton.dataset.testid = "name-cancel";
    cancelButton.setAttribute("aria-label", "Cancel");
    cancelButton.append(createCloseIcon());
    cancelButton.addEventListener("click", () => {
      closePanel(true);
    });

    row.append(inputWrap, confirmButton, cancelButton);
    form.append(row);
    form.addEventListener("submit", (event: SubmitEvent) => {
      event.preventDefault();
      commitName(input.value);
    });

    const suggestionsBox = document.createElement("div");
    suggestionsBox.className = "name-suggestions";
    suggestionsBox.dataset.testid = "name-suggestions";
    suggestionsBox.setAttribute("role", "group");
    suggestionsBox.setAttribute("aria-label", "Recent names");

    const renderSuggestions = (): void => {
      const recentNames = suggestions.list();
      suggestionsBox.replaceChildren();
      suggestionsBox.hidden = recentNames.length === 0;

      for (const recentName of recentNames) {
        const item = document.createElement("div");
        item.className = "name-suggestion-item";

        const pickBtn = document.createElement("button");
        pickBtn.type = "button";
        pickBtn.className = "tool-btn name-suggestion-btn";
        pickBtn.dataset.testid = "name-suggestion";
        const pickLabel = document.createElement("span");
        pickLabel.className = "name-suggestion-label";
        pickLabel.textContent = recentName;
        pickBtn.append(pickLabel);
        pickBtn.addEventListener("click", () => {
          commitName(recentName);
        });

        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "tool-btn name-suggestion-remove";
        removeBtn.dataset.testid = "name-suggestion-remove";
        removeBtn.setAttribute("aria-label", `Remove ${recentName}`);
        removeBtn.append(createCloseIcon());
        removeBtn.addEventListener("click", () => {
          suggestions.remove(recentName);
          renderSuggestions();
        });

        item.append(pickBtn, removeBtn);
        suggestionsBox.append(item);
      }
    };
    renderSuggestions();

    card.append(form, suggestionsBox);
    overlay.append(card);

    const syncViewport = (): void => {
      const vv = window.visualViewport;
      const top = vv ? vv.offsetTop : 0;
      const left = vv ? vv.offsetLeft : 0;
      const width = vv ? vv.width : window.innerWidth;
      const height = vv ? vv.height : window.innerHeight;
      overlay.style.top = `${top}px`;
      overlay.style.left = `${left}px`;
      overlay.style.width = `${width}px`;
      overlay.style.height = `${height}px`;
    };

    overlay.addEventListener("click", (event: MouseEvent) => {
      if (event.target === overlay) {
        closePanel(true);
      }
    });

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closePanel(true);
        return;
      }

      if (event.key === "Tab") {
        const focusables = getFocusableElements(overlay);
        if (focusables.length === 0) {
          return;
        }
        const activeEl = document.activeElement;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey) {
          if (activeEl === first || !overlay.contains(activeEl)) {
            event.preventDefault();
            last.focus();
          }
        } else if (activeEl === last || !overlay.contains(activeEl)) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    activeOverlay = overlay;
    canvas.setEnabled(false);
    app.inert = true;
    app.setAttribute("aria-hidden", "true");
    button.setAttribute("aria-expanded", "true");

    syncViewport();
    document.body.append(overlay);

    const vv = window.visualViewport;
    if (vv && typeof vv.addEventListener === "function") {
      vv.addEventListener("resize", syncViewport);
      vv.addEventListener("scroll", syncViewport);
    }
    window.addEventListener("resize", syncViewport);
    window.addEventListener("keydown", handleKeyDown, { capture: true });

    cleanupListeners = () => {
      if (vv && typeof vv.removeEventListener === "function") {
        vv.removeEventListener("resize", syncViewport);
        vv.removeEventListener("scroll", syncViewport);
      }
      window.removeEventListener("resize", syncViewport);
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
    };

    input.focus();
  };

  button.addEventListener("click", () => {
    openPanel();
  });

  syncName(getCurrentName());

  return {
    button,
    syncName,
    syncLocked: (locked: boolean) => {
      if (locked && activeOverlay) {
        closePanel(false);
      }
      button.disabled = locked;
    },
    close: () => {
      closePanel(false);
    },
  };
}
