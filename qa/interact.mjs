// Walks the sample page's interactions and screenshots each state.
//   BASE=http://localhost:4173 OUT=qa/tmp LIVE=0 node qa/interact.mjs
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:4173";
const OUT = process.env.OUT ?? "qa/tmp";
const LIVE = process.env.LIVE === "1";
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true });
const errors = [];
const shot = async (page, name) => page.screenshot({ path: `${OUT}/${name}.png` });

for (const [label, vp] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]]) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: label === "phone" ? 2 : 1, isMobile: label === "phone", hasTouch: label === "phone" });
  const page = await ctx.newPage();
  page.on("console", (m) => m.type() === "error" && errors.push(`${label}: ${m.text()}`));
  page.on("pageerror", (e) => errors.push(`${label}: ${e}`));
  await page.goto(BASE + "/", { waitUntil: "networkidle" });

  // 1. a hero number opens its query
  await page.locator('.hero [data-q="hero"]').first().click();
  await page.waitForSelector("#drawer.open, #drawer[open], .drawer.open", { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(450);
  await shot(page, `${label}-1-query-drawer`);
  if (LIVE) {
    const live = page.getByRole("button", { name: /run it live/i });
    if (await live.count()) {
      await live.click();
      await page.waitForTimeout(5000);
      await shot(page, `${label}-1b-query-live`);
    }
  }
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  // 2. "How this was made"
  await page.locator('[data-open="how"]').first().click();
  await page.waitForTimeout(450);
  await shot(page, `${label}-2-how`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  // 3. the run card (and the live proof when LIVE=1)
  await page.locator("#run").scrollIntoViewIfNeeded();
  await page.waitForTimeout(2200);
  await shot(page, `${label}-3-run`);
  if (LIVE) {
    await page.locator("#run-live").click();
    await page.waitForFunction(() => !document.querySelector("#run-live")?.hasAttribute("disabled"), null, { timeout: 30000 });
    await page.waitForTimeout(800);
    await shot(page, `${label}-3b-run-live`);
  }

  // 4. map, then the pile filtered to opened
  await page.locator("#map").scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot(page, `${label}-4-map`);
  await page.locator('[data-state="opened"]').click();
  await page.locator("#pile-list").scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot(page, `${label}-5-pile-opened`);

  // 5. the ritual (sample: nothing deleted)
  await page.locator("#letgo-open").click({ force: true });
  await page.waitForTimeout(1500);
  await shot(page, `${label}-6-ritual-mid`);
  const skip = page.locator("#ritual-skip");
  if (await skip.isVisible()) await skip.click();
  await page.waitForTimeout(1200);
  await shot(page, `${label}-7-ritual-end`);

  // 6. the sample keepsake
  await page.goto(BASE + "/k/sample", { waitUntil: "networkidle" });
  await shot(page, `${label}-8-keepsake`);
  await ctx.close();
}
await browser.close();
console.log(errors.length ? `console errors:\n${errors.join("\n")}` : "no console errors");
