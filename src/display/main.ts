import { getPageMeta } from "../shared/pages";

const page = getPageMeta("display");

const heading = document.querySelector("h1");
if (heading) {
  heading.textContent = page.heading;
} else {
  const h1 = document.createElement("h1");
  h1.textContent = page.heading;
  (document.querySelector("#app") ?? document.body).prepend(h1);
}

document.title = page.title;
