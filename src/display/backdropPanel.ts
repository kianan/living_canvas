import type { Backdrop } from "../shared/types";
import { backdropUrl, nextBackdrop } from "./backdrop";

export function createBackdropPanel(
  gear: HTMLButtonElement,
  theme: string,
  list: Backdrop[],
  initial: Backdrop,
  onChoose: (item: Backdrop) => void,
  onOpenChange: (open: boolean) => void,
) {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.testid = "backdrop-button";
  button.className = "settings-button backdrop-button";
  button.setAttribute("aria-label", "Backdrop");
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-controls", "backdrop-panel");
  button.innerHTML = `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
    <rect x="2" y="3" width="20" height="18" rx="3"/>
    <circle cx="8" cy="9" r="2"/>
    <path d="m3 18 5-4 3 2 5-6 6 7"/>
  </svg>`;

  const panel = document.createElement("div");
  panel.id = panel.dataset.testid = "backdrop-panel";
  panel.className = "backdrop-panel";
  panel.setAttribute("role", "group");
  panel.setAttribute("aria-label", "Backdrop");
  panel.hidden = true;
  gear.before(button, panel);

  let current = initial;
  const choices: HTMLButtonElement[] = [];
  function markSelection() {
    choices.forEach((choice, i) => {
      choice.setAttribute("aria-pressed", String(list[i] === current));
    });
  }
  function choose(item: Backdrop) {
    current = item;
    markSelection();
    onChoose(item);
  }
  function addChoice(item: Backdrop) {
    const choice = document.createElement("button");
    choice.type = "button";
    const preview = document.createElement("span");
    preview.style.background = `linear-gradient(${item.top}, ${item.bottom})`;
    if (item.image) {
      const img = new Image();
      img.alt = "";
      img.onerror = () => img.remove();
      img.src = backdropUrl(theme, item.image);
      preview.append(img);
    }
    choice.append(preview, item.name);
    choice.onclick = () => {
      choice.focus();
      choose(item);
    };
    choices.push(choice);
    panel.append(choice);
  }

  function close() {
    if (panel.hidden) return;
    panel.hidden = true;
    button.setAttribute("aria-expanded", "false");
    onOpenChange(false);
  }
  button.onclick = () => {
    if (!panel.hidden) return close();
    if (!choices.length) list.forEach(addChoice);
    markSelection();
    panel.hidden = false;
    button.setAttribute("aria-expanded", "true");
    onOpenChange(true);
    choices[list.indexOf(current)].focus();
  };
  function outside(event: MouseEvent) {
    const target = event.target;
    if (
      target instanceof Node &&
      !button.contains(target) &&
      !panel.contains(target)
    )
      close();
  }
  function navigate(event: KeyboardEvent) {
    if (event.defaultPrevented) return;
    const focused = document.activeElement;
    if (panel.hidden) {
      if (focused === gear && event.key === "ArrowLeft") {
        event.preventDefault();
        button.focus();
      } else if (focused === button && event.key === "ArrowRight") {
        event.preventDefault();
        gear.focus();
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      button.focus();
      return;
    }
    const index = choices.findIndex((choice) => choice === focused);
    if (index < 0) return;
    const row = choices.length > 2 ? 2 : 1;
    const steps: Record<string, number> = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowDown: row,
      ArrowUp: -row,
      Tab: event.shiftKey ? -1 : 1,
    };
    const step = steps[event.key];
    if (step) {
      event.preventDefault();
      choices[(index + step + choices.length) % choices.length].focus();
    }
  }
  document.addEventListener("click", outside);
  window.addEventListener("keydown", navigate);
  return {
    button,
    close,
    isOpen: () => !panel.hidden,
    next() {
      const id = nextBackdrop(
        list.map((item) => item.id),
        current.id,
      );
      choose(list.find((item) => item.id === id)!);
      if (!panel.hidden) choices[list.indexOf(current)].focus();
    },
    dispose() {
      document.removeEventListener("click", outside);
      window.removeEventListener("keydown", navigate);
      panel.remove();
      button.remove();
    },
  };
}
