// Screenshots of the given pages at phone and desktop sizes, plus console errors.
//   BASE=http://localhost:4173 OUT=qa/local node qa/shots.mjs / /k/sample
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:4173";
const OUT = process.env.OUT ?? "qa/tmp";
const paths = process.argv.slice(2).length ? process.argv.slice(2) : ["/"];
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true });
const sizes = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844, isMobile: true, deviceScaleFactor: 2 } };
for (const [label, vp] of Object.entries(sizes)) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.isMobile, deviceScaleFactor: vp.deviceScaleFactor ?? 1 });
  for (const p of paths) {
    const page = await ctx.newPage();
    const errors = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    const t0 = Date.now();
    await page.goto(BASE + p, { waitUntil: "networkidle" });
    const name = `${label}${p.replace(/\//g, "_") || "_"}`.replace(/_$/, "_home");
    await page.screenshot({ path: `${OUT}/${name}-top.png` });
    await page.screenshot({ path: `${OUT}/${name}-full.png`, fullPage: true });
    console.log(`${label} ${p}: ${Date.now() - t0} ms, ${errors.length} console errors${errors.length ? ": " + errors.join(" | ").slice(0, 400) : ""}`);
    await page.close();
  }
  await ctx.close();
}
await browser.close();
