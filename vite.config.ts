import { defineConfig } from "vite";

function resolveHtml(relativePath: string): string {
  const pathname = decodeURIComponent(
    new URL(relativePath, import.meta.url).pathname,
  );
  return pathname.replace(/^\/([A-Za-z]:\/)/, "$1");
}

export default defineConfig({
  build: {
    rolldownOptions: {
      input: {
        main: resolveHtml("./index.html"),
        color: resolveHtml("./color/index.html"),
        display: resolveHtml("./display/index.html"),
      },
    },
  },
});
