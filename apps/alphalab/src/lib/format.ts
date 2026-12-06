export const dash = "—";

export function money(v: number | null | undefined, currency = "USD"): string {
  if (v == null) return dash;
  const sym = currency === "GBP" ? "£" : currency === "USD" ? "$" : "";
  const a = Math.abs(v);
  const sign = v < 0 ? "−" : "";
  if (a >= 1e12) return `${sign}${sym}${(a / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `${sign}${sym}${(a / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${sign}${sym}${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${sign}${sym}${(a / 1e3).toFixed(1)}K`;
  return `${sign}${sym}${a.toFixed(2)}`;
}

export function price(v: number | null | undefined): string {
  return v == null ? dash : v.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function pct(v: number | null | undefined, digits = 1): string {
  if (v == null) return dash;
  return `${v < 0 ? "−" : ""}${Math.abs(v * 100).toFixed(digits)}%`;
}

export function ratio(v: number | null | undefined, digits = 1): string {
  if (v == null) return dash;
  return `${v < 0 ? "−" : ""}${Math.abs(v).toFixed(digits)}×`;
}

export function score(v: number | null | undefined): string {
  return v == null ? dash : Math.round(v).toString();
}

export function int(v: number | null | undefined): string {
  return v == null ? dash : Math.round(v).toLocaleString("en-GB");
}

/** How each metric is displayed. Unlisted metrics use `ratio`. */
export const METRIC_FORMAT: Record<string, (v: number | null) => string> = {
  price,
  market_cap: (v) => money(v),
  enterprise_value: (v) => money(v),
  revenue_ttm: (v) => money(v),
  net_income_ttm: (v) => money(v),
  fcf_ttm: (v) => money(v),
  ebitda_ttm: (v) => money(v),
  total_debt: (v) => money(v),
  net_debt: (v) => money(v),
  cash: (v) => money(v),
  adv_20d_value: (v) => money(v),
  shares: (v) => (v == null ? dash : `${(v / 1e6).toFixed(1)}M`),
  fy_count: int,
  latest_fy_age_days: (v) => (v == null ? dash : `${Math.round(v)} days`),
  fcf_positive_years_5: (v) => (v == null ? dash : `${v} of 5`),
  profit_years_5: (v) => (v == null ? dash : `${v} of 5`),
  data_coverage: (v) => pct(v, 0),
  pe: ratio,
  p_fcf: ratio,
  ev_ebitda: ratio,
  ev_revenue: ratio,
  price_to_book: ratio,
  debt_to_equity: (v) => ratio(v, 2),
  net_debt_ebitda: (v) => ratio(v, 2),
  interest_coverage: (v) => (v != null && v >= 1000 ? "no debt" : ratio(v)),
  current_ratio: (v) => ratio(v, 2),
  dcf_value_pessimistic: price,
  dcf_value_base: price,
  dcf_value_optimistic: price,
  owner_earnings_value: price,
  owner_earnings_ttm: (v) => money(v),
  fcf_avg_3y: (v) => money(v),
  net_income_last_fy: (v) => money(v),
  interest_reported: (v) => (v == null ? dash : v ? "yes" : "no"),
  quality_score: score,
  valuation_score: score,
  growth_score: score,
  resilience_score: score,
  momentum_score: score,
};

export const PERCENT_METRICS = new Set([
  "roic", "roic_5y_median", "roe", "roe_5y_median", "gross_margin", "operating_margin", "net_margin", "fcf_margin",
  "cash_conversion_5y", "op_margin_stdev_5y", "fcf_yield", "earnings_yield", "revenue_growth_1y", "revenue_cagr_3y",
  "revenue_cagr_5y", "eps_growth_1y", "fcf_cagr_3y", "dividend_yield", "payout_ratio", "buyback_yield", "share_count_cagr_5y",
  "return_1m", "return_3m", "return_6m", "return_12m", "return_12m_ex1m", "volatility_1y", "price_vs_ma200", "ma50_vs_ma200",
  "margin_of_safety", "implied_growth", "reinvestment_return_5y",
]);

export function formatMetric(metric: string, v: number | null): string {
  if (PERCENT_METRICS.has(metric)) return pct(v);
  return (METRIC_FORMAT[metric] ?? ratio)(v);
}

export const METRIC_LABEL: Record<string, string> = {
  price: "Price", market_cap: "Market cap", enterprise_value: "Enterprise value", shares: "Shares",
  revenue_ttm: "Revenue (TTM)", net_income_ttm: "Net income (TTM)", fcf_ttm: "Free cash flow (TTM)", ebitda_ttm: "EBITDA (TTM)",
  roic: "ROIC (last FY)", roic_5y_median: "ROIC, 5-yr median", roe: "ROE (last FY)", roe_5y_median: "ROE, 5-yr median",
  gross_margin: "Gross margin", operating_margin: "Operating margin", net_margin: "Net margin", fcf_margin: "FCF margin",
  cash_conversion_5y: "Cash conversion, 5-yr median", op_margin_stdev_5y: "Operating margin st. dev., 5 yrs",
  fcf_positive_years_5: "Years with positive FCF", profit_years_5: "Profitable years",
  pe: "P/E", p_fcf: "P/FCF", ev_ebitda: "EV/EBITDA", ev_revenue: "EV/Revenue", fcf_yield: "FCF yield", earnings_yield: "Earnings yield (EBIT/EV)", price_to_book: "P/B",
  revenue_growth_1y: "Revenue growth, 1 yr", revenue_cagr_3y: "Revenue CAGR, 3 yrs", revenue_cagr_5y: "Revenue CAGR, 5 yrs", eps_growth_1y: "EPS growth, 1 yr", fcf_cagr_3y: "FCF CAGR, 3 yrs",
  total_debt: "Total debt", cash: "Cash", net_debt: "Net debt", debt_to_equity: "Debt/equity", net_debt_ebitda: "Net debt/EBITDA", interest_coverage: "Interest coverage", current_ratio: "Current ratio",
  dividend_yield: "Dividend yield", payout_ratio: "Payout ratio", buyback_yield: "Buyback yield", share_count_cagr_5y: "Share count change (CAGR)",
  return_1m: "Return, 1 mo", return_3m: "Return, 3 mo", return_6m: "Return, 6 mo", return_12m: "Return, 12 mo", return_12m_ex1m: "Return, 12 mo excl. last", volatility_1y: "Volatility, 1 yr", price_vs_ma200: "Price vs 200-day avg", ma50_vs_ma200: "50-day vs 200-day avg", adv_20d_value: "Avg traded value, 20 days",
  quality_score: "Quality", valuation_score: "Valuation", growth_score: "Growth", resilience_score: "Resilience", momentum_score: "Momentum",
  dcf_value_pessimistic: "DCF value, pessimistic", dcf_value_base: "DCF value, base", dcf_value_optimistic: "DCF value, optimistic",
  margin_of_safety: "Margin of safety (base)", implied_growth: "Growth implied by price", owner_earnings_value: "Owner-earnings value",
  owner_earnings_ttm: "Owner earnings (TTM)", fcf_avg_3y: "FCF, 3-yr average", reinvestment_return_5y: "Return on reinvestment, 5 yrs",
  net_income_last_fy: "Net income (last FY)", interest_reported: "Interest expense reported",
  fy_count: "Fiscal years filed", latest_fy_age_days: "Age of last annual report", data_coverage: "Data coverage",
};

export const METRIC_GROUPS: { title: string; metrics: string[] }[] = [
  { title: "Size", metrics: ["price", "market_cap", "enterprise_value", "shares", "adv_20d_value"] },
  { title: "Quality", metrics: ["roic_5y_median", "roic", "roe_5y_median", "roe", "gross_margin", "operating_margin", "net_margin", "fcf_margin", "cash_conversion_5y", "op_margin_stdev_5y", "fcf_positive_years_5", "profit_years_5"] },
  { title: "Valuation", metrics: ["pe", "p_fcf", "ev_ebitda", "ev_revenue", "fcf_yield", "earnings_yield", "price_to_book"] },
  { title: "Intrinsic value (per share)", metrics: ["dcf_value_pessimistic", "dcf_value_base", "dcf_value_optimistic", "margin_of_safety", "implied_growth", "owner_earnings_value"] },
  { title: "Growth", metrics: ["revenue_growth_1y", "revenue_cagr_3y", "revenue_cagr_5y", "eps_growth_1y", "fcf_cagr_3y"] },
  { title: "Resilience", metrics: ["total_debt", "cash", "net_debt", "debt_to_equity", "net_debt_ebitda", "interest_coverage", "current_ratio"] },
  { title: "Shareholder value", metrics: ["dividend_yield", "payout_ratio", "buyback_yield", "share_count_cagr_5y", "reinvestment_return_5y"] },
  { title: "Momentum", metrics: ["return_1m", "return_3m", "return_6m", "return_12m", "return_12m_ex1m", "volatility_1y", "price_vs_ma200", "ma50_vs_ma200"] },
  { title: "Flows (TTM)", metrics: ["revenue_ttm", "net_income_ttm", "fcf_ttm", "ebitda_ttm", "fcf_avg_3y", "owner_earnings_ttm"] },
  { title: "Data", metrics: ["fy_count", "latest_fy_age_days", "data_coverage"] },
];
