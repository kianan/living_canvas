import {
  isFullscreen,
  toggleFullscreen,
  type FullscreenDocumentLike,
} from "./pointerHide";

export function fullscreenLabel(isOn: boolean): string {
  return isOn ? "Exit full screen" : "Full screen";
}

export function createFullscreenButton(onToggle: () => void): {
  button: HTMLButtonElement;
  dispose(): void;
} | null {
  const doc: Document & FullscreenDocumentLike = document;
  if (!doc.fullscreenEnabled && !doc.webkitFullscreenEnabled) {
    return null;
  }

  const button = doc.createElement("button");
  button.type = "button";
  button.className = "settings-fullscreen-button";
  button.dataset.testid = "fullscreen";

  const syncLabel = (): void => {
    button.textContent = fullscreenLabel(isFullscreen(doc));
  };
  const handleClick = (): void => {
    void toggleFullscreen(doc);
    onToggle();
  };

  syncLabel();
  button.addEventListener("click", handleClick);
  doc.addEventListener("fullscreenchange", syncLabel);
  doc.addEventListener("webkitfullscreenchange", syncLabel);

  return {
    button,
    dispose(): void {
      button.removeEventListener("click", handleClick);
      doc.removeEventListener("fullscreenchange", syncLabel);
      doc.removeEventListener("webkitfullscreenchange", syncLabel);
    },
  };
}
