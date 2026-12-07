import { describe, expect, it } from "vitest";
import { downside, expectedReturn, sizeCap, switchCandidates, type SizingRule } from "./returns";

const RULE: SizingRule = {
  bands: [{ downside: -0.25, maxWeight: 0.1 }, { downside: -0.4, maxWeight: 0.07 }, { downside: -0.6, maxWeight: 0.05 }],
  floorWeight: 0.03,
  lowConfidence: { below: 0.5, maxWeight: 0.05 },
};

describe("expected return", () => {
  it("is the earnings yield when nothing grows, nothing is paid and the exit multiple is today's", () => {
    // E=5, price 100 → P/E 20; exit at 20, no growth, no payout → 0%.
    expect(expectedReturn({ ownerEarningsPerShare: 5, growthPerShare: 0, payoutRatio: 0, exitMultiple: 20, horizonYears: 5 }, 100)).toBeCloseTo(0, 10);
  });

  it("equals growth when the multiple holds and nothing is paid", () => {
    expect(expectedReturn({ ownerEarningsPerShare: 5, growthPerShare: 0.08, payoutRatio: 0, exitMultiple: 20, horizonYears: 5 }, 100 * 1.0)).toBeCloseTo(0.08, 10);
  });

  it("adds paid-out earnings and rewards a cheaper entry", () => {
    const x = { ownerEarningsPerShare: 5, growthPerShare: 0.05, payoutRatio: 0.4, exitMultiple: 15, horizonYears: 5 };
    // By hand: E_t = 5·1.05^t; Σ 0.4·E_t = 0.4·5·Σ1.05^t (t=1..5) = 2·5.8019 = 11.6038; exit 15·6.3814 = 95.721.
    expect(expectedReturn(x, 80)).toBeCloseTo(((95.7211 + 11.6038) / 80) ** 0.2 - 1, 4);
    expect(expectedReturn(x, 60)!).toBeGreaterThan(expectedReturn(x, 80)!);
  });

  it("is null without a price or inputs, and −100% when nothing is left", () => {
    expect(expectedReturn(null, 100)).toBeNull();
    expect(expectedReturn({ ownerEarningsPerShare: 5, growthPerShare: 0, payoutRatio: 0, exitMultiple: 20, horizonYears: 5 }, 0)).toBeNull();
    expect(expectedReturn({ ownerEarningsPerShare: -5, growthPerShare: 0, payoutRatio: 0, exitMultiple: 10, horizonYears: 5 }, 100)).toBe(-1);
  });
});

describe("downside and sizing", () => {
  it("measures the bear case against the price and never shows an upside", () => {
    expect(downside(70, 100)).toBeCloseTo(-0.3, 10);
    expect(downside(120, 100)).toBe(0);
    expect(downside(null, 100)).toBeNull();
  });

  it("allows less the further the bear case falls", () => {
    expect(sizeCap(-0.1, 0.7, RULE).maxWeight).toBe(0.1);
    expect(sizeCap(-0.25, 0.7, RULE).maxWeight).toBe(0.1);
    expect(sizeCap(-0.3, 0.7, RULE).maxWeight).toBe(0.07);
    expect(sizeCap(-0.5, 0.7, RULE).maxWeight).toBe(0.05);
    expect(sizeCap(-0.7, 0.7, RULE).maxWeight).toBe(0.03);
    expect(sizeCap(null, 0.7, RULE)).toEqual({ maxWeight: 0.03, why: "no bear case" });
  });

  it("caps a low-confidence call at 5%", () => {
    expect(sizeCap(-0.1, 0.4, RULE)).toEqual({ maxWeight: 0.05, why: "downside -10%, confidence 0.40" });
    expect(sizeCap(-0.7, 0.4, RULE).maxWeight).toBe(0.03);
  });
});

describe("switch candidates", () => {
  it("pairs holdings under the hurdle with the best name that clears it, net of costs", () => {
    const held = [{ securityId: "a", er: 0.04 }, { securityId: "b", er: 0.09 }, { securityId: "c", er: 0.12 }, { securityId: "d", er: null }];
    const unheld = [{ securityId: "x", er: 0.11 }, { securityId: "y", er: 0.14 }, { securityId: "z", er: 0.08 }];
    const out = switchCandidates(held, unheld, 0.1, 0.01);
    expect(out.map((c) => [c.sell, c.buy])).toEqual([["a", "y"], ["b", "y"]]);
    expect(out[0].gap).toBeCloseTo(0.1, 10);
    // A gap the costs eat is no candidate.
    expect(switchCandidates([{ securityId: "b", er: 0.095 }], [{ securityId: "x", er: 0.1 }], 0.1, 0.01)).toEqual([]);
    expect(switchCandidates(held, [{ securityId: "z", er: 0.08 }], 0.1, 0.01)).toEqual([]);
  });
});
