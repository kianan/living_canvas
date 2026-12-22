import { getPageMeta } from "../shared/pages";
import { readSessionIdFromSearch } from "../shared/session";
import { loadTheme } from "../shared/theme";

const SCAN_MESSAGE_TEXT = "Scan the QR code on the big screen to start";

const page = getPageMeta("color");
const app = document.querySelector<HTMLElement>("#app") ?? document.body;

const heading = document.querySelector("h1");
if (heading) {
  heading.textContent = page.heading;
} else {
  const h1 = document.createElement("h1");
  h1.textContent = page.heading;
  app.prepend(h1);
}

document.title = page.title;

let themeTitle = document.querySelector<HTMLElement>(
  '[data-testid="theme-title"]',
);
if (!themeTitle) {
  themeTitle = document.createElement("p");
  themeTitle.dataset.testid = "theme-title";
  app.append(themeTitle);
}

async function initTheme(target: HTMLElement): Promise<void> {
  try {
    const theme = await loadTheme("aquarium");
    target.textContent = theme.title;
  } catch {
    target.textContent = "Could not load the theme";
  }
}

void initTheme(themeTitle);

const sessionId = readSessionIdFromSearch(window.location.search);
const existingScanMessage = document.querySelector<HTMLElement>(
  '[data-testid="scan-message"]',
);

if (sessionId === null) {
  if (existingScanMessage) {
    existingScanMessage.textContent = SCAN_MESSAGE_TEXT;
  } else {
    const scanMessage = document.createElement("p");
    scanMessage.dataset.testid = "scan-message";
    scanMessage.textContent = SCAN_MESSAGE_TEXT;
    app.append(scanMessage);
  }
} else {
  existingScanMessage?.remove();
}
