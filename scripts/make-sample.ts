// Runs the sample through the same model tasks visitors use, on a deploy preview (gateway credentials exist only at
// runtime), and writes seed/sample-ai.json. Usage:
//   SAMPLE_URL=https://<deploy>--year-i-meant-to-read.netlify.app node scripts/make-sample.ts [step ...]
// Steps: topics picks months learned letter voices proof paste (default: all, in that order; later steps reuse earlier output).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { parsePaste } from "../src/shared/parse.ts";
import { statelessResults } from "../netlify/lib/pile.ts";

const URL_BASE = process.env.SAMPLE_URL;
if (!URL_BASE) throw new Error("set SAMPLE_URL to a deploy preview URL");
const KEY = readFileSync(`${homedir()}/.config/yimtr/sample_key`, "utf8").trim();
const OUT = "seed/sample-ai.json";

const lib = JSON.parse(readFileSync("seed/library-250.json", "utf8"));
const out: any = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : { ledger: {} };

async function step(name: string, payload: unknown) {
  const t0 = Date.now();
  const res = await fetch(`${URL_BASE}/api/internal/sample`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-sample-key": KEY },
    body: JSON.stringify({ step: name, payload }),
  });
  const body = await res.json().catch(() => null);
  console.log(`${name}: HTTP ${res.status} in ${Date.now() - t0} ms`, body?.credits !== undefined ? `credits ${body.credits} (${body.tokensIn} in / ${body.tokensOut} out)` : "");
  if (!res.ok) throw new Error(`${name} failed: ${JSON.stringify(body).slice(0, 600)}`);
  return body;
}

const month = (iso: string) => iso.slice(0, 7);
const items = lib.items as Array<{ id: string; title: string; url: string; saved_at: string; state: string }>;
const domainOf = (u: string) => new URL(u).hostname.replace(/^www\./, "");
const opened = items.filter((i) => i.state === "opened");
const unread = items.filter((i) => i.state !== "opened");

const steps = process.argv.slice(2).length ? process.argv.slice(2) : ["topics", "picks", "months", "learned", "letter", "proof", "paste"];

function topicOf(id: string): string {
  return out.topics.data.assign[id];
}
function topicName(slug: string): string {
  return out.topics.data.topics.find((t: any) => t.slug === slug)?.name ?? slug;
}
function topicStats() {
  const m = new Map<string, { name: string; saved: number; opened: number }>();
  for (const i of items) {
    const s = topicOf(i.id);
    const e = m.get(s) ?? { name: topicName(s), saved: 0, opened: 0 };
    e.saved++;
    if (i.state === "opened") e.opened++;
    m.set(s, e);
  }
  return [...m.entries()].map(([slug, v]) => ({ slug, ...v })).sort((a, b) => b.saved - a.saved);
}

/** The same order as the jury_agreement query: agreement first, then best rank, then Claude's rank. */
function juryOrder(): string[] {
  const a = new Map<string, number>(out.picks_anthropic.data.picks.map((p: any, i: number) => [p.id, i + 1]));
  const o = new Map<string, number>(out.picks_openai.data.picks.map((p: any, i: number) => [p.id, i + 1]));
  const ids = [...new Set([...a.keys(), ...o.keys()])];
  return ids.sort(
    (x, y) =>
      Number(a.has(y) && o.has(y)) - Number(a.has(x) && o.has(x)) ||
      Math.min(a.get(x) ?? 99, o.get(x) ?? 99) - Math.min(a.get(y) ?? 99, o.get(y) ?? 99) ||
      (a.get(x) ?? 99) - (a.get(y) ?? 99),
  );
}

for (const s of steps) {
  if (s === "topics") {
    const list = items.map((i) => ({ id: i.id, title: i.title, domain: domainOf(i.url) }));
    const names = await step("topic_names", { items: list, min: 8, max: 15 });
    // The model lists the strongest topics first; keep ten so the map stays readable (past seven, it folds to Other).
    const topics = names.data.topics;
    console.log("topics:", names.data.topics.map((t: any) => t.name).join(", "));
    const chunks: (typeof list)[] = [];
    for (let k = 0; k < list.length; k += 50) chunks.push(list.slice(k, k + 50));
    const parts = await Promise.all(chunks.map((c) => step("assign", { items: c, topics })));
    const assign = Object.assign({}, ...parts.map((p) => p.data.assign));
    out.topics = { data: { topics, assign }, ledger: [...names.ledger, ...parts.flatMap((p) => p.ledger)] };
  }
  if (s === "picks") {
    const stats = topicStats();
    const context = `This reader is a working backend engineer. This year they opened only these: ${opened.map((i) => `"${i.title}"`).join("; ")}.
They made: ${lib.made.map((m: any) => `${m.title} (${m.made_at.slice(0, 7)})`).join("; ")}.
Their topics, saved / opened: ${stats.map((t) => `${t.name} ${t.saved}/${t.opened}`).join("; ")}.`;
    const list = unread.map((i) => ({ id: i.id, title: i.title, domain: domainOf(i.url), month: month(i.saved_at), topic: topicName(topicOf(i.id)) }));
    out.picks_anthropic = await step("picks", { provider: "anthropic", items: list, want: 12, context });
    out.picks_openai = await step("picks", { provider: "openai", items: list, want: 12, context });
  }
  if (s === "months") {
    const months = [];
    for (let m = 1; m <= 12; m++) {
      const ym = `2026-${String(m).padStart(2, "0")}`;
      const its = items.filter((i) => month(i.saved_at) === ym);
      const counts = new Map<string, number>();
      for (const i of its) counts.set(topicName(topicOf(i.id)), (counts.get(topicName(topicOf(i.id))) ?? 0) + 1);
      months.push({
        month: ym,
        saved: its.length,
        opened: its.filter((i) => i.state === "opened").length,
        // Each topic with what was saved and opened in it, so a caption can't guess which one got read.
        topics: [...counts.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([n, c]) => `${n} (${c} saved, ${its.filter((i) => topicName(topicOf(i.id)) === n && i.state === "opened").length} opened)`),
      });
    }
    out.months = await step("months", { months });
  }
  if (s === "learned") {
    const byId = new Map(items.map((i) => [i.id, i]));
    const highlights = lib.highlights.map((h: any) => ({ id: h.id, kind: h.kind, text: h.text, title: byId.get(h.item_id)!.title }));
    const sampleUnread = unread.filter((_, k) => k % 5 === 0).map((i) => ({ id: i.id, title: i.title }));
    out.learned = await step("learned", { highlights, unread: sampleUnread });
  }
  if (s === "letter") {
    const stats = topicStats();
    const order = juryOrder();
    const byId = new Map(items.map((i) => [i.id, i]));
    const facts = {
      saved: items.length,
      opened: opened.length,
      topTopics: stats.slice(0, 6).map(({ name, saved, opened }) => ({ name, saved, opened })),
      kept: order.slice(0, 7).map((id) => byId.get(id)!.title),
      letGo: unread.length - 7,
      extra: [
        ...lib.made.map((m: any) => `made in ${m.made_at.slice(0, 7)}: ${m.title}`),
        "January's resolution was to learn Rust, for the third year running",
        `the seven kept, by topic: ${Object.entries(
          order.slice(0, 7).reduce((m: Record<string, number>, id) => {
            const n = stats.find((t) => t.slug === out.topics.data.assign[id])?.name ?? "Other";
            m[n] = (m[n] ?? 0) + 1;
            return m;
          }, {}),
        )
          .map(([n, c]) => `${c} ${n}`)
          .join(", ")}`,
      ],
    };
    out.letter = await step("letter", { facts });
  }
  if (s === "voices") {
    // The finished letter, retold by the other two providers (sample keepsake only).
    out.voices = {};
    for (const voice of ["deadpan", "bedtime"]) out.voices[voice] = await step("voice", { letter: out.letter.data.letter, voice });
  }
  if (s === "proof") {
    const stats = topicStats().filter((t) => t.slug !== "other");
    // The three biggest topics, plus the one this reader actually reads (most opened, outside the top three).
    const rest = stats.slice(3).sort((a, b) => b.opened - a.opened);
    const cols = [stats[0], stats[1], stats[2], rest[0]];
    const picked: Array<{ id: string; title: string }> = [];
    for (const c of cols) {
      const its = items.filter((i) => topicOf(i.id) === c.slug && i.title.length > 18 && i.title.length < 64);
      const step3 = Math.max(1, Math.floor(its.length / 3));
      for (let k = 0; k < 3 && k * step3 < its.length; k++) picked.push({ id: its[k * step3].id, title: its[k * step3].title });
    }
    const columns = cols.map((c) => ({ slug: c.slug, name: c.name }));
    const order = [0, 3, 6, 9, 1, 4, 7, 10, 2, 5, 8, 11].map((k) => picked[k]).filter(Boolean);
    const r = await step("proof", { items: order, columns });
    out.proof = { items: order, columns, recorded: { assign: r.data.assign, model: r.model, tokensIn: r.tokensIn, tokensOut: r.tokensOut, credits: r.credits, ms: r.ms, at: new Date().toISOString() }, ledger: r.ledger };
  }
  if (s === "paste") {
    // Ten unread sample titles from different topics, as a visitor would paste them.
    const seen = new Set<string>();
    const ten: typeof items = [];
    for (const i of [...unread].reverse()) {
      const t = topicOf(i.id);
      if (seen.has(t) && seen.size < 8) continue;
      seen.add(t);
      ten.push(i);
      if (ten.length === 10) break;
    }
    const text = ten.map((i) => `${i.title} ${i.url}`).join("\n");
    const r = await step("paste", { text });
    const res = statelessResults({ items: r.items, sort: r.sort, picks: r.picks, ledger: r.ledger });
    out.paste = {
      text,
      ledger: r.ledger,
      response: {
        mode: "recorded",
        libraryId: null,
        note: null,
        notes: parsePaste(text).notes,
        secondOpinion: Boolean(r.picks.openai),
        topics: r.sort.topics,
        items: r.items.map((i: any) => ({ ...i, topic: r.sort.assign[i.id] ?? null })),
        results: res,
        recordedAt: new Date().toISOString(),
      },
    };
  }
  writeFileSync(OUT, JSON.stringify(out, null, 1));
}

const all = ["topics", "picks_anthropic", "picks_openai", "months", "learned", "letter"].flatMap((k) => out[k]?.ledger ?? []);
const extra = [...(out.proof?.ledger ?? []), ...(out.paste?.ledger ?? [])];
const total = [...all, ...extra].reduce((s: number, r: any) => s + r.credits, 0);
console.log(`ledger rows: ${all.length + extra.length}, credits: ${total.toFixed(4)}`);
