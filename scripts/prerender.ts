// After `vite build`: writes the static pages. The sample recap is plain HTML built from seed/sample.json, so first
// paint needs no function, no database and no model. The sample keepsake (/k/sample) is rendered by the keepsake
// function from the same file, so it can also answer in Markdown; it is cached at the edge.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { doc } from "../src/render/doc.ts";
import { renderKeepsakeGone } from "../src/render/keepsake.ts";
import { footer, masthead, renderHome, renderHow, renderSample, shellParts } from "../src/render/sample.ts";
import type { SampleData } from "../src/shared/sample-types.ts";

const write = (path: string, html: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, html);
  console.log(`prerender: ${path} (${(html.length / 1024).toFixed(1)} KB)`);
};

if (!existsSync("dist/assets/app.css")) throw new Error("run vite build first");

if (!existsSync("seed/sample.json")) {
  write("dist/index.html", doc({ title: "The Year I Meant to Read", path: "/", body: `${masthead()}<main class="wrap"><section class="hero"><h1>Coming soon.</h1></section></main>${shellParts()}`, noindex: true }));
  process.exit(0);
}

const d: SampleData = JSON.parse(readFileSync("seed/sample.json", "utf8"));

write(
  "dist/index.html",
  doc({ title: "The Year I Meant to Read", path: "/", body: renderHome(), data: { tenTitles: d.tenTitles, recordedPaste: d.recordedPaste }, scripts: ["/assets/home.js"] }),
);

write(
  "dist/sample/index.html",
  doc({ title: "Test it out: a sample year · The Year I Meant to Read", path: "/sample", body: renderSample(d), data: d, scripts: ["/assets/main.js"] }),
);

write(
  "dist/how/index.html",
  doc({ title: "How it works · The Year I Meant to Read", path: "/how", body: `${renderHow()}`, scripts: ["/assets/home.js"] }),
);

write(
  "dist/y/index.html",
  doc({
    title: "Your pile · The Year I Meant to Read",
    path: "/y/",
    noindex: true,
    body: `${masthead()}<div id="y-root"><main class="wrap"><div class="loading"><p>Opening your pile…</p></div></main></div>${footer()}${shellParts()}`,
    scripts: ["/assets/y.js"],
  }),
);

write("dist/404.html", doc({ title: "Not found · The Year I Meant to Read", path: "/404", noindex: true, body: masthead() + renderKeepsakeGone("missing") + shellParts(), scripts: ["/assets/keepsake.js"] }));
