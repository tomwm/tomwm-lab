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
import { DecisionDocV2, DecisionDocV3, type DecisionDoc, type ResearchReport } from "@/ai/schemas";
import { canonicalJson, configHash, StrategyConfig } from "@/engine/strategy/config";
import { seedReference } from "./common";
import { advanceExperiment, createExperiment, positionsAt } from "./portfolio";
import { checkDecision, computeV3 } from "./ai";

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
const run = async (exp: string, provider?: () => MockProvider) => {
  // Batch mode: each advance stops at the Friday until the batch is collected.
  for (let i = 0; i < 6; i++) {
    const r = await advanceExperiment(db, exp, "2026-12-08", () => {}, { providerFor: provider ?? (() => mock), batch: true });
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
  await createExperiment(db, { id: "t", name: "with AI", kind: "dry_run", startDate: "2026-12-04", strategies: [CONFIG.id], ai: "buffett-ai@1" });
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

// ---------------------------------------------------------------- v2 (D12)

const v2pos = (securityId: string, action: DecisionDoc["positions"][number]["action"], targetWeight: number, agreesWithQuant: boolean, expectedAnnualReturn: number | null) => ({
  ...pos(securityId, action, targetWeight, agreesWithQuant), expectedAnnualReturn, whatChanged: "", deferral: null,
});

// Structured: avoids the quant's first pick and buys the other four at 5% with expected returns
// above the hurdle, leaving ~80% cash for the rule. Full: buys one name below the hurdle: invalid.
const answer2 = (c: AiCall) => {
  if (c.purpose === "research") return { ...report(JSON.parse(c.prompt.split("<company_data>")[1].split("</company_data>")[0]).securityId), expectedAnnualReturn: 0.12, changeFromPrevious: "no previous report" };
  const d = roundData(c);
  const buys: string[] = d.quantRecommendations.filter((q: { action: string }) => q.action === "buy").map((q: { securityId: string }) => q.securityId);
  const cashPlan = { targetCashWeight: 0.2, reasoning: "r", deployWhen: "w" };
  if (d.informationMode === "full") return { overview: "full", cashPlan, positions: buys.map((id, i) => v2pos(id, "buy", 0.05, true, i === 0 ? 0.04 : 0.12)), thesisReviews: [] };
  return { overview: "structured", cashPlan, positions: [v2pos(buys[0], "avoid", 0, false, null), ...buys.slice(1).map((id, i) => v2pos(id, "buy", 0.05, true, 0.11 + i / 100))], thesisReviews: [] };
};

describe("Buffett AI v2: hurdle, cash cap and checks", () => {
  const PF2 = { structured: "pf_v_buffett-ai-v2-structured", full: "pf_v_buffett-ai-v2-full" };
  let mock2: MockProvider;
  beforeAll(async () => {
    mock2 = new MockProvider(answer2);
    await createExperiment(db, { id: "v", name: "v2", kind: "dry_run", startDate: "2026-12-04", strategies: [CONFIG.id], ai: "buffett-ai@2" });
    await run("v", () => mock2);
  }, 60_000);

  it("asks with the v2 prompts and gives the cash policy", () => {
    const decision = mock2.calls.find((c) => c.purpose === "decision")!;
    expect(decision.system).toMatch(/Hurdle: buy or add only where you expect at least 10%/);
    expect(roundData(decision).cashPolicy).toEqual({ hurdleAnnualReturn: 0.1, maxCashWeight: 0.25 });
    expect(mock2.calls.find((c) => c.purpose === "research")!.system).toMatch(/previousReport/);
  });

  it("holds an arm that buys below the hurdle, after one retry", async () => {
    const [d] = await db.select().from(s.aiDecisions).where(eq(s.aiDecisions.portfolioId, PF2.full));
    expect(d).toMatchObject({ valid: false, retries: 1, promptVersion: "buffett-ai-prompts@2" });
    expect(d.error).toMatch(/below the 10% hurdle/);
  });

  it("invests excess cash by rule, never in a name the AI rejected, within the caps", async () => {
    const qrecs = await db.select().from(s.quantRecommendations).where(eq(s.quantRecommendations.portfolioId, PF2.structured));
    const avoided = qrecs.filter((q) => q.action === "buy").map((q) => q.securityId).sort()[0];
    const orders = await db.select().from(s.orders).where(eq(s.orders.portfolioId, PF2.structured));
    expect(orders.map((o) => o.securityId)).not.toContain(avoided);
    expect(Math.max(...orders.map((o) => o.targetGbpE4!))).toBeLessThanOrEqual(10_000 * E4);
    // Seven names at 10%: the most the caps allow once the avoided name is out, so ~30% cash stays, and that's logged.
    expect(orders).toHaveLength(7);
    const [v] = await db.select().from(s.portfolioValues).where(and(eq(s.portfolioValues.portfolioId, PF2.structured), eq(s.portfolioValues.date, "2026-12-07")));
    expect(v.cashGbpE4 / v.totalGbpE4).toBeGreaterThan(0.28);
    expect(v.cashGbpE4 / v.totalGbpE4).toBeLessThan(0.32);
    const ev = await db.select().from(s.systemEvents).where(eq(s.systemEvents.kind, "ai_cash_cap"));
    expect(ev.some((e) => e.message.includes(PF2.structured))).toBe(true);
    const journal = await db.select().from(s.decisions).where(eq(s.decisions.portfolioId, PF2.structured));
    expect(journal.filter((j) => j.reasons.includes("V_cash_cap")).length).toBe(7);
  });

  it("doesn't count the rule's top-ups as the AI's deviations", async () => {
    const iv = await db.select().from(s.aiInterventions).where(eq(s.aiInterventions.portfolioId, PF2.structured));
    expect(iv.map((x) => x.kind)).toEqual(["rejection"]);
  });

  it("requires a reason for a reversal and a date for a deferral", () => {
    const doc = (positions: unknown[]) => ({ overview: "o", cashPlan: { targetCashWeight: 0.1, reasoning: "r", deployWhen: "w" }, positions, thesisReviews: [] });
    const opts = { schema: DecisionDocV2, cash: { hurdleAnnualReturn: 0.1, maxCashWeight: 0.25 }, previous: new Map([["sec_aapl", "avoid"]]), asOf: "2026-12-04" };
    const known = new Set(["sec_aapl", "sec_bbb"]);
    const r1 = checkDecision(doc([v2pos("sec_aapl", "buy", 0.05, true, 0.15)]), [], known, new Set(), opts);
    expect(r1.errors.join()).toMatch(/reverses last round's avoid/);
    const r2 = checkDecision(doc([{ ...v2pos("sec_aapl", "buy", 0.05, true, 0.15), whatChanged: "price fell 15% to $80 after the 10-Q (2026-12-01)" }]), [], known, new Set(), opts);
    expect(r2.errors).toEqual([]);
    const r3 = checkDecision(doc([v2pos("sec_bbb", "defer", 0, false, null)]), [], known, new Set(), opts);
    expect(r3.errors.join()).toMatch(/defer needs a deferral/);
    const r4 = checkDecision(doc([{ ...v2pos("sec_bbb", "defer", 0, false, null), deferral: { missingFact: "f", source: "10-Q", reviewBy: "2026-12-01" } }]), [], known, new Set(), opts);
    expect(r4.errors.join()).toMatch(/reviewBy must be a date after/);
  });
});

// ---------------------------------------------------------------- v3 (D13)

const INPUTS = { ownerEarningsPerShare: 6, growthPerShare: 0.08, payoutRatio: 0, exitMultiple: 20, horizonYears: 5, basis: "b" };
const v3pos = (securityId: string, action: DecisionDoc["positions"][number]["action"], targetWeight: number, agreesWithQuant: boolean) => ({
  ...pos(securityId, action, targetWeight, agreesWithQuant), whatChanged: "", deferral: null, returnInputs: null, bearValuePerShare: null, differsFromResearch: "",
});
const SIZING = { bands: [{ downside: -0.25, maxWeight: 0.1 }, { downside: -0.4, maxWeight: 0.07 }, { downside: -0.6, maxWeight: 0.05 }], floorWeight: 0.03, lowConfidence: { below: 0.5, maxWeight: 0.05 } };

// Research: ~12% a year at $100 and a bear value of $70 (30% down, so 7% at most).
// Structured: avoids the quant's first pick, buys the rest at 9% on research's inputs.
// Full: buys on its own, rosier inputs without saying why: invalid.
const answer3 = (c: AiCall) => {
  if (c.purpose === "research") {
    const r = { ...report(JSON.parse(c.prompt.split("<company_data>")[1].split("</company_data>")[0]).securityId), changeFromPrevious: "no previous report" };
    return { ...r, returnInputs: INPUTS, bearValuePerShare: 70, earlyWarnings: [{ signal: "gross margin", threshold: "below 40% for a quarter", source: "10-Q" }] };
  }
  const d = roundData(c);
  const buys: string[] = d.quantRecommendations.filter((q: { action: string }) => q.action === "buy").map((q: { securityId: string }) => q.securityId);
  const cashPlan = { targetCashWeight: 0.2, reasoning: "r", deployWhen: "w" };
  if (d.informationMode === "full") return { overview: "full", cashPlan, positions: buys.map((id) => ({ ...v3pos(id, "buy", 0.05, true), returnInputs: { ...INPUTS, ownerEarningsPerShare: 9 } })), thesisReviews: [], switchDecisions: [] };
  return { overview: "structured", cashPlan, positions: [v3pos(buys[0], "avoid", 0, false), ...buys.slice(1).map((id) => v3pos(id, "buy", 0.09, false))], thesisReviews: [], switchDecisions: [] };
};

describe("Buffett AI v3: computed returns, sizing and switches", () => {
  const PF3 = { structured: "pf_w_buffett-ai-v3-structured", full: "pf_w_buffett-ai-v3-full" };
  let mock3: MockProvider;
  beforeAll(async () => {
    mock3 = new MockProvider(answer3);
    await createExperiment(db, { id: "w", name: "v3", kind: "dry_run", startDate: "2026-12-04", strategies: [CONFIG.id], ai: "buffett-ai@3" });
    await run("w", () => mock3);
  }, 60_000);

  it("computes the research return and gives the decision the arithmetic", async () => {
    const [stored] = await db.select().from(s.researchReports).where(and(eq(s.researchReports.securityId, "sec_aapl"), eq(s.researchReports.promptVersion, "buffett-ai-prompts@3")));
    const rep = JSON.parse(stored.reportJson!);
    expect(rep.computed.expectedAnnualReturn).toBeCloseTo(((120 * 1.08 ** 5) / 100) ** 0.2 - 1, 4);
    expect(rep.computed).toMatchObject({ downside: -0.3, maxWeight: 0.07 });
    const decision = mock3.calls.find((c) => c.purpose === "decision")!;
    expect(decision.system).toMatch(/Expected returns are computed, not stated/);
    const n = roundData(decision).shortlist[0].numbers;
    expect(n).toMatchObject({ price: 100, maxWeightBySizing: 0.07, clearsHurdle: true, downsideToBear: -0.3, currentWeight: 0 });
    expect(n.roomGbp).toBeGreaterThan(6900);
  });

  it("holds an arm whose own inputs depart from research without a reason", async () => {
    const [d] = await db.select().from(s.aiDecisions).where(eq(s.aiDecisions.portfolioId, PF3.full));
    expect(d).toMatchObject({ valid: false, retries: 1, promptVersion: "buffett-ai-prompts@3" });
    expect(d.error).toMatch(/differsFromResearch must name the input/);
  });

  it("cuts buys to the size the downside allows, and tops up only within it", async () => {
    const orders = await db.select().from(s.orders).where(eq(s.orders.portfolioId, PF3.structured));
    expect(orders).toHaveLength(7);
    expect(Math.max(...orders.map((o) => o.targetGbpE4!))).toBeLessThanOrEqual(7_000 * E4);
    const journal = await db.select().from(s.decisions).where(eq(s.decisions.portfolioId, PF3.structured));
    const cut = journal.filter((j) => JSON.parse(j.detailJson).validation.some((n: string) => n.startsWith("sizing: cut from 9.0% to 7.0%")));
    expect(cut).toHaveLength(4);
    expect(JSON.parse(cut[0].detailJson).proposedGbp).toBeCloseTo(9_000, -1);
    const [doc] = await db.select().from(s.aiDecisions).where(eq(s.aiDecisions.portfolioId, PF3.structured));
    expect(JSON.parse(doc.responseJson!).positions[1].computed).toMatchObject({ maxWeight: 0.07, ownInputs: false });
  });

  it("adds early warnings to the conditions a thesis is checked against", async () => {
    const theses = await db.select().from(s.theses).where(eq(s.theses.portfolioId, PF3.structured));
    expect(JSON.parse(theses[0].invalidationJson)).toEqual(["margins fall", "Early warning: gross margin: below 40% for a quarter (10-Q)"]);
  });

  it("requires an answer to each switch candidate", () => {
    const research = new Map([
      ["sec_aapl", { returnInputs: { ...INPUTS, ownerEarningsPerShare: 4 }, bearValuePerShare: 70, computed: computeV3({ ...INPUTS, ownerEarningsPerShare: 4 }, 70, 0.6, 100, SIZING) }],
      ["sec_bbb", { returnInputs: INPUTS, bearValuePerShare: 70, computed: computeV3(INPUTS, 70, 0.6, 100, SIZING) }],
    ]) as never;
    const switches = [{ sell: "sec_aapl", sellReturn: 0.03, buy: "sec_bbb", buyReturn: 0.12, gap: 0.09, roundTripCost: 0.009 }];
    const opts = { schema: DecisionDocV3 as never, cash: { hurdleAnnualReturn: 0.1, maxCashWeight: 0.25 }, previous: new Map(), asOf: "2026-12-04", v3: { price: new Map([["sec_aapl", 100], ["sec_bbb", 100]]), research, sizing: SIZING, switches } };
    const doc = (positions: unknown[], switchDecisions: unknown[]) => ({ overview: "o", cashPlan: { targetCashWeight: 0.1, reasoning: "r", deployWhen: "w" }, positions, thesisReviews: [], switchDecisions });
    const known = new Set(["sec_aapl", "sec_bbb"]);
    const held = new Set(["sec_aapl"]);
    const hold = [v3pos("sec_aapl", "hold", 0, true)];
    expect(checkDecision(doc(hold, []), [], known, held, opts).errors.join()).toMatch(/no answer for selling sec_aapl to buy sec_bbb/);
    expect(checkDecision(doc(hold, [{ sell: "sec_aapl", buy: "sec_bbb", decision: "keep", reason: "no" }]), [], known, held, opts).errors.join()).toMatch(/needs a specific reason/);
    expect(checkDecision(doc(hold, [{ sell: "sec_aapl", buy: "sec_bbb", decision: "switch", reason: "r" }]), [], known, held, opts).errors.join()).toMatch(/positions must sell or trim/);
    const ok = checkDecision(doc([v3pos("sec_aapl", "sell", 0, false), v3pos("sec_bbb", "buy", 0.07, false)], [{ sell: "sec_aapl", buy: "sec_bbb", decision: "switch", reason: "r" }]), [], known, held, opts);
    expect(ok.errors).toEqual([]);
    // The hold on a 3%-a-year holding is computed, not stated.
    const kept = checkDecision(doc(hold, [{ sell: "sec_aapl", buy: "sec_bbb", decision: "keep", reason: "owner earnings understated by a one-off charge in Q3" }]), [], known, held, opts);
    expect((kept.doc!.positions[0] as { expectedAnnualReturn?: number }).expectedAnnualReturn).toBeLessThan(0.05);
  });
});

// ---------------------------------------------------------------- v4 (D14): the cap wins

const ALL = ["sec_aapl", "sec_bbb", "sec_ccc", "sec_ddd", "sec_eee", "sec_fff", "sec_ggg", "sec_hhh"];
// Research: AAPL and BBB ~12% a year, the rest ~0.6% (below the hurdle); bear $95, so 10% each.
// Structured: the worst case for the cap: wants 90% cash, buys only AAPL, avoids the rest, and
// names a security that doesn't exist. Full: buys everything at 10%, mostly below the hurdle.
const answer4 = (c: AiCall) => {
  if (c.purpose === "research") {
    const sec = JSON.parse(c.prompt.split("<company_data>")[1].split("</company_data>")[0]).securityId;
    const high = sec === "sec_aapl" || sec === "sec_bbb";
    return { ...report(sec), changeFromPrevious: "no previous report", returnInputs: { ...INPUTS, ownerEarningsPerShare: high ? 6 : 3.5 }, bearValuePerShare: 95, earlyWarnings: [] };
  }
  const d = roundData(c);
  const cashPlan = { targetCashWeight: 0.9, reasoning: "almost nothing clears the hurdle", deployWhen: "prices fall" };
  if (d.informationMode === "full") return { overview: "full", cashPlan: { ...cashPlan, targetCashWeight: 0.2 }, positions: ALL.map((id) => v3pos(id, "buy", 0.1, false)), thesisReviews: [], switchDecisions: [] };
  return { overview: "structured", cashPlan, positions: [v3pos("sec_aapl", "buy", 0.1, false), ...ALL.slice(1).map((id) => v3pos(id, "avoid", 0, false)), v3pos("sec_zzz_placeholder", "buy", 0.05, false)], thesisReviews: [], switchDecisions: [] };
};

describe("Buffett AI v4: the cash cap wins over the hurdle", () => {
  const PF4 = { structured: "pf_x_buffett-ai-v4-structured", full: "pf_x_buffett-ai-v4-full" };
  let mock4: MockProvider;
  const cashOn = async (pf: string) => {
    const [v] = await db.select().from(s.portfolioValues).where(and(eq(s.portfolioValues.portfolioId, pf), eq(s.portfolioValues.date, "2026-12-07")));
    return v.cashGbpE4 / v.totalGbpE4;
  };
  beforeAll(async () => {
    mock4 = new MockProvider(answer4);
    await createExperiment(db, { id: "x", name: "v4", kind: "dry_run", startDate: "2026-12-04", strategies: [CONFIG.id], ai: "buffett-ai@4" });
    await run("x", () => mock4);
  }, 60_000);

  it("accepts a cash plan above the cap and drops an unknown security, without failing the decision", async () => {
    const [d] = await db.select().from(s.aiDecisions).where(eq(s.aiDecisions.portfolioId, PF4.structured));
    expect(d).toMatchObject({ valid: true, retries: 0, promptVersion: "buffett-ai-prompts@4" });
    const ev = await db.select().from(s.systemEvents).where(inArray(s.systemEvents.kind, ["ai_cash_plan", "ai_unknown_security"]));
    expect(ev.filter((e) => e.message.includes(PF4.structured)).map((e) => e.kind).sort()).toEqual(["ai_cash_plan", "ai_unknown_security"]);
  });

  it("invests down to the cap, overriding the AI's avoids only when nothing else is left", async () => {
    expect(await cashOn(PF4.structured)).toBeLessThanOrEqual(0.255);
    const journal = await db.select().from(s.decisions).where(eq(s.decisions.portfolioId, PF4.structured));
    const notes = journal.map((j) => (JSON.parse(j.detailJson).validation as string[]).join(" "));
    expect(notes.filter((n) => n.includes("overriding the AI's avoid")).length).toBeGreaterThanOrEqual(5);
    // Rule top-ups are still not the AI's deviations: only its own call on AAPL, and its avoids, count.
    const iv = await db.select().from(s.aiInterventions).where(eq(s.aiInterventions.portfolioId, PF4.structured));
    expect(iv.every((x) => x.kind !== "selection" || x.securityId === "sec_aapl")).toBe(true);
  });

  it("cuts below-hurdle buys to what the cap needs, best computed return first", async () => {
    const [d] = await db.select().from(s.aiDecisions).where(eq(s.aiDecisions.portfolioId, PF4.full));
    expect(d.valid).toBe(true);
    const cash = await cashOn(PF4.full);
    expect(cash).toBeGreaterThan(0.23);
    expect(cash).toBeLessThanOrEqual(0.255);
    const ev = await db.select().from(s.systemEvents).where(eq(s.systemEvents.kind, "ai_hurdle_cut"));
    expect(ev.some((e) => e.message.includes(PF4.full))).toBe(true);
    const orders = await db.select().from(s.orders).where(eq(s.orders.portfolioId, PF4.full));
    expect(orders.map((o) => o.securityId)).toEqual(expect.arrayContaining(["sec_aapl", "sec_bbb"]));
  });

  it("reuses research across experiments and configs that research alike", async () => {
    const before = mock4.calls.filter((c) => c.purpose === "research").length;
    await createExperiment(db, { id: "y", name: "v4 again", kind: "dry_run", startDate: "2026-12-04", strategies: [CONFIG.id], ai: "buffett-ai@4" });
    await run("y", () => mock4);
    expect(mock4.calls.filter((c) => c.purpose === "research").length).toBe(before);
    const [r] = await db.select().from(s.researchReports).where(like(s.researchReports.id, "rr_%_sec_aapl_full_%")).orderBy(s.researchReports.createdAt);
    expect(r).toBeTruthy();
    const v4 = await db.select().from(s.researchReports).where(and(eq(s.researchReports.securityId, "sec_aapl"), eq(s.researchReports.infoMode, "full"), eq(s.researchReports.promptVersion, "buffett-ai-prompts@3")));
    // v3's own run and v4's: same prompt version, different keys.
    expect(v4.length).toBe(2);
  });
});

describe("budget", () => {
  it("skips the AI round when the month's cap would be breached, and the quant arm still trades", async () => {
    await db.insert(s.modelUsage).values({ id: "mu_spent", provider: "mock", model: "mock", purpose: "research", batch: true, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsdE4: 0, costGbpE4: 30 * E4 });
    const before = mock.calls.length;
    await createExperiment(db, { id: "b", name: "budget", kind: "dry_run", startDate: "2026-12-04", strategies: [CONFIG.id], ai: "buffett-ai@1" });
    await run("b");
    expect(mock.calls.length).toBe(before);
    const [state] = await db.select().from(s.aiRoundState).where(eq(s.aiRoundState.roundId, "round_b_2026-12-04"));
    expect(state.status).toBe("skipped");
    expect(await db.select().from(s.orders).where(eq(s.orders.portfolioId, "pf_b_buffett-ai-v1-structured"))).toEqual([]);
    expect((await db.select().from(s.orders).where(eq(s.orders.portfolioId, "pf_b_buffett-quant-v2"))).length).toBe(5);
  });
});
