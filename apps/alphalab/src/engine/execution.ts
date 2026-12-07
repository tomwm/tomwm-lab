// Shared simulated execution (ARCHITECTURE §5.3, D7). Pure and
// deterministic: every portfolio's orders go through this one function, so
// equivalent orders are always treated identically.
//
// Daily data only, so the conservative method is: fill at the next
// session's OPEN, never the close that informed the decision, moved against
// us by half the bid-ask spread plus slippage.

export type ExecutionCosts = {
  commissionGbp: number;
  /** Half-spread in basis points by 20-day average traded value in GBP. */
  halfSpreadBp: { liquid: number; mid: number; thin: number };
  liquidThresholdGbp: number; // ADV at or above: "liquid"
  midThresholdGbp: number; // ADV at or above: "mid", else "thin"
  slippageBp: number;
  fxFeeRate: number; // on the GBP value of every non-GBP trade
  ukStampDutyRate: number; // purchases of UK shares only (not ETFs, not sales)
  usWithholdingRate: number; // on US dividends
  maxAdvShare: number; // an order may not exceed this share of 20-day ADV
  maxOpenGap: number; // refuse a fill if the open moved more than this from the prior close, unless a split explains it
  minTradeGbp: number;
};

/** DECISIONS.md D7. */
export const DEFAULT_COSTS: ExecutionCosts = {
  commissionGbp: 0,
  halfSpreadBp: { liquid: 5, mid: 10, thin: 25 },
  liquidThresholdGbp: 100_000_000,
  midThresholdGbp: 10_000_000,
  slippageBp: 5,
  fxFeeRate: 0.0015,
  ukStampDutyRate: 0.005,
  usWithholdingRate: 0.15,
  maxAdvShare: 0.01,
  maxOpenGap: 0.4,
  minTradeGbp: 1000,
};

export type Market = {
  /** The session this order is trying to fill on. */
  date: string;
  /** The bar for that session, or null if none was published. */
  bar: { date: string; open: number | null } | null;
  prevClose: number | null;
  splitToday: boolean;
  /** 20-day average traded value, local currency. */
  advLocal: number | null;
  /** Local currency units per GBP (1 for GBP). */
  fx: number | null;
  currency: string;
  ukEquity: boolean;
};

export type OrderRequest =
  | { side: "buy"; budgetGbp: number } // spend at most this, costs included
  | { side: "sell"; qty: number } // shares
  | { side: "sell"; grossGbp: number; held: number }; // trim: sell about this much, at most what is held

export type Fill = {
  date: string;
  open: number;
  price: number;
  qty: number;
  grossLocal: number;
  fx: number;
  grossGbp: number;
  spreadBp: number;
  slippageBp: number;
  commissionGbp: number;
  stampDutyGbp: number;
  fxFeeGbp: number;
  /** Cash effect in GBP: negative for buys, positive for sells. */
  netGbp: number;
  liquidityCut: boolean;
};

export type ExecutionResult = { ok: true; fill: Fill } | { ok: false; reason: string };

const floorTo = (x: number, dp: number) => Math.floor(x * 10 ** dp + 1e-9) / 10 ** dp;
const ceil4 = (x: number) => Math.ceil(x * 1e4 - 1e-9) / 1e4 + 0; // + 0 turns -0 into 0
const floor4 = (x: number) => Math.floor(x * 1e4 + 1e-9) / 1e4 + 0;

export function halfSpreadBp(costs: ExecutionCosts, advGbp: number | null): number {
  if (advGbp == null) return costs.halfSpreadBp.thin;
  if (advGbp >= costs.liquidThresholdGbp) return costs.halfSpreadBp.liquid;
  if (advGbp >= costs.midThresholdGbp) return costs.halfSpreadBp.mid;
  return costs.halfSpreadBp.thin;
}

/** Why a market can't be traded on, or null if it can. */
export function priceProblem(m: Market, costs: ExecutionCosts): string | null {
  if (!m.bar || m.bar.date !== m.date) return "no price bar for the session";
  if (m.bar.open == null || !(m.bar.open > 0)) return "no valid opening price";
  if (m.fx == null || !(m.fx > 0)) return "no FX rate";
  if (m.prevClose != null && m.prevClose > 0 && !m.splitToday && Math.abs(m.bar.open / m.prevClose - 1) > costs.maxOpenGap) {
    return `open moved ${(Math.abs(m.bar.open / m.prevClose - 1) * 100).toFixed(0)}% from the prior close with no split`;
  }
  return null;
}

export function execute(order: OrderRequest, m: Market, costs: ExecutionCosts): ExecutionResult {
  const problem = priceProblem(m, costs);
  if (problem) return { ok: false, reason: problem };
  const open = m.bar!.open!;
  const fx = m.fx!;
  const gbpTrade = m.currency !== "GBP";
  const spread = halfSpreadBp(costs, m.advLocal == null ? null : m.advLocal / fx);
  const move = (spread + costs.slippageBp) / 1e4;
  const maxLocal = m.advLocal == null ? Infinity : m.advLocal * costs.maxAdvShare;
  const feeRate = gbpTrade ? costs.fxFeeRate : 0;

  if (order.side === "buy") {
    const price = open * (1 + move);
    const stampRate = m.ukEquity ? costs.ukStampDutyRate : 0;
    const spendable = order.budgetGbp - costs.commissionGbp;
    if (spendable <= 0) return { ok: false, reason: "budget below commission" };
    let qty = floorTo(((spendable / (1 + feeRate + stampRate)) * fx) / price, 6);
    let liquidityCut = false;
    if (qty * price > maxLocal) {
      qty = floorTo(maxLocal / price, 6);
      liquidityCut = true;
    }
    const cost = (q: number) => {
      const grossLocal = ceil4(q * price);
      const grossGbp = ceil4(grossLocal / fx);
      const fxFeeGbp = ceil4(grossGbp * feeRate);
      const stampDutyGbp = ceil4(grossGbp * stampRate);
      return { grossLocal, grossGbp, fxFeeGbp, stampDutyGbp, netGbp: -(grossGbp + fxFeeGbp + stampDutyGbp + costs.commissionGbp) };
    };
    // Rounding costs up can overshoot the budget by a fraction of a penny: take off a sliver.
    let c = cost(qty);
    if (-c.netGbp > order.budgetGbp) {
      qty = floorTo(qty - ((-c.netGbp - order.budgetGbp + 0.0005) * fx) / price - 1e-6, 6);
      c = cost(qty);
    }
    if (qty <= 0) return { ok: false, reason: "quantity rounds to zero" };
    if (-c.netGbp > order.budgetGbp + 1e-9) return { ok: false, reason: "costs exceed budget after rounding" };
    const { grossLocal, grossGbp, fxFeeGbp, stampDutyGbp, netGbp } = c;
    return { ok: true, fill: { date: m.date, open, price, qty, grossLocal, fx, grossGbp, spreadBp: spread, slippageBp: costs.slippageBp, commissionGbp: costs.commissionGbp, stampDutyGbp, fxFeeGbp, netGbp, liquidityCut } };
  }

  const price = open * (1 - move);
  let qty = "qty" in order ? order.qty : Math.min(order.held, floorTo(((order.grossGbp * fx) / price), 6));
  let liquidityCut = false;
  if (qty * price > maxLocal) {
    qty = floorTo(maxLocal / price, 6);
    liquidityCut = true;
  }
  if (qty <= 0) return { ok: false, reason: "quantity rounds to zero" };
  const grossLocal = floor4(qty * price);
  const grossGbp = floor4(grossLocal / fx);
  const fxFeeGbp = ceil4(grossGbp * feeRate);
  const netGbp = grossGbp - fxFeeGbp - costs.commissionGbp;
  return { ok: true, fill: { date: m.date, open, price, qty, grossLocal, fx, grossGbp, spreadBp: spread, slippageBp: costs.slippageBp, commissionGbp: costs.commissionGbp, stampDutyGbp: 0, fxFeeGbp, netGbp, liquidityCut } };
}

/** Cash from a dividend: gross and withholding, in local currency and GBP. */
export function dividendCash(qty: number, perShare: number, fx: number, withholdingRate: number) {
  const grossLocal = floor4(qty * perShare);
  const withheldLocal = ceil4(grossLocal * withholdingRate);
  return { grossLocal, withheldLocal, grossGbp: floor4(grossLocal / fx), withheldGbp: ceil4(withheldLocal / fx) };
}

/** One day's interest on a cash balance (actual/365, compounded daily). */
export function dailyInterest(cashGbp: number, ratePct: number): number {
  if (cashGbp <= 0) return 0;
  return floor4((cashGbp * ratePct) / 100 / 365);
}
