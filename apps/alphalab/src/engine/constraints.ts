// The constraint validator (ARCHITECTURE §5.4). Pure: book state + proposed
// trades + limits → the trades that may go to execution, with every cut and
// rejection explained. It is the only way an AI decision reaches the order
// book, and it applies the same limits the quant rules are built to respect.
//
// Values are GBP estimates at the snapshot price; the execution engine still
// re-checks cash and liquidity at the fill.

export type BookHolding = { securityId: string; sector: string | null; valueGbp: number };

export type BookState = {
  cashGbp: number;
  holdings: BookHolding[];
  /** Securities in the round's universe (not excluded), with their sectors. */
  universe: Map<string, string | null>;
  /** Securities new positions may be opened in (the researched shortlist). */
  buyable: Set<string>;
  /** First round of an experiment: the per-round trade limits don't apply. */
  initialBuild: boolean;
};

export type Limits = {
  maxPositionWeight: number; // 0.10: no trade may take a position above this
  maxSectorWeight: number; // 0.30
  driftPosition: number; // 0.12: above this, trim back to maxPositionWeight
  driftSector: number; // 0.35
  maxHoldings: number; // 25
  minTradeGbp: number; // 1,000
  maxBuysPerRound: number; // new positions
  maxSellsPerRound: number; // full exits
  /** Costs to set aside per £ bought or sold (FX fee, spread, slippage). */
  costRate: number;
  paused: boolean;
};

export type Proposal = {
  securityId: string;
  /** Signed GBP estimate: + buys, − sells. A full exit sells everything. */
  tradeGbp: number;
  fullExit?: boolean;
  /** Lower goes first when cash or slots run short. */
  priority: number;
};

export type ValidTrade = {
  securityId: string;
  side: "buy" | "sell";
  gbp: number; // positive
  fullExit: boolean;
  /** Proposed amount, when cut. */
  proposedGbp: number;
  notes: string[];
  forced: boolean; // a drift trim the book needed whatever was proposed
};

export type Validation = { trades: ValidTrade[]; rejected: { securityId: string; proposedGbp: number; reason: string }[] };

const EPS = 1e-6;

export function validate(book: BookState, proposals: Proposal[], lim: Limits): Validation {
  const rejected: Validation["rejected"] = [];
  const total = book.cashGbp + book.holdings.reduce((a, h) => a + h.valueGbp, 0);
  const value = new Map(book.holdings.map((h) => [h.securityId, h.valueGbp]));
  const sectorOf = (id: string) => (book.holdings.find((h) => h.securityId === id)?.sector ?? book.universe.get(id) ?? null);
  const trades = new Map<string, ValidTrade>();

  if (lim.paused) {
    for (const p of proposals) rejected.push({ securityId: p.securityId, proposedGbp: p.tradeGbp, reason: "paused" });
    return { trades: [], rejected };
  }

  // Merge duplicates: one proposal per security.
  const byId = new Map<string, Proposal>();
  for (const p of proposals) {
    if (byId.has(p.securityId)) {
      rejected.push({ securityId: p.securityId, proposedGbp: p.tradeGbp, reason: "duplicate proposal; the first was kept" });
      continue;
    }
    byId.set(p.securityId, p);
  }

  // --- sells: no shorting, a full exit sells what is held.
  const sells = [...byId.values()].filter((p) => p.tradeGbp < 0 || p.fullExit).sort((a, b) => a.priority - b.priority || (a.securityId < b.securityId ? -1 : 1));
  let exits = 0;
  for (const p of sells) {
    const held = value.get(p.securityId) ?? 0;
    if (held <= 0) {
      rejected.push({ securityId: p.securityId, proposedGbp: p.tradeGbp, reason: "not held: no short selling" });
      continue;
    }
    let gbp = p.fullExit ? held : Math.min(-p.tradeGbp, held);
    const notes: string[] = [];
    if (!p.fullExit && -p.tradeGbp > held + EPS) notes.push("cut to the holding: no short selling");
    let full = p.fullExit === true || gbp >= held - EPS;
    // A partial sale leaving less than the minimum trade becomes a full exit.
    if (!full && held - gbp < lim.minTradeGbp) {
      gbp = held;
      full = true;
      notes.push("remainder below the minimum trade: sold in full");
    }
    if (full && !book.initialBuild && exits >= lim.maxSellsPerRound) {
      rejected.push({ securityId: p.securityId, proposedGbp: p.tradeGbp, reason: `limit of ${lim.maxSellsPerRound} exits a round` });
      continue;
    }
    if (!full && gbp < lim.minTradeGbp) {
      rejected.push({ securityId: p.securityId, proposedGbp: p.tradeGbp, reason: `below the £${lim.minTradeGbp.toLocaleString("en-GB")} minimum trade` });
      continue;
    }
    if (full) exits++;
    trades.set(p.securityId, { securityId: p.securityId, side: "sell", gbp, fullExit: full, proposedGbp: -p.tradeGbp, notes, forced: false });
    value.set(p.securityId, held - gbp);
  }

  // --- drift: positions above the band are trimmed back to the cap, sectors likewise.
  const addForcedSell = (id: string, amount: number, note: string) => {
    if (amount <= EPS) return;
    const t = trades.get(id);
    if (t && t.side === "buy") return; // a buy can't coexist; buys are processed later
    if (t) {
      t.gbp += amount;
      t.notes.push(note);
    } else trades.set(id, { securityId: id, side: "sell", gbp: amount, fullExit: false, proposedGbp: 0, notes: [note], forced: true });
    value.set(id, value.get(id)! - amount);
  };
  for (const [id, v] of value) if (v / total > lim.driftPosition + EPS) addForcedSell(id, v - lim.maxPositionWeight * total, `position above ${lim.driftPosition * 100}%: trimmed to ${lim.maxPositionWeight * 100}%`);
  const sectorValue = (sector: string | null) => [...value].filter(([id]) => sectorOf(id) === sector).reduce((a, [, v]) => a + v, 0);
  for (const sector of [...new Set([...value.keys()].map(sectorOf))].sort()) {
    const sv = sectorValue(sector);
    if (sv / total > lim.driftSector + EPS) {
      const excess = sv - lim.maxSectorWeight * total;
      for (const [id, v] of [...value].filter(([i]) => sectorOf(i) === sector)) addForcedSell(id, (excess * v) / sv, `sector ${sector} above ${lim.driftSector * 100}%: trimmed to ${lim.maxSectorWeight * 100}%`);
    }
  }
  // Remove sells (forced or not) that ended up below the minimum, unless full exits.
  for (const [id, t] of trades) {
    if (t.side === "sell" && !t.fullExit && t.gbp < lim.minTradeGbp) {
      trades.delete(id);
      value.set(id, value.get(id)! + t.gbp);
      if (!t.forced) rejected.push({ securityId: id, proposedGbp: -t.proposedGbp, reason: `below the £${lim.minTradeGbp.toLocaleString("en-GB")} minimum trade` });
    }
  }

  // --- buys, by priority, within cash after costs, caps, slots and the per-round limit.
  let cash = book.cashGbp + [...trades.values()].filter((t) => t.side === "sell").reduce((a, t) => a + t.gbp * (1 - lim.costRate), 0);
  let positions = [...value.values()].filter((v) => v > EPS).length;
  let opened = 0;
  const buys = [...byId.values()].filter((p) => p.tradeGbp > 0 && !p.fullExit).sort((a, b) => a.priority - b.priority || (a.securityId < b.securityId ? -1 : 1));
  for (const p of buys) {
    const reject = (reason: string) => rejected.push({ securityId: p.securityId, proposedGbp: p.tradeGbp, reason });
    if (trades.has(p.securityId)) {
      reject("conflicts with a sell or drift trim of the same name");
      continue;
    }
    if (!book.universe.has(p.securityId)) {
      reject("not in the strategy's universe");
      continue;
    }
    const held = value.get(p.securityId) ?? 0;
    const isNew = held <= EPS;
    if (isNew && !book.buyable.has(p.securityId)) {
      reject("not on the shortlist: new positions must come from it");
      continue;
    }
    if (isNew && positions >= lim.maxHoldings) {
      reject(`already at ${lim.maxHoldings} holdings`);
      continue;
    }
    if (isNew && !book.initialBuild && opened >= lim.maxBuysPerRound) {
      reject(`limit of ${lim.maxBuysPerRound} new positions a round`);
      continue;
    }
    const notes: string[] = [];
    let gbp = p.tradeGbp;
    const posRoom = lim.maxPositionWeight * total - held;
    if (gbp > posRoom + EPS) {
      gbp = Math.max(0, posRoom);
      notes.push(`cut to the ${lim.maxPositionWeight * 100}% position cap`);
    }
    const secRoom = lim.maxSectorWeight * total - sectorValue(sectorOf(p.securityId));
    if (gbp > secRoom + EPS) {
      gbp = Math.max(0, secRoom);
      notes.push(`cut to the ${lim.maxSectorWeight * 100}% sector cap`);
    }
    const affordable = cash / (1 + lim.costRate);
    if (gbp > affordable + EPS) {
      gbp = Math.max(0, affordable);
      notes.push("cut to the cash available after costs");
    }
    gbp = Math.floor(gbp * 100) / 100;
    if (gbp < lim.minTradeGbp) {
      reject(notes.length ? `${notes.at(-1)}: left below the £${lim.minTradeGbp.toLocaleString("en-GB")} minimum trade` : `below the £${lim.minTradeGbp.toLocaleString("en-GB")} minimum trade`);
      continue;
    }
    trades.set(p.securityId, { securityId: p.securityId, side: "buy", gbp, fullExit: false, proposedGbp: p.tradeGbp, notes, forced: false });
    value.set(p.securityId, held + gbp);
    cash -= gbp * (1 + lim.costRate);
    if (isNew) {
      positions++;
      opened++;
    }
  }

  return { trades: [...trades.values()].sort((a, b) => (a.side !== b.side ? (a.side === "sell" ? -1 : 1) : a.securityId < b.securityId ? -1 : 1)), rejected };
}

/** Limits from a strategy's portfolio rules and the experiment's costs. */
export function limitsFrom(
  p: { maxPositionWeight: number; maxSectorWeight: number; driftTrim: { position: number; sector: number }; maxHoldings: number; minTradeGbp: number; maxBuysPerRound: number; maxSellsPerRound: number },
  costs: { fxFeeRate: number; slippageBp: number; halfSpreadBp: { thin: number } },
  paused: boolean,
): Limits {
  return {
    maxPositionWeight: p.maxPositionWeight,
    maxSectorWeight: p.maxSectorWeight,
    driftPosition: p.driftTrim.position,
    driftSector: p.driftTrim.sector,
    maxHoldings: p.maxHoldings,
    minTradeGbp: p.minTradeGbp,
    maxBuysPerRound: p.maxBuysPerRound,
    maxSellsPerRound: p.maxSellsPerRound,
    // FX fee plus the widest half-spread and slippage, so cash can't go negative.
    costRate: costs.fxFeeRate + (costs.halfSpreadBp.thin + costs.slippageBp) / 1e4,
    paused,
  };
}

/** Cash left after a validation, net of the costs set aside. */
export function cashAfter(book: BookState, v: Validation, lim: Limits): number {
  return v.trades.reduce((c, t) => (t.side === "sell" ? c + t.gbp * (1 - lim.costRate) : c - t.gbp * (1 + lim.costRate)), book.cashGbp);
}

/**
 * The cash cap (D12): if the validated trades would leave more cash than
 * `maxCashWeight` of the portfolio, invest the excess by rule. Candidates go
 * in the order given (the AI's own buy/add/hold names by expected return,
 * then the quant's recommended buys), each topped up to the position and
 * sector caps. Names the validator rejected or that are being sold are
 * skipped, and new positions still count against the per-round limits.
 * Returns the proposals to validate again, and the top-up per security.
 * Aims half a point under the cap, so costs at the fill don't push it over.
 */
export function topUpToCashCap(
  book: BookState,
  proposals: Proposal[],
  first: Validation,
  lim: Limits,
  maxCashWeight: number,
  candidates: string[],
  /** v3 sizing (D13): a tighter weight cap per security than the position limit. */
  maxWeightOf?: (securityId: string) => number,
): { proposals: Proposal[]; topUps: Map<string, number> } {
  const topUps = new Map<string, number>();
  const total = book.cashGbp + book.holdings.reduce((a, h) => a + h.valueGbp, 0);
  let remaining = (cashAfter(book, first, lim) - (maxCashWeight - 0.005) * total) / (1 + lim.costRate);
  if (remaining <= EPS || total <= 0) return { proposals, topUps };

  const value = new Map(book.holdings.map((h) => [h.securityId, h.valueGbp]));
  for (const t of first.trades) value.set(t.securityId, (value.get(t.securityId) ?? 0) + (t.side === "buy" ? t.gbp : -t.gbp));
  const sectorOf = (id: string) => book.holdings.find((h) => h.securityId === id)?.sector ?? book.universe.get(id) ?? null;
  const sectorValue = (sec: string | null) => [...value].filter(([id]) => sectorOf(id) === sec).reduce((a, [, v]) => a + v, 0);
  const selling = new Set(first.trades.filter((t) => t.side === "sell").map((t) => t.securityId));
  const refused = new Set(first.rejected.map((r) => r.securityId));
  let positions = [...value.values()].filter((v) => v > EPS).length;
  let opened = first.trades.filter((t) => t.side === "buy" && !book.holdings.some((h) => h.securityId === t.securityId && h.valueGbp > EPS)).length;

  for (const id of [...new Set(candidates)]) {
    if (remaining < lim.minTradeGbp) break;
    if (selling.has(id) || refused.has(id) || !book.universe.has(id)) continue;
    const held = value.get(id) ?? 0;
    const isNew = held <= EPS;
    if (isNew && (!book.buyable.has(id) || positions >= lim.maxHoldings || (!book.initialBuild && opened >= lim.maxBuysPerRound))) continue;
    const cap = Math.min(lim.maxPositionWeight, maxWeightOf?.(id) ?? 1);
    const room = Math.min(cap * total - held, lim.maxSectorWeight * total - sectorValue(sectorOf(id)));
    const add = Math.floor(Math.min(room, remaining) * 100) / 100;
    if (add < lim.minTradeGbp) continue;
    topUps.set(id, add);
    value.set(id, held + add);
    remaining -= add;
    if (isNew) {
      positions++;
      opened++;
    }
  }

  const out = proposals.map((p) => (topUps.has(p.securityId) && p.tradeGbp > 0 && !p.fullExit ? { ...p, tradeGbp: p.tradeGbp + topUps.get(p.securityId)! } : p));
  let i = 0;
  for (const [id, gbp] of topUps) if (!out.some((p) => p.securityId === id && p.tradeGbp > 0)) out.push({ securityId: id, tradeGbp: gbp, priority: 10_000 + i++ });
  return { proposals: out, topUps };
}
