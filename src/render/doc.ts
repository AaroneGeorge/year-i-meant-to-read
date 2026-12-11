import { esc } from "./common.ts";

export const SITE = "https://year-i-meant-to-read.netlify.app";
export const DESCRIPTION =
  "A look back at what you read, learned and made this year, and at everything you saved and never opened. Honest numbers, seven picks for the year's last week, and one button to let the rest go.";

export interface DocOpts {
  title: string;
  description?: string;
  path: string;
  body: string;
  scripts?: string[];
  data?: unknown;
  noindex?: boolean;
  ogImage?: string;
  /** A Markdown twin of this page. */
  alternateMd?: string;
}

/** JSON inside a script tag: escape `<` so no string can close the tag. */
export const jsonForScript = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/[\u2028\u2029]/g, " ");

export function doc(o: DocOpts): string {
  const desc = o.description ?? DESCRIPTION;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(o.title)}</title>
<meta name="description" content="${esc(desc)}">
${o.noindex ? '<meta name="robots" content="noindex, nofollow">' : ""}
<meta name="theme-color" content="#f4efe6">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="canonical" href="${SITE}${esc(o.path)}">
${o.alternateMd ? `<link rel="alternate" type="text/markdown" href="${esc(o.alternateMd)}">` : ""}
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(o.title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${SITE}${esc(o.path)}">
<meta property="og:image" content="${SITE}${esc(o.ogImage ?? "/og.png")}">
<meta name="twitter:card" content="summary_large_image">
<link rel="preload" href="/fonts/fraunces.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/instrument-sans.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/app.css">
</head>
<body>
${o.body}
${o.data !== undefined ? `<script type="application/json" id="data">${jsonForScript(o.data)}</script>` : ""}
${(o.scripts ?? []).map((s) => `<script type="module" src="${esc(s)}"></script>`).join("\n")}
</body>
</html>`;
}
