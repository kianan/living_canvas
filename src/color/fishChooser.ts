import { cleanName } from "../shared/animalName";
import { newId } from "../shared/id";
import {
  parseTemplateSvg,
  type ColoringCanvas,
  type PaintSnapshot,
} from "./canvas/ColoringCanvas";
import {
  createChangeFishIcon,
  createCheckIcon,
  createCloseIcon,
  createDiceIcon,
} from "./icons";
import { pickSurprise } from "./surprise";
import { loadTemplateSvg } from "./template";

export interface LoadedTemplate {
  readonly id: string;
  readonly svgString: string;
  readonly templateDataUrl: string;
  readonly outlineDataUrl: string;
}

export interface RestoredFishDraft {
  readonly templateId: string;
  readonly drawingId: string;
  readonly png: ArrayBuffer;
  readonly name?: string;
}

interface FishDraft {
  drawingId: string;
  paint: PaintSnapshot | null;
  previewDataUrl: string | null;
  pendingPng: ArrayBuffer | null;
  name?: string;
}

type ChooserMode = "modal" | "after-send";

export interface FishChooserOptions {
  readonly app: HTMLElement;
  readonly canvasArea: HTMLElement;
  readonly canvasSurface: HTMLElement;
  readonly canvas: ColoringCanvas;
  readonly themeName: string;
  readonly initialTemplateId: string;
  readonly initialSvgString: string;
  readonly allTemplateIds: readonly string[];
  readonly resolveTypes?: () => Promise<readonly string[]>;
  readonly canReplaceInitial?: () => boolean;
  readonly templateNames?: Readonly<Record<string, string>>;
  readonly restoredDrafts?: readonly RestoredFishDraft[];
  readonly isLocked: () => boolean;
  readonly onBeforeSwitch?: () => Promise<void> | void;
  readonly onAfterSwitch?: (templateId: string) => void;
}

/**
 * Computes the square grid dimension (`cols × cols`) for the chooser:
 * 3 × 3 up to 9 cards, 4 × 4 up to 16, 5 × 5 up to 25, and so on.
 */
export function chooserGridSize(cardCount: number): number {
  if (!Number.isFinite(cardCount) || cardCount <= 0) {
    return 1;
  }
  return Math.max(3, Math.ceil(Math.sqrt(cardCount)));
}

/**
 * Resolves the accessible name of a chooser card from optional theme `names`,
 * falling back to `"Fish N"` (1-based) when no custom name is configured.
 */
export function resolveTemplateCardName(
  templateId: string,
  index: number,
  templateNames?: Readonly<Record<string, string>>,
): string {
  const custom = templateNames?.[templateId]?.trim();
  return custom && custom.length > 0 ? custom : `Fish ${index + 1}`;
}

export interface FishChooserController {
  readonly button: HTMLButtonElement | null;
  getCurrentTemplateId(): string;
  getCurrentDrawingId(): string;
  getCurrentName(): string | undefined;
  setCurrentName(name: string | undefined): void;
  clearName(templateId: string): void;
  resetSentFish(templateId: string): void;
  openAfterSend(): void;
  syncLocked(locked: boolean): void;
  loadTemplateById(templateId: string): Promise<void>;
}

function createPreviewLayer(src: string, className: string): HTMLImageElement {
  const img = document.createElement("img");
  img.className = `fish-card-layer ${className}`;
  img.src = src;
  img.alt = "";
  img.draggable = false;
  img.setAttribute("aria-hidden", "true");
  return img;
}

async function decodePngPreviewDataUrl(
  png: ArrayBuffer,
  size: number = 256,
): Promise<string | null> {
  if (png.byteLength === 0) {
    return null;
  }
  const blob = new Blob([png], { type: "image/png" });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Failed to decode draft preview"));
      el.src = url;
    });
    const previewSize = Math.max(1, Math.floor(size));
    const previewCanvas = document.createElement("canvas");
    previewCanvas.width = previewSize;
    previewCanvas.height = previewSize;
    const ctx = previewCanvas.getContext("2d");
    if (!ctx) {
      return null;
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, previewSize, previewSize);
    return previewCanvas.toDataURL("image/png");
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function createFishChooser({
  app,
  canvasArea,
  canvasSurface,
  canvas,
  themeName,
  initialTemplateId,
  initialSvgString,
  allTemplateIds,
  resolveTypes,
  canReplaceInitial,
  templateNames,
  restoredDrafts = [],
  isLocked,
  onBeforeSwitch,
  onAfterSwitch,
}: FishChooserOptions): FishChooserController {
  const parsedInitial = parseTemplateSvg(initialSvgString);
  const initialTemplate: LoadedTemplate = {
    id: initialTemplateId,
    svgString: initialSvgString,
    templateDataUrl: parsedInitial.templateDataUrl,
    outlineDataUrl: parsedInitial.outlineDataUrl,
  };
  const templates: LoadedTemplate[] = [initialTemplate];
  const drafts = new Map<string, FishDraft>();
  let currentTemplateId = initialTemplate.id;
  let extraTemplatesSettled = allTemplateIds.length <= 1;
  let buttonRemoved = allTemplateIds.length <= 1;
  let activeDialog: HTMLElement | null = null;
  let activeMode: ChooserMode | null = null;
  let cleanupListeners: (() => void) | null = null;
  let switching = false;

  const getDraft = (templateId: string): FishDraft => {
    let draft = drafts.get(templateId);
    if (!draft) {
      draft = {
        drawingId: newId(),
        paint: null,
        previewDataUrl: null,
        pendingPng: null,
        name: undefined,
      };
      drafts.set(templateId, draft);
    }
    return draft;
  };

  for (const restored of restoredDrafts) {
    const isInitial = restored.templateId === initialTemplate.id;
    const hasPendingPng = !isInitial && restored.png.byteLength > 0;
    const draft: FishDraft = {
      drawingId: restored.drawingId,
      paint: null,
      previewDataUrl: null,
      pendingPng: hasPendingPng ? restored.png : null,
      name: cleanName(restored.name),
    };
    drafts.set(restored.templateId, draft);
    if (hasPendingPng) {
      void decodePngPreviewDataUrl(restored.png).then((previewDataUrl) => {
        if (
          previewDataUrl &&
          draft.pendingPng === restored.png &&
          draft.previewDataUrl === null
        ) {
          draft.previewDataUrl = previewDataUrl;
        }
      });
    }
  }

  getDraft(initialTemplate.id);

  let button: HTMLButtonElement | null = null;
  if (allTemplateIds.length > 1) {
    button = document.createElement("button");
    button.type = "button";
    button.className = "tool-btn change-fish-btn";
    button.dataset.testid = "change-fish";
    button.setAttribute("aria-label", "Change fish");
    button.disabled = true;
    button.append(createChangeFishIcon());
  }

  const syncButtonState = (): void => {
    if (!button || buttonRemoved) {
      return;
    }
    const readyWithChoices =
      extraTemplatesSettled &&
      templates.some((item) => item.id !== currentTemplateId);
    button.disabled = isLocked() || !readyWithChoices;
  };

  const syncCurrentDraft = (includeSnapshot: boolean): void => {
    const draft = getDraft(currentTemplateId);
    draft.previewDataUrl = canvas.exportPaintPreviewDataUrl();
    if (includeSnapshot) {
      draft.paint = canvas.exportPaintSnapshot();
    }
  };

  const closeChooser = (restoreFocus: boolean): void => {
    if (!activeDialog) {
      return;
    }

    const wasModal = activeMode === "modal";
    activeDialog.remove();
    activeDialog = null;
    activeMode = null;

    cleanupListeners?.();
    cleanupListeners = null;

    if (wasModal) {
      app.inert = false;
      app.removeAttribute("aria-hidden");
      if (!isLocked()) {
        canvas.setEnabled(true);
      }
    }

    if (restoreFocus && button && !buttonRemoved && !button.disabled) {
      button.focus();
    }
  };

  const switchToTemplate = async (templateId: string): Promise<void> => {
    if (switching) {
      return;
    }
    if (templateId === currentTemplateId) {
      closeChooser(true);
      return;
    }

    const target = templates.find((item) => item.id === templateId);
    if (!target) {
      closeChooser(true);
      return;
    }

    switching = true;
    try {
      syncCurrentDraft(true);
      await onBeforeSwitch?.();
      currentTemplateId = target.id;
      const targetDraft = getDraft(target.id);
      if (targetDraft.pendingPng !== null) {
        const pendingPng = targetDraft.pendingPng;
        targetDraft.pendingPng = null;
        await canvas.setTemplate(target.svgString, null);
        if (pendingPng.byteLength > 0) {
          await canvas.restorePaintPng(pendingPng);
          targetDraft.previewDataUrl = canvas.exportPaintPreviewDataUrl();
        }
      } else {
        await canvas.setTemplate(target.svgString, targetDraft.paint);
      }
    } finally {
      switching = false;
      closeChooser(true);
      onAfterSwitch?.(currentTemplateId);
    }
  };

  const openChooser = (mode: ChooserMode): void => {
    if (
      !extraTemplatesSettled ||
      !templates.some((item) => item.id !== currentTemplateId) ||
      isLocked()
    ) {
      return;
    }

    if (activeDialog) {
      closeChooser(false);
    }

    syncCurrentDraft(false);

    const dialog = document.createElement("div");
    dialog.className = `fish-chooser fish-chooser--${mode}`;
    dialog.dataset.testid = "fish-chooser";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-label", "Choose a fish");
    if (mode === "modal") {
      dialog.setAttribute("aria-modal", "true");
    }

    const panel = document.createElement("div");
    panel.className = "fish-chooser-panel";

    const bar = document.createElement("div");
    bar.className = "fish-chooser-bar";

    const surpriseButton = document.createElement("button");
    surpriseButton.type = "button";
    surpriseButton.className = "fish-chooser-surprise";
    surpriseButton.dataset.testid = "surprise-me";
    surpriseButton.append(createDiceIcon(), "Surprise me");
    surpriseButton.addEventListener("click", () => {
      const id = pickSurprise(
        templates.map((template) => template.id),
        currentTemplateId,
      );
      if (id !== null) void switchToTemplate(id);
    });
    bar.append(surpriseButton);

    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "fish-chooser-close";
    closeButton.setAttribute("aria-label", "Close");
    closeButton.append(createCloseIcon());
    closeButton.addEventListener("click", () => {
      closeChooser(true);
    });
    bar.append(closeButton);

    const grid = document.createElement("div");
    grid.className = "fish-chooser-grid";
    grid.style.setProperty(
      "--chooser-cols",
      String(chooserGridSize(templates.length)),
    );

    const focusables: HTMLButtonElement[] = [surpriseButton, closeButton];
    let currentCardButton: HTMLButtonElement | null = null;

    for (let i = 0; i < templates.length; i += 1) {
      const template = templates[i];
      const draft = getDraft(template.id);
      const isCurrent = template.id === currentTemplateId;

      const card = document.createElement("button");
      card.type = "button";
      card.className = "fish-card";
      card.dataset.templateId = template.id;
      card.setAttribute(
        "aria-label",
        resolveTemplateCardName(template.id, i, templateNames),
      );
      card.setAttribute("aria-pressed", isCurrent ? "true" : "false");

      const media = document.createElement("span");
      media.className = "fish-card-media";
      media.setAttribute("aria-hidden", "true");
      media.append(
        createPreviewLayer(template.templateDataUrl, "fish-card-template"),
      );
      if (draft.previewDataUrl) {
        media.append(
          createPreviewLayer(draft.previewDataUrl, "fish-card-paint"),
          createPreviewLayer(template.outlineDataUrl, "fish-card-outline"),
        );
      }
      card.append(media);

      if (isCurrent) {
        const badge = document.createElement("span");
        badge.className = "fish-card-badge";
        badge.setAttribute("aria-hidden", "true");
        badge.append(createCheckIcon());
        card.append(badge);
        currentCardButton = card;
      }

      card.addEventListener("click", () => {
        void switchToTemplate(template.id);
      });

      focusables.push(card);
      grid.append(card);
    }

    panel.append(bar, grid);
    dialog.append(panel);

    dialog.addEventListener("click", (event: MouseEvent) => {
      if (event.target === dialog) {
        closeChooser(mode === "modal");
      }
    });

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeChooser(true);
        return;
      }

      if (mode === "modal" && event.key === "Tab" && focusables.length > 0) {
        const activeEl = document.activeElement;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey) {
          if (activeEl === first || !dialog.contains(activeEl)) {
            event.preventDefault();
            last.focus();
          }
        } else if (activeEl === last || !dialog.contains(activeEl)) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    const handleCanvasPointerDown = (): void => {
      closeChooser(false);
    };

    activeDialog = dialog;
    activeMode = mode;

    if (mode === "modal") {
      canvas.setEnabled(false);
      app.inert = true;
      app.setAttribute("aria-hidden", "true");
      document.body.append(dialog);
    } else {
      canvasArea.append(dialog);
      canvasSurface.addEventListener("pointerdown", handleCanvasPointerDown, {
        capture: true,
      });
    }

    window.addEventListener("keydown", handleKeyDown, { capture: true });

    cleanupListeners = () => {
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
      canvasSurface.removeEventListener(
        "pointerdown",
        handleCanvasPointerDown,
        { capture: true },
      );
    };

    (currentCardButton ?? closeButton).focus();
  };

  button?.addEventListener("click", () => {
    openChooser("modal");
  });

  // Load the remaining templates in the background after the first template is ready.
  const loadChoices = async (): Promise<void> => {
    const allowed = resolveTypes ? await resolveTypes() : allTemplateIds;
    const remainingIds = allowed.filter((id) => id !== initialTemplate.id);
    const results = await Promise.allSettled(
      remainingIds.map(async (id): Promise<LoadedTemplate> => {
        const svgString = await loadTemplateSvg(themeName, id);
        const parsed = parseTemplateSvg(svgString);
        return {
          id,
          svgString,
          templateDataUrl: parsed.templateDataUrl,
          outlineDataUrl: parsed.outlineDataUrl,
        };
      }),
    );
    if (!allowed.includes(initialTemplate.id)) templates.length = 0;
    for (let i = 0; i < results.length; i += 1) {
      const result = results[i];
      if (result.status === "fulfilled") {
        templates.push(result.value);
        getDraft(result.value.id);
      } else {
        console.warn(
          `Could not load template "${remainingIds[i]}":`,
          result.reason,
        );
      }
    }

    templates.sort(
      (a, b) => allTemplateIds.indexOf(a.id) - allTemplateIds.indexOf(b.id),
    );

    // A plan change may hide a cached draft. Never interrupt new paint or a send.
    if (
      templates.length &&
      !allowed.includes(currentTemplateId) &&
      !isLocked() &&
      canReplaceInitial?.()
    ) {
      await switchToTemplate(templates[0].id);
    }
    extraTemplatesSettled = true;
    if (
      templates.length <= 1 &&
      templates.every((item) => item.id === currentTemplateId)
    ) {
      button?.remove();
      buttonRemoved = true;
    } else {
      syncButtonState();
    }
  };
  if (button)
    queueMicrotask(() => {
      void loadChoices();
    });

  return {
    button,
    getCurrentTemplateId: () => currentTemplateId,
    getCurrentDrawingId: () => getDraft(currentTemplateId).drawingId,
    getCurrentName: () => getDraft(currentTemplateId).name,
    setCurrentName: (name: string | undefined) => {
      getDraft(currentTemplateId).name = cleanName(name);
    },
    clearName: (templateId: string) => {
      getDraft(templateId).name = undefined;
    },
    resetSentFish: (templateId: string) => {
      const draft = getDraft(templateId);
      draft.drawingId = newId();
      draft.paint = null;
      draft.previewDataUrl = null;
      draft.pendingPng = null;
      draft.name = undefined;
    },
    openAfterSend: () => {
      openChooser("after-send");
    },
    syncLocked: (locked: boolean) => {
      if (locked && activeDialog) {
        closeChooser(false);
      }
      syncButtonState();
    },
    loadTemplateById: async (templateId: string): Promise<void> => {
      const existing = templates.find((item) => item.id === templateId);
      const svgString =
        existing?.svgString ?? (await loadTemplateSvg(themeName, templateId));
      currentTemplateId = templateId;
      const draft = getDraft(templateId);
      draft.paint = null;
      draft.previewDataUrl = null;
      draft.pendingPng = null;
      draft.name = undefined;
      await canvas.setTemplate(svgString, null);
      onAfterSwitch?.(currentTemplateId);
    },
  };
}
