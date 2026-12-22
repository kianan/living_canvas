import { defineConfig } from "vite";
import { fakeApiPlugin } from "./server/fakeApi.js";

function resolveHtml(relativePath: string): string {
  const pathname = decodeURIComponent(
    new URL(relativePath, import.meta.url).pathname,
  );
  return pathname.replace(/^\/([A-Za-z]:\/)/, "$1");
}

export default defineConfig({
  plugins: [fakeApiPlugin()],
  // Vercel's Supabase integration adds public values under NEXT_PUBLIC_SUPABASE_*.
  // Everything matching these prefixes ends up in the page: never add a secret's prefix.
  envPrefix: ["VITE_", "NEXT_PUBLIC_SUPABASE_"],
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
