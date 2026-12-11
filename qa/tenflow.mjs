// One click from the front page: "or use ten sample titles" -> sorted -> recap page.
//   BASE=<url> OUT=qa/tmp W=1440 node qa/tenflow.mjs
import { chromium } from "playwright-core";
const BASE = process.env.BASE, OUT = process.env.OUT ?? "qa/tmp", W = Number(process.env.W ?? 1440);
const tag = W < 600 ? "phone" : "desktop";
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true });
const page = await browser.newPage({ viewport: { width: W, height: W < 600 ? 844 : 900 }, deviceScaleFactor: W < 600 ? 2 : 1 });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
await page.goto(BASE + "/", { waitUntil: "networkidle" });
if (W < 600) await page.locator(".try-yours").first().click();
const t0 = Date.now();
await page.locator("#paste-ten").click();
await page.waitForTimeout(700);
await page.screenshot({ path: `${OUT}/${tag}-ten-1-sorting.png` });
await page.waitForURL(/\/y\//, { timeout: 45000 });
await page.waitForSelector("#y-title", { timeout: 15000 });
console.log(`recap at ${page.url().replace(BASE, "")} after ${Date.now() - t0} ms:`, (await page.locator("#y-title").innerText()).replace(/\s+/g, " "));
console.log("notice:", (await page.locator(".notice").first().innerText()).slice(0, 160));
await page.screenshot({ path: `${OUT}/${tag}-ten-2-recap.png`, fullPage: true });
await browser.close();
console.log(errors.length ? `console errors: ${errors.join(" | ")}` : "no console errors");
