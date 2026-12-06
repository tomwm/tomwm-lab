// Yahoo Finance chart endpoint: the same unofficial source yfinance wraps,
// called directly so the worker needs no Python. Treated as a prototype
// source (SPEC §7): personal, non-commercial use, checked for staleness and
// sanity, and replaceable behind the provider functions below.
//
// Yahoo's open/high/low/close are adjusted for splits but not dividends. We
// undo the split adjustment using the split events in the same response, so
// stored bars are raw prices as traded on the day.

import { politeFetch, GENERIC_UA } from "./http";

export const chartUrl = (symbol: string, fromUnix: number, toUnix: number) =>
  `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${fromUnix}&period2=${toUnix}&interval=1d&events=div%2Csplits&includeAdjustedClose=true`;

type ChartJson = {
  chart: {
    error: { code: string; description: string } | null;
    result: Array<{
      meta: {
        currency: string;
        exchangeTimezoneName: string;
        currentTradingPeriod?: { regular?: { start: number; end: number } };
      };
      timestamp?: number[];
      indicators: { quote: Array<{ open: (number | null)[]; high: (number | null)[]; low: (number | null)[]; close: (number | null)[]; volume: (number | null)[] }> };
      events?: {
        dividends?: Record<string, { amount: number; date: number }>;
        splits?: Record<string, { date: number; numerator: number; denominator: number }>;
      };
    }> | null;
  };
};

export type Bar = { date: string; open: number | null; high: number | null; low: number | null; close: number | null; volume: number | null; quality: "ok" | "suspect" | "missing" };
export type Split = { exDate: string; num: number; den: number };
export type Dividend = { exDate: string; amount: number };
export type ChartData = { currency: string; bars: Bar[]; splits: Split[]; dividends: Dividend[] };

export function localDate(unix: number, timeZone: string): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(unix * 1000));
}

/** Yahoo quotes some London listings in pence ("GBp"). Normalise to pounds. */
function currencyScale(c: string): { currency: string; scale: number } {
  if (c === "GBp" || c === "GBX") return { currency: "GBP", scale: 0.01 };
  if (c === "ILA") return { currency: "ILS", scale: 0.01 };
  return { currency: c, scale: 1 };
}

export function parseChart(json: ChartJson, nowUnix = Math.floor(Date.now() / 1000)): ChartData {
  if (json.chart.error) throw new Error(`Yahoo: ${json.chart.error.code} ${json.chart.error.description}`);
  const r = json.chart.result?.[0];
  if (!r) throw new Error("Yahoo: empty result");
  const tz = r.meta.exchangeTimezoneName;
  const { currency, scale } = currencyScale(r.meta.currency);
  const splits: Split[] = Object.values(r.events?.splits ?? {})
    .map((s) => ({ exDate: localDate(s.date, tz), num: s.numerator, den: s.denominator }))
    .filter((s) => s.num > 0 && s.den > 0)
    .sort((a, b) => a.exDate.localeCompare(b.exDate));
  // Factor to turn a split-adjusted value on `date` back into the raw value.
  const rawFactor = (date: string) => splits.filter((s) => s.exDate > date).reduce((f, s) => (f * s.num) / s.den, 1);

  // A bar for a session still in progress is not a daily bar yet.
  const live = r.meta.currentTradingPeriod?.regular;
  const liveDate = live && nowUnix < live.end ? localDate(live.start, tz) : null;

  const q = r.indicators.quote[0];
  const bars: Bar[] = [];
  (r.timestamp ?? []).forEach((ts, i) => {
    const date = localDate(ts, tz);
    if (date === liveDate) return;
    const f = rawFactor(date);
    const px = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? null : v * scale * f);
    const bar: Bar = {
      date,
      open: px(q.open[i]),
      high: px(q.high[i]),
      low: px(q.low[i]),
      close: px(q.close[i]),
      volume: q.volume[i] == null ? null : Math.round(q.volume[i]! / f),
      quality: "ok",
    };
    if (bar.close == null || bar.open == null) bar.quality = "missing";
    else if (bar.close <= 0 || bar.open <= 0 || (bar.high != null && bar.low != null && bar.high < bar.low)) bar.quality = "suspect";
    bars.push(bar);
  });
  // Yahoo occasionally repeats a date; keep the last.
  const byDate = new Map(bars.map((b) => [b.date, b]));

  const dividends: Dividend[] = Object.values(r.events?.dividends ?? {})
    .map((d) => {
      const exDate = localDate(d.date, tz);
      return { exDate, amount: d.amount * scale * rawFactor(exDate) };
    })
    .sort((a, b) => a.exDate.localeCompare(b.exDate));

  return { currency, bars: [...byDate.values()], splits, dividends };
}

export async function fetchChart(symbol: string, fromDate: string, toDate = new Date().toISOString().slice(0, 10)): Promise<ChartData> {
  const from = Math.floor(Date.parse(fromDate + "T00:00:00Z") / 1000);
  const to = Math.floor(Date.parse(toDate + "T23:59:59Z") / 1000);
  const res = await politeFetch(chartUrl(symbol, from, to), { minGapMs: 400, userAgent: GENERIC_UA, accept: "application/json" });
  return parseChart((await res.json()) as ChartJson);
}
