// Renders public/og.png (1200x630), the link preview, in the page's own type.
//   node scripts/og.mjs
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const font = (f) => `url("file://${resolve("public/fonts", f)}")`;
const html = `<!doctype html><html><head><style>
@font-face{font-family:Fraunces;src:${font("fraunces.woff2")};font-weight:100 900}
@font-face{font-family:Fraunces;font-style:italic;src:${font("fraunces-italic.woff2")};font-weight:100 900}
@font-face{font-family:Inst;src:${font("instrument-sans.woff2")};font-weight:400 700}
html,body{margin:0;width:1200px;height:630px;background:#f4efe6;color:#1a1815;overflow:hidden}
.w{position:absolute;inset:56px 72px;display:flex;flex-direction:column}
.top{display:flex;justify-content:space-between;font:600 26px/1 Fraunces;border-bottom:2px solid #1a1815;padding-bottom:20px}
.top span{font:400 22px/1 Inst;color:#6b6358;letter-spacing:.02em}
h1{margin:40px 0 0;font:300 156px/0.9 Fraunces;letter-spacing:-0.035em;font-variation-settings:'opsz' 144}
h1 b{display:block;font-weight:300;color:#c2410c}
p{margin:auto 0 0;font:400 28px/1.35 Inst;color:#4a443c;max-width:900px}
</style></head><body><div class="w">
<div class="top">The Year I Meant to Read<span>netlify.app</span></div>
<h1>Saved 250.<b>Opened 25.</b></h1>
<p>A year-end look at everything you saved to read later. Keep seven, let the rest go, get a keepsake.</p>
</div></body></html>`;
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
// A file:// page, so the file:// fonts are same-origin and load.
mkdirSync("qa/tmp", { recursive: true });
writeFileSync("qa/tmp/og.html", html);
await page.goto(`file://${resolve("qa/tmp/og.html")}`, { waitUntil: "load" });
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: "public/og.png" });
await browser.close();
console.log("wrote public/og.png");
