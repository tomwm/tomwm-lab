import { describe, expect, it } from "vitest";
import { easter, isSession, nextSession, sessionsBetween } from "./calendar";
import { DEFAULT_COSTS, dailyInterest, dividendCash, execute, halfSpreadBp, type Market } from "./execution";

describe("calendars", () => {
  it("knows Easter", () => {
    expect(easter(2026).toISOString().slice(0, 10)).toBe("2026-04-05");
    expect(easter(2027).toISOString().slice(0, 10)).toBe("2027-03-28");
  });
  it("closes US markets on the 2026 holidays and opens them otherwise", () => {
    for (const d of ["2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25"]) expect(isSession("US", d)).toBe(false);
    expect(isSession("US", "2026-11-27")).toBe(true);
    expect(isSession("US", "2026-04-06")).toBe(true); // Easter Monday trades in New York
  });
  it("closes London on Easter Monday and the bank holidays", () => {
    for (const d of ["2026-04-03", "2026-04-06", "2026-05-04", "2026-05-25", "2026-08-31", "2026-12-25", "2026-12-28"]) expect(isSession("UK", d)).toBe(false);
    expect(isSession("UK", "2026-11-26")).toBe(true); // Thanksgiving
  });
  it("finds the next open after a Friday decision", () => {
    expect(nextSession("US", "2026-12-04")).toBe("2026-12-07");
    expect(nextSession("US", "2026-04-02")).toBe("2026-04-06"); // over Good Friday
    expect(nextSession("UK", "2026-04-02")).toBe("2026-04-07"); // and Easter Monday
    expect(sessionsBetween("US", "2026-11-24", "2026-11-30")).toEqual(["2026-11-25", "2026-11-27", "2026-11-30"]);
  });
});

const usd = (over: Partial<Market> = {}): Market => ({
  date: "2026-12-07",
  bar: { date: "2026-12-07", open: 100 },
  prevClose: 99,
  splitToday: false,
  advLocal: 1e9,
  fx: 1.25,
  currency: "USD",
  ukEquity: false,
  ...over,
});

describe("execution", () => {
  it("buys at the open plus half-spread and slippage, and never spends more than the budget", () => {
    const r = execute({ side: "buy", budgetGbp: 5000 }, usd(), DEFAULT_COSTS);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fill.price).toBeCloseTo(100 * 1.001, 10); // 5 bp spread (liquid) + 5 bp slippage
    expect(-r.fill.netGbp).toBeLessThanOrEqual(5000);
    expect(-r.fill.netGbp).toBeGreaterThan(4999.9);
    expect(r.fill.fxFeeGbp).toBeCloseTo(r.fill.grossGbp * 0.0015, 3);
    expect(r.fill.stampDutyGbp).toBe(0);
  });

  it("sells at the open minus costs", () => {
    const r = execute({ side: "sell", qty: 10 }, usd(), DEFAULT_COSTS);
    if (!r.ok) throw new Error(r.reason);
    expect(r.fill.price).toBeCloseTo(99.9, 10);
    expect(r.fill.netGbp).toBeCloseTo((10 * 99.9) / 1.25 - ((10 * 99.9) / 1.25) * 0.0015, 3);
  });

  it("treats equivalent orders identically", () => {
    const a = execute({ side: "buy", budgetGbp: 5000 }, usd(), DEFAULT_COSTS);
    const b = execute({ side: "buy", budgetGbp: 5000 }, usd(), DEFAULT_COSTS);
    expect(a).toEqual(b);
  });

  it("charges UK stamp duty on UK share purchases only, and no FX fee in GBP", () => {
    const uk = { currency: "GBP", fx: 1, ukEquity: true } as const;
    const buy = execute({ side: "buy", budgetGbp: 1000 }, usd(uk), DEFAULT_COSTS);
    const sell = execute({ side: "sell", qty: 5 }, usd(uk), DEFAULT_COSTS);
    if (!buy.ok || !sell.ok) throw new Error();
    expect(buy.fill.stampDutyGbp).toBeCloseTo(buy.fill.grossGbp * 0.005, 3);
    expect(buy.fill.fxFeeGbp).toBe(0);
    expect(sell.fill.stampDutyGbp).toBe(0);
  });

  it("widens the spread for thinly traded shares", () => {
    expect(halfSpreadBp(DEFAULT_COSTS, 2e8)).toBe(5);
    expect(halfSpreadBp(DEFAULT_COSTS, 5e7)).toBe(10);
    expect(halfSpreadBp(DEFAULT_COSTS, 1e6)).toBe(25);
  });

  it("cuts an order to 1% of 20-day traded value", () => {
    const r = execute({ side: "buy", budgetGbp: 50_000 }, usd({ advLocal: 2_000_000 }), DEFAULT_COSTS);
    if (!r.ok) throw new Error(r.reason);
    expect(r.fill.liquidityCut).toBe(true);
    expect(r.fill.grossLocal).toBeLessThanOrEqual(20_000.01);
  });

  it("refuses invalid prices", () => {
    expect(execute({ side: "buy", budgetGbp: 5000 }, usd({ bar: null }), DEFAULT_COSTS)).toMatchObject({ ok: false, reason: /no price bar/ });
    expect(execute({ side: "buy", budgetGbp: 5000 }, usd({ bar: { date: "2026-12-04", open: 100 } }), DEFAULT_COSTS)).toMatchObject({ ok: false, reason: /no price bar/ });
    expect(execute({ side: "buy", budgetGbp: 5000 }, usd({ bar: { date: "2026-12-07", open: 0 } }), DEFAULT_COSTS)).toMatchObject({ ok: false, reason: /opening price/ });
    expect(execute({ side: "buy", budgetGbp: 5000 }, usd({ prevClose: 50 }), DEFAULT_COSTS)).toMatchObject({ ok: false, reason: /moved 100%/ });
    expect(execute({ side: "buy", budgetGbp: 5000 }, usd({ prevClose: 50, splitToday: true }), DEFAULT_COSTS).ok).toBe(true);
  });

  it("trims about the requested amount, never more than is held", () => {
    const r = execute({ side: "sell", grossGbp: 2000, held: 100 }, usd(), DEFAULT_COSTS);
    if (!r.ok) throw new Error(r.reason);
    expect(r.fill.grossGbp).toBeCloseTo(2000, 0);
    const all = execute({ side: "sell", grossGbp: 1e9, held: 3 }, usd(), DEFAULT_COSTS);
    if (!all.ok) throw new Error(all.reason);
    expect(all.fill.qty).toBe(3);
  });
});

describe("income", () => {
  it("reconciles a US dividend: gross, 15% withheld, converted at the day's rate", () => {
    const d = dividendCash(40, 0.26, 1.25, 0.15);
    expect(d.grossLocal).toBeCloseTo(10.4, 10);
    expect(d.withheldLocal).toBeCloseTo(1.56, 10);
    expect(d.grossGbp - d.withheldGbp).toBeCloseTo((10.4 - 1.56) / 1.25, 3);
  });
  it("accrues SONIA daily on positive cash only", () => {
    expect(dailyInterest(100_000, 3.65)).toBeCloseTo(10, 4);
    expect(dailyInterest(-5, 4)).toBe(0);
  });
});
