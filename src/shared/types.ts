export interface KeptItem {
  id: string;
  title: string;
  url: string | null;
  domain: string | null;
  reason: string | null;
  verdict: "both" | "claude" | "gpt";
}

export interface LedgerLine {
  task: string;
  provider: string;
  model: string;
  tokens_in: number;
  tokens_out: number;
  credits: number;
  ms: number;
  ok?: boolean;
}

/** Frozen at the moment of letting go; the keepsake page is rendered from this and never changes. */
export interface KeepsakeSnapshot {
  kind: "sample" | "paste";
  saved: number;
  opened: number;
  deleted: number;
  topics: Array<{ name: string; saved: number; opened: number }>;
  months?: Array<{ month: string; saved: number; opened: number; label?: string }>;
  kept: KeptItem[];
  ledger: LedgerLine[];
  letterSource: "model" | "template";
  createdAt: string;
}

export interface KeepsakeRecord {
  id: string;
  serial: number;
  snapshot: KeepsakeSnapshot;
  letter: string;
  createdAt: string;
}
