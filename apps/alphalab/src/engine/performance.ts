// Performance and risk measures (SPEC §20), all in GBP, from daily closing
// values. Pure functions. Portfolios have one deposit at the start and no
// later flows, so the time-weighted return equals the simple return of the
// value series; the code still chains daily returns so it stays right if
// flows are ever added (pass them in `flows`).

export type ValuePoint = { date: string; total: number };

/** Daily returns between consecutive points, net of external flows on the day. */
export function dailyReturns(series: ValuePoint[], flows: Map<string, number> = new Map()): { date: string; r: number }[] {
  const out: { date: string; r: number }[] = [];
  for (let i = 1; i < series.length; i++) {
    const prev = series[i - 1].total;
    if (prev <= 0) continue;
    out.push({ date: series[i].date, r: (series[i].total - (flows.get(series[i].date) ?? 0)) / prev - 1 });
  }
  return out;
}

export const twr = (rs: number[]) => rs.reduce((a, r) => a * (1 + r), 1) - 1;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs: number[]) => {
  if (xs.length < 2) return null;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
};

export function maxDrawdown(series: ValuePoint[]): { depth: number; peak: string | null; trough: string | null } {
  let peak = -Infinity;
  let peakDate: string | null = null;
  let best = { depth: 0, peak: null as string | null, trough: null as string | null };
  for (const p of series) {
    if (p.total > peak) [peak, peakDate] = [p.total, p.date];
    const dd = p.total / peak - 1;
    if (dd < best.depth) best = { depth: dd, peak: peakDate, trough: p.date };
  }
  return best;
}

/**
 * Risk measures from returns on the dates both series have. Annualised
 * with 252 trading periods. `rf` is the cash portfolio's return series
 * (SONIA), `bench` the primary benchmark's (VUAG).
 * Too few points → nulls rather than misleading numbers.
 */
export function riskMeasures(p: { date: string; r: number }[], rf: { date: string; r: number }[], bench: { date: string; r: number }[], minPoints = 20) {
  const rfBy = new Map(rf.map((x) => [x.date, x.r]));
  const bBy = new Map(bench.map((x) => [x.date, x.r]));
  const rs = p.map((x) => x.r);
  const ann = Math.sqrt(252);
  const vol = sd(rs);
  const excess = p.map((x) => x.r - (rfBy.get(x.date) ?? 0));
  const downside = excess.filter((x) => x < 0);
  const dd = downside.length ? Math.sqrt(downside.reduce((a, x) => a + x * x, 0) / excess.length) : null;
  const paired = p.filter((x) => bBy.has(x.date)).map((x) => [x.r, bBy.get(x.date)!] as const);
  let beta: number | null = null;
  let te: number | null = null;
  if (paired.length >= minPoints) {
    const mp = mean(paired.map((x) => x[0]));
    const mb = mean(paired.map((x) => x[1]));
    const cov = paired.reduce((a, [x, y]) => a + (x - mp) * (y - mb), 0) / (paired.length - 1);
    const varB = paired.reduce((a, [, y]) => a + (y - mb) ** 2, 0) / (paired.length - 1);
    beta = varB > 0 ? cov / varB : null;
    const diff = sd(paired.map(([x, y]) => x - y));
    te = diff == null ? null : diff * ann;
  }
  const enough = rs.length >= minPoints;
  return {
    points: rs.length,
    volatility: enough && vol != null ? vol * ann : null,
    sharpe: enough && vol ? (mean(excess) / vol) * ann : null,
    sortino: enough && dd ? (mean(excess) / dd) * ann : null,
    beta,
    trackingError: te,
  };
}

/** Herfindahl index of weights (1 = one holding, 1/n = n equal holdings). */
export const concentration = (weights: number[]) => weights.reduce((a, w) => a + w * w, 0);

/**
 * The cash effect (D12): what a book would be worth had its cash always been
 * invested pro rata in its own holdings. Chains the holdings' daily return
 * (value change net of trades, plus dividends) from the first day the book
 * holds anything; until then it is cash like everyone else. Actual value
 * minus this is what holding cash added or cost.
 */
export function fullyInvestedSeries(
  points: { date: string; holdings: number; total: number }[],
  flows: Map<string, { netBuys: number; dividends: number }>,
): { date: string; value: number }[] {
  const out: { date: string; value: number }[] = [];
  let value = points[0]?.total ?? 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const prev = points[i - 1];
    if (prev && prev.holdings > 0) {
      const f = flows.get(p.date) ?? { netBuys: 0, dividends: 0 };
      value *= 1 + (p.holdings - prev.holdings - f.netBuys + f.dividends) / prev.holdings;
    } else if (prev) {
      // Nothing held yesterday: follow the actual book (all cash, earning interest).
      value *= p.total / prev.total;
    }
    out.push({ date: p.date, value });
  }
  return out;
}
