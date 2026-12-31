import { test, expect } from "@playwright/test";

// Chromium supplies a synthetic device, never the host microphone.
test.use({
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
  viewport: { width: 320, height: 640 },
  hasTouch: true,
  isMobile: true,
});
test("microphone automatically stops and delivers a 30 second take", async ({ page }) => {
  await page.goto(new URL("../dist/index.html", import.meta.url).href);
  await page.tap("#record");
  await expect(page.locator("#stop")).toBeEnabled({ timeout: 6000 });
  await expect(page.locator("#editor")).toBeVisible({ timeout: 34000 });
  await expect(page.locator("#fileName")).toHaveText("Microphone recording");
  await expect(page.locator("#fileDetails")).toContainText(/0:(29|30)/);
  await page.selectOption("#length", { label: "Full clip" });
  await page.tap("#includeOpus");
  await page.tap("#begin");
  await expect(page.locator("#tracks button")).toHaveCount(4, { timeout: 8000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
