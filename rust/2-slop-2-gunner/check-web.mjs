// Starts the compiled web version in Chrome and fails if it doesn't come up, so
// a broken build never gets uploaded. Needs Chrome and playwright-core:
//
//   npm install --no-save playwright-core
//   node rust/2-slop-2-gunner/check-web.mjs

import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const folder = fileURLToPath(new URL("../../public", import.meta.url));
const site = "http://localhost";

const browser = await chromium.launch({
  channel: "chrome",
  // Draws without a graphics card.
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage();
page.on("console", message => message.type() === "error" && console.error(message.text()));
await page.route(`${site}/**`, route => route.fulfill({ path: folder + new URL(route.request().url()).pathname }));

await page.goto(`${site}/2-slop-2-gunner-rust/index.html`);
const status = page.locator("#status");
await page.waitForFunction(() => {
  const { hidden, textContent } = document.getElementById("status");
  return hidden || textContent.startsWith("Could not");
}, null, { timeout: 120_000 });
if (await status.isVisible()) throw new Error(await status.textContent());

// Enter starts a game from the menu, so the picture has to change.
const frame = () => page.locator("#game").screenshot();
const menu = await frame();
await page.keyboard.press("Enter");
await page.waitForTimeout(5000);
if (menu.equals(await frame())) throw new Error("The game started, but nothing moves.");

await browser.close();
console.log("The game starts and runs.");
