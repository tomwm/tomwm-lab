// The AI arms end to end on a temporary database, with a mock model:
// SPEC §29 acceptance tests that the AI can't breach limits, that quant arms
// make no model calls, and that AI overrides are distinguishable.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient } from "@libsql/client";
import { migrate } from "drizzle-orm/libsql/migrator";
import { and, eq, inArray, like } from "drizzle-orm";
import fs from "fs";
import os from "os";
import path from "path";
import { createDb } from "@/db/client";
import * as s from "@/db/schema";
import { MockProvider } from "@/ai/mock";
import type { AiCall } from "@/ai/provider";
import type { DecisionDoc, ResearchReport } from "@/ai/schemas";
import { canonicalJson, configHash, StrategyConfig } from "@/engine/strategy/config";
import { seedReference } from "./common";
import { advanceExperiment, createExperiment, positionsAt } from "./portfolio";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alphalab-ai-"));
const db = createDb(createClient({ url: `file:${path.join(dir, "t.db")}` }));
const E4 = 1e4;

// Eight names: q decides the ranking (a first … h last); sec_bank is in an excluded sector.
const NAMES: [string, string, number][] = [
  ["sec_aapl", "Tech", 90], ["sec_bbb", "Tech", 80], ["sec_ccc", "Health", 70], ["sec_ddd", "Health", 60],
  ["sec_eee", "Energy", 50], ["sec_fff", "Energy", 40], ["sec_ggg", "Staples", 30], ["sec_hhh", "Staples", 20], ["sec_bank", "Financials", 99],
];
const SNAP = "snap_uv1_2026-12-04_e6";

const CONFIG: StrategyConfig = {
  id: "buffett-quant@2", philosophy: "buffett", name: "Test quant", description: "test", engineVersion: 6,
  universe: { excludeSectors: ["Financials"] },
  gates: [{ id: "G1", description: "q positive", test: { metric: "q", op: "gt", value: 0 } }],
  normalisation: { method: "sector_percentile", minSectorSize: 100, winsorise: [0, 1], minFactorCoverage: 1 },
  factors: [{ id: "valuation", label: "q", weight: 1, metrics: [{ metric: "q", direction: "higher" }] }],
  tieBreak: ["security_id_asc"],
  portfolio: {
    targetHoldings: 20, weighting: "equal", buy: { maxRank: 5, minScore: 0 }, hold: { maxRank: 6, gates: ["G1"] }, sell: { outOfHoldBandRounds: 2, maxPremiumToBaseValue: 0.2 },
    maxPositionWeight: 0.1, maxSectorWeight: 0.3, maxHoldings: 25, driftTrim: { position: 0.12, sector: 0.35 }, maxBuysPerRound: 4, maxSellsPerRound: 4, minHoldingRounds: 4, minTradeGbp: 1000, rebalance: "weekly", cash: "residual",
  },
};

const report = (sec: string): ResearchReport => ({
  securityId: sec, businessSummary: "b", revenueSources: "r", competitivePosition: "c", moat: { rating: "narrow", explanation: "e" }, pricingPower: "p", managementQuality: "m", capitalAllocation: "c",
  customerDependency: "c", industryDynamics: "i", growthProspects: "g", regulatoryExposure: "r", financialResilience: "f", classification: "good_company_good_investment",
  thesis: `thesis for ${sec}`, counterThesis: "counter", competitiveAdvantages: [], principalRisks: ["risk"], mispricingReasons: "m", keyMetrics: [], valuationAssumptions: "v",
  fairValueLow: 90, fairValueHigh: 120, horizon: "3-5 years", confidence: 0.6, invalidationConditions: ["margins fall"], recommendation: "buy", evidence: [{ claim: "q is high", source: "metric:q" }],
});

const roundData = (c: AiCall) => JSON.parse(c.prompt.split("<round_data>")[1].split("</round_data>")[0]);
const pos = (securityId: string, action: DecisionDoc["positions"][number]["action"], targetWeight: number, agreesWithQuant: boolean, priority = 1) => ({
  securityId, action, targetWeight, agreesWithQuant, rationale: `${action} ${securityId}`, evidence: [{ claim: "c", source: "metric:q" }], expectedBenefit: "b", risks: "r", confidence: 0.7, grounds: ["valuation" as const], priority,
});

// Structured arm: rejects the quant's first pick, overweights the second far past the cap,
// buys a shortlist name the rules skipped, accepts the rest. Full arm: never valid.
const answer = (c: AiCall) => {
  if (c.purpose === "research") return report(JSON.parse(c.prompt.split("<company_data>")[1].split("</company_data>")[0]).securityId);
  const d = roundData(c);
  if (d.informationMode === "full") return { nope: true };
  const buys: string[] = d.quantRecommendations.filter((q: { action: string }) => q.action === "buy").map((q: { securityId: string }) => q.securityId);
  return {
    overview: "test",
    positions: [
      pos(buys[0], "avoid", 0, false),
      pos(buys[1], "buy", 0.5, false, 1),
      ...buys.slice(2).map((id) => pos(id, "buy", 0.05, true, 2)),
      pos("sec_ggg", "buy", 0.05, false, 3),
    ],
    thesisReviews: [],
  } satisfies DecisionDoc;
};

let mock: MockProvider;
let callsAfterQuantOnly = -1;
const run = async (exp: string) => {
  // Batch mode: each advance stops at the Friday until the batch is collected.
  for (let i = 0; i < 6; i++) {
    const r = await advanceExperiment(db, exp, "2026-12-08", () => {}, { providerFor: () => mock, batch: true });
    if (!r.includes("paused")) return r;
  }
  throw new Error("never finished");
};

beforeAll(async () => {
  await migrate(db, { migrationsFolder: path.join(__dirname, "../../drizzle") });
  await seedReference(db);
  await db.insert(s.universes).values({ id: "us-large", name: "US large" });
  await db.insert(s.universeVersions).values({ id: "uv1", universeId: "us-large", version: 1, rulesJson: "{}", sourcesJson: "{}", memberCount: NAMES.length, contentHash: "x" });
  for (const [id, sector] of NAMES) {
    await db.insert(s.companies).values({ id: `co_${id}`, name: id, country: "US", sector });
    await db.insert(s.securities).values({ id, companyId: `co_${id}`, exchangeId: "XNAS", currency: "USD", kind: "equity", name: `${id} Inc` });
    await db.insert(s.universeMembers).values({ universeVersionId: "uv1", securityId: id, indexes: "SP500" });
  }
  await db.insert(s.marketSnapshots).values({ id: SNAP, asOf: "2026-12-04T22:30:00Z", universeVersionId: "uv1", contentHash: "x", statsJson: "{}" });
  await db.insert(s.snapshotMetrics).values(NAMES.flatMap(([id, , q]) => [{ snapshotId: SNAP, securityId: id, metric: "q", value: q }, { snapshotId: SNAP, securityId: id, metric: "price", value: 100 }]));
  const bar = (id: string, date: string, currency = "USD") => ({ securityId: id, date, openE4: 100 * E4, highE4: null, lowE4: null, closeE4: 100 * E4, volume: 50_000_000, currency, source: "yahoo", retrievedAt: "x", quality: "ok" as const });
  const days = ["2026-11-20", "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-27", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08"];
  await db.insert(s.priceBars).values([...NAMES.flatMap(([id]) => days.map((d) => bar(id, d))), ...["sec_vuag_l", "sec_vwrp_l"].flatMap((id) => days.map((d) => bar(id, d, "GBP")))]);
  for (let d = 1; d <= 8; d++) {
    const date = `2026-12-0${d}`;
    await db.insert(s.fxRates).values({ base: "GBP", quote: "USD", date, rate: 1.25, source: "t", retrievedAt: "x", quality: "ok" });
    await db.insert(s.interestRates).values({ series: "SONIA", date, ratePct: 3.65, source: "t", retrievedAt: "x" });
  }
  await db.insert(s.strategyVersions).values({ id: CONFIG.id, philosophy: "buffett", name: CONFIG.name, engineVersion: 6, configJson: canonicalJson(CONFIG), configHash: configHash(CONFIG) });

  mock = new MockProvider(answer);
  await createExperiment(db, { id: "q", name: "quant only", kind: "dry_run", startDate: "2026-12-04", strategies: [CONFIG.id] });
  await run("q");
  callsAfterQuantOnly = mock.calls.length;
  await createExperiment(db, { id: "t", name: "with AI", kind: "dry_run", startDate: "2026-12-04", strategies: [CONFIG.id], ai: true });
  await run("t");
}, 60_000);
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const PF = { quant: "pf_t_buffett-quant-v2", structured: "pf_t_buffett-ai-v1-structured", full: "pf_t_buffett-ai-v1-full" };

describe("quant arms make no model calls", () => {
  it("an experiment without AI arms calls nothing", async () => {
    expect(callsAfterQuantOnly).toBe(0);
    expect(mock.calls.length).toBeGreaterThan(0);
    const qUsage = await db.select().from(s.costAllocations).where(like(s.costAllocations.portfolioId, "pf_q_%"));
    expect(qUsage).toEqual([]);
  });

  it("only AI portfolios are charged for or decided by the model", async () => {
    const alloc = await db.select().from(s.costAllocations);
    expect(alloc.length).toBeGreaterThan(0);
    expect(new Set(alloc.map((a) => a.portfolioId))).toEqual(new Set([PF.structured, PF.full]));
    const decided = await db.select().from(s.aiDecisions);
    expect(decided.map((d) => d.portfolioId).sort()).toEqual([PF.full, PF.structured]);
  });

  it("the quant book trades exactly as it does with no AI arms", async () => {
    const strip = (rows: { securityId: string; side: string; targetGbpE4: number | null }[]) => rows.map((r) => [r.securityId, r.side, r.targetGbpE4]).sort();
    const withAi = await db.select().from(s.orders).where(eq(s.orders.portfolioId, PF.quant));
    const without = await db.select().from(s.orders).where(eq(s.orders.portfolioId, "pf_q_buffett-quant-v2"));
    expect(strip(withAi)).toEqual(strip(without));
    expect(withAi.length).toBe(5);
  });
});

describe("the AI can't breach limits", () => {
  it("cuts an oversized buy to 10% and fills within it", async () => {
    const orders = await db.select().from(s.orders).where(eq(s.orders.portfolioId, PF.structured));
    expect(Math.max(...orders.map((o) => o.targetGbpE4!))).toBeLessThanOrEqual(10_000 * E4);
    const [v] = await db.select().from(s.portfolioValues).where(and(eq(s.portfolioValues.portfolioId, PF.structured), eq(s.portfolioValues.date, "2026-12-07")));
    for (const h of JSON.parse(v.holdingsJson)) expect(h.valueGbpE4 / v.totalGbpE4).toBeLessThanOrEqual(0.1);
    expect(v.cashGbpE4).toBeGreaterThanOrEqual(0);
  });

  it("records the cut with the decision", async () => {
    const [d] = await db.select().from(s.aiDecisions).where(eq(s.aiDecisions.portfolioId, PF.structured));
    const val = JSON.parse(d.validationJson!);
    expect(val.trades.some((t: { notes: string[] }) => t.notes.some((n) => /position cap/.test(n)))).toBe(true);
  });

  it("holds after an invalid answer and one retry, and says why", async () => {
    const [d] = await db.select().from(s.aiDecisions).where(eq(s.aiDecisions.portfolioId, PF.full));
    expect(d).toMatchObject({ valid: false, retries: 1 });
    expect(d.error).toMatch(/invalid after 1 retry/);
    expect(await db.select().from(s.orders).where(eq(s.orders.portfolioId, PF.full))).toEqual([]);
  });
});

describe("overrides are distinguishable", () => {
  it("classifies each deviation from quant_rec[A]", async () => {
    const qrecs = await db.select().from(s.quantRecommendations).where(eq(s.quantRecommendations.portfolioId, PF.structured));
    const buys = qrecs.filter((q) => q.action === "buy").map((q) => q.securityId).sort();
    const iv = await db.select().from(s.aiInterventions).where(eq(s.aiInterventions.portfolioId, PF.structured));
    const kinds = Object.fromEntries(iv.map((x) => [x.securityId, x.kind]));
    expect(kinds).toEqual({ [buys[0]]: "rejection", [buys[1]]: "allocation", sec_ggg: "selection" });
    // One shadow position each, ready to be marked at +30/90/180 days.
    expect(await db.select().from(s.counterfactuals).where(inArray(s.counterfactuals.interventionId, iv.map((x) => x.id)))).toHaveLength(3);
  });

  it("journals agreement and disagreement separately, with the AI's reasons", async () => {
    const rows = await db.select().from(s.decisions).where(eq(s.decisions.portfolioId, PF.structured));
    expect(rows.filter((r) => r.reasons.includes("AI_differs")).map((r) => r.securityId)).toContain("sec_ggg");
    expect(rows.filter((r) => r.reasons.includes("AI_agrees")).length).toBe(3);
    expect(JSON.parse(rows.find((r) => r.securityId === "sec_ggg")!.detailJson).rationale).toBe("buy sec_ggg");
  });

  it("opens a thesis on every new position, from the research", async () => {
    const th = await db.select().from(s.theses).where(eq(s.theses.portfolioId, PF.structured));
    const held = await positionsAt(db, PF.structured, "2026-12-07");
    expect(th.map((t) => t.securityId).sort()).toEqual([...held.keys()].sort());
    expect(th[0].thesis).toMatch(/^thesis for/);
  });
});

describe("budget", () => {
  it("skips the AI round when the month's cap would be breached, and the quant arm still trades", async () => {
    await db.insert(s.modelUsage).values({ id: "mu_spent", provider: "mock", model: "mock", purpose: "research", batch: true, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsdE4: 0, costGbpE4: 30 * E4 });
    const before = mock.calls.length;
    await createExperiment(db, { id: "b", name: "budget", kind: "dry_run", startDate: "2026-12-04", strategies: [CONFIG.id], ai: true });
    await run("b");
    expect(mock.calls.length).toBe(before);
    const [state] = await db.select().from(s.aiRoundState).where(eq(s.aiRoundState.roundId, "round_b_2026-12-04"));
    expect(state.status).toBe("skipped");
    expect(await db.select().from(s.orders).where(eq(s.orders.portfolioId, "pf_b_buffett-ai-v1-structured"))).toEqual([]);
    expect((await db.select().from(s.orders).where(eq(s.orders.portfolioId, "pf_b_buffett-quant-v2"))).length).toBe(5);
  });
});
