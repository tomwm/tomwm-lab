// Valuation models (SPEC §8). Deterministic, with every assumption exposed.
// Results are ranges (pessimistic / base / optimistic), never one "fair
// value". Parameters are those in docs/BUFFETT_QUANT.md §3; changing them
// means bumping ENGINE_VERSION in jobs/snapshot.ts.

export type Scenario = "pessimistic" | "base" | "optimistic";

export type DcfAssumptions = {
  startingCashFlow: number;
  growthYears1to5: number;
  terminalGrowth: number;
  discountRate: number;
  years: number; // explicit forecast years (growth fades linearly to terminal over years 6..years)
};

export const DCF_PARAMS = {
  years: 10,
  growthCap: { pessimistic: 0.05, base: 0.1, optimistic: 0.15 },
  terminalGrowth: { pessimistic: 0.02, base: 0.025, optimistic: 0.03 },
  discountRate: { pessimistic: 0.1, base: 0.09, optimistic: 0.08 },
  optimisticUplift: 0.03,
} as const;

/** Year-by-year growth: flat for years 1–5, then a straight line down to terminal. */
export function growthPath(g: number, terminal: number, years: number): number[] {
  const path: number[] = [];
  for (let t = 1; t <= years; t++) {
    if (t <= 5) path.push(g);
    else path.push(g + ((terminal - g) * (t - 5)) / (years - 5));
  }
  return path;
}

/** Present value of the firm's cash flows (enterprise value), or null if not meaningful. */
export function dcfEnterpriseValue(a: DcfAssumptions): number | null {
  if (a.startingCashFlow <= 0 || a.discountRate <= a.terminalGrowth) return null;
  let cf = a.startingCashFlow;
  let pv = 0;
  const path = growthPath(a.growthYears1to5, a.terminalGrowth, a.years);
  path.forEach((g, i) => {
    cf *= 1 + g;
    pv += cf / (1 + a.discountRate) ** (i + 1);
  });
  const terminal = (cf * (1 + a.terminalGrowth)) / (a.discountRate - a.terminalGrowth);
  return pv + terminal / (1 + a.discountRate) ** a.years;
}

export type ValuationInputs = {
  fcfTtm: number | null;
  fcfAvg3y: number | null;
  revenueCagr5y: number | null;
  revenueCagr3y: number | null;
  netDebt: number | null;
  shares: number | null;
};

export type DcfRange = {
  perShare: Record<Scenario, number | null>;
  assumptions: Record<Scenario, DcfAssumptions | null>;
  note?: string;
};

export function fcfDcf(inp: ValuationInputs): DcfRange {
  const empty: DcfRange = { perShare: { pessimistic: null, base: null, optimistic: null }, assumptions: { pessimistic: null, base: null, optimistic: null } };
  const hist = inp.revenueCagr5y ?? inp.revenueCagr3y;
  if (inp.fcfAvg3y == null || inp.fcfTtm == null) return { ...empty, note: "free cash flow history missing" };
  if (hist == null) return { ...empty, note: "revenue growth history missing" };
  if (inp.netDebt == null || inp.shares == null || inp.shares <= 0) return { ...empty, note: "net debt or share count missing" };
  const base = Math.min(DCF_PARAMS.growthCap.base, Math.max(0, hist));
  const growth: Record<Scenario, number> = {
    pessimistic: base / 2,
    base,
    optimistic: Math.min(DCF_PARAMS.growthCap.optimistic, base + DCF_PARAMS.optimisticUplift),
  };
  const start: Record<Scenario, number> = {
    pessimistic: Math.min(inp.fcfTtm, inp.fcfAvg3y),
    base: inp.fcfAvg3y,
    optimistic: inp.fcfTtm,
  };
  const out = empty;
  for (const s of ["pessimistic", "base", "optimistic"] as Scenario[]) {
    const a: DcfAssumptions = {
      startingCashFlow: start[s],
      growthYears1to5: growth[s],
      terminalGrowth: DCF_PARAMS.terminalGrowth[s],
      discountRate: DCF_PARAMS.discountRate[s],
      years: DCF_PARAMS.years,
    };
    const ev = dcfEnterpriseValue(a);
    out.assumptions[s] = a;
    out.perShare[s] = ev == null ? null : (ev - inp.netDebt) / inp.shares;
  }
  if (out.perShare.base == null) out.note = "free cash flow not positive";
  return out;
}

/**
 * Reverse DCF: the years 1–5 growth rate the current price implies, with the
 * base-case discount and terminal rates. Null when no rate in [-50%, +100%]
 * reproduces the price.
 */
export function impliedGrowth(price: number | null, inp: ValuationInputs): number | null {
  if (price == null || inp.fcfAvg3y == null || inp.fcfAvg3y <= 0 || inp.netDebt == null || inp.shares == null || inp.shares <= 0) return null;
  const valueAt = (g: number) => {
    const ev = dcfEnterpriseValue({ startingCashFlow: inp.fcfAvg3y!, growthYears1to5: g, terminalGrowth: DCF_PARAMS.terminalGrowth.base, discountRate: DCF_PARAMS.discountRate.base, years: DCF_PARAMS.years });
    return ev == null ? NaN : (ev - inp.netDebt!) / inp.shares!;
  };
  let lo = -0.5;
  let hi = 1.0;
  if (!(valueAt(lo) <= price && valueAt(hi) >= price)) return null;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (valueAt(mid) < price) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Owner earnings (Buffett, 1986): net income + depreciation − capital
 * expenditure. Total capex stands in for maintenance capex, which filings
 * don't separate, so this is conservative for growing companies.
 */
export function ownerEarningsValue(ownerEarnings: number | null, inp: ValuationInputs): number | null {
  if (ownerEarnings == null || ownerEarnings <= 0 || inp.netDebt == null || inp.shares == null || inp.shares <= 0) return null;
  const hist = inp.revenueCagr5y ?? inp.revenueCagr3y;
  if (hist == null) return null;
  const ev = dcfEnterpriseValue({
    startingCashFlow: ownerEarnings,
    growthYears1to5: Math.min(DCF_PARAMS.growthCap.base, Math.max(0, hist)),
    terminalGrowth: DCF_PARAMS.terminalGrowth.base,
    discountRate: DCF_PARAMS.discountRate.base,
    years: DCF_PARAMS.years,
  });
  return ev == null ? null : (ev - inp.netDebt) / inp.shares;
}
