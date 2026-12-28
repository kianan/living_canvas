import { defineConfig } from "vite";
import aquarium from "./public/themes/aquarium/theme.json" with { type: "json" };
import { fakeApiPlugin } from "./server/fakeApi.js";

// Let the display resolve a saved id before the asynchronous theme request.
const gradients =
  aquarium.backdrops?.map(({ id, top, bottom }) => ({ id, top, bottom })) ?? [];

function resolveHtml(relativePath: string): string {
  const pathname = decodeURIComponent(
    new URL(relativePath, import.meta.url).pathname,
  );
  return pathname.replace(/^\/([A-Za-z]:\/)/, "$1");
}

export default defineConfig(({ command }) => ({
  plugins: [
    fakeApiPlugin(),
    {
      name: "display-backdrop-colors",
      transformIndexHtml(html) {
        return html.replace("__BACKDROP_COLORS__", () =>
          JSON.stringify(gradients).replaceAll("<", "\\u003c"),
        );
      },
    },
  ],
  define: {
    __LC_FAKE_API__: JSON.stringify(process.env.LC_FAKE_API === "1"),
    __LC_ANALYTICS_ENABLED__: JSON.stringify(
      command === "build" && process.env.VERCEL_ENV === "production",
    ),
  },
  // Vercel's Supabase integration adds public values under NEXT_PUBLIC_SUPABASE_*.
  // Everything matching these prefixes ends up in the page: never add a secret's prefix.
  envPrefix: ["VITE_", "NEXT_PUBLIC_SUPABASE_"],
  build: {
    rolldownOptions: {
      input: {
        main: resolveHtml("./index.html"),
        privacy: resolveHtml("./privacy/index.html"),
        color: resolveHtml("./color/index.html"),
        display: resolveHtml("./display/index.html"),
      },
    },
  },
}));
