import type { ColoringCanvas } from "./canvas/ColoringCanvas";
import { createBrushIcon, createClearIcon } from "./icons";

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
  readonly clearButton: HTMLButtonElement;
}

export function buildToolbar(
  canvas: ColoringCanvas,
  onClearClick: () => void,
): BuiltToolbar {
  canvas.setColor(INITIAL_COLOR);
  canvas.setBrushSize(INITIAL_BRUSH_SIZE);

  const panel = document.createElement("aside");
  panel.className = "toolbar-panel";
  panel.setAttribute("aria-label", "Coloring controls");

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
    });

    swatchButtons.push(button);
    swatchGroup.append(button);
  }

  const brushToolButton = document.createElement("button");
  brushToolButton.type = "button";
  brushToolButton.className = "tool-btn tool-mode-btn";
  brushToolButton.dataset.tool = "brush";
  brushToolButton.setAttribute("aria-label", "Brush");
  brushToolButton.setAttribute("aria-pressed", "true");
  brushToolButton.append(createBrushIcon());
  brushToolButton.addEventListener("click", () => {
    brushToolButton.setAttribute("aria-pressed", "true");
  });
  toolsGroup.append(brushToolButton);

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

  const clearButton = document.createElement("button");
  clearButton.type = "button";
  clearButton.className = "tool-btn clear-btn";
  const clearLabel = document.createElement("span");
  clearLabel.className = "btn-label";
  clearLabel.textContent = "Clear";
  clearButton.append(createClearIcon(), clearLabel);
  clearButton.addEventListener("click", () => {
    onClearClick();
  });

  actionsRow.append(clearButton);
  toolbar.append(swatchGroup, toolsGroup, brushGroup);
  panel.append(toolbar, actionsRow);

  return { panel, toolbar, toolsGroup, actionsRow, clearButton };
}
