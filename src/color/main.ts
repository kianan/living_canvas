import "./style.css";
import { getPageMeta } from "../shared/pages";
import { readSessionIdFromSearch } from "../shared/session";
import { isTestMode, registerTestHooks } from "../shared/testHooks";
import { loadTheme } from "../shared/theme";
import { getTransport } from "../shared/transport";
import type { ThemeManifest } from "../shared/types";
import { ColoringCanvas } from "./canvas/ColoringCanvas";
import { loadTemplateSvg } from "./template";

const SCAN_MESSAGE_TEXT = "Scan the QR code on the big screen to start";
const TEMPLATE_ERROR_TEXT =
  "Could not load the drawing template. Please try again.";

interface ColorSwatch {
  readonly name: string;
  readonly hex: string;
}

interface BrushOption {
  readonly label: string;
  readonly size: number;
  readonly previewPx: number;
}

const COLOR_SWATCHES: readonly ColorSwatch[] = [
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

const BRUSH_OPTIONS: readonly BrushOption[] = [
  { label: "Small brush", size: 16, previewPx: 10 },
  { label: "Medium brush", size: 36, previewPx: 18 },
  { label: "Large brush", size: 64, previewPx: 28 },
];

const INITIAL_COLOR_INDEX = 0;
const INITIAL_BRUSH_INDEX = 1;

const page = getPageMeta("color");
const app = document.querySelector<HTMLElement>("#app") ?? document.body;

let header = app.querySelector<HTMLElement>(".color-header");
if (!header) {
  header = document.createElement("header");
  header.className = "color-header";
  app.prepend(header);
}

const heading = document.querySelector("h1");
if (heading) {
  heading.textContent = page.heading;
  if (heading.parentElement !== header) {
    header.prepend(heading);
  }
} else {
  const h1 = document.createElement("h1");
  h1.textContent = page.heading;
  header.prepend(h1);
}

document.title = page.title;

let themeTitle = document.querySelector<HTMLElement>(
  '[data-testid="theme-title"]',
);
if (!themeTitle) {
  themeTitle = document.createElement("p");
  themeTitle.dataset.testid = "theme-title";
  header.append(themeTitle);
} else if (themeTitle.parentElement !== header) {
  header.append(themeTitle);
}

function showStatusMessage(testId: string, text: string): HTMLElement {
  let el = document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  if (!el) {
    el = document.createElement("p");
    el.dataset.testid = testId;
    app.append(el);
  }
  el.className = "status-message";
  el.textContent = text;
  return el;
}

function buildToolbar(canvas: ColoringCanvas): HTMLElement {
  const toolbar = document.createElement("aside");
  toolbar.className = "toolbar";
  toolbar.dataset.testid = "toolbar";
  toolbar.setAttribute("aria-label", "Coloring tools");

  const swatchGroup = document.createElement("div");
  swatchGroup.className = "swatch-group";
  swatchGroup.setAttribute("role", "group");
  swatchGroup.setAttribute("aria-label", "Colors");

  const swatchButtons: HTMLButtonElement[] = [];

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
      for (const other of swatchButtons) {
        other.setAttribute("aria-pressed", other === button ? "true" : "false");
      }
    });

    swatchButtons.push(button);
    swatchGroup.append(button);
  }

  const actionRow = document.createElement("div");
  actionRow.className = "action-row";

  const brushGroup = document.createElement("div");
  brushGroup.className = "brush-group";
  brushGroup.setAttribute("role", "group");
  brushGroup.setAttribute("aria-label", "Brush sizes");

  const brushButtons: HTMLButtonElement[] = [];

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
    dot.setAttribute("aria-hidden", "true");
    button.append(dot);

    button.addEventListener("click", () => {
      canvas.setBrushSize(option.size);
      for (const other of brushButtons) {
        other.setAttribute("aria-pressed", other === button ? "true" : "false");
      }
    });

    brushButtons.push(button);
    brushGroup.append(button);
  }

  const clearButton = document.createElement("button");
  clearButton.type = "button";
  clearButton.className = "tool-btn clear-btn";
  clearButton.textContent = "Clear";
  clearButton.addEventListener("click", () => {
    canvas.clear();
  });

  actionRow.append(brushGroup, clearButton);
  toolbar.append(swatchGroup, actionRow);
  return toolbar;
}

async function initColorPage(
  targetThemeTitle: HTMLElement,
  sessionId: string | null,
): Promise<void> {
  let theme: ThemeManifest;
  try {
    theme = await loadTheme("aquarium");
    targetThemeTitle.textContent = theme.title;
  } catch {
    targetThemeTitle.textContent = "Could not load the theme";
    if (sessionId !== null) {
      showStatusMessage("template-error", TEMPLATE_ERROR_TEXT);
    }
    return;
  }

  if (sessionId === null) {
    return;
  }

  const firstTemplateId = theme.templates[0];
  if (!firstTemplateId) {
    showStatusMessage("template-error", TEMPLATE_ERROR_TEXT);
    return;
  }

  try {
    const svgString = await loadTemplateSvg(theme.name, firstTemplateId);
    const canvasSurface = document.createElement("div");
    canvasSurface.className = "canvas-surface";

    const canvas = new ColoringCanvas(svgString, canvasSurface);
    canvas.setColor(COLOR_SWATCHES[INITIAL_COLOR_INDEX].hex);
    canvas.setBrushSize(BRUSH_OPTIONS[INITIAL_BRUSH_INDEX].size);
    await canvas.ready;

    canvasSurface.dataset.testid = "canvas";

    const canvasFrame = document.createElement("div");
    canvasFrame.className = "canvas-frame";
    canvasFrame.append(canvasSurface);

    const workspace = document.createElement("section");
    workspace.className = "color-workspace";
    workspace.setAttribute("aria-label", "Coloring workspace");
    workspace.append(canvasFrame, buildToolbar(canvas));

    app.append(workspace);
    registerTestHooks({ canvas });
  } catch {
    showStatusMessage("template-error", TEMPLATE_ERROR_TEXT);
  }
}

const sessionId = readSessionIdFromSearch(window.location.search);
const existingScanMessage = document.querySelector<HTMLElement>(
  '[data-testid="scan-message"]',
);

if (sessionId === null) {
  showStatusMessage("scan-message", SCAN_MESSAGE_TEXT);
} else {
  existingScanMessage?.remove();
}

if (isTestMode()) {
  registerTestHooks({ transport: getTransport() });
}

void initColorPage(themeTitle, sessionId);
