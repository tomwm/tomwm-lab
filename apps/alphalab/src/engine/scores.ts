// Generic factor scores for the market explorer (SPEC §19 page 5). These are
// descriptive and shared by every page; each strategy's own scoring lives in
// its versioned config (Phase 2).
//
// Method: each metric becomes a percentile (0–100) within the company's
// sector, oriented so higher is better, after winsorising at the 2nd/98th
// percentiles. Sectors with fewer than 8 values use the whole universe. A
// factor is the mean of its available metric percentiles and needs at least
// half of them.

export type Direction = "higher" | "lower";

export const FACTORS: Record<string, { metric: string; dir: Direction }[]> = {
  quality_score: [
    { metric: "roic_5y_median", dir: "higher" },
    { metric: "roe_5y_median", dir: "higher" },
    { metric: "gross_margin", dir: "higher" },
    { metric: "fcf_margin", dir: "higher" },
  ],
  valuation_score: [
    { metric: "fcf_yield", dir: "higher" },
    { metric: "earnings_yield", dir: "higher" },
    { metric: "ev_revenue", dir: "lower" },
  ],
  growth_score: [
    { metric: "revenue_growth_1y", dir: "higher" },
    { metric: "revenue_cagr_3y", dir: "higher" },
    { metric: "fcf_cagr_3y", dir: "higher" },
    { metric: "eps_growth_1y", dir: "higher" },
  ],
  resilience_score: [
    { metric: "net_debt_ebitda", dir: "lower" },
    { metric: "interest_coverage", dir: "higher" },
    { metric: "current_ratio", dir: "higher" },
  ],
  momentum_score: [
    { metric: "return_12m_ex1m", dir: "higher" },
    { metric: "return_6m", dir: "higher" },
    { metric: "price_vs_ma200", dir: "higher" },
  ],
};

export const MIN_SECTOR_SIZE = 8;

function quantile(sorted: number[], q: number) {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Percentile rank (0–100) of each value within its group; ties share the
 * average rank, so the result does not depend on input order.
 */
export function percentiles(
  values: { id: string; group: string; value: number | null }[],
  dir: Direction,
  minGroup = MIN_SECTOR_SIZE,
  winsorise: [number, number] = [0.02, 0.98],
): Map<string, number> {
  const present = values.filter((v): v is { id: string; group: string; value: number } => v.value != null && Number.isFinite(v.value));
  const all = present.map((v) => v.value).sort((a, b) => a - b);
  const [lo, hi] = [quantile(all, winsorise[0]), quantile(all, winsorise[1])];
  const clip = (x: number) => Math.min(hi, Math.max(lo, x));
  const groups = new Map<string, typeof present>();
  for (const v of present) groups.set(v.group, [...(groups.get(v.group) ?? []), v]);
  const out = new Map<string, number>();
  const rankWithin = (members: typeof present, scope: typeof present) => {
    const sorted = scope.map((v) => clip(v.value)).sort((a, b) => a - b);
    const n = sorted.length;
    for (const v of members) {
      const x = clip(v.value);
      let below = 0;
      let equal = 0;
      for (const y of sorted) {
        if (y < x) below++;
        else if (y === x) equal++;
      }
      const pct = n === 1 ? 50 : ((below + (equal - 1) / 2) / (n - 1)) * 100;
      out.set(v.id, dir === "higher" ? pct : 100 - pct);
    }
  };
  for (const members of groups.values()) rankWithin(members, members.length >= minGroup ? members : present);
  return out;
}

export function factorScores(
  rows: { id: string; sector: string | null; metrics: Record<string, number | null> }[],
): Map<string, Record<string, number | null>> {
  const result = new Map(rows.map((r) => [r.id, {} as Record<string, number | null>]));
  for (const [factor, parts] of Object.entries(FACTORS)) {
    const pcts = parts.map((p) => percentiles(rows.map((r) => ({ id: r.id, group: r.sector ?? "Unknown", value: r.metrics[p.metric] ?? null })), p.dir));
    for (const r of rows) {
      const vals = pcts.map((m) => m.get(r.id)).filter((x): x is number => x != null);
      result.get(r.id)![factor] = vals.length >= Math.ceil(parts.length / 2) ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    }
  }
  return result;
}
