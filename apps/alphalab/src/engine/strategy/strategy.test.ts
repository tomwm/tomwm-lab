import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { StrategyConfig, configHash } from "./config";
import { rankUniverse, type ScreenInput } from "./rank";
import { recommend, type Holding } from "./recommend";
import { dcfEnterpriseValue, fcfDcf, growthPath, impliedGrowth } from "../valuation";

const buffett = StrategyConfig.parse(JSON.parse(readFileSync(join(__dirname, "../../strategies/buffett-quant@1.json"), "utf8")));

/** A company that passes every Buffett gate unless overridden. */
function company(id: string, sector: string, over: Record<string, number | null> = {}): ScreenInput {
  return {
    securityId: id,
    sector,
    metrics: {
      fcf_positive_years_5: 5,
      profit_years_5: 5,
      net_income_last_fy: 100,
      roic_5y_median: 0.2,
      interest_reported: 1,
      net_debt_ebitda: 1,
      interest_coverage: 10,
      margin_of_safety: 0.2,
      fy_count: 10,
      adv_20d_value: 1e8,
      roe_5y_median: 0.2,
      gross_margin: 0.5,
      fcf_margin: 0.2,
      fcf_yield: 0.05,
      earnings_yield: 0.06,
      op_margin_stdev_5y: 0.02,
      cash_conversion_5y: 1,
      current_ratio: 1.5,
      share_count_cagr_5y: -0.01,
      reinvestment_return_5y: 0.2,
      market_cap: 1e10,
      ...over,
    },
  };
}

/** Company number i of 16 in its sector: every metric improves with i. */
const graded = (id: string, sector: string, i: number, over: Record<string, number | null> = {}) =>
  company(id, sector, {
    roic_5y_median: 0.1 + i * 0.02,
    roe_5y_median: 0.1 + i * 0.02,
    gross_margin: 0.2 + i * 0.03,
    fcf_margin: 0.05 + i * 0.01,
    margin_of_safety: 0.05 + i * 0.02,
    fcf_yield: 0.02 + i * 0.005,
    earnings_yield: 0.03 + i * 0.005,
    op_margin_stdev_5y: 0.1 - i * 0.005,
    cash_conversion_5y: 0.8 + i * 0.02,
    net_debt_ebitda: 2 - i * 0.1,
    interest_coverage: 6 + i,
    current_ratio: 1 + i * 0.1,
    share_count_cagr_5y: 0.02 - i * 0.002,
    reinvestment_return_5y: 0.05 + i * 0.02,
    ...over,
  });

const SECTORS = ["Industrials", "Health Care", "Information Technology", "Consumer Staples"];
// 16 per sector, so sector percentiles apply and half of each sector passes E3.
const universe: ScreenInput[] = SECTORS.flatMap((sector, si) => Array.from({ length: 16 }, (_, i) => graded(`sec_s${si}n${String(i).padStart(2, "0")}`, sector, i)));

describe("strategy config", () => {
  it("validates the Buffett Quant file and hashes it independently of key order", () => {
    const shuffled = JSON.parse(JSON.stringify(buffett, Object.keys(buffett).reverse()));
    expect(configHash(StrategyConfig.parse({ ...shuffled, ...buffett }))).toBe(configHash(buffett));
  });
  it("rejects weights that don't sum to 1", () => {
    const bad = structuredClone(buffett);
    bad.factors[0].weight = 0.5;
    expect(StrategyConfig.safeParse(bad).success).toBe(false);
  });
});

describe("gates", () => {
  const run = (c: ScreenInput) => rankUniverse([...universe, c], buffett).rows.find((r) => r.securityId === c.securityId)!;

  it("fails a gate when its metric is missing, never treats it as zero", () => {
    expect(run(company("sec_x", "Industrials", { margin_of_safety: null })).failed).toContain("E5_mos");
  });
  it("applies D9: without reported interest, net debt/EBITDA must be at most 1.5", () => {
    const ok = run(company("sec_x", "Industrials", { interest_reported: 0, interest_coverage: null, net_debt_ebitda: 1.4 }));
    expect(ok.gates.find((g) => g.id === "E4_debt")).toMatchObject({ pass: true, branch: "E4_debt_no_interest" });
    expect(run(company("sec_x", "Industrials", { interest_reported: 0, interest_coverage: null, net_debt_ebitda: 2 })).failed).toContain("E4_debt");
    expect(run(company("sec_x", "Industrials", { net_debt_ebitda: 2 })).gates.find((g) => g.id === "E4_debt")).toMatchObject({ pass: true, branch: "E4_debt" });
  });
  it("compares ROIC with the sector median as well as 10%", () => {
    expect(run(company("sec_x", "Industrials", { roic_5y_median: 0.11 })).failed).toContain("E3_roic");
    expect(run(company("sec_x", "Industrials", { roic_5y_median: 0.5 })).failed).not.toContain("E3_roic");
  });
  it("excludes financials and real estate before scoring", () => {
    const r = run(company("sec_bank", "Financials"));
    expect(r.excluded).toMatch(/Financials/);
    expect(r.totalScore).toBeNull();
  });
});

describe("ranking", () => {
  it("is identical whatever the input order", () => {
    const a = rankUniverse(universe, buffett);
    const b = rankUniverse([...universe].reverse(), buffett);
    expect(b.hash).toBe(a.hash);
  });
  it("ranks only eligible names, and gives hold ranks to names that fail only the buy-only gates", () => {
    const r = rankUniverse([...universe, company("sec_dear", "Industrials", { margin_of_safety: -0.1, roic_5y_median: 0.4 })], buffett);
    const dear = r.rows.find((x) => x.securityId === "sec_dear")!;
    expect(dear.rank).toBeNull();
    expect(dear.holdRank).not.toBeNull();
    const ranks = r.rows.filter((x) => x.rank != null).map((x) => x.rank!).sort((a, b) => a - b);
    expect(ranks).toEqual(Array.from({ length: ranks.length }, (_, i) => i + 1));
  });
  it("breaks ties by valuation factor, then market cap, then id", () => {
    const twins = [company("sec_b", "Industrials", { market_cap: 5e9 }), company("sec_a", "Industrials", { market_cap: 5e9 }), company("sec_c", "Industrials", { market_cap: 9e9 })];
    const r = rankUniverse(twins, buffett).rows.sort((x, y) => x.rank! - y.rank!).map((x) => x.securityId);
    expect(r).toEqual(["sec_c", "sec_a", "sec_b"]);
  });
  it("counts the funnel cumulatively", () => {
    const f = rankUniverse([...universe, company("sec_bank", "Financials"), company("sec_cheap", "Industrials", { fcf_positive_years_5: 2 })], buffett).funnel;
    expect(f[0].remaining).toBe(66);
    expect(f[1].remaining).toBe(65);
    expect(f.find((x) => x.step === "E1_fcf")!.remaining).toBe(64);
  });
});

describe("recommendations", () => {
  const ranking = rankUniverse(universe, buffett);
  const metrics = new Map(universe.map((u) => [u.securityId, u.metrics]));
  const hold = (id: string, sector: string, over: Partial<Holding> = {}): Holding => ({ securityId: id, sector, valueGbp: 5000, roundsHeld: 10, roundsOutOfBand: 0, ...over });

  it("builds the first portfolio in one round, equal-weighted", () => {
    const rec = recommend(buffett, ranking.rows, metrics, { holdings: [], cashGbp: 100_000, initialBuild: true });
    const buys = rec.actions.filter((a) => a.kind === "buy");
    expect(buys).toHaveLength(20);
    expect(buys.every((b) => b.tradeGbp === 5000)).toBe(true);
    expect(rec.estimatedCashGbp).toBe(0);
  });

  it("skips names whose sector is full and leaves the cash uninvested", () => {
    const p = structuredClone(buffett);
    p.portfolio.maxSectorWeight = 0.2; // 4 names a sector
    const rec = recommend(p, ranking.rows, metrics, { holdings: [], cashGbp: 100_000, initialBuild: true });
    const buys = rec.actions.filter((a) => a.kind === "buy");
    expect(buys).toHaveLength(16);
    expect(rec.skipped.filter((s) => s.reason.startsWith("sector cap"))).toHaveLength(4);
    expect(rec.estimatedCashGbp).toBe(20_000);
  });

  it("limits a normal round to 4 buys", () => {
    const rec = recommend(buffett, ranking.rows, metrics, { holdings: [], cashGbp: 100_000, initialBuild: false });
    expect(rec.actions.filter((a) => a.kind === "buy")).toHaveLength(4);
  });

  it("sells on S1 only after two rounds outside the hold zone, and not inside the minimum holding period", () => {
    // Passes the hold gates (E1–E4) but is expensive and otherwise weak.
    const outside = rankUniverse([...universe, graded("sec_weak", "Industrials", 1, { roic_5y_median: 0.5, margin_of_safety: -0.1 })], buffett);
    const weak = outside.rows.find((r) => r.securityId === "sec_weak")!;
    const p = structuredClone(buffett);
    p.portfolio.hold.maxRank = weak.holdRank! - 1; // force it outside the hold zone
    const m = new Map([...metrics, ["sec_weak", { margin_of_safety: -0.1 }]]);
    const first = recommend(p, outside.rows, m, { holdings: [hold("sec_weak", "Industrials")], cashGbp: 95_000, initialBuild: false });
    expect(first.actions.find((a) => a.securityId === "sec_weak")!.kind).toBe("hold");
    expect(first.roundsOutOfBand.sec_weak).toBe(1);
    const second = recommend(p, outside.rows, m, { holdings: [hold("sec_weak", "Industrials", { roundsOutOfBand: 1 })], cashGbp: 95_000, initialBuild: false });
    expect(second.actions.find((a) => a.securityId === "sec_weak")).toMatchObject({ kind: "sell", reasons: ["S1_out_of_band"] });
    const young = recommend(p, outside.rows, m, { holdings: [hold("sec_weak", "Industrials", { roundsOutOfBand: 1, roundsHeld: 2 })], cashGbp: 95_000, initialBuild: false });
    expect(young.actions.find((a) => a.securityId === "sec_weak")!.kind).toBe("hold");
  });

  it("sells S2 and S4 even inside the minimum holding period, and S3 above 120% of base value", () => {
    const r = rankUniverse([...universe, company("sec_broke", "Industrials", { fcf_positive_years_5: 1 })], buffett);
    const m = new Map([...metrics, ["sec_s0n15", { margin_of_safety: -0.25 }]]);
    const rec = recommend(buffett, r.rows, m, {
      holdings: [hold("sec_broke", "Industrials", { roundsHeld: 1 }), hold("sec_gone", "Industrials", { roundsHeld: 1 }), hold("sec_s0n15", "Industrials")],
      cashGbp: 0,
      initialBuild: false,
    });
    const reasons = Object.fromEntries(rec.actions.filter((a) => a.kind === "sell").map((a) => [a.securityId, a.reasons]));
    expect(reasons).toEqual({ sec_gone: ["S4_left_universe"], sec_broke: ["S2_failed_gates"], sec_s0n15: ["S3_overvalued"] });
  });

  it("trims a position that drifts above 12% back to 10%", () => {
    const rec = recommend(buffett, ranking.rows, metrics, { holdings: [hold("sec_s0n15", "Industrials", { valueGbp: 13_000 })], cashGbp: 87_000, initialBuild: false });
    expect(rec.actions.find((a) => a.securityId === "sec_s0n15")).toMatchObject({ kind: "trim", tradeGbp: -3000, reasons: ["T_position_drift"] });
  });

  it("never sells because the price fell", () => {
    const rec = recommend(buffett, ranking.rows, metrics, { holdings: [hold("sec_s0n15", "Industrials", { valueGbp: 2000 })], cashGbp: 98_000, initialBuild: false });
    expect(rec.actions.find((a) => a.securityId === "sec_s0n15")!.kind).toBe("hold");
  });
});

describe("valuation", () => {
  it("holds growth for five years then fades linearly to terminal", () => {
    expect(growthPath(0.1, 0.02, 10).map((g) => +g.toFixed(4))).toEqual([0.1, 0.1, 0.1, 0.1, 0.1, 0.084, 0.068, 0.052, 0.036, 0.02]);
  });
  it("matches a Gordon growth model when growth is constant", () => {
    const ev = dcfEnterpriseValue({ startingCashFlow: 100, growthYears1to5: 0.03, terminalGrowth: 0.03, discountRate: 0.09, years: 10 })!;
    expect(ev).toBeCloseTo((100 * 1.03) / (0.09 - 0.03), 6);
  });
  it("gives no value for negative cash flow", () => {
    expect(dcfEnterpriseValue({ startingCashFlow: -1, growthYears1to5: 0.05, terminalGrowth: 0.02, discountRate: 0.09, years: 10 })).toBeNull();
  });
  it("orders scenarios pessimistic ≤ base ≤ optimistic and subtracts net debt", () => {
    const inp = { fcfTtm: 120, fcfAvg3y: 100, revenueCagr5y: 0.06, revenueCagr3y: null, netDebt: 500, shares: 10 };
    const r = fcfDcf(inp);
    expect(r.perShare.pessimistic!).toBeLessThan(r.perShare.base!);
    expect(r.perShare.base!).toBeLessThan(r.perShare.optimistic!);
    expect(r.assumptions.base!.growthYears1to5).toBe(0.06);
    expect(fcfDcf({ ...inp, netDebt: 0 }).perShare.base! - r.perShare.base!).toBeCloseTo(50, 6);
  });
  it("reverse DCF recovers the growth rate behind a price", () => {
    const inp = { fcfTtm: 100, fcfAvg3y: 100, revenueCagr5y: 0.07, revenueCagr3y: null, netDebt: 0, shares: 10 };
    const price = fcfDcf(inp).perShare.base!;
    expect(impliedGrowth(price, inp)).toBeCloseTo(0.07, 6);
  });
});
