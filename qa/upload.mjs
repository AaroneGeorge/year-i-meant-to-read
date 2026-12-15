// Upload a bookmarks export through the real file input and follow it to the recap.
//   BASE=<url> FILE=<export.html> W=1440 OUT=qa/tmp node qa/upload.mjs
import { chromium } from "playwright-core";
const BASE = process.env.BASE, OUT = process.env.OUT ?? "qa/tmp", W = Number(process.env.W ?? 1440);
const tag = W < 600 ? "phone" : "desktop";
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
const p = await b.newPage({ viewport: { width: W, height: W < 600 ? 844 : 900 }, deviceScaleFactor: W < 600 ? 2 : 1 });
const errors = [];
p.on("pageerror", (e) => errors.push(String(e)));
p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
await p.goto(BASE + "/", { waitUntil: "networkidle" });
await p.screenshot({ path: `${OUT}/${tag}-upload-0-top.png` });
const t0 = Date.now();
await p.setInputFiles("#bm-file", process.env.FILE);
await p.waitForFunction(() => document.getElementById("bm-status")?.textContent, null, { timeout: 5000 });
console.log("status:", await p.locator("#bm-status").innerText(), "| lines:", await p.locator("#paste-count").innerText());
await p.screenshot({ path: `${OUT}/${tag}-upload-1-reading.png` });
await p.waitForURL(/\/y\//, { timeout: 45000 });
await p.waitForSelector("#y-title", { timeout: 15000 });
console.log(`recap at ${p.url().replace(BASE, "")} after ${Date.now() - t0} ms:`, (await p.locator("#y-title").innerText()).replace(/\s+/g, " "));
console.log("notice:", (await p.locator(".notice").first().innerText()).slice(0, 120));
await p.screenshot({ path: `${OUT}/${tag}-upload-2-recap.png` });
console.log(errors.length ? `console errors:\n${errors.join("\n")}` : "no console errors");
await b.close();
