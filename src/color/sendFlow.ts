import { newId } from "../shared/id";
import { getTransport } from "../shared/transport";
import type { ColoringCanvas } from "./canvas/ColoringCanvas";
import { createSendIcon } from "./icons";

const SEND_BUTTON_TEXT = "Send to aquarium";
const SENT_MESSAGE_TEXT = "Your fish is swimming! 🐟";
const COLOR_ANOTHER_TEXT = "Color another";
const SEND_ERROR_TEXT = "Oops, try again";

type SendState = "idle" | "sending" | "sent";

export interface SendFlowOptions {
  readonly canvas: ColoringCanvas;
  readonly sessionId: string;
  readonly templateId: string;
  readonly workspace: HTMLElement;
  readonly onLockChange: (locked: boolean) => void;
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
  templateId,
  workspace,
  onLockChange,
}: SendFlowOptions): SendFlow {
  let sendState: SendState = "idle";
  let drawingId = newId();
  let activeErrorEl: HTMLElement | null = null;
  let activeSentOverlay: HTMLElement | null = null;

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

  const showSendError = (): void => {
    if (!activeErrorEl) {
      activeErrorEl = document.createElement("p");
      activeErrorEl.className = "send-error";
      activeErrorEl.dataset.testid = "send-error";
      activeErrorEl.setAttribute("role", "alert");
      sendPanel.append(activeErrorEl);
    }
    activeErrorEl.textContent = SEND_ERROR_TEXT;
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
    activeSentOverlay?.remove();
    activeSentOverlay = null;
    clearError();
    drawingId = newId();
    sendState = "idle";
    canvas.clear();
    canvas.resetHistory();
    updateControls();
  };

  const showSentOverlay = (): void => {
    activeSentOverlay?.remove();
    const overlay = document.createElement("div");
    overlay.className = "sent-overlay";

    const card = document.createElement("div");
    card.className = "sent-card";

    const message = document.createElement("p");
    message.className = "sent-message";
    message.dataset.testid = "sent";
    message.textContent = SENT_MESSAGE_TEXT;

    const colorAnotherButton = document.createElement("button");
    colorAnotherButton.type = "button";
    colorAnotherButton.className = "color-another-btn";
    colorAnotherButton.textContent = COLOR_ANOTHER_TEXT;
    colorAnotherButton.addEventListener("click", handleColorAnother);

    card.append(message, colorAnotherButton);
    overlay.append(card);
    workspace.append(overlay);
    activeSentOverlay = overlay;
  };

  const handleSend = async (): Promise<void> => {
    if (sendState !== "idle" || canvas.isEmpty()) {
      return;
    }

    sendState = "sending";
    clearError();
    updateControls();

    try {
      const png = await canvas.exportPng();
      const transport = getTransport();
      await transport.submit(sessionId, png, {
        id: drawingId,
        templateId,
      });
    } catch {
      sendState = "idle";
      showSendError();
      updateControls();
      return;
    }

    sendState = "sent";
    updateControls();
    showSentOverlay();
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
