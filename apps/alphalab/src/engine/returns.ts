// Buffett AI v3 (D13): the arithmetic the model supplies inputs for and
// the code computes. Pure functions, no database.
//
// Expected return: owner earnings per share grow at a stated rate for the
// horizon; the holder collects the paid-out share of each year's earnings
// and sells at an exit multiple of the final year's. The annualised return
// on today's price is
//
//   ER = ((exitMultiple·E_h + Σ_{t=1..h} payout·E_t) / price)^(1/h) − 1,   E_t = E_0·(1+g)^t
//
// Dividends aren't reinvested, so this slightly understates a compounding
// holder; it is the same for every name, so rankings are unaffected.

export type ReturnInputs = {
  ownerEarningsPerShare: number;
  growthPerShare: number;
  payoutRatio: number;
  exitMultiple: number;
  horizonYears: number;
};

/** Annualised total return on today's price, or null if it can't be computed. */
export function expectedReturn(x: ReturnInputs | null | undefined, price: number | null | undefined): number | null {
  if (!x || price == null || !(price > 0)) return null;
  const h = Math.round(x.horizonYears);
  if (h < 1 || !Number.isFinite(x.ownerEarningsPerShare) || !Number.isFinite(x.growthPerShare) || x.growthPerShare <= -1) return null;
  let paid = 0;
  let e = x.ownerEarningsPerShare;
  for (let t = 1; t <= h; t++) {
    e *= 1 + x.growthPerShare;
    paid += Math.max(0, x.payoutRatio) * e;
  }
  const value = x.exitMultiple * e + paid;
  if (value <= 0) return -1;
  return (value / price) ** (1 / h) - 1;
}

/** Loss to the bear-case value from today's price: −0.3 is 30% down. Null without a bear case. */
export function downside(bearValuePerShare: number | null | undefined, price: number | null | undefined): number | null {
  if (bearValuePerShare == null || price == null || !(price > 0)) return null;
  return Math.min(0, bearValuePerShare / price - 1);
}

export type SizingRule = {
  /** Highest weight at purchase by downside, most lenient first: a downside at or above `downside` allows `maxWeight`. */
  bands: { downside: number; maxWeight: number }[];
  /** Below every band, or with no bear case. */
  floorWeight: number;
  /** A confidence below this caps the weight at `maxWeight`. */
  lowConfidence: { below: number; maxWeight: number };
};

/** The largest weight sizing allows at purchase, and why. */
export function sizeCap(d: number | null, confidence: number | null, rule: SizingRule): { maxWeight: number; why: string } {
  let maxWeight = rule.floorWeight;
  let why = d == null ? "no bear case" : `downside ${(d * 100).toFixed(0)}%`;
  if (d != null) {
    const band = [...rule.bands].sort((a, b) => b.downside - a.downside).find((b) => d >= b.downside - 1e-9);
    if (band) maxWeight = band.maxWeight;
  }
  if (confidence != null && confidence < rule.lowConfidence.below && rule.lowConfidence.maxWeight < maxWeight) {
    maxWeight = rule.lowConfidence.maxWeight;
    why += `, confidence ${confidence.toFixed(2)}`;
  }
  return { maxWeight, why };
}

export type SwitchCandidate = { sell: string; sellReturn: number; buy: string; buyReturn: number; gap: number; roundTripCost: number };

/**
 * Holdings expected to return less than the hurdle, each paired with the
 * best unheld name that clears it, where the gap in expected return over a
 * year exceeds the cost of selling one and buying the other. The worst
 * holdings first, at most `max`.
 */
export function switchCandidates(
  held: { securityId: string; er: number | null }[],
  unheld: { securityId: string; er: number | null }[],
  hurdle: number,
  roundTripCost: number,
  max = 5,
): SwitchCandidate[] {
  const best = unheld.filter((u) => u.er != null && u.er >= hurdle).sort((a, b) => b.er! - a.er! || (a.securityId < b.securityId ? -1 : 1))[0];
  if (!best) return [];
  return held
    .filter((h) => h.er != null && h.er < hurdle && best.er! - h.er > roundTripCost)
    .sort((a, b) => a.er! - b.er! || (a.securityId < b.securityId ? -1 : 1))
    .slice(0, max)
    .map((h) => ({ sell: h.securityId, sellReturn: h.er!, buy: best.securityId, buyReturn: best.er!, gap: best.er! - h.er!, roundTripCost }));
}
