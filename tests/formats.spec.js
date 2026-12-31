import { test, expect } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { wav } from "./fixture.js";

test.beforeEach(async ({ page }) => {
  await page.goto(new URL("../dist/index.html", import.meta.url).href);
});
async function ready(page, selector) {
  await expect(page.locator(selector + ":visible, #error:visible")).toHaveCount(1, { timeout: 15000 });
  expect(await page.locator("#error").textContent()).toBe("");
}

for (const fallback of [false, true]) {
  test(
    fallback ? "import with native decoding unavailable" : "import using automatic decoder selection",
    async ({ page }) => {
      if (fallback)
        await page.evaluate(() => {
          OfflineAudioContext.prototype.decodeAudioData = async () => {
            throw Error("No native decoder");
          };
        });
      for (const name of ["test.mp3", "aac.m4a", "alac.m4a", "aac.mp4", "alac.mp4"]) {
        await page.setInputFiles(
          "#fileInput",
          fileURLToPath(new URL("./formats/" + name, import.meta.url)),
        );
        await ready(page, "#editor");
        await expect(page.locator("#fileDetails")).toContainText("Stereo");
        await page.selectOption("#rate", "v0");
        await page.click("#begin");
        await ready(page, "#trial");
        await expect(page.locator("#target")).toHaveText("VBR (V0)");
        await page.click("#back");
        await page.click("#remove");
      }
    },
  );
}
test("all rate choices work with optional Opus on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(page.locator("#rate")).toHaveValue("128");
  const rates = [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const labels = [
    ...rates.map((r) => r + " kbps"),
    "ABR (64k)",
    "ABR (80k)",
    "ABR (96k)",
    "ABR (112k)",
    "ABR (128k)",
    "ABR (160k)",
    "ABR (256k)",
    "VBR (V0)",
  ];
  await expect(page.locator("#rate option")).toHaveText(labels);
  await page.setInputFiles("#fileInput", { name: "field.wav", mimeType: "audio/wav", buffer: wav() });
  await page.click("#includeOpus");
  for (const label of labels) {
    await page.selectOption("#rate", { label });
    await page.click("#begin");
    await ready(page, "#trial");
    await expect(page.locator("#tracks button")).toHaveCount(4);
    await expect(page.locator("#target")).toContainText(label);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.click("#back");
  }
});
test("V0 explains the Opus target and keeps its value hidden until reveal", async ({ page }) => {
  await page.setInputFiles("#fileInput", { name: "field.wav", mimeType: "audio/wav", buffer: wav() });
  await page.selectOption("#rate", "v0");
  await expect(page.locator("#musicNote")).toBeVisible();
  await expect(page.locator("#musicOpus")).toBeHidden();
  await page.click("#includeOpus");
  await expect(page.locator("#musicOpus")).toBeVisible();
  await page.click("#begin");
  await ready(page, "#trial");
  await expect(page.locator("#trial")).not.toContainText(/LAME|Opus|kbps/);
  for (const button of await page.locator("#tracks button").all()) {
    await button.click();
    await expect(button).toHaveClass(/heard/);
  }
  await page.locator("#choices label").first().click();
  await page.click("#reveal");
  const rate = await page
    .locator("#mapping > div")
    .filter({ hasText: "LAME" })
    .locator("small")
    .textContent();
  await expect(page.locator("#method")).toContainText("LAME V0 rate of " + rate);
});
