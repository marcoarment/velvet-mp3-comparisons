import { test, expect } from "@playwright/test";
const url = new URL("../dist/index.html", import.meta.url).href;
test.use({ viewport: { width: 360, height: 760 }, hasTouch: true, isMobile: true });
test.beforeEach(async ({ page }) => {
  page.on("pageerror", (err) => console.log(err.message.slice(0, 300)));
  page.on("console", (msg) => {
    if (msg.type() === "error") console.log(msg.text().slice(0, 300));
  });
  await page.goto(url);
});
test("phone recording, discard, retake, playback and blind vote", async ({ page }) => {
  // Use a real MediaStream from a known Web Audio signal. Never open a device.
  await page.evaluate(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: async () => {
          const ctx = new AudioContext();
          const mic = ctx.createMediaStreamDestination();
          const input = ctx.createBufferSource();
          input.buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
          const data = input.buffer.getChannelData(0);
          for (let i = 0; i < data.length; i++) data[i] = (Math.random() - 0.5) * 0.4;
          input.loop = true;
          input.connect(mic);
          input.start();
          await ctx.resume();
          window.testTrack = mic.stream.getAudioTracks()[0];
          window.testCtx = ctx;
          return mic.stream;
        },
      },
    });
  });
  const fits = async () =>
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBeTruthy();
  await fits();
  await page.tap("#record");
  await expect(page.locator("#stop")).toBeEnabled();
  await page.tap("#discard");
  await expect(page.locator("#drop")).toBeVisible();
  expect(await page.evaluate(() => window.testTrack.readyState)).toBe("ended");
  await page.evaluate(() => window.testCtx.close());
  await page.tap("#record");
  await expect(page.locator("#elapsed")).toHaveText("0:01");
  await page.tap("#stop");
  expect(await page.evaluate(() => window.testTrack.readyState)).toBe("ended");
  await expect(page.locator("#fileName")).toHaveText("Microphone recording");
  await fits();
  await page.tap("#preview");
  await expect(page.locator("#preview")).toHaveText("Stop");
  await page.tap("#begin");
  await expect(page.locator("#tracks button")).toHaveCount(3);
  await fits();
  for (const button of await page.locator("#tracks button").all()) {
    await button.tap();
    await expect(button).toHaveClass(/heard/);
  }
  await page.locator("#choices label").first().tap();
  await page.tap("#reveal");
  await expect(page.locator("#mapping")).toContainText("Velvet MP3");
  await fits();
});
test("denied microphone still permits local files", async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: async () => {
          throw new DOMException("denied", "NotAllowedError");
        },
      },
    });
  });
  await page.tap("#record");
  await expect(page.locator("#error")).toContainText("permission was denied");
  await expect(page.locator("#fileInput")).toBeVisible();
});
