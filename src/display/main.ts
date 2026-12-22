import { getPageMeta } from "../shared/pages";
import { loadTheme } from "../shared/theme";

const page = getPageMeta("display");
const app = document.querySelector("#app") ?? document.body;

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
