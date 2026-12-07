// Provider-agnostic AI interface (ARCHITECTURE §5.5). The AI arm only ever
// sends prompts and receives JSON; it has no tools that act, and nothing it
// returns reaches the ledgers except through the constraint validator.

import type { z } from "zod/v4";

export type AiCall = {
  /** Unique within a submission; also the key results come back under. */
  customId: string;
  purpose: "research" | "decision";
  system: string;
  prompt: string;
  schema: z.ZodType;
  maxTokens: number;
  effort: "low" | "medium" | "high";
};

export type AiUsage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  batch: boolean;
  costUsd: number;
};

export type AiOutcome =
  | { customId: string; ok: true; json: unknown; usage: AiUsage }
  | { customId: string; ok: false; error: string; usage: AiUsage | null };

export interface AiProvider {
  readonly provider: string;
  readonly model: string;
  /** An upper bound in USD: every call uses all its output tokens. */
  estimateUsd(calls: AiCall[], batch: boolean): number;
  /**
   * Batch mode returns a handle to collect later; sync mode (or a provider
   * that answers at once) returns the outcomes.
   */
  submit(calls: AiCall[], opts: { batch: boolean }): Promise<{ handle: string } | { outcomes: AiOutcome[] }>;
  /** Null while the batch is still running. */
  collect(handle: string): Promise<AiOutcome[] | null>;
}

/** USD per million tokens, standard (non-batch) rates. Batch is half. */
export const PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  mock: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
};

export function costUsd(model: string, u: Omit<AiUsage, "costUsd">): number {
  const p = PRICES[model];
  if (!p) throw new Error(`No price for ${model}; add it to PRICES before using it`);
  const usd = (u.inputTokens * p.input + u.outputTokens * p.output + u.cacheReadTokens * p.cacheRead + u.cacheWriteTokens * p.cacheWrite) / 1e6;
  return u.batch ? usd / 2 : usd;
}

/** Rough token count for budgeting: about 3.5 characters a token for English and JSON. */
export const roughTokens = (text: string) => Math.ceil(text.length / 3.5);

export function estimateUsd(model: string, calls: AiCall[], batch: boolean): number {
  return calls.reduce(
    (a, c) => a + costUsd(model, { inputTokens: roughTokens(c.system + c.prompt) + 2000, outputTokens: c.maxTokens, cacheReadTokens: 0, cacheWriteTokens: 0, batch }),
    0,
  );
}
