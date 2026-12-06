// Deterministic recommendation for one portfolio book (BUFFETT_QUANT.md §6).
// Pure: (config, ranking, metrics, book state) → actions. Prices and fills
// are the execution engine's job (Phase 3); values here are GBP estimates at
// the snapshot price.

import type { StrategyConfig } from "./config";
import type { RankedRow } from "./rank";

export type Holding = {
  securityId: string;
  sector: string | null;
  valueGbp: number;
  /** Weekly rounds held so far. */
  roundsHeld: number;
  /** Consecutive rounds outside the hold zone before this one. */
  roundsOutOfBand: number;
};

export type BookState = { holdings: Holding[]; cashGbp: number; initialBuild: boolean };

export type Action = {
  kind: "buy" | "sell" | "trim" | "hold";
  securityId: string;
  /** Rule ids that fired, e.g. ["S1_out_of_band"], ["B_rank"], ["T_position_drift"]. */
  reasons: string[];
  /** Signed GBP estimate: positive buys, negative sells. 0 for holds. */
  tradeGbp: number;
  rank: number | null;
  holdRank: number | null;
};

export type Recommendation = {
  actions: Action[];
  /** Updated out-of-band counters for every holding kept. */
  roundsOutOfBand: Record<string, number>;
  /** Buy candidates skipped and why (sector cap, cash, slots). */
  skipped: { securityId: string; reason: string }[];
  estimatedCashGbp: number;
};

const SELL_PRIORITY = ["S4_left_universe", "S2_failed_gates", "S3_overvalued", "S1_out_of_band"];

export function recommend(cfg: StrategyConfig, rows: RankedRow[], metrics: Map<string, Record<string, number | null>>, book: BookState): Recommendation {
  const p = cfg.portfolio;
  const byId = new Map(rows.map((r) => [r.securityId, r]));
  const total = book.cashGbp + book.holdings.reduce((a, h) => a + h.valueGbp, 0);
  const holdGates = new Set(p.hold.gates);
  const actions: Action[] = [];
  const outOfBand: Record<string, number> = {};
  const skipped: Recommendation["skipped"] = [];
  let cash = book.cashGbp;

  // --- sells
  const sellCandidates: { h: Holding; reasons: string[] }[] = [];
  const kept: Holding[] = [];
  for (const h of [...book.holdings].sort((a, b) => (a.securityId < b.securityId ? -1 : 1))) {
    const r = byId.get(h.securityId);
    const reasons: string[] = [];
    const settled = h.roundsHeld >= p.minHoldingRounds || book.initialBuild;
    if (!r || r.excluded) reasons.push("S4_left_universe");
    else {
      if (r.gates.some((g) => holdGates.has(g.id) && !g.pass)) reasons.push("S2_failed_gates");
      const mos = metrics.get(h.securityId)?.margin_of_safety;
      if (settled && mos != null && mos < -p.sell.maxPremiumToBaseValue) reasons.push("S3_overvalued");
      const out = r.holdRank == null || r.holdRank > p.hold.maxRank ? h.roundsOutOfBand + 1 : 0;
      outOfBand[h.securityId] = out;
      if (settled && out >= p.sell.outOfHoldBandRounds) reasons.push("S1_out_of_band");
    }
    if (reasons.length) sellCandidates.push({ h, reasons });
    else kept.push(h);
  }
  const prio = (x: { reasons: string[] }) => Math.min(...x.reasons.map((r) => SELL_PRIORITY.indexOf(r)));
  sellCandidates.sort((a, b) => prio(a) - prio(b) || (byId.get(b.h.securityId)?.holdRank ?? 1e9) - (byId.get(a.h.securityId)?.holdRank ?? 1e9) || (a.h.securityId < b.h.securityId ? -1 : 1));
  const maxSells = book.initialBuild ? Infinity : p.maxSellsPerRound;
  sellCandidates.forEach((c, i) => {
    const r = byId.get(c.h.securityId);
    if (i < maxSells) {
      actions.push({ kind: "sell", securityId: c.h.securityId, reasons: c.reasons, tradeGbp: -c.h.valueGbp, rank: r?.rank ?? null, holdRank: r?.holdRank ?? null });
      cash += c.h.valueGbp;
      delete outOfBand[c.h.securityId];
    } else {
      kept.push(c.h);
      skipped.push({ securityId: c.h.securityId, reason: `sell deferred: limit of ${p.maxSellsPerRound} sells a round` });
    }
  });

  // --- drift trims (position, then sector), never below the cap
  const value = new Map(kept.map((h) => [h.securityId, h.valueGbp]));
  const trims = new Map<string, { amount: number; reasons: string[] }>();
  const addTrim = (id: string, amount: number, reason: string) => {
    const t = trims.get(id) ?? { amount: 0, reasons: [] };
    t.amount += amount;
    t.reasons.push(reason);
    trims.set(id, t);
    value.set(id, value.get(id)! - amount);
  };
  for (const h of kept) {
    if (value.get(h.securityId)! / total > p.driftTrim.position) addTrim(h.securityId, value.get(h.securityId)! - p.maxPositionWeight * total, "T_position_drift");
  }
  const sectorValue = (sector: string | null) => kept.filter((h) => h.sector === sector).reduce((a, h) => a + value.get(h.securityId)!, 0);
  for (const sector of [...new Set(kept.map((h) => h.sector))].sort()) {
    const sv = sectorValue(sector);
    if (sv / total > p.driftTrim.sector) {
      const excess = sv - p.maxSectorWeight * total;
      for (const h of kept.filter((x) => x.sector === sector)) addTrim(h.securityId, (excess * value.get(h.securityId)!) / sv, "T_sector_drift");
    }
  }

  for (const h of kept) {
    const r = byId.get(h.securityId)!;
    const t = trims.get(h.securityId);
    if (t && t.amount >= p.minTradeGbp) {
      actions.push({ kind: "trim", securityId: h.securityId, reasons: t.reasons, tradeGbp: -t.amount, rank: r.rank, holdRank: r.holdRank });
      cash += t.amount;
    } else {
      if (t) value.set(h.securityId, value.get(h.securityId)! + t.amount); // trim too small: undone
      actions.push({ kind: "hold", securityId: h.securityId, reasons: ["H_in_hold_zone"], tradeGbp: 0, rank: r.rank, holdRank: r.holdRank });
    }
  }

  // --- buys: best-ranked eligible names not held, within the sector cap
  const held = new Set(kept.map((h) => h.securityId));
  const target = total / p.targetHoldings;
  let slots = Math.min(p.targetHoldings, p.maxHoldings) - kept.length;
  let buys = 0;
  const maxBuys = book.initialBuild ? Infinity : p.maxBuysPerRound;
  const sectors = new Map<string | null, number>();
  for (const h of kept) sectors.set(h.sector, (sectors.get(h.sector) ?? 0) + value.get(h.securityId)!);
  const candidates = rows
    .filter((r) => r.eligible && r.rank! <= p.buy.maxRank && r.totalScore! >= p.buy.minScore && !held.has(r.securityId))
    .sort((a, b) => a.rank! - b.rank!);
  for (const r of candidates) {
    if (slots <= 0 || buys >= maxBuys) {
      skipped.push({ securityId: r.securityId, reason: slots <= 0 ? "no free slot" : `limit of ${p.maxBuysPerRound} buys a round` });
      continue;
    }
    const amount = Math.min(target, cash);
    if (amount < p.minTradeGbp) {
      skipped.push({ securityId: r.securityId, reason: "not enough cash for the minimum trade" });
      continue;
    }
    if (((sectors.get(r.sector) ?? 0) + amount) / total > p.maxSectorWeight + 1e-9) {
      skipped.push({ securityId: r.securityId, reason: `sector cap ${p.maxSectorWeight * 100}% (${r.sector})` });
      continue;
    }
    actions.push({ kind: "buy", securityId: r.securityId, reasons: ["B_rank", amount < target ? "B_partial_cash" : "B_full"], tradeGbp: amount, rank: r.rank, holdRank: r.holdRank });
    sectors.set(r.sector, (sectors.get(r.sector) ?? 0) + amount);
    cash -= amount;
    slots--;
    buys++;
  }

  return { actions, roundsOutOfBand: outOfBand, skipped, estimatedCashGbp: cash };
}
