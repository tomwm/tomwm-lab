import { describe, expect, it } from "vitest";
import { cashAfter, topUpToCashCap, validate, type BookState, type Limits, type Proposal } from "./constraints";
import { cashReturn, classify, gbpReturn, repeatIds, valueAdded } from "./interventions";
import { fullyInvestedSeries } from "./performance";

const LIM: Limits = {
  maxPositionWeight: 0.1, maxSectorWeight: 0.3, driftPosition: 0.12, driftSector: 0.35, maxHoldings: 25, minTradeGbp: 1000,
  maxBuysPerRound: 4, maxSellsPerRound: 4, costRate: 0.0045, paused: false,
};
const universe = new Map<string, string | null>([
  ["a", "Tech"], ["b", "Tech"], ["c", "Tech"], ["d", "Tech"], ["e", "Health"], ["f", "Health"], ["g", "Energy"], ["h", "Energy"], ["x", "Tech"],
]);
const book = (o: Partial<BookState> = {}): BookState => ({ cashGbp: 100_000, holdings: [], universe, buyable: new Set(["a", "b", "c", "d", "e", "f", "g", "h"]), initialBuild: false, ...o });

describe("constraint validator", () => {
  it("cuts a buy to the 10% position cap", () => {
    const v = validate(book(), [{ securityId: "a", tradeGbp: 50_000, priority: 1 }], LIM);
    expect(v.trades).toEqual([expect.objectContaining({ securityId: "a", side: "buy", gbp: 10_000 })]);
    expect(v.trades[0].notes[0]).toMatch(/position cap/);
  });

  it("refuses short sales and new positions off the shortlist or outside the universe", () => {
    const v = validate(book(), [
      { securityId: "a", tradeGbp: -5_000, priority: 1 },
      { securityId: "x", tradeGbp: 5_000, priority: 1 },
      { securityId: "zz", tradeGbp: 5_000, priority: 1 },
    ], LIM);
    expect(v.trades).toEqual([]);
    expect(v.rejected.find((r) => r.securityId === "a")!.reason).toMatch(/short/);
    expect(v.rejected.find((r) => r.securityId === "x")!.reason).toMatch(/shortlist/);
    expect(v.rejected.find((r) => r.securityId === "zz")!.reason).toMatch(/universe/);
  });

  it("keeps a sector at or under 30% at purchase", () => {
    const v = validate(book(), ["a", "b", "c", "d"].map((id, i) => ({ securityId: id, tradeGbp: 10_000, priority: i + 1 })), LIM);
    expect(v.trades.map((t) => [t.securityId, t.gbp])).toEqual([["a", 10_000], ["b", 10_000], ["c", 10_000]]);
    expect(v.rejected[0]).toMatchObject({ securityId: "d" });
  });

  it("never spends more cash than it has, after costs, and buys in priority order", () => {
    const holdings = Array.from({ length: 9 }, (_, i) => ({ securityId: `h${i}`, sector: `S${i}`, valueGbp: 9_000 }));
    const v = validate(book({ cashGbp: 19_000, holdings }), [
      { securityId: "e", tradeGbp: 10_000, priority: 2 },
      { securityId: "g", tradeGbp: 10_000, priority: 1 },
    ], LIM);
    expect(v.trades.find((t) => t.securityId === "g")!.gbp).toBe(10_000);
    const e = v.trades.find((t) => t.securityId === "e")!;
    expect(e.notes).toContain("cut to the cash available after costs");
    expect(e.gbp * (1 + LIM.costRate) + 10_000 * (1 + LIM.costRate)).toBeLessThanOrEqual(19_000 + 1e-6);
  });

  it("drops trades under the £1,000 minimum, and limits new positions a round", () => {
    const v = validate(book(), [
      { securityId: "a", tradeGbp: 500, priority: 1 },
      ...["e", "f", "g", "h", "b"].map((id, i) => ({ securityId: id, tradeGbp: 5_000, priority: i + 2 })),
    ], LIM);
    expect(v.rejected.find((r) => r.securityId === "a")!.reason).toMatch(/minimum/);
    expect(v.trades).toHaveLength(4);
    expect(v.rejected.find((r) => r.securityId === "b")!.reason).toMatch(/new positions a round/);
    // The first round builds the book: no per-round limit.
    expect(validate(book({ initialBuild: true }), ["e", "f", "g", "h", "b"].map((id, i) => ({ securityId: id, tradeGbp: 5_000, priority: i })), LIM).trades).toHaveLength(5);
  });

  it("trims a position that drifted above 12% back to 10%, whatever was proposed", () => {
    const v = validate(book({ cashGbp: 87_000, holdings: [{ securityId: "e", sector: "Health", valueGbp: 13_000 }] }), [], LIM);
    expect(v.trades).toEqual([expect.objectContaining({ securityId: "e", side: "sell", gbp: 3_000, forced: true })]);
    // 11% is inside the band: left alone.
    expect(validate(book({ cashGbp: 89_000, holdings: [{ securityId: "e", sector: "Health", valueGbp: 11_000 }] }), [], LIM).trades).toEqual([]);
  });

  it("caps holdings at 25 and does nothing at all when paused", () => {
    const holdings = Array.from({ length: 25 }, (_, i) => ({ securityId: `h${i}`, sector: `S${i}`, valueGbp: 3_000 }));
    const v = validate(book({ cashGbp: 25_000, holdings }), [{ securityId: "a", tradeGbp: 5_000, priority: 1 }], LIM);
    expect(v.rejected[0].reason).toMatch(/25 holdings/);
    const p = validate(book(), [{ securityId: "a", tradeGbp: 5_000, priority: 1 }], { ...LIM, paused: true });
    expect(p.trades).toEqual([]);
    expect(p.rejected[0].reason).toBe("paused");
  });

  it("sells in full when what's left would be under the minimum, and counts it against the exit limit", () => {
    const v = validate(book({ cashGbp: 90_000, holdings: [{ securityId: "e", sector: "Health", valueGbp: 5_000 }] }), [{ securityId: "e", tradeGbp: -4_500, priority: 1 }], LIM);
    expect(v.trades[0]).toMatchObject({ side: "sell", gbp: 5_000, fullExit: true });
  });
});

describe("cash cap (D12)", () => {
  // £100k: a and e held at £10k each, £80k cash. The AI buys b (Tech) for £5k and holds the rest.
  const b0 = () => book({ cashGbp: 80_000, holdings: [{ securityId: "a", sector: "Tech", valueGbp: 10_000 }, { securityId: "e", sector: "Health", valueGbp: 5_000 }, { securityId: "g", sector: "Energy", valueGbp: 5_000 }] });
  const props: Proposal[] = [{ securityId: "b", tradeGbp: 5_000, priority: 1 }];

  it("leaves a book under the cap alone", () => {
    const bk = book({ cashGbp: 20_000, holdings: [{ securityId: "a", sector: "Tech", valueGbp: 80_000 }] });
    const first = validate(bk, [], LIM);
    expect(topUpToCashCap(bk, [], first, LIM, 0.25, ["a"]).topUps.size).toBe(0);
  });

  it("tops up the AI's names in order, within position and sector caps, then the quant's buys", () => {
    const bk = b0();
    const first = validate(bk, props, LIM);
    // A 35% cap: this small universe (three sectors at 30%) can't get below 30% cash.
    // Candidates: b (just bought), e, g, a (already at 10%), then quant buys c, h, f.
    const { proposals, topUps } = topUpToCashCap(bk, props, first, LIM, 0.35, ["b", "e", "g", "a", "c", "h", "f"]);
    expect(topUps.get("b")).toBe(5_000); // to the 10% position cap
    expect(topUps.get("e")).toBe(5_000);
    expect(topUps.get("g")).toBe(5_000);
    expect(topUps.has("a")).toBe(false); // already at the cap
    const v = validate(bk, proposals, LIM);
    expect(v.trades.find((t) => t.securityId === "c")?.gbp).toBe(10_000); // Tech reaches 30%
    expect(v.trades.find((t) => t.securityId === "h")?.gbp).toBe(10_000);
    expect(v.trades.find((t) => t.securityId === "f")?.gbp).toBeGreaterThan(1_000); // takes the rest
    const left = cashAfter(bk, v, LIM) / 100_000;
    expect(left).toBeLessThanOrEqual(0.35);
    expect(left).toBeGreaterThan(0.34);
  });

  it("stops at the position and sector caps even if that leaves cash over the cap", () => {
    const bk = b0();
    const first = validate(bk, props, LIM);
    const { proposals } = topUpToCashCap(bk, props, first, LIM, 0.25, ["b", "e", "g", "a", "c", "h", "d", "f"]);
    const v = validate(bk, proposals, LIM);
    expect(v.trades.find((t) => t.securityId === "d")).toBeUndefined(); // Tech already at 30%
    expect(cashAfter(bk, v, LIM) / 100_000).toBeCloseTo(0.3, 2); // 70% is all three sectors allow
  });

  it("respects the new-position limit and skips names the validator refused or that are being sold", () => {
    const bk = b0();
    const ps: Proposal[] = [{ securityId: "zz", tradeGbp: 5_000, priority: 1 }, { securityId: "g", tradeGbp: -5_000, fullExit: true, priority: 1 }];
    const first = validate(bk, ps, LIM);
    const { topUps } = topUpToCashCap(bk, ps, first, LIM, 0.25, ["zz", "g", "b", "c", "d", "f", "h"]);
    expect(topUps.has("zz")).toBe(false);
    expect(topUps.has("g")).toBe(false);
    expect(topUps.size).toBe(4); // four new names at most this round
  });
});

describe("intervention classifier", () => {
  const trade = (securityId: string, side: "buy" | "sell", gbp: number, fullExit = false) => ({ securityId, side, gbp, fullExit, proposedGbp: gbp, notes: [], forced: false });
  const held = new Set(["h1", "h2", "h3"]);
  const quant = new Map([
    ["b1", { action: "buy" as const, tradeGbp: 5_000 }],
    ["b2", { action: "buy" as const, tradeGbp: 5_000 }],
    ["b3", { action: "buy" as const, tradeGbp: 5_000 }],
    ["h1", { action: "sell" as const, tradeGbp: -5_000 }],
    ["h2", { action: "hold" as const, tradeGbp: 0 }],
    ["h3", { action: "hold" as const, tradeGbp: 0 }],
  ]);
  const stated = new Map([
    ["b1", { action: "avoid" as const, agreesWithQuant: false }],
    ["b2", { action: "defer" as const, agreesWithQuant: false }],
    ["b3", { action: "buy" as const, agreesWithQuant: false }],
    ["n1", { action: "buy" as const, agreesWithQuant: false }],
    ["h1", { action: "hold" as const, agreesWithQuant: false }],
    ["h2", { action: "sell" as const, agreesWithQuant: false }],
    ["h3", { action: "hold" as const, agreesWithQuant: true }],
  ]);
  const trades = new Map([
    ["b3", trade("b3", "buy", 9_000)],
    ["n1", trade("n1", "buy", 5_000)],
    ["h2", trade("h2", "sell", 4_000, true)],
  ]);

  it("names each kind of deviation and ignores agreement", () => {
    const c = classify([...quant.keys(), ...stated.keys()], held, quant, stated, trades, 1000);
    expect(Object.fromEntries(c.map((x) => [x.securityId, x.kind]))).toEqual({ b1: "rejection", b2: "timing", b3: "allocation", n1: "selection", h1: "retention", h2: "exit" });
  });

  it("doesn't count a validator cut as a judgement when the AI agreed", () => {
    const c = classify(["b1"], held, quant, new Map([["b1", { action: "buy" as const, agreesWithQuant: true }]]), new Map(), 1000);
    expect(c).toEqual([]);
    const cut = new Map([["b1", { ...trade("b1", "buy", 3_000), proposedGbp: 5_000 }]]);
    expect(classify(["b1"], held, quant, new Map([["b1", { action: "buy" as const, agreesWithQuant: true }]]), cut, 1000)).toEqual([]);
  });

  it("counts a smaller buy as allocation even when the AI says it agrees", () => {
    const smaller = new Map([["b1", trade("b1", "buy", 3_000)]]);
    const c = classify(["b1"], held, quant, new Map([["b1", { action: "buy" as const, agreesWithQuant: true }]]), smaller, 1000);
    expect(c.map((x) => x.kind)).toEqual(["allocation"]);
  });

  it("marks a rejection or deferral that continues last round's as a repeat", () => {
    const iv = (id: string, securityId: string, kind: string, roundIndex: number, portfolioId = "a") => ({ id, portfolioId, securityId, kind, roundIndex });
    const r = repeatIds([
      iv("p1", "payx", "rejection", 0),
      iv("p2", "payx", "rejection", 1),
      iv("p3", "payx", "timing", 2), // deferring after rejecting: the same run
      iv("m1", "mpc", "rejection", 0),
      iv("m3", "mpc", "rejection", 2), // a round's gap: a new run
      iv("o2", "payx", "rejection", 1, "b"), // another book
      iv("l1", "lulu", "allocation", 0),
      iv("l2", "lulu", "allocation", 1), // allocations are fresh trades each time
    ]);
    expect([...r].sort()).toEqual(["p2", "p3"]);
  });

  it("values a deviation against cash, from the same open", () => {
    // $100 open at 1.25 → $110 close plus $1 dividend (15% withheld) at 1.25: +10.85%.
    const r = gbpReturn({ open0: 100, fx0: 1.25, closeH: 110, fxH: 1.25, dividendsLocal: 1, withholding: 0.15 });
    expect(r).toBeCloseTo(0.1085, 6);
    const c = cashReturn(Array(30).fill(3.65));
    expect(c).toBeCloseTo(0.003004, 5);
    // Rejecting a £5,000 buy that then rose 10.85% cost about £527.
    expect(valueAdded(-5_000, r, c)).toBeCloseTo(-5_000 * (r - c), 6);
    expect(valueAdded(-5_000, r, c)).toBeLessThan(-500);
  });
});

describe("cash effect", () => {
  it("chains the holdings' return, net of trades, as if the cash were invested too", () => {
    // Day 1: all cash. Day 2: buys £50k (costs £50k of cash). Day 3: holdings +10% and a £500 dividend.
    const pts = [
      { date: "d1", holdings: 0, total: 100_000 },
      { date: "d2", holdings: 50_000, total: 100_000 },
      { date: "d3", holdings: 55_000, total: 105_500 },
    ];
    const flows = new Map([["d2", { netBuys: 50_000, dividends: 0 }], ["d3", { netBuys: 0, dividends: 500 }]]);
    const s = fullyInvestedSeries(pts, flows);
    expect(s[0].value).toBe(100_000);
    expect(s[1].value).toBe(100_000);
    expect(s[2].value).toBeCloseTo(111_000, 6); // +11% on everything, where the half-invested book made +5.5%
  });
});

