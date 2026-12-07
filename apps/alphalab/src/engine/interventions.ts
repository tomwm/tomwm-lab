// Intervention classifier and counterfactual arithmetic (SPEC §15,
// ARCHITECTURE §5.1 steps 6–7). Pure functions.
//
// An intervention is a security where the AI's validated trade differs from
// what the quant rules recommended for the same (AI) book. Differences the
// validator caused, when the AI had agreed with the rules, aren't
// interventions: they're constraints, recorded with the decision.

import type { AiAction } from "@/ai/schemas";
import type { ValidTrade } from "./constraints";

export type QuantAction = "buy" | "sell" | "trim" | "hold" | "none";
export type InterventionKind = "selection" | "rejection" | "allocation" | "timing" | "retention" | "exit";

export type QuantRec = { action: Exclude<QuantAction, "none">; tradeGbp: number };
export type AiStated = { action: AiAction; agreesWithQuant: boolean };

export type Classified = {
  securityId: string;
  kind: InterventionKind;
  quantAction: QuantAction;
  aiAction: string;
  quantGbp: number;
  aiGbp: number;
};

/** What a stated AI action amounts to, for comparing with a quant action. */
const statedAs = (a: AiAction): QuantAction => (a === "buy" || a === "add" ? "buy" : a === "sell" ? "sell" : a === "trim" ? "trim" : "hold");

export function classify(
  securityIds: Iterable<string>,
  held: Set<string>,
  quant: Map<string, QuantRec>,
  stated: Map<string, AiStated>,
  trades: Map<string, ValidTrade>,
  minTradeGbp: number,
): Classified[] {
  const out: Classified[] = [];
  for (const id of [...new Set(securityIds)].sort()) {
    const q = quant.get(id);
    const qa: QuantAction = q?.action ?? "none";
    const qG = q?.tradeGbp ?? 0;
    const t = trades.get(id);
    const aG = t ? (t.side === "buy" ? t.gbp : -t.gbp) : 0;
    const aa = t ? (t.side === "buy" ? (held.has(id) ? "add" : "buy") : t.fullExit ? "sell" : "trim") : held.has(id) ? "hold" : "none";
    const s = stated.get(id);
    const differs = (g: number) => Math.abs(g - qG) > Math.max(minTradeGbp, 0.25 * Math.abs(qG));
    // Agreement the validator then cut is not a judgement call. "Agreement"
    // means the AI asked for about the quant's size: a model that says it
    // agrees but asks for 40% less has made an allocation call.
    const proposed = t ? (t.side === "buy" ? t.proposedGbp : -t.proposedGbp) : qG;
    if (s && s.agreesWithQuant && statedAs(s.action) === (qa === "none" ? "hold" : qa) && !differs(proposed)) continue;
    const deferred = s?.action === "defer";
    const sizeDiffers = differs(aG);

    let kind: InterventionKind | null = null;
    switch (qa) {
      case "buy":
        kind = aa === "buy" || aa === "add" ? (sizeDiffers ? "allocation" : null) : deferred ? "timing" : "rejection";
        break;
      case "none":
        kind = aa === "buy" ? "selection" : null;
        break;
      case "sell":
        kind = aa === "sell" ? null : aa === "trim" ? "allocation" : deferred ? "timing" : "retention";
        break;
      case "trim":
        kind = aa === "sell" ? "exit" : aa === "trim" ? (sizeDiffers ? "allocation" : null) : aa === "add" ? "allocation" : deferred ? "timing" : "retention";
        break;
      case "hold":
        kind = aa === "sell" ? "exit" : aa === "trim" || aa === "add" ? "allocation" : null;
        break;
    }
    if (kind) out.push({ securityId: id, kind, quantAction: qa, aiAction: aa, quantGbp: qG, aiGbp: aG });
  }
  return out;
}

/**
 * Rejections, deferrals and retentions recur while the AI keeps not doing
 * the same thing: the quant recommends buying PAYX for the AI's book every
 * week the AI doesn't hold it. Each later week's shadow entry overlaps the
 * first, so totals count a run once, from its first round. An intervention
 * is a repeat when the same book had one of the same family on the same
 * security in the round before.
 */
const FAMILY: Partial<Record<InterventionKind, string>> = { rejection: "not_bought", timing: "not_bought", retention: "kept" };

export function repeatIds(ivs: { id: string; portfolioId: string; securityId: string; kind: string; roundIndex: number }[]): Set<string> {
  const key = (x: { portfolioId: string; securityId: string; kind: string }, i: number) => `${x.portfolioId}|${x.securityId}|${FAMILY[x.kind as InterventionKind]}|${i}`;
  const seen = new Set(ivs.filter((x) => FAMILY[x.kind as InterventionKind]).map((x) => key(x, x.roundIndex)));
  return new Set(ivs.filter((x) => FAMILY[x.kind as InterventionKind] && seen.has(key(x, x.roundIndex - 1))).map((x) => x.id));
}

/**
 * GBP total return of holding a security from the open of the reference
 * session to the close on the horizon date, with dividends (net of
 * withholding) taken as cash at the horizon's rate.
 */
export function gbpReturn(p: { open0: number; fx0: number; closeH: number; fxH: number; dividendsLocal: number; withholding: number }): number {
  const start = p.open0 / p.fx0;
  const end = (p.closeH + p.dividendsLocal * (1 - p.withholding)) / p.fxH;
  return end / start - 1;
}

/**
 * Value the AI added (positive) or lost on one intervention: the extra it
 * held (diff > 0) or the amount it didn't hold (diff < 0), against holding
 * that money in cash. Trading costs aren't included.
 */
export const valueAdded = (diffGbp: number, securityReturn: number, cashReturn: number) => diffGbp * (securityReturn - cashReturn);

/** Compounded SONIA between two dates (actual/365), from daily rates. */
export function cashReturn(dailyRatesPct: number[]): number {
  return dailyRatesPct.reduce((a, r) => a * (1 + r / 100 / 365), 1) - 1;
}

export const HORIZONS = [30, 90, 180] as const;
