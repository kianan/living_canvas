import "./style.css";
import { getPageMeta } from "../shared/pages";
import { readSessionIdFromSearch } from "../shared/session";
import { isTestMode, registerTestHooks } from "../shared/testHooks";
import { loadTheme } from "../shared/theme";
import { getTransport } from "../shared/transport";
import type { ThemeManifest } from "../shared/types";
import { ColoringCanvas } from "./canvas/ColoringCanvas";
import {
  createDraftAutoSaver,
  DraftStore,
  type DraftAutoSaver,
} from "./drafts";
import { createFishChooser } from "./fishChooser";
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
  const header =
    app.querySelector<HTMLElement>(".color-header") ??
    document.createElement("header");
  header.className = "color-header";
  if (header.parentElement !== app) app.prepend(header);

  const heading = document.querySelector("h1") ?? document.createElement("h1");
  heading.textContent = headingText;
  if (heading.parentElement !== header) header.prepend(heading);

  const themeTitle =
    document.querySelector<HTMLElement>('[data-testid="theme-title"]') ??
    document.createElement("p");
  themeTitle.dataset.testid = "theme-title";
  if (themeTitle.parentElement !== header) header.append(themeTitle);
  return themeTitle;
}

function showStatus(app: HTMLElement, testId: string, text: string): void {
  const el =
    document.querySelector<HTMLElement>(`[data-testid="${testId}"]`) ??
    document.createElement("p");
  el.dataset.testid = testId;
  el.className = "status-message";
  el.textContent = text;
  if (!el.parentElement) app.append(el);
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
  const firstTemplateId = theme.templates[0];
  if (!firstTemplateId) {
    showStatus(app, "template-error", TEMPLATE_ERROR_TEXT);
    return;
  }

  try {
    const draftStore = new DraftStore();
    await draftStore.pruneOldDrafts();
    const tankDrafts = await draftStore.loadTankDrafts(sessionId);

    let initialTemplateId = firstTemplateId;
    let svgString: string;
    const rememberedId = tankDrafts.activeTemplateId;
    if (rememberedId && theme.templates.includes(rememberedId)) {
      try {
        svgString = await loadTemplateSvg(theme.name, rememberedId);
        initialTemplateId = rememberedId;
      } catch {
        svgString = await loadTemplateSvg(theme.name, firstTemplateId);
      }
    } else {
      svgString = await loadTemplateSvg(theme.name, firstTemplateId);
    }

    const canvasSurface = box("canvas-surface");
    let sendFlow: SendFlow | null = null;
    let toolbar: BuiltToolbar | null = null;
    let autoSaver: DraftAutoSaver | null = null;
    const syncUi = (): void => {
      sendFlow?.syncCanvasState();
      toolbar?.syncState(sendFlow?.isLocked() ?? false);
    };
    const canvas = new ColoringCanvas(svgString, canvasSurface, {
      onChange: syncUi,
      onStrokeStart: () => {
        autoSaver?.onStrokeStart();
      },
      onStrokeEnd: () => {
        autoSaver?.onStrokeEnd();
      },
      onPaintCommit: () => {
        autoSaver?.onPaintCommit();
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

    const initialDraft = tankDrafts.drafts.find(
      (draft) => draft.templateId === initialTemplateId,
    );
    if (initialDraft) {
      await canvas.restorePaintPng(initialDraft.png);
    }

    canvasSurface.dataset.testid = "canvas";

    const workspace = document.createElement("section");
    workspace.className = "color-workspace";
    workspace.setAttribute("aria-label", "Coloring workspace");

    const canvasArea = box(
      "canvas-area",
      box("canvas-slot", box("canvas-frame", canvasSurface)),
    );
    const fishChooser = createFishChooser({
      app,
      canvasArea,
      canvasSurface,
      canvas,
      themeName: theme.name,
      initialTemplateId,
      initialSvgString: svgString,
      allTemplateIds: theme.templates,
      restoredDrafts: tankDrafts.drafts,
      isLocked: () => sendFlow?.isLocked() ?? false,
      onBeforeSwitch: async () => {
        sendFlow?.clearError();
        await autoSaver?.flushAsync();
      },
      onAfterSwitch: (nextTemplateId) => {
        autoSaver?.onTemplateChanged(nextTemplateId);
        syncUi();
      },
    });
    if (fishChooser.button) canvasArea.prepend(fishChooser.button);

    autoSaver = createDraftAutoSaver({
      store: draftStore,
      sessionId,
      isStrokeInProgress: () => canvas.isStrokeInProgress(),
      isLocked: () => sendFlow?.isLocked() ?? false,
      isEmpty: () => canvas.isEmpty(),
      getFishInfo: () => ({
        templateId: fishChooser.getCurrentTemplateId(),
        drawingId: fishChooser.getCurrentDrawingId(),
      }),
      exportPaintPng: () => canvas.exportPaintPng(),
      exportPaintPngSync: () => canvas.exportPaintPngSync(),
    });
    for (const draft of tankDrafts.drafts) {
      autoSaver.markRestored(draft.templateId);
    }
    autoSaver.attachLifecycleListeners();

    sendFlow = createSendFlow({
      canvas,
      sessionId,
      getFishInfo: () => ({
        templateId: fishChooser.getCurrentTemplateId(),
        drawingId: fishChooser.getCurrentDrawingId(),
      }),
      workspace,
      onLockChange: (locked) => {
        toolbar?.syncState(locked);
        fishChooser.syncLocked(locked);
      },
      onBeforeSend: async () => {
        await autoSaver?.ensureSavedBeforeSend();
      },
      onSent: async (info) => {
        await autoSaver?.markSent(info.templateId);
      },
      onColorAnother: (sentId) => {
        fishChooser.resetSentFish(sentId);
        fishChooser.openAfterSend();
      },
    });
    syncUi();

    workspace.append(
      canvasArea,
      box("controls-panel", toolbar.panel, sendFlow.sendPanel),
    );
    app.append(workspace);

    registerTestHooks({
      canvas,
      loadTemplate: (nextId: string) => fishChooser.loadTemplateById(nextId),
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
