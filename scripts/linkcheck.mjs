#!/usr/bin/env node
// Link check for the sample library.
// Usage: node scripts/linkcheck.mjs <candidates.json> <out-library.json> <report.json>
//
// Requests every candidate URL (GET, redirects followed, 15 s timeout, at most 6 at once, a small
// per-host delay), keeps the items that answer 2xx with a real page, verifies every quote highlight
// against the fetched page text, and writes the surviving library (ids renumbered, references remapped)
// plus a report. Node 22, no dependencies. Bodies are capped at 2 MB and only kept for quoted pages.

import { readFile, writeFile } from 'node:fs/promises';
import dns from 'node:dns';
import net from 'node:net';

// Prefer IPv4 and connect to one address at a time: on hosts with a broken IPv6 route, fetch's
// family auto-selection can hang until the connect timeout even though IPv4 works.
dns.setDefaultResultOrder('ipv4first');
net.setDefaultAutoSelectFamily(false);

const [, , candPath, outPath, reportPath] = process.argv;
if (!candPath || !outPath || !reportPath) {
  console.error('usage: node scripts/linkcheck.mjs <candidates.json> <out-library.json> <report.json>');
  process.exit(2);
}

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const TIMEOUT_MS = 15_000;
const CONCURRENCY = 6;
const MAX_BODY = 2 * 1024 * 1024;
const SLOW_HOSTS = /(^|\.)(wikipedia\.org|github\.com|arxiv\.org)$/; // these rate-limit bursts
const SLOW_DELAY_MS = 3000;
const DEFAULT_DELAY_MS = 400;
const SOFT_404 = /\b(404|page not found|not found|access denied|just a moment)\b|^redirect(ing)?\b|wikimedia error/i;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const host = (u) => new URL(u).hostname.toLowerCase().replace(/^www\./, '');

// Registrable domain, good enough for this list (handles co.uk-style suffixes).
function baseDomain(h) {
  const p = h.split('.');
  if (p.length > 2 && p.at(-1).length === 2 && ['co', 'com', 'ac', 'org', 'gov', 'net'].includes(p.at(-2))) {
    return p.slice(-3).join('.');
  }
  return p.slice(-2).join('.');
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: "'", lsquo: "'",
  rdquo: '"', ldquo: '"', ndash: '-', mdash: '-', hellip: '...', middot: '·', copy: '©' };
function decode(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}
// Same normalisation for page text and quotes: entities decoded, typographic quotes and dashes
// folded, whitespace collapsed.
function norm(s) {
  return decode(s)
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/ /g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function pageText(html) {
  return norm(html
    .replace(/<(script|style|noscript|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' '));
}
function titleOf(html) {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return m ? norm(m[1]).slice(0, 300) : null;
}

async function readCapped(res) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks = [];
  let n = 0;
  while (n < MAX_BODY) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    n += value.byteLength;
  }
  reader.cancel().catch(() => {});
  return Buffer.concat(chunks).subarray(0, MAX_BODY).toString('utf8');
}

async function fetchOnce(url) {
  const t0 = Date.now();
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: ac.signal,
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.8',
        'accept-language': 'en-US,en;q=0.9' },
    });
    const ctype = res.headers.get('content-type') || '';
    const isHtml = /html|xml/i.test(ctype);
    const body = isHtml ? await readCapped(res) : (res.body?.cancel().catch(() => {}), '');
    const retryAfter = Number(res.headers.get('retry-after')) || 0;
    return { status: res.status, final_url: res.url, ctype, body, isHtml, retryAfter, ms: Date.now() - t0 };
  } catch (e) {
    return { status: 0, final_url: url, error: e.name === 'AbortError' ? 'timeout' : String(e.cause?.code || e.message),
      ms: Date.now() - t0 };
  } finally {
    clearTimeout(timer);
  }
}

// Per-host pacing: each request to a host waits for that host's next free slot.
const hostNext = new Map();
async function paced(url) {
  const h = host(url);
  const delay = SLOW_HOSTS.test(h) ? SLOW_DELAY_MS : DEFAULT_DELAY_MS;
  const now = Date.now();
  const at = Math.max(now, hostNext.get(h) || 0);
  hostNext.set(h, at + delay);
  if (at > now) await sleep(at - now);
  return fetchOnce(url);
}

async function check(item, keepText) {
  let r = await paced(item.url);
  // Up to three retries for network errors, rate limits and server errors, backing off 10/20/30 s
  // (or Retry-After, max 30 s). Wikipedia answers the odd 429 even to a slow, paced client.
  for (let attempt = 1; attempt <= 3 && (r.status === 0 || r.status === 429 || r.status >= 500); attempt++) {
    await sleep(Math.min(30_000, Math.max(r.retryAfter * 1000 || 0, attempt * 10_000)));
    r = await paced(item.url);
  }
  const page_title = r.isHtml ? titleOf(r.body) : null;
  let reason = null;
  if (r.status === 0) reason = r.error;
  else if (r.status < 200 || r.status > 299) reason = `status ${r.status}`;
  else if (page_title && SOFT_404.test(page_title) && !SOFT_404.test(item.title)) reason = 'soft 404 / blocked page';
  else if (baseDomain(host(r.final_url)) !== baseDomain(host(item.url))) reason = `redirected off-site to ${host(r.final_url)}`;
  else if (/[?&]utm_/i.test(r.final_url)) reason = 'redirected to a tracking URL';
  const out = { id: item.id, url: item.url, final_url: r.final_url, status: r.status, ms: r.ms, page_title,
    pass: reason === null, ...(reason ? { reason } : {}) };
  const text = keepText && r.isHtml && out.pass ? pageText(r.body) : null;
  return { out, text };
}

const cand = JSON.parse(await readFile(candPath, 'utf8'));
const items = cand.items;
const quoteItems = new Set(cand.highlights.filter((h) => h.kind === 'quote').map((h) => h.item_id));
const results = new Map();
const texts = new Map();

let next = 0;
let done = 0;
async function worker() {
  while (next < items.length) {
    const item = items[next++];
    const { out, text } = await check(item, quoteItems.has(item.id));
    results.set(item.id, out);
    if (text) texts.set(item.id, text);
    done++;
    if (!out.pass || done % 25 === 0) {
      console.error(`[${done}/${items.length}] ${out.pass ? 'ok  ' : 'FAIL'} ${out.status} ${item.url}${out.reason ? ' (' + out.reason + ')' : ''}`);
    }
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));

// Quotes: the quote text must appear in the fetched page text.
const quoteResults = [];
for (const h of cand.highlights.filter((x) => x.kind === 'quote')) {
  const text = texts.get(h.item_id);
  const found = !!text && text.includes(norm(h.text));
  quoteResults.push({ id: h.id, item_id: h.item_id, verified: found, ...(found ? {} : { reason: text ? 'not found in page text' : 'page not fetched' }) });
}
const quoteOk = new Map(quoteResults.map((q) => [q.id, q.verified]));

// Surviving library, ids renumbered in saved_at order, references remapped.
const passed = items.filter((i) => results.get(i.id).pass)
  .sort((a, b) => a.saved_at.localeCompare(b.saved_at) || a.id.localeCompare(b.id));
const idMap = new Map();
const outItems = passed.map((i, n) => {
  const id = 's' + String(n + 1).padStart(3, '0');
  idMap.set(i.id, id);
  const final = results.get(i.id).final_url;
  return { ...i, id, url: final && final !== i.url ? final : i.url };
});
const droppedHighlights = [];
const outHighlights = [];
for (const h of cand.highlights) {
  if (!idMap.has(h.item_id)) { droppedHighlights.push({ id: h.id, reason: 'item failed link check' }); continue; }
  if (h.kind === 'quote' && !quoteOk.get(h.id)) { droppedHighlights.push({ id: h.id, reason: 'quote not verified' }); continue; }
  const o = { ...h, id: 'h' + String(outHighlights.length + 1).padStart(2, '0'), item_id: idMap.get(h.item_id) };
  if (h.kind === 'quote') o.verified = true;
  outHighlights.push(o);
}
const outMade = (cand.made || []).map((m) => ({
  ...m, related_item_ids: m.related_item_ids.filter((id) => idMap.has(id)).map((id) => idMap.get(id)),
}));

const library = { ...cand, items: outItems, highlights: outHighlights, made: outMade };
await writeFile(outPath, JSON.stringify(library, null, 2) + '\n');

// Report.
const tally = (arr, key) => arr.reduce((m, x) => { const k = key(x); m[k] = (m[k] || 0) + 1; return m; }, {});
const month = (i) => i.saved_at.slice(0, 7);
const domains = tally(outItems, (i) => host(i.url));
const perMonth = tally(outItems, month);
const openedPerMonth = tally(outItems.filter((i) => i.state === 'opened'), month);
const months = Array.from({ length: 12 }, (_, k) => `${library.reader?.year ?? 2026}-${String(k + 1).padStart(2, '0')}`);
const all = items.map((i) => results.get(i.id));
const report = {
  generated_at: new Date().toISOString(),
  counts: {
    candidates: items.length,
    passed: outItems.length,
    failed: items.length - outItems.length,
    opened: outItems.filter((i) => i.state === 'opened').length,
    distinct_domains: Object.keys(domains).length,
    items_per_month: Object.fromEntries(months.map((m) => [m, perMonth[m] || 0])),
    opened_per_month: Object.fromEntries(months.map((m) => [m, openedPerMonth[m] || 0])),
    top_domains: Object.entries(domains).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10)
      .map(([domain, n]) => ({ domain, items: n })),
    highlights: outHighlights.length,
    quotes_verified: outHighlights.filter((h) => h.kind === 'quote').length,
    made: outMade.length,
  },
  failures: all.filter((r) => !r.pass).map(({ id, url, final_url, status, reason, ms }) => ({ id, url, final_url, status, reason, ms })),
  quotes: quoteResults,
  dropped_highlights: droppedHighlights,
  results: all.map(({ id, url, final_url, status, ms, page_title }) => ({ id, url, final_url, status, ms, page_title })),
};
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
console.error(`done: ${outItems.length}/${items.length} passed, ${outHighlights.length} highlights, ${report.counts.distinct_domains} domains`);
