import { test, expect } from "@playwright/test";
import { wav } from "./fixture.js";
const url = new URL("../dist/index.html", import.meta.url).href;
const file = (channels = 2, seconds = 2) => ({
  name: "Field recording.wav",
  mimeType: "audio/wav",
  buffer: wav(channels, seconds),
});
test.beforeEach(async ({ page }) => {
  page.on("pageerror", (err) => console.log("Page error", err.message.slice(0, 300)));
  page.on("console", (msg) => {
    if (msg.type() === "error") console.log(msg.text().slice(0, 300));
  });
  await page.goto(url);
});
async function begin(page, n) {
  await page.click("#begin");
  await expect(page.locator("#trial:visible, #error:visible")).toHaveCount(1, { timeout: 18000 });
  expect(await page.locator("#error").textContent()).toBe("");
  await expect(page.locator("#tracks button")).toHaveCount(n + 1);
  await expect(page.locator("#choices input")).toHaveCount(n + 1);
  await expect(page.locator("#trial")).not.toContainText(/Opus|Velvet|LAME/);
  await expect(page.locator("#reveal")).toBeDisabled();
}
async function listen(page, n) {
  for (let i = 0; i <= n; i++) {
    await page.locator("#tracks button").nth(i).click();
    await expect(page.locator("#tracks .heard")).toHaveCount(i + 1);
  }
  await page.click("#toggle");
  await expect(page.locator("#toggle")).toHaveAttribute("aria-label", "Play");
}
test("two MP3s by default, optional Opus, shuffle and reset", async ({ page }) => {
  const remote = [];
  page.on("request", (request) => {
    if (/^https?:/.test(request.url())) remote.push(request.url());
  });
  await expect(page.getByRole("switch")).not.toBeChecked();
  await page.setInputFiles("#fileInput", file());
  await begin(page, 2);
  await page.keyboard.press("3");
  await expect(page.locator("#tracks button").first()).toHaveAttribute("aria-pressed", "true");
  await listen(page, 2);
  await page.getByText("No difference", { exact: true }).click();
  await page.click("#reveal");
  await expect(page.locator("#mapping")).toContainText("Velvet MP3");
  await expect(page.locator("#mapping")).toContainText("LAME");
  await expect(page.locator("#trial")).not.toContainText("Opus");
  await page.click("#retry");
  await expect(page.locator("#trial")).not.toContainText(/LAME|Velvet|Opus/);
  await expect(page.locator("#choices input:checked, #tracks .heard")).toHaveCount(0);
  await page.click("#back");
  await page.click(".mode");
  await expect(page.getByRole("switch")).toBeChecked();
  await begin(page, 3);
  await listen(page, 3);
  await page.locator("#choices label").first().click();
  await page.click("#reveal");
  await expect(page.locator("#mapping")).toContainText("Opus (VBR)");
  await expect(page.locator("#mapping .chosen")).toHaveCount(1);
  await page.click("#another");
  await expect(page.locator("#drop")).toBeVisible();
  expect(remote).toEqual([]);
});
test("mobile mono, invalid input and excerpt playback", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setInputFiles("#fileInput", { ...file(), buffer: Buffer.from("invalid") });
  await expect(page.locator("#error")).toBeVisible();
  await page.setInputFiles("#fileInput", file(1, 8));
  await page.selectOption("#length", "5");
  await page.locator("#start").press("End");
  await expect(page.locator("#times")).toHaveText("0:03 – 0:08");
  await page.click("#preview");
  await expect(page.locator("#preview")).toHaveText("Stop");
  await page.selectOption("#rate", "64");
  await page.click(".mode");
  await begin(page, 3);
  await page.keyboard.press("3");
  await expect(page.locator("#tracks .heard")).toHaveText("C");
  await page.keyboard.press("Space");
  await page.locator("#seek").press("Home");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
test("low-rate stereo, cancelling and changing the mode back to MP3 only", async ({ page }) => {
  await page.click("#how");
  await page.click("#guide .close");
  await expect(page.locator("#guide")).not.toBeVisible();
  await page.setInputFiles("#fileInput", file(2, 6));
  await page.selectOption("#rate", "64");
  await page.click(".mode");
  await page.evaluate(() => {
    document.querySelector("#begin").click();
    document.querySelector("#cancel").click();
  });
  await expect(page.locator("#editor")).toBeVisible();
  await begin(page, 3);
  await page.click("#back");
  await page.click(".mode");
  await begin(page, 2);
  await expect(page.getByText("64 kbps target")).toBeVisible();
  await page.keyboard.press("r");
  await expect(page.locator("#tracks .heard")).toHaveText("Reference");
  await page.keyboard.press("1");
  await expect(page.locator("#tracks .heard")).toHaveCount(2);
  await page.keyboard.press("2");
  await expect(page.locator("#tracks .heard")).toHaveCount(3);
  await page.locator("#choices label").nth(1).click();
  await page.click("#reveal");
  await expect(page.locator("#mapping")).not.toContainText("Opus");
  await expect(page.locator("#mapping .chosen")).toContainText("B");
});
