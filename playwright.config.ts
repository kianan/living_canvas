import { defineConfig, devices } from "@playwright/test";

const BASE_URL = "http://localhost:4273";

export default defineConfig({
  testDir: "e2e",
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: BASE_URL,
    trace: "off",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "ipad",
      use: { ...devices["iPad Pro 11"] },
    },
  ],
  webServer: {
    command: "npm run build && npm run preview -- --port 4273 --strictPort",
    url: BASE_URL,
    reuseExistingServer: false,
  },
});
