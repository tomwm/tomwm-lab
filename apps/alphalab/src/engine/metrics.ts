// The shared, deterministic metric library (SPEC §8). Pure functions of a
// point-in-time fact set and a price history; no I/O, no clock. Every metric
// is null when an input is missing, with a note saying why, and never
// silently zero.

import { PitFacts, type Picked, days } from "./pit";
import type { ConceptName } from "./concepts";
import { fcfDcf, impliedGrowth, ownerEarningsValue, type ValuationInputs } from "./valuation";

export type PriceBar = { date: string; close: number }; // raw close, ascending dates
export type SplitEvent = { exDate: string; ratio: number }; // new shares per old share

export type MetricValue = { value: number | null; note?: string };
export type Metrics = Record<string, MetricValue>;

const div = (a: number | null | undefined, b: number | null | undefined): number | null =>
  a == null || b == null || b === 0 || !Number.isFinite(a) || !Number.isFinite(b) ? null : a / b;

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function stdev(xs: number[]): number | null {
  if (xs.length < 2) return null;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (xs.length - 1));
}

/** Compound annual growth; null unless both ends are positive. */
export function cagr(first: number | null, last: number | null, years: number): number | null {
  if (first == null || last == null || first <= 0 || last <= 0 || years <= 0) return null;
  return (last / first) ** (1 / years) - 1;
}

// ------------------------------------------------------------ fundamentals

type Year = {
  end: string;
  revenue: number | null;
  grossProfit: number | null;
  operatingIncome: number | null;
  operatingIncomeDerived: boolean;
  netIncome: number | null;
  ocf: number | null;
  capex: number | null;
  fcf: number | null;
  depreciation: number | null;
  interest: number | null;
  pretax: number | null;
  tax: number | null;
  equity: number | null;
  debt: number | null;
  debtNote?: string;
  cash: number | null;
  sti: number | null;
  dilutedShares: number | null;
  /** Statements restate share counts for splits before they are issued, so later splits count from here. */
  dilutedSharesFiledAt: string | null;
  currentAssets: number | null;
  currentLiabilities: number | null;
  dividendsPaid: number | null;
  buybacks: number | null;
  epsDiluted: number | null;
  epsDilutedFiledAt: string | null;
};

const v = (p: Picked | null) => (p ? p.value : null);

/**
 * Total debt = long-term debt (including its current portion) + short-term
 * borrowings. When a filing tags no debt at all but has a balance sheet, debt
 * is taken as zero and the note says so; that inference is counted in data
 * quality, not hidden.
 */
function debtAt(pf: PitFacts, at: (c: ConceptName) => Picked | null): { value: number | null; note?: string } {
  const ltd = at("longTermDebt");
  const nonCur = at("longTermDebtNoncurrent");
  const cur = at("longTermDebtCurrent");
  const st = at("shortTermBorrowings");
  if (!ltd && !nonCur && !cur && !st) {
    return at("totalLiabilities") || at("totalAssets") ? { value: 0, note: "inferred_zero: no debt tagged" } : { value: null, note: "no balance sheet" };
  }
  const longTerm = ltd ? ltd.value : (nonCur?.value ?? 0) + (cur?.value ?? 0);
  return { value: longTerm + (st?.value ?? 0) };
}

export function fiscalYear(pf: PitFacts, end: string): Year {
  const a = (c: ConceptName) => pf.annual(c, end);
  const revenue = v(a("revenue"));
  const cost = v(a("costOfRevenue"));
  const gp = v(a("grossProfit")) ?? (revenue != null && cost != null ? revenue - cost : null);
  const ocf = v(a("operatingCashFlow"));
  const capex = v(a("capex"));
  const debt = debtAt(pf, a);
  const op = ebit(v(a("operatingIncome")), v(a("pretaxIncome")), v(a("interestExpense")));
  return {
    end,
    revenue,
    grossProfit: gp,
    operatingIncome: op.value,
    operatingIncomeDerived: op.derived,
    netIncome: v(a("netIncome")),
    ocf,
    capex,
    // Capex is reported as a positive payment; a company with no capex tag has unknown, not zero, FCF.
    fcf: ocf != null && capex != null ? ocf - capex : null,
    depreciation: v(a("depreciation")),
    interest: v(a("interestExpense")),
    pretax: v(a("pretaxIncome")),
    tax: v(a("incomeTax")),
    equity: v(a("equity")),
    debt: debt.value,
    debtNote: debt.note,
    cash: v(a("cash")),
    sti: v(a("shortTermInvestments")),
    dilutedShares: v(a("dilutedShares")),
    dilutedSharesFiledAt: a("dilutedShares")?.filedAt ?? null,
    currentAssets: v(a("currentAssets")),
    currentLiabilities: v(a("currentLiabilities")),
    dividendsPaid: v(a("dividendsPaid")),
    buybacks: v(a("buybacks")),
    epsDiluted: v(a("epsDiluted")),
    epsDilutedFiledAt: a("epsDiluted")?.filedAt ?? null,
  };
}

/** NOPAT ÷ average invested capital (BUFFETT_QUANT.md §2). */
export function roic(y: Year, prev: Year | null): number | null {
  if (y.operatingIncome == null) return null;
  const eff = div(y.tax, y.pretax);
  const taxRate = eff == null || !Number.isFinite(eff) ? 0.21 : Math.min(0.3, Math.max(0.1, eff));
  const ic = (x: Year) => (x.debt == null || x.equity == null ? null : x.debt + x.equity - (x.cash ?? 0) - (x.sti ?? 0));
  const now = ic(y);
  const before = prev ? ic(prev) : null;
  const avg = now != null && before != null ? (now + before) / 2 : now;
  if (avg == null || avg <= 0) return null;
  return (y.operatingIncome * (1 - taxRate)) / avg;
}

export function roe(y: Year, prev: Year | null): number | null {
  if (y.netIncome == null || y.equity == null) return null;
  const avg = prev?.equity != null ? (y.equity + prev.equity) / 2 : y.equity;
  return avg > 0 ? y.netIncome / avg : null;
}

/**
 * Operating income, or when a company doesn't present that subtotal (many
 * pharma and energy companies don't), pre-tax income plus interest expense
 * as an EBIT proxy. Flagged as derived wherever it is used.
 */
export function ebit(op: number | null, pretax: number | null, interest: number | null): { value: number | null; derived: boolean } {
  if (op != null) return { value: op, derived: false };
  if (pretax != null) return { value: pretax + (interest ?? 0), derived: true };
  return { value: null, derived: false };
}

// ------------------------------------------------------------ prices

/** Close on or before `date`, with its date. */
export function closeOn(bars: PriceBar[], date: string): PriceBar | null {
  let lo = 0;
  let hi = bars.length - 1;
  let ans: PriceBar | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].date <= date) {
      ans = bars[mid];
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/** Price return between two dates, corrected for splits in between. */
export function priceReturn(bars: PriceBar[], splits: SplitEvent[], from: string, to: string): number | null {
  const a = closeOn(bars, from);
  const b = closeOn(bars, to);
  if (!a || !b || a.date === b.date || a.close <= 0) return null;
  if (days(a.date, from) > 7) return null; // no price near the start: history too short
  const factor = splits.filter((s) => s.exDate > a.date && s.exDate <= b.date).reduce((f, s) => f * s.ratio, 1);
  return (b.close * factor) / a.close - 1;
}

const shiftMonths = (d: string, m: number) => {
  const x = new Date(d + "T00:00:00Z");
  x.setUTCMonth(x.getUTCMonth() + m);
  return x.toISOString().slice(0, 10);
};

/** Product of split ratios with ex-date in (after, upTo]: how many shares one share then became. */
export function splitFactor(splits: SplitEvent[], after: string, upTo: string): number {
  return splits.filter((s) => s.exDate > after && s.exDate <= upTo).reduce((f, s) => f * s.ratio, 1);
}

/** Closes over the last `n` bars up to `date`, restated in today's shares (earlier prices divided by later splits). */
export function adjustedTail(bars: PriceBar[], splits: SplitEvent[], date: string, n: number): number[] {
  const end = bars.findLastIndex((b) => b.date <= date);
  if (end < 0) return [];
  const slice = bars.slice(Math.max(0, end - n + 1), end + 1);
  return slice.map((b) => b.close / splitFactor(splits, b.date, bars[end].date));
}

// ------------------------------------------------------------ all metrics

export type MetricInputs = {
  facts: PitFacts;
  bars: PriceBar[];
  volumes: { date: string; volume: number | null }[];
  splits: SplitEvent[];
  dividends: { exDate: string; amount: number }[]; // raw per share
  asOf: string; // snapshot date: prices on or before it, facts filed before it
};

export function computeMetrics(inp: MetricInputs): Metrics {
  const m: Metrics = {};
  const set = (k: string, value: number | null, note?: string) => {
    m[k] = { value: value != null && Number.isFinite(value) ? value : null, ...(note ? { note } : {}) };
  };
  const pf = inp.facts;

  // --- price
  const last = closeOn(inp.bars, inp.asOf);
  const price = last && days(last.date, inp.asOf) <= 5 ? last.close : null;
  set("price", price, last ? (price == null ? `stale: last close ${last.date}` : `close ${last.date}`) : "no prices");

  // --- fiscal years
  const ends = pf.lastYears(6);
  const years = ends.map((e) => fiscalYear(pf, e));
  const fy = years.at(-1) ?? null;
  const prevFy = years.at(-2) ?? null;
  const last5 = years.slice(-5);
  set("fy_count", pf.fiscalYearEnds.length);
  set("latest_fy_age_days", fy ? days(fy.end, inp.asOf) : null, fy ? `FY end ${fy.end}` : "no annual report filed");

  // --- TTM flows
  const ttm = (c: ConceptName) => pf.ttm(c);
  const revT = ttm("revenue");
  const opRaw = ttm("operatingIncome");
  const pretaxT = ttm("pretaxIncome");
  const opE = ebit(opRaw?.value ?? null, pretaxT?.value ?? null, ttm("interestExpense")?.value ?? null);
  const opT = opE.value == null ? null : { value: opE.value };
  const niT = ttm("netIncome");
  const ocfT = ttm("operatingCashFlow");
  const capexT = ttm("capex");
  const daT = ttm("depreciation");
  const intT = ttm("interestExpense");
  const gpT = ttm("grossProfit");
  const costT = ttm("costOfRevenue");
  const gpTtm = gpT?.value ?? (revT && costT ? revT.value - costT.value : null);
  const fcfTtm = ocfT && capexT ? ocfT.value - capexT.value : null;
  const ebitdaTtm = opT && daT ? opT.value + daT.value : null;
  set("revenue_ttm", revT?.value ?? null, revT ? `${revT.method}${revT.fallback ? ", fallback tag " + revT.tag : ""}` : undefined);
  set("net_income_ttm", niT?.value ?? null);
  set("fcf_ttm", fcfTtm, ocfT && !capexT ? "no capex tag" : undefined);
  set("ebitda_ttm", ebitdaTtm, opE.derived ? "EBIT derived: pre-tax income + interest" : undefined);
  set("operating_income_ttm", opT?.value ?? null, opE.derived ? "derived: pre-tax income + interest" : undefined);

  // --- balance sheet (latest)
  const latestBs = pf.latestInstant("totalAssets")?.periodEnd ?? null;
  const at = (c: ConceptName) => (latestBs ? pf.latestInstant(c) && pf.latestInstant(c)!.periodEnd === latestBs ? pf.latestInstant(c) : null : null);
  const debt = latestBs ? debtAt(pf, at) : { value: null, note: "no balance sheet" };
  const cash = at("cash")?.value ?? null;
  const sti = at("shortTermInvestments")?.value ?? 0;
  const netDebt = debt.value != null && cash != null ? debt.value - cash - sti : null;
  set("total_debt", debt.value, debt.note);
  set("cash", cash);
  set("net_debt", netDebt, debt.note);

  // --- size
  // Shares outstanding, restated into today's shares. Preferred: the cover-
  // page count, if under 400 days old (multi-class companies often stop
  // reporting it in a form companyfacts keeps, leaving a years-old figure).
  // Otherwise the latest diluted weighted-average count from any filing, if
  // its period ended under 400 days ago. Otherwise unknown.
  // A cover count is as of its own date; statement figures as of their
  // filing (ASC 260 restates them for splits before issue).
  const dei = pf.latestInstant("sharesOutstanding");
  const deiFresh = dei != null && days(dei.periodEnd, inp.asOf) <= 400;
  const dilutedAny = pf.latestDuration("dilutedShares");
  const diluted = dilutedAny != null && days(dilutedAny.periodEnd, inp.asOf) <= 400 ? dilutedAny : null;
  const sharesSrc = deiFresh ? { value: dei.value, from: dei.periodEnd, label: `dei ${dei.periodEnd}` } : diluted ? { value: diluted.value, from: diluted.filedAt, label: `diluted weighted average, period to ${diluted.periodEnd}${dei ? ` (cover count from ${dei.periodEnd} too old)` : ""}` } : null;
  const sharesSplit = sharesSrc ? splitFactor(inp.splits, sharesSrc.from, inp.asOf) : 1;
  const sharesN = sharesSrc ? sharesSrc.value * sharesSplit : null;
  const mcap = price != null && sharesN != null ? price * sharesN : null;
  const ev = mcap != null && netDebt != null ? mcap + netDebt : null;
  set("shares", sharesN, sharesSrc ? `${sharesSrc.label}${sharesSplit !== 1 ? `, ×${sharesSplit} for later splits` : ""}` : dilutedAny || dei ? "share counts too old" : "no share count");
  set("market_cap", mcap);
  set("enterprise_value", ev);

  // --- quality
  const roics = years.map((y, i) => (i === 0 ? null : roic(y, years[i - 1]))).slice(-5).filter((x): x is number => x != null);
  const roes = years.map((y, i) => (i === 0 ? null : roe(y, years[i - 1]))).slice(-5).filter((x): x is number => x != null);
  set("roic", fy ? roic(fy, prevFy) : null);
  set("roic_5y_median", roics.length >= 3 ? median(roics) : null, `${roics.length} years`);
  set("roe", fy ? roe(fy, prevFy) : null);
  set("roe_5y_median", roes.length >= 3 ? median(roes) : null, `${roes.length} years`);
  set("gross_margin", div(gpTtm, revT?.value));
  set("operating_margin", div(opT?.value, revT?.value));
  set("net_margin", div(niT?.value, revT?.value));
  set("fcf_margin", div(fcfTtm, revT?.value));
  const conv = last5.map((y) => (y.netIncome != null && y.netIncome > 0 ? div(y.fcf, y.netIncome) : null)).filter((x): x is number => x != null);
  set("cash_conversion_5y", conv.length >= 3 ? median(conv) : null);
  const opm = last5.map((y) => div(y.operatingIncome, y.revenue)).filter((x): x is number => x != null);
  set("op_margin_stdev_5y", opm.length >= 4 ? stdev(opm) : null);
  const known = (k: keyof Year) => last5.filter((y) => y[k] != null).length;
  set("fcf_positive_years_5", last5.length === 5 && known("fcf") === 5 ? last5.filter((y) => y.fcf! > 0).length : null, `${known("fcf")} of ${last5.length} years known`);
  set("profit_years_5", last5.length === 5 && known("netIncome") === 5 ? last5.filter((y) => y.netIncome! > 0).length : null);

  // --- valuation
  set("pe", niT && niT.value > 0 ? div(mcap, niT.value) : null, niT && niT.value <= 0 ? "loss-making" : undefined);
  set("p_fcf", fcfTtm != null && fcfTtm > 0 ? div(mcap, fcfTtm) : null);
  set("ev_ebitda", ebitdaTtm != null && ebitdaTtm > 0 ? div(ev, ebitdaTtm) : null);
  set("ev_revenue", div(ev, revT?.value));
  set("fcf_yield", ev != null && ev > 0 ? div(fcfTtm, ev) : null);
  set("earnings_yield", ev != null && ev > 0 ? div(opT?.value, ev) : null);
  const equity = at("equity")?.value ?? null;
  set("price_to_book", equity != null && equity > 0 ? div(mcap, equity) : null);

  // --- growth
  const revs = years.map((y) => y.revenue);
  set("revenue_growth_1y", years.length >= 2 ? (div(revs.at(-1), revs.at(-2)) ?? NaN) - 1 : null);
  set("revenue_cagr_3y", years.length >= 4 ? cagr(revs.at(-4)!, revs.at(-1)!, 3) : null);
  set("revenue_cagr_5y", years.length >= 6 ? cagr(revs.at(-6)!, revs.at(-1)!, 5) : null);
  const eps = (y: Year) => (y.epsDiluted == null ? null : y.epsDiluted / splitFactor(inp.splits, y.epsDilutedFiledAt ?? y.end, inp.asOf));
  set("eps_growth_1y", years.length >= 2 && (eps(years.at(-2)!) ?? 0) > 0 ? (div(eps(years.at(-1)!), eps(years.at(-2)!)) ?? NaN) - 1 : null);
  set("fcf_cagr_3y", years.length >= 4 ? cagr(years.at(-4)!.fcf, years.at(-1)!.fcf, 3) : null);

  // --- resilience
  set("debt_to_equity", equity != null && equity > 0 ? div(debt.value, equity) : null);
  set("net_debt_ebitda", ebitdaTtm != null && ebitdaTtm > 0 ? div(netDebt, ebitdaTtm) : null);
  set(
    "interest_coverage",
    opT == null ? null : intT && intT.value > 0 ? opT.value / intT.value : debt.value === 0 ? 1000 : null,
    !intT && debt.value === 0 ? "no debt: capped at 1000" : !intT ? "interest not reported" : undefined,
  );
  set("current_ratio", div(at("currentAssets")?.value, at("currentLiabilities")?.value));

  // --- shareholder value
  const yearAgo = shiftMonths(inp.asOf, -12);
  const divs12 = inp.dividends.filter((d) => d.exDate > yearAgo && d.exDate <= inp.asOf);
  // Dividends are raw per share; restate older ones for later splits.
  const divPs = divs12.reduce((a, d) => a + d.amount / inp.splits.filter((s) => s.exDate > d.exDate && s.exDate <= inp.asOf).reduce((f, s) => f * s.ratio, 1), 0);
  set("dividend_yield", price ? divPs / price : null);
  set("payout_ratio", fy?.netIncome != null && fy.netIncome > 0 && fy.dividendsPaid != null ? fy.dividendsPaid / fy.netIncome : null);
  set("buyback_yield", mcap ? div(ttm("buybacks")?.value ?? null, mcap) : null);
  const ds = years.map((y) => (y.dilutedShares == null ? null : y.dilutedShares * splitFactor(inp.splits, y.dilutedSharesFiledAt ?? y.end, inp.asOf)));
  set("share_count_cagr_5y", years.length >= 6 ? cagr(ds.at(-6)!, ds.at(-1)!, 5) : years.length >= 4 ? cagr(ds.at(-4)!, ds.at(-1)!, 3) : null, years.length >= 6 ? "5y" : "3y");

  // --- momentum and trading
  const r = (months: number, skip = 0) => priceReturn(inp.bars, inp.splits, shiftMonths(inp.asOf, -months), shiftMonths(inp.asOf, -skip));
  set("return_1m", r(1));
  set("return_3m", r(3));
  set("return_6m", r(6));
  set("return_12m", r(12));
  set("return_12m_ex1m", r(12, 1));
  const tail = adjustedTail(inp.bars, inp.splits, inp.asOf, 253);
  const logRets = tail.slice(1).map((c, i) => Math.log(c / tail[i]));
  set("volatility_1y", logRets.length >= 200 ? stdev(logRets)! * Math.sqrt(252) : null);
  const ma = (n: number) => (tail.length >= n ? tail.slice(-n).reduce((a, b) => a + b, 0) / n : null);
  set("price_vs_ma200", div(tail.at(-1), ma(200)) != null ? div(tail.at(-1), ma(200))! - 1 : null);
  set("ma50_vs_ma200", div(ma(50), ma(200)) != null ? div(ma(50), ma(200))! - 1 : null);
  const end = inp.bars.findLastIndex((b) => b.date <= inp.asOf);
  const window = end >= 19 ? inp.bars.slice(end - 19, end + 1) : [];
  const vols = inp.volumes.filter((x) => window.some((b) => b.date === x.date));
  const traded = window.map((b) => b.close * (vols.find((x) => x.date === b.date)?.volume ?? NaN)).filter(Number.isFinite);
  set("adv_20d_value", traded.length >= 15 ? traded.reduce((a, b) => a + b, 0) / traded.length : null);

  // --- Buffett inputs (BUFFETT_QUANT.md)
  set("net_income_last_fy", fy?.netIncome ?? null);
  set("interest_reported", intT ? 1 : opT ? 0 : null, intT ? undefined : "interest expense not reported as its own line");
  const fcf3 = years.slice(-3).map((y) => y.fcf);
  const fcfAvg3y = fcf3.length === 3 && fcf3.every((x) => x != null) ? (fcf3 as number[]).reduce((a, b) => a + b, 0) / 3 : null;
  set("fcf_avg_3y", fcfAvg3y);
  set("reinvestment_return_5y", reinvestmentReturn(years.slice(-6)));

  // --- valuation models
  const vin: ValuationInputs = {
    fcfTtm,
    fcfAvg3y,
    revenueCagr5y: m.revenue_cagr_5y?.value ?? null,
    revenueCagr3y: m.revenue_cagr_3y?.value ?? null,
    netDebt,
    shares: sharesN,
  };
  const dcf = fcfDcf(vin);
  set("dcf_value_pessimistic", dcf.perShare.pessimistic, dcf.note);
  set("dcf_value_base", dcf.perShare.base, dcf.assumptions.base ? `start FCF ${Math.round(dcf.assumptions.base.startingCashFlow / 1e6)}M, growth ${(dcf.assumptions.base.growthYears1to5 * 100).toFixed(1)}%, discount 9%, terminal 2.5%` : dcf.note);
  set("dcf_value_optimistic", dcf.perShare.optimistic, dcf.note);
  const base = dcf.perShare.base;
  set("margin_of_safety", base != null && base > 0 && price != null ? (base - price) / base : null, base != null && base <= 0 ? "base value not positive" : undefined);
  set("implied_growth", impliedGrowth(price, vin));
  const oe = niT && daT && capexT ? niT.value + daT.value - capexT.value : null;
  set("owner_earnings_ttm", oe, "net income + depreciation − total capex");
  set("owner_earnings_value", ownerEarningsValue(oe, vin));

  return m;
}

/**
 * Change in operating income over the period ÷ cumulative net investment
 * (capex − depreciation + change in working capital). Null when the company
 * did not reinvest on net, where the ratio means nothing. Capped at ±100%.
 */
export function reinvestmentReturn(years: Year[]): number | null {
  if (years.length < 2) return null;
  const first = years[0];
  const last = years.at(-1)!;
  if (first.operatingIncome == null || last.operatingIncome == null) return null;
  const wc = (y: Year) => (y.currentAssets == null || y.currentLiabilities == null ? null : y.currentAssets - (y.cash ?? 0) - (y.sti ?? 0) - y.currentLiabilities);
  let invest = 0;
  for (const y of years.slice(1)) {
    if (y.capex == null || y.depreciation == null) return null;
    invest += y.capex - y.depreciation;
  }
  const w0 = wc(first);
  const w1 = wc(last);
  if (w0 != null && w1 != null) invest += w1 - w0;
  if (invest <= 0) return null;
  return Math.max(-1, Math.min(1, (last.operatingIncome - first.operatingIncome) / invest));
}
