import type { CanvasTool, ColoringCanvas } from "./canvas/ColoringCanvas";
import { isPalmTouch } from "./canvas/pointerPolicy";
import {
  createBrushIcon,
  createClearIcon,
  createEraserIcon,
  createFillIcon,
  createRedoIcon,
  createUndoIcon,
} from "./icons";

export interface ColorSwatch {
  readonly name: string;
  readonly hex: string;
}

export interface BrushOption {
  readonly label: string;
  readonly size: number;
  readonly previewPx: number;
}

export const COLOR_SWATCHES: readonly ColorSwatch[] = [
  { name: "Red", hex: "#ef4444" },
  { name: "Orange", hex: "#f97316" },
  { name: "Yellow", hex: "#facc15" },
  { name: "Green", hex: "#22c55e" },
  { name: "Teal", hex: "#14b8a6" },
  { name: "Blue", hex: "#3b82f6" },
  { name: "Purple", hex: "#8b5cf6" },
  { name: "Pink", hex: "#ec4899" },
  { name: "Brown", hex: "#92400e" },
  { name: "Black", hex: "#1f2937" },
];

export const BRUSH_OPTIONS: readonly BrushOption[] = [
  { label: "Small brush", size: 16, previewPx: 10 },
  { label: "Medium brush", size: 36, previewPx: 18 },
  { label: "Large brush", size: 64, previewPx: 28 },
];

export const INITIAL_COLOR_INDEX = 0;
export const INITIAL_BRUSH_INDEX = 1;
export const INITIAL_COLOR = COLOR_SWATCHES[INITIAL_COLOR_INDEX].hex;
export const INITIAL_BRUSH_SIZE = BRUSH_OPTIONS[INITIAL_BRUSH_INDEX].size;

export interface BuiltToolbar {
  readonly panel: HTMLElement;
  readonly toolbar: HTMLElement;
  readonly toolsGroup: HTMLElement;
  readonly actionsRow: HTMLElement;
  readonly undoButton: HTMLButtonElement;
  readonly redoButton: HTMLButtonElement;
  readonly clearButton: HTMLButtonElement;
  syncState(locked: boolean): void;
}

export interface BuildToolbarOptions {
  readonly canAct?: () => boolean;
}

export function buildToolbar(
  canvas: ColoringCanvas,
  options: BuildToolbarOptions = {},
): BuiltToolbar {
  const canAct = options.canAct ?? (() => true);
  canvas.setColor(INITIAL_COLOR);
  canvas.setBrushSize(INITIAL_BRUSH_SIZE);
  canvas.setTool("brush");

  let activeTool: CanvasTool = "brush";
  let lastPaintingTool: Exclude<CanvasTool, "eraser"> = "brush";

  const panel = document.createElement("aside");
  panel.className = "toolbar-panel";
  panel.setAttribute("aria-label", "Coloring controls");

  let lastButtonPointer: {
    button: HTMLButtonElement;
    pointerType: string;
    isPalm: boolean;
  } | null = null;

  panel.addEventListener(
    "pointerdown",
    (event: PointerEvent) => {
      const button =
        event.target instanceof Element
          ? event.target.closest("button")
          : null;
      lastButtonPointer = button
        ? {
            button,
            pointerType: event.pointerType,
            isPalm: isPalmTouch(event),
          }
        : null;
    },
    { capture: true },
  );

  panel.addEventListener(
    "pointercancel",
    () => {
      lastButtonPointer = null;
    },
    { capture: true },
  );

  panel.addEventListener(
    "click",
    (event: MouseEvent) => {
      const button =
        event.target instanceof Element
          ? event.target.closest("button")
          : null;
      const pointer = lastButtonPointer;
      lastButtonPointer = null;
      if (!button) {
        return;
      }
      if (
        pointer &&
        pointer.button === button &&
        (pointer.pointerType === "pen" || pointer.isPalm)
      ) {
        return;
      }
      canvas.clearPenCooldown();
    },
    { capture: true },
  );

  const toolbar = document.createElement("div");
  toolbar.className = "toolbar";
  toolbar.dataset.testid = "toolbar";
  toolbar.setAttribute("aria-label", "Coloring tools");
  toolbar.style.setProperty("--selected-color", INITIAL_COLOR);

  const swatchGroup = document.createElement("div");
  swatchGroup.className = "swatch-group";
  swatchGroup.setAttribute("role", "group");
  swatchGroup.setAttribute("aria-label", "Colors");

  const toolsGroup = document.createElement("div");
  toolsGroup.className = "tools-group";
  toolsGroup.dataset.testid = "tools-group";
  toolsGroup.setAttribute("role", "group");
  toolsGroup.setAttribute("aria-label", "Tools");

  const brushGroup = document.createElement("div");
  brushGroup.className = "brush-group";
  brushGroup.dataset.testid = "brush-group";
  brushGroup.setAttribute("role", "group");
  brushGroup.setAttribute("aria-label", "Brush sizes");

  const swatchButtons: HTMLButtonElement[] = [];
  const brushButtons: HTMLButtonElement[] = [];
  const brushDots: HTMLSpanElement[] = [];

  const updateBrushDotColor = (hex: string): void => {
    toolbar.style.setProperty("--selected-color", hex);
    for (const dot of brushDots) {
      dot.style.backgroundColor = hex;
    }
  };

  const brushToolButton = document.createElement("button");
  brushToolButton.type = "button";
  brushToolButton.className = "tool-btn tool-mode-btn";
  brushToolButton.dataset.tool = "brush";
  brushToolButton.setAttribute("aria-label", "Brush");
  brushToolButton.setAttribute("aria-pressed", "true");
  brushToolButton.append(createBrushIcon());

  const fillToolButton = document.createElement("button");
  fillToolButton.type = "button";
  fillToolButton.className = "tool-btn tool-mode-btn";
  fillToolButton.dataset.tool = "fill";
  fillToolButton.setAttribute("aria-label", "Fill");
  fillToolButton.setAttribute("aria-pressed", "false");
  fillToolButton.append(createFillIcon());

  const eraserToolButton = document.createElement("button");
  eraserToolButton.type = "button";
  eraserToolButton.className = "tool-btn tool-mode-btn";
  eraserToolButton.dataset.tool = "eraser";
  eraserToolButton.setAttribute("aria-label", "Eraser");
  eraserToolButton.setAttribute("aria-pressed", "false");
  eraserToolButton.append(createEraserIcon());

  const selectTool = (tool: CanvasTool): void => {
    activeTool = tool;
    if (tool !== "eraser") {
      lastPaintingTool = tool;
    }
    canvas.setTool(tool);
    brushToolButton.setAttribute(
      "aria-pressed",
      tool === "brush" ? "true" : "false",
    );
    fillToolButton.setAttribute(
      "aria-pressed",
      tool === "fill" ? "true" : "false",
    );
    eraserToolButton.setAttribute(
      "aria-pressed",
      tool === "eraser" ? "true" : "false",
    );
    brushGroup.classList.toggle("is-dimmed", tool === "fill");
  };

  brushToolButton.addEventListener("click", () => {
    selectTool("brush");
  });
  fillToolButton.addEventListener("click", () => {
    selectTool("fill");
  });
  eraserToolButton.addEventListener("click", () => {
    selectTool("eraser");
  });
  toolsGroup.append(brushToolButton, fillToolButton, eraserToolButton);

  for (let i = 0; i < COLOR_SWATCHES.length; i += 1) {
    const swatch = COLOR_SWATCHES[i];
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tool-btn swatch-btn";
    button.style.backgroundColor = swatch.hex;
    button.dataset.color = swatch.hex;
    button.setAttribute("aria-label", swatch.name);
    button.setAttribute(
      "aria-pressed",
      i === INITIAL_COLOR_INDEX ? "true" : "false",
    );

    button.addEventListener("click", () => {
      canvas.setColor(swatch.hex);
      updateBrushDotColor(swatch.hex);
      for (const other of swatchButtons) {
        other.setAttribute("aria-pressed", other === button ? "true" : "false");
      }
      if (activeTool === "eraser") {
        selectTool(lastPaintingTool);
      }
    });

    swatchButtons.push(button);
    swatchGroup.append(button);
  }

  for (let i = 0; i < BRUSH_OPTIONS.length; i += 1) {
    const option = BRUSH_OPTIONS[i];
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tool-btn brush-btn";
    button.dataset.brushSize = String(option.size);
    button.setAttribute("aria-label", option.label);
    button.setAttribute(
      "aria-pressed",
      i === INITIAL_BRUSH_INDEX ? "true" : "false",
    );

    const dot = document.createElement("span");
    dot.className = "brush-dot";
    dot.style.width = `${option.previewPx}px`;
    dot.style.height = `${option.previewPx}px`;
    dot.style.backgroundColor = INITIAL_COLOR;
    dot.setAttribute("aria-hidden", "true");
    button.append(dot);

    button.addEventListener("click", () => {
      canvas.setBrushSize(option.size);
      for (const other of brushButtons) {
        other.setAttribute("aria-pressed", other === button ? "true" : "false");
      }
      if (activeTool === "fill") {
        selectTool("brush");
      }
    });

    brushDots.push(dot);
    brushButtons.push(button);
    brushGroup.append(button);
  }

  const actionsRow = document.createElement("div");
  actionsRow.className = "actions-row";
  actionsRow.dataset.testid = "actions-row";
  actionsRow.setAttribute("role", "group");
  actionsRow.setAttribute("aria-label", "Actions");

  const undoButton = document.createElement("button");
  undoButton.type = "button";
  undoButton.className = "tool-btn action-btn undo-btn";
  undoButton.dataset.action = "undo";
  undoButton.setAttribute("aria-label", "Undo");
  undoButton.disabled = true;
  undoButton.append(createUndoIcon());
  undoButton.addEventListener("click", () => {
    if (!canAct()) return;
    canvas.undo();
  });

  const redoButton = document.createElement("button");
  redoButton.type = "button";
  redoButton.className = "tool-btn action-btn redo-btn";
  redoButton.dataset.action = "redo";
  redoButton.setAttribute("aria-label", "Put back");
  redoButton.disabled = true;
  redoButton.append(createRedoIcon());
  redoButton.addEventListener("click", () => {
    if (!canAct()) return;
    canvas.redo();
  });

  const clearButton = document.createElement("button");
  clearButton.type = "button";
  clearButton.className = "tool-btn clear-btn";
  const clearLabel = document.createElement("span");
  clearLabel.className = "btn-label";
  clearLabel.textContent = "Clear";
  clearButton.append(createClearIcon(), clearLabel);
  clearButton.addEventListener("click", () => {
    if (!canAct()) return;
    canvas.clear();
  });

  const syncState = (locked: boolean): void => {
    clearButton.disabled = locked;
    undoButton.disabled = locked || !canvas.canUndo();
    redoButton.disabled = locked || !canvas.canRedo();
  };

  window.addEventListener("keydown", (event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) {
      return;
    }
    if (event.key.toLowerCase() !== "z") {
      return;
    }
    if (!canvas.isEnabled()) {
      return;
    }
    event.preventDefault();
    if (event.shiftKey) {
      if (canvas.canRedo() && canAct()) {
        canvas.redo();
      }
    } else if (canvas.canUndo() && canAct()) {
      canvas.undo();
    }
  });

  actionsRow.append(undoButton, redoButton, clearButton);
  toolbar.append(swatchGroup, toolsGroup, brushGroup);
  panel.append(toolbar, actionsRow);
  syncState(false);

  return {
    panel,
    toolbar,
    toolsGroup,
    actionsRow,
    undoButton,
    redoButton,
    clearButton,
    syncState,
  };
}
