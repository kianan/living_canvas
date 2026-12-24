import { defineConfig, devices } from "@playwright/test";
import { patient, PATIENCE } from "./e2e/patience";

const BASE_URL = "http://localhost:4273";
const CLOUD_BASE_URL = "http://localhost:4274";

export default defineConfig({
  testDir: "e2e",
  timeout: patient(30_000),
  expect: { timeout: patient(5_000) },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: BASE_URL,
    trace: "off",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      testIgnore: "**/cloud/*.spec.ts",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "ipad",
      testIgnore: [
        "**/cloud/*.spec.ts",
        // The 3D display is slow without a graphics card, and an iPad is not
        // the projector: on GitHub these run in Chrome only.
        ...(PATIENCE > 1
          ? ["**/display*.spec.ts", "**/puffy-look.spec.ts", "**/water-scenery.spec.ts"]
          : []),
      ],
      use: {
        ...devices["iPad Pro 11"],
        // Four times fewer pixels to draw where there is no graphics card.
        ...(PATIENCE > 1 ? { deviceScaleFactor: 1 } : {}),
      },
    },
    {
      name: "cloud",
      testMatch: "**/cloud/*.spec.ts",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: CLOUD_BASE_URL,
      },
    },
  ],
  webServer: [
    {
      command: "npm run build && npm run preview -- --port 4273 --strictPort",
      url: BASE_URL,
      reuseExistingServer: false,
    },
    {
      command:
        "npm run build -- --outDir dist-cloud --bypass-lock && npm run preview -- --outDir dist-cloud --port 4274 --strictPort --bypass-lock",
      url: CLOUD_BASE_URL,
      reuseExistingServer: false,
      env: {
        VITE_TRANSPORT: "cloud",
        LC_FAKE_API: "1",
      },
    },
  ],
});
