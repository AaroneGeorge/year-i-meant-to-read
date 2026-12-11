import type { PastedItem } from "../../src/shared/parse.ts";
import { ModelError } from "./ai.ts";
import type { LedgerRow } from "./gate-core.ts";
import { pickWithProvider, sortPaste, type Picks, type TopicSort } from "./tasks.ts";

export interface PasteModels {
  items: Array<PastedItem & { id: string }>;
  sort: TopicSort;
  picks: { anthropic: Picks; openai: Picks | null };
  ledger: LedgerRow[];
  credits: number;
}

export const PASTE_ESTIMATE = 0.25;

/** Both providers in parallel. Claude's sort is required; GPT's second opinion is optional. */
export async function runPasteModels(pasted: PastedItem[], lane: string, deadline?: number): Promise<PasteModels> {
  const items = pasted.map((p, i) => ({ ...p, id: `p${String(i + 1).padStart(2, "0")}` }));
  const titles = items.map((i) => ({ id: i.id, title: i.title, domain: i.domain }));
  const [claude, gpt] = await Promise.allSettled([
    sortPaste(titles, { lane, deadline }),
    pickWithProvider("openai", titles, 3, "Someone pasted things they saved and never read.", { lane, task: "paste_second_opinion", deadline }),
  ]);
  const ledger: LedgerRow[] = [];
  for (const r of [claude, gpt]) {
    if (r.status === "fulfilled") ledger.push(...r.value.ledger);
    else if (r.reason instanceof ModelError) ledger.push(...r.reason.ledger);
  }
  const credits = ledger.reduce((s, r) => s + r.credits, 0);
  if (claude.status === "rejected") {
    throw new ModelError(`sort failed: ${String(claude.reason?.message ?? claude.reason).slice(0, 240)}`, ledger);
  }
  return {
    items,
    sort: { topics: claude.value.data.topics, assign: claude.value.data.assign },
    picks: { anthropic: { picks: claude.value.data.picks }, openai: gpt.status === "fulfilled" ? gpt.value.data : null },
    ledger,
    credits,
  };
}
