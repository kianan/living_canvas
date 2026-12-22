import "./style.css";
import { getPageMeta } from "../shared/pages";
import { readSessionIdFromSearch } from "../shared/session";
import { isTestMode, registerTestHooks } from "../shared/testHooks";
import { loadTheme } from "../shared/theme";
import { getTransport } from "../shared/transport";
import type { ThemeManifest } from "../shared/types";
import { ColoringCanvas } from "./canvas/ColoringCanvas";
import { createSendFlow, type SendFlow } from "./sendFlow";
import { loadTemplateSvg } from "./template";
import { buildToolbar, type BuiltToolbar } from "./toolbar";

const SCAN_MESSAGE_TEXT = "Scan the QR code on the big screen to start";
const TEMPLATE_ERROR_TEXT =
  "Could not load the drawing template. Please try again.";
const GUARDED_EVENTS = [
  "gesturestart",
  "gesturechange",
  "gestureend",
  "dblclick",
  "contextmenu",
] as const;

function box(className: string, ...children: Node[]): HTMLDivElement {
  const el = document.createElement("div");
  el.className = className;
  el.append(...children);
  return el;
}

function installTouchGuards(): void {
  const prevent = (event: Event): void => {
    if (event.cancelable) event.preventDefault();
  };
  const opts: AddEventListenerOptions = { passive: false, capture: true };
  for (const type of GUARDED_EVENTS) window.addEventListener(type, prevent, opts);
}

function initHeader(app: HTMLElement, headingText: string): HTMLElement {
  let header = app.querySelector<HTMLElement>(".color-header");
  if (!header) {
    header = document.createElement("header");
    header.className = "color-header";
    app.prepend(header);
  }
  const heading = document.querySelector("h1") ?? document.createElement("h1");
  heading.textContent = headingText;
  if (heading.parentElement !== header) header.prepend(heading);

  let themeTitle = document.querySelector<HTMLElement>(
    '[data-testid="theme-title"]',
  );
  if (!themeTitle) {
    themeTitle = document.createElement("p");
    themeTitle.dataset.testid = "theme-title";
  }
  if (themeTitle.parentElement !== header) header.append(themeTitle);
  return themeTitle;
}

function showStatus(app: HTMLElement, testId: string, text: string): void {
  let el = document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  if (!el) {
    el = document.createElement("p");
    el.dataset.testid = testId;
    app.append(el);
  }
  el.className = "status-message";
  el.textContent = text;
}

async function initColorPage(
  app: HTMLElement,
  themeTitle: HTMLElement,
  sessionId: string | null,
): Promise<void> {
  let theme: ThemeManifest;
  try {
    theme = await loadTheme("aquarium");
    themeTitle.textContent = theme.title;
  } catch {
    themeTitle.textContent = "Could not load the theme";
    if (sessionId !== null) showStatus(app, "template-error", TEMPLATE_ERROR_TEXT);
    return;
  }

  if (sessionId === null) return;
  const templateId = theme.templates[0];
  if (!templateId) {
    showStatus(app, "template-error", TEMPLATE_ERROR_TEXT);
    return;
  }

  try {
    const svgString = await loadTemplateSvg(theme.name, templateId);
    const canvasSurface = box("canvas-surface");
    let sendFlow: SendFlow | null = null;
    let toolbar: BuiltToolbar | null = null;
    const canvas = new ColoringCanvas(svgString, canvasSurface, {
      onChange: () => {
        sendFlow?.syncCanvasState();
        toolbar?.syncState(sendFlow?.isLocked() ?? false);
      },
    });
    toolbar = buildToolbar(canvas, {
      canAct: () => {
        if (sendFlow?.isLocked()) return false;
        sendFlow?.clearError();
        return true;
      },
    });
    await canvas.ready;
    canvasSurface.dataset.testid = "canvas";

    const workspace = document.createElement("section");
    workspace.className = "color-workspace";
    workspace.setAttribute("aria-label", "Coloring workspace");
    sendFlow = createSendFlow({
      canvas,
      sessionId,
      templateId,
      workspace,
      onLockChange: (locked) => toolbar?.syncState(locked),
    });

    workspace.append(
      box("canvas-slot", box("canvas-frame", canvasSurface)),
      box("controls-panel", toolbar.panel, sendFlow.sendPanel),
    );
    app.append(workspace);

    let activeCanvas = canvas;
    registerTestHooks({
      canvas: activeCanvas,
      loadTemplate: async (nextTemplateId: string): Promise<void> => {
        const nextSvg = await loadTemplateSvg(theme.name, nextTemplateId);
        activeCanvas.destroy();
        const nextCanvas = new ColoringCanvas(nextSvg, canvasSurface);
        await nextCanvas.ready;
        activeCanvas = nextCanvas;
        registerTestHooks({ canvas: nextCanvas });
      },
    });
  } catch {
    showStatus(app, "template-error", TEMPLATE_ERROR_TEXT);
  }
}

installTouchGuards();
const page = getPageMeta("color");
document.title = page.title;
const app = document.querySelector<HTMLElement>("#app") ?? document.body;
const themeTitle = initHeader(app, page.heading);
const sessionId = readSessionIdFromSearch(window.location.search);

if (sessionId === null) showStatus(app, "scan-message", SCAN_MESSAGE_TEXT);
else document.querySelector('[data-testid="scan-message"]')?.remove();

if (isTestMode()) registerTestHooks({ transport: getTransport() });
void initColorPage(app, themeTitle, sessionId);
