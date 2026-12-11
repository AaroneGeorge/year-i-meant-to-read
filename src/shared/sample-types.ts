import type { QueryName, QueryResult } from "../queries.ts";

export interface MonthLine {
  month: string;
  label: string;
  caption: string;
  goodbye: string;
}

export interface TopicColor {
  slug: string;
  name: string;
  color: string;
}

export interface ProofData {
  items: Array<{ id: string; title: string }>;
  columns: Array<{ slug: string; name: string }>;
  recorded: { assign: Record<string, string>; model: string; tokensIn: number; tokensOut: number; credits: number; ms: number; at: string };
}

/** What a paste returns (and what the recorded paste replays). */
export interface PasteResponse {
  mode: "stored" | "stateless" | "recorded";
  libraryId: string | null;
  note: string | null;
  notes: string[];
  secondOpinion: boolean;
  topics: Array<{ slug: string; name: string }>;
  items: Array<{ id: string; title: string; url: string | null; domain: string | null; topic: string | null }>;
  results: Partial<Record<QueryName, QueryResult<any>>>;
  message?: string;
}

export interface SampleData {
  generatedAt: string;
  snapshotAt: string;
  topics: TopicColor[];
  monthLines: MonthLine[];
  proof: ProofData;
  tenTitles: string;
  recordedPaste: PasteResponse;
  results: Record<QueryName, QueryResult<any>>;
  letter: string;
  keepsakeSerial: number;
  /** The letter in three voices by three providers, "straight" (the letter above) first. Sample keepsake only. */
  voices?: Voice[];
}

export interface Voice {
  key: string;
  name: string;
  model: string;
  credits: number;
  letter: string;
}
