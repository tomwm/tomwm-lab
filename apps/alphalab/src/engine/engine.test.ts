import { describe, expect, it } from "vitest";
import { PitFacts, type Fact } from "./pit";
import { adjustedTail, cagr, computeMetrics, ebit, priceReturn, roic, fiscalYear, splitFactor } from "./metrics";
import { percentiles } from "./scores";
import { snapshotHash } from "@/jobs/snapshot";

const fy = (tag: string, start: string, end: string, value: number, filedAt: string, form = "10-K"): Fact => ({ tag, unit: "USD", periodStart: start, periodEnd: end, value, filedAt, form });
const inst = (tag: string, end: string, value: number, filedAt: string): Fact => ({ tag, unit: "USD", periodStart: null, periodEnd: end, value, filedAt, form: "10-K" });

describe("point-in-time facts", () => {
  const facts = [
    fy("us-gaap:Revenues", "2023-01-01", "2023-12-31", 100, "2024-02-10"),
    // Restated in the next 10-K's comparatives.
    fy("us-gaap:Revenues", "2023-01-01", "2023-12-31", 95, "2025-02-12"),
    fy("us-gaap:Revenues", "2024-01-01", "2024-12-31", 120, "2025-02-12"),
  ];

  it("hides filings made on or after the as-of date", () => {
    const pf = new PitFacts(facts, "2025-02-12");
    expect(pf.fiscalYearEnds).toEqual(["2023-12-31"]);
    expect(pf.annual("revenue", "2023-12-31")?.value).toBe(100);
  });

  it("uses the latest visible restatement", () => {
    const pf = new PitFacts(facts, "2025-02-13");
    expect(pf.fiscalYearEnds).toEqual(["2023-12-31", "2024-12-31"]);
    expect(pf.annual("revenue", "2023-12-31")?.value).toBe(95);
  });

  it("falls back to the next tag and says so", () => {
    const pf = new PitFacts([fy("us-gaap:SalesRevenueNet", "2023-01-01", "2023-12-31", 50, "2024-02-01")], "2024-03-01");
    const p = pf.annual("revenue", "2023-12-31");
    expect(p?.value).toBe(50);
    expect(p?.fallback).toBe(true);
  });

  it("computes TTM from the last year plus year-to-date", () => {
    const pf = new PitFacts(
      [
        ...facts,
        fy("us-gaap:Revenues", "2025-01-01", "2025-06-30", 70, "2025-08-01", "10-Q"),
        fy("us-gaap:Revenues", "2024-01-01", "2024-06-30", 55, "2025-08-01", "10-Q"),
      ],
      "2025-09-01",
    );
    const t = pf.ttm("revenue");
    expect(t?.method).toBe("fy+ytd");
    expect(t?.value).toBe(120 + 70 - 55);
  });

  it("does not mistake a trailing-twelve-month column in a 10-Q for a fiscal year", () => {
    const pf = new PitFacts([...facts, fy("us-gaap:NetCashProvidedByUsedInOperatingActivities", "2024-10-01", "2025-09-30", 9, "2025-10-30", "10-Q")], "2025-11-01");
    expect(pf.fiscalYearEnds).toEqual(["2023-12-31", "2024-12-31"]);
  });

  it("falls back to the fiscal year when no later quarter is filed", () => {
    expect(new PitFacts(facts, "2025-03-01").ttm("revenue")).toMatchObject({ value: 120, method: "fy" });
  });
});

describe("metrics", () => {
  it("corrects returns for splits", () => {
    const bars = [
      { date: "2024-06-07", close: 1200 },
      { date: "2024-06-10", close: 121 },
    ];
    const r = priceReturn(bars, [{ exDate: "2024-06-10", ratio: 10 }], "2024-06-07", "2024-06-10");
    expect(r).toBeCloseTo(121 * 10 / 1200 - 1, 10);
  });

  it("restates earlier prices into today's shares for volatility and averages", () => {
    const bars = [
      { date: "2026-08-07", close: 90 },
      { date: "2026-08-10", close: 92 },
      { date: "2026-08-11", close: 46.5 },
    ];
    expect(adjustedTail(bars, [{ exDate: "2026-08-11", ratio: 2 }], "2026-08-11", 3)).toEqual([45, 46, 46.5]);
    expect(splitFactor([{ exDate: "2026-08-11", ratio: 2 }], "2026-07-31", "2026-10-02")).toBe(2);
    expect(splitFactor([{ exDate: "2026-08-11", ratio: 2 }], "2026-08-11", "2026-10-02")).toBe(1);
  });

  it("restates a share count reported before a split (the Monster 2026 case)", () => {
    const pf = new PitFacts(
      [
        { tag: "dei:EntityCommonStockSharesOutstanding", unit: "shares", periodStart: null, periodEnd: "2026-07-31", value: 979e6, filedAt: "2026-08-07", form: "10-Q" },
        inst("us-gaap:Assets", "2026-06-30", 500, "2026-08-07"),
      ],
      "2026-10-02",
    );
    const m = computeMetrics({ facts: pf, bars: [{ date: "2026-10-01", close: 42 }], volumes: [], splits: [{ exDate: "2026-08-11", ratio: 2 }], dividends: [], asOf: "2026-10-02" });
    expect(m.shares.value).toBe(1958e6);
    expect(m.market_cap.value).toBe(42 * 1958e6);
    expect(m.shares.note).toMatch(/×2 for later splits/);
  });

  it("replaces a years-old cover-page share count with the latest diluted count", () => {
    const pf = new PitFacts(
      [
        { tag: "dei:EntityCommonStockSharesOutstanding", unit: "shares", periodStart: null, periodEnd: "2010-10-27", value: 123e6, filedAt: "2010-11-01", form: "10-Q" },
        { tag: "us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding", unit: "shares", periodStart: "2026-01-01", periodEnd: "2026-09-30", value: 910e6, filedAt: "2026-10-30", form: "10-Q" },
        { tag: "us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding", unit: "shares", periodStart: "2026-07-01", periodEnd: "2026-09-30", value: 905e6, filedAt: "2026-10-30", form: "10-Q" },
      ],
      "2026-12-04",
    );
    const m = computeMetrics({ facts: pf, bars: [{ date: "2026-12-03", close: 500 }], volumes: [], splits: [{ exDate: "2014-01-22", ratio: 10 }], dividends: [], asOf: "2026-12-04" });
    expect(m.shares.value).toBe(905e6); // the quarter, not the year-to-date; no split since it was filed
    expect(m.shares.note).toMatch(/too old/);
    const stale = computeMetrics({ facts: pf, bars: [{ date: "2028-03-01", close: 500 }], volumes: [], splits: [], dividends: [], asOf: "2028-03-01" });
    expect(stale.shares.value).toBeNull();
    expect(stale.market_cap.value).toBeNull();
  });

  it("returns null growth when either end is not positive", () => {
    expect(cagr(-5, 10, 3)).toBeNull();
    expect(cagr(100, 121, 2)).toBeCloseTo(0.1, 10);
  });

  it("leaves free cash flow unknown, not zero, when capex is missing", () => {
    const pf = new PitFacts([fy("us-gaap:NetCashProvidedByUsedInOperatingActivities", "2023-01-01", "2023-12-31", 80, "2024-02-01")], "2024-03-01");
    expect(fiscalYear(pf, "2023-12-31").fcf).toBeNull();
  });

  it("marks inferred-zero debt explicitly", () => {
    const pf = new PitFacts(
      [
        fy("us-gaap:NetIncomeLoss", "2023-01-01", "2023-12-31", 10, "2024-02-01"),
        inst("us-gaap:Assets", "2023-12-31", 500, "2024-02-01"),
        inst("us-gaap:CashAndCashEquivalentsAtCarryingValue", "2023-12-31", 40, "2024-02-01"),
      ],
      "2024-03-01",
    );
    const m = computeMetrics({ facts: pf, bars: [], volumes: [], splits: [], dividends: [], asOf: "2024-03-01" });
    expect(m.total_debt.value).toBe(0);
    expect(m.total_debt.note).toMatch(/^inferred_zero/);
    expect(m.net_debt.value).toBe(-40);
    expect(m.price.value).toBeNull();
  });

  it("derives EBIT from pre-tax income when operating income isn't presented", () => {
    expect(ebit(null, 90, 10)).toEqual({ value: 100, derived: true });
    expect(ebit(80, 90, 10)).toEqual({ value: 80, derived: false });
    expect(ebit(null, null, 10)).toEqual({ value: null, derived: false });
  });

  it("computes ROIC with the tax rate clipped", () => {
    const y = { operatingIncome: 100, tax: 50, pretax: 100, debt: 200, equity: 300, cash: 0, sti: 0 } as never;
    expect(roic(y, null)).toBeCloseTo((100 * 0.7) / 500, 10);
  });
});

describe("scores", () => {
  const rows = [
    { id: "a", group: "X", value: 1 },
    { id: "b", group: "X", value: 2 },
    { id: "c", group: "X", value: 2 },
    { id: "d", group: "X", value: null },
  ];
  it("ranks with shared ties and skips missing values", () => {
    const p = percentiles(rows, "higher", 1);
    expect(p.get("a")).toBe(0);
    expect(p.get("b")).toBe(p.get("c"));
    expect(p.has("d")).toBe(false);
  });
  it("does not depend on input order", () => {
    const a = percentiles(rows, "lower", 1);
    const b = percentiles([...rows].reverse(), "lower", 1);
    expect([...a.entries()].sort()).toEqual([...b.entries()].sort());
  });
});

describe("snapshot hash", () => {
  it("is independent of row order and sensitive to values", () => {
    const rows = [
      { securityId: "s1", metric: "pe", value: 12.5, note: null },
      { securityId: "s2", metric: "pe", value: null, note: "loss" },
    ];
    const h = snapshotHash("2026-12-04", "u@1", rows);
    expect(snapshotHash("2026-12-04", "u@1", [...rows].reverse())).toBe(h);
    expect(snapshotHash("2026-12-04", "u@1", [{ ...rows[0], value: 12.6 }, rows[1]])).not.toBe(h);
  });
});
