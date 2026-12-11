// Gateway prices in USD per million tokens, from https://api.netlify.com/api/v1/ai-gateway/providers/detailed
// (read 11 Dec 2026). Netlify bills $1 of model usage as 180 credits.

export const CREDITS_PER_USD = 180;

export const PRICES: Record<string, { input: number; output: number }> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "gpt-5.4-nano": { input: 0.2, output: 1.25 },
  "gemini-3.1-flash-lite": { input: 0.25, output: 1.5 },
};

export function creditsFor(model: string, tokensIn: number, tokensOut: number): number {
  const base = model.replace(/-\d{4}-\d{2}-\d{2}$/, "");
  const p = PRICES[base];
  if (!p) throw new Error(`no price for ${model}`);
  const usd = (tokensIn * p.input + tokensOut * p.output) / 1_000_000;
  return Math.round(usd * CREDITS_PER_USD * 100000) / 100000;
}

export function fmtCredits(c: number): string {
  if (c === 0) return "0";
  if (c < 0.01) return c.toFixed(3);
  if (c < 1) return c.toFixed(2);
  return c.toFixed(1);
}
