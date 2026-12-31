import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  testMatch: "*.spec.js",
  use: { offline: true },
  timeout: 45000,
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "webkit", testIgnore: "**/timeout.spec.js", use: { browserName: "webkit" } },
  ],
});
