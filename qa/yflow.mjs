// The visitor's own flow on a stored pile: /y recap -> let go -> keepsake -> delete link.
//   BASE=http://localhost:8899 OUT=qa/tmp node qa/yflow.mjs /y/<id>
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:8899";
const OUT = process.env.OUT ?? "qa/tmp";
const W = Number(process.env.W ?? 1440), H = Number(process.env.H ?? 900);
const tag = W < 600 ? "phone" : "desktop";
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: W < 600 ? 2 : 1 });
const page = await ctx.newPage();
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));
const shot = (n) => page.screenshot({ path: `${OUT}/${tag}-y-${n}.png`, fullPage: n === "1-recap" });

await page.goto(BASE + process.argv[2], { waitUntil: "networkidle" });
await page.waitForSelector("#y-title", { timeout: 15000 });
await shot("1-recap");
console.log("recap:", (await page.locator("#y-title").innerText()).replace(/\s+/g, " "));

await page.locator("#y-letgo").click();
await page.waitForSelector(".ritual-end", { timeout: 45000 });
await page.waitForTimeout(600);
await shot("2-ritual-end");
const end = (await page.locator(".ritual-end").innerText()).replace(/\s+/g, " ");
console.log("ritual end:", end.slice(0, 300));
const delUrl = (await page.locator("#del-url").textContent().catch(() => null))?.trim();
const kHref = await page.locator(".ritual-end a.btn.accent").getAttribute("href");
console.log("keepsake:", kHref, "delete link shown:", Boolean(delUrl));

await page.goto(BASE + kHref, { waitUntil: "networkidle" });
await shot("3-keepsake");
console.log("keepsake title:", await page.title());

if (delUrl) {
  const u = new URL(delUrl);
  await page.goto(BASE + u.pathname + u.hash, { waitUntil: "networkidle" });
  await shot("4-delete-page");
  await page.locator("#del-go").click();
  await page.waitForTimeout(2500);
  await shot("5-deleted");
  console.log("after delete:", (await page.locator("#del").innerText()).replace(/\s+/g, " ").slice(0, 160));
  const resp = await page.goto(BASE + kHref, { waitUntil: "networkidle" });
  console.log("keepsake after delete: HTTP", resp?.status());
}
await browser.close();
console.log(errors.length ? `console errors: ${errors.join(" | ")}` : "no console errors");
