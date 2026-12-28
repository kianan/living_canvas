import { CloudTransportError } from "../shared/transports/cloud";
import { cleanName } from "../shared/animalName";
import { getTransport } from "../shared/transport";
import type { ColoringCanvas } from "./canvas/ColoringCanvas";
import { createBubbleIcon, createSendIcon } from "./icons";
import { resolveSentMessage } from "./sentMessage";

const SEND_BUTTON_TEXT = "Send to aquarium";
const COLOR_ANOTHER_TEXT = "Color another";
const SEND_ERROR_TEXT = "Oops, try again";
const GOODBYE_REDUCED_DURATION_MS = 2_500;
const GOODBYE_FALLBACK_DURATION_MS = 2_700;
const GOODBYE_BUBBLE_COUNT = 5;

type SendState = "idle" | "sending" | "sent";

export interface CurrentFishInfo {
  readonly templateId: string;
  readonly drawingId: string;
  readonly name?: string;
}

export interface SendFlowOptions {
  readonly canvas: ColoringCanvas;
  readonly sessionId: string;
  readonly getFishInfo: () => CurrentFishInfo;
  readonly workspace: HTMLElement;
  readonly sentMessages?: Readonly<Record<string, string>>;
  readonly onLockChange: (locked: boolean) => void;
  readonly onBeforeSend?: (info: CurrentFishInfo) => Promise<void> | void;
  readonly onSent?: (info: CurrentFishInfo) => Promise<void> | void;
  readonly onColorAnother?: (sentTemplateId: string) => void;
}

export interface SendFlow {
  readonly sendPanel: HTMLElement;
  isLocked(): boolean;
  clearError(): void;
  syncCanvasState(): void;
}

export function createSendFlow({
  canvas,
  sessionId,
  getFishInfo,
  workspace,
  sentMessages,
  onLockChange,
  onBeforeSend,
  onSent,
  onColorAnother,
}: SendFlowOptions): SendFlow {
  let sendState: SendState = "idle";
  let lastSentTemplateId: string | null = null;
  let activeErrorEl: HTMLElement | null = null;
  let activeSentOverlay: HTMLElement | null = null;
  let cleanupGoodbye: (() => void) | null = null;

  const sendButton = document.createElement("button");
  sendButton.type = "button";
  sendButton.className = "send-btn";
  sendButton.dataset.testid = "send";
  sendButton.disabled = true;

  const sendLabel = document.createElement("span");
  sendLabel.textContent = SEND_BUTTON_TEXT;
  sendButton.append(createSendIcon(), sendLabel);

  const sendPanel = document.createElement("div");
  sendPanel.className = "send-panel";
  sendPanel.append(sendButton);

  const clearError = (): void => {
    activeErrorEl?.remove();
    activeErrorEl = null;
  };

  const showSendError = (error: unknown): void => {
    if (!activeErrorEl) {
      activeErrorEl = document.createElement("p");
      activeErrorEl.className = "send-error";
      activeErrorEl.dataset.testid = "send-error";
      activeErrorEl.setAttribute("role", "alert");
      sendPanel.append(activeErrorEl);
    }
    if (
      error instanceof CloudTransportError &&
      error.code === "type_not_available"
    ) {
      activeErrorEl.textContent =
        "This animal can't swim here. Pick another one.";
      return;
    }
    activeErrorEl.textContent =
      error instanceof CloudTransportError && error.code === "tank_full"
        ? "This aquarium is full. Your picture is still here."
        : SEND_ERROR_TEXT;
  };

  const updateControls = (): void => {
    const locked = sendState !== "idle";
    canvas.setEnabled(!locked);
    onLockChange(locked);
    sendButton.disabled = locked || canvas.isEmpty();
    if (sendState === "sending") {
      sendButton.setAttribute("aria-busy", "true");
    } else {
      sendButton.removeAttribute("aria-busy");
    }
  };

  const handleColorAnother = (): void => {
    const sentTemplateId = lastSentTemplateId;
    lastSentTemplateId = null;
    cleanupGoodbye?.();
    cleanupGoodbye = null;
    activeSentOverlay?.remove();
    activeSentOverlay = null;
    clearError();
    canvas.clear();
    canvas.resetHistory();
    sendState = "idle";
    updateControls();
    if (sentTemplateId !== null) {
      onColorAnother?.(sentTemplateId);
    }
  };

  const showSentOverlay = (
    exportedPng: Blob,
    sentTemplateId: string,
    sentName?: string,
  ): void => {
    cleanupGoodbye?.();
    cleanupGoodbye = null;
    activeSentOverlay?.remove();

    const overlay = document.createElement("div");
    overlay.className = "sent-overlay is-goodbye";

    const goodbyeUrl = URL.createObjectURL(exportedPng);

    const goodbyeStage = document.createElement("div");
    goodbyeStage.className = "goodbye-stage";
    goodbyeStage.dataset.testid = "goodbye";
    goodbyeStage.setAttribute("aria-hidden", "true");

    const bubbles = document.createElement("div");
    bubbles.className = "goodbye-bubbles";
    for (let i = 1; i <= GOODBYE_BUBBLE_COUNT; i += 1) {
      const bubble = document.createElement("span");
      bubble.className = `goodbye-bubble goodbye-bubble--${i}`;
      bubble.append(createBubbleIcon());
      bubbles.append(bubble);
    }

    const fishTrack = document.createElement("div");
    fishTrack.className = "goodbye-fish-track";

    const fishImg = document.createElement("img");
    fishImg.className = "goodbye-fish";
    fishImg.dataset.testid = "goodbye-fish";
    fishImg.src = goodbyeUrl;
    fishImg.alt = "";
    fishImg.draggable = false;

    fishTrack.append(fishImg);
    if (sentName !== undefined) {
      const nameEl = document.createElement("p");
      nameEl.className = "goodbye-name";
      nameEl.dataset.testid = "goodbye-name";
      nameEl.textContent = sentName;
      fishTrack.append(nameEl);
    }
    goodbyeStage.append(bubbles, fishTrack);

    const card = document.createElement("div");
    card.className = "sent-card";

    const message = document.createElement("p");
    message.className = "sent-message";
    message.dataset.testid = "sent";
    message.textContent = resolveSentMessage(sentTemplateId, sentMessages);

    const colorAnotherButton = document.createElement("button");
    colorAnotherButton.type = "button";
    colorAnotherButton.className = "color-another-btn";
    colorAnotherButton.textContent = COLOR_ANOTHER_TEXT;
    colorAnotherButton.addEventListener("click", handleColorAnother);

    card.append(message, colorAnotherButton);
    overlay.append(goodbyeStage, card);
    workspace.append(overlay);
    activeSentOverlay = overlay;

    let cleaned = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const finishGoodbye = (): void => {
      if (cleaned) {
        return;
      }
      cleaned = true;
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      fishTrack.removeEventListener("animationend", handleAnimationEnd);
      goodbyeStage.remove();
      overlay.classList.remove("is-goodbye");
      URL.revokeObjectURL(goodbyeUrl);
      if (cleanupGoodbye === finishGoodbye) {
        cleanupGoodbye = null;
      }
    };

    const handleAnimationEnd = (event: AnimationEvent): void => {
      if (event.target === fishTrack) {
        finishGoodbye();
      }
    };

    fishTrack.addEventListener("animationend", handleAnimationEnd);

    const reducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    timerId = setTimeout(
      finishGoodbye,
      reducedMotion
        ? GOODBYE_REDUCED_DURATION_MS
        : GOODBYE_FALLBACK_DURATION_MS,
    );
    cleanupGoodbye = finishGoodbye;
  };

  const handleSend = async (): Promise<void> => {
    if (sendState !== "idle" || canvas.isEmpty()) {
      return;
    }

    const info = getFishInfo();
    const { templateId, drawingId } = info;
    const cleanedName = cleanName(info.name);
    sendState = "sending";
    clearError();
    updateControls();

    try {
      await onBeforeSend?.(info);
    } catch {
      // Draft persistence is best-effort; never block sending.
    }

    let png: Blob;
    try {
      png = await canvas.exportPng();
      const transport = getTransport();
      await transport.submit(sessionId, png, {
        id: drawingId,
        templateId,
        ...(cleanedName !== undefined ? { name: cleanedName } : {}),
      });
    } catch (error) {
      sendState = "idle";
      showSendError(error);
      updateControls();
      return;
    }

    try {
      await onSent?.(info);
    } catch {
      // Draft cleanup is best-effort.
    }

    lastSentTemplateId = templateId;
    sendState = "sent";
    updateControls();
    showSentOverlay(png, templateId, cleanedName);
  };

  sendButton.addEventListener("click", () => {
    void handleSend();
  });

  return {
    sendPanel,
    isLocked: () => sendState !== "idle",
    clearError,
    syncCanvasState: () => {
      if (sendState === "idle") {
        sendButton.disabled = canvas.isEmpty();
      }
    },
  };
}
