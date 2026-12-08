// The AI stage of a weekly round (ARCHITECTURE §5.1 steps 4–7, §5.5).
//
//   research → decide → validate → orders, journal, interventions, shadow book
//
// Resumable: batches take minutes to hours, so the stage records where it
// has got to in ai_round_state and picks up from there on the next run.
// Everything it writes is keyed, and immutable apart from that state row.
//
// Quant and passive portfolios never come near this file: only portfolios
// with category "ai" are read, and only they get calls made for them.

import { createHash } from "crypto";
import { and, asc, desc, eq, gte, inArray, like, lt, sql } from "drizzle-orm";
import type { DB } from "@/db/client";
import * as s from "@/db/schema";
import { AnthropicProvider } from "@/ai/anthropic";
import { loadAiConfig, parseStoredAiConfig, type AiConfig } from "@/ai/config";
import type { ResearchInput } from "@/ai/prompts";
import { promptSet, type PromptSet } from "@/ai/prompt-sets";
import type { AiCall, AiOutcome, AiProvider, AiUsage } from "@/ai/provider";
import { DecisionDoc, type Computed, type DecisionDocV2, type DecisionDocV3, type DecisionPosition, type ResearchReport, type ResearchReportV3, type ReturnInputs, type StoredResearchV3 } from "@/ai/schemas";
import { nextSession } from "@/engine/calendar";
import { cashAfter, limitsFrom, topUpToCashCap, validate, type BookState, type Proposal, type ValidTrade } from "@/engine/constraints";
import type { ExecutionCosts } from "@/engine/execution";
import { cashReturn, classify, gbpReturn, HORIZONS, valueAdded, type QuantRec } from "@/engine/interventions";
import { downside, expectedReturn, multipleReturn, priceForReturn, sizeCap, switchCandidates, switchCandidatesV5, type SizingRule, type SwitchCandidate, type SwitchCandidateV5 } from "@/engine/returns";
import { fetchFilingSections, fetchSubmissions, selectFilings, type FilingRef } from "@/ingest/filings";
import { insertIgnore, logEvent } from "./common";
import { barOn, fxOn, lastCloseBefore, secInfo, strategyRanking, type HoldingValue } from "./portfolio";

const E4 = 1e4;
const toE4 = (x: number) => Math.round(x * E4);
const sha = (x: string) => createHash("sha256").update(x).digest("hex");
/** Provider custom ids must be short and plain; ours are derived from the record id. */
const customId = (prefix: string, id: string) => `${prefix}_${sha(id).slice(0, 40)}`;
const addDay = (d: string, n = 1) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

type Pf = typeof s.portfolios.$inferSelect;
type Mode = "structured" | "full";
export type ProviderFor = (cfg: AiConfig) => AiProvider;
export type AiRunOptions = { providerFor?: ProviderFor; batch?: boolean; log?: (m: string) => void };
export type AiStageResult = { status: "none" | "done" | "waiting" | "skipped"; message: string };

export const defaultProviderFor: ProviderFor = (cfg) => {
  if (cfg.provider === "anthropic") return new AnthropicProvider(cfg.model);
  throw new Error(`Provider ${cfg.provider} has to be passed in`);
};

// ---------------------------------------------------------------- context

type Book = {
  pf: Pf;
  mode: Mode;
  totalGbp: number;
  cashGbp: number;
  holdings: (HoldingValue & { sector: string | null })[];
  qrecs: (typeof s.quantRecommendations.$inferSelect)[];
  researchSet: string[];
};

type Info = { ticker: string; name: string; sector: string | null; industry: string | null; currency: string; cik: string | null; companyId: string | null };

async function context(db: DB, round: typeof s.decisionRounds.$inferSelect, pfs: Pf[], cfg: AiConfig) {
  const strat = await strategyRanking(db, pfs[0].strategyVersionId!, round.asOf);
  const shortlist = strat.ranking.rows
    .filter((r) => r.eligible)
    .sort((a, b) => a.rank! - b.rank!)
    .slice(0, cfg.shortlistSize)
    .map((r) => r.securityId);
  const books: Book[] = [];
  for (const pf of pfs) {
    const [val] = await db.select().from(s.portfolioValues).where(and(eq(s.portfolioValues.portfolioId, pf.id), eq(s.portfolioValues.date, round.asOf)));
    if (!val) throw new Error(`${pf.id} has no valuation for ${round.asOf}`);
    const values: HoldingValue[] = JSON.parse(val.holdingsJson);
    const holdings = await Promise.all(values.map(async (h) => ({ ...h, sector: (await secInfo(db, h.securityId)).sector })));
    const qrecs = await db.select().from(s.quantRecommendations).where(and(eq(s.quantRecommendations.roundId, round.id), eq(s.quantRecommendations.portfolioId, pf.id)));
    const researchSet = [...new Set([...shortlist, ...holdings.map((h) => h.securityId), ...qrecs.map((q) => q.securityId)])].sort();
    books.push({ pf, mode: pf.infoMode!, totalGbp: val.totalGbpE4 / E4, cashGbp: val.cashGbpE4 / E4, holdings, qrecs, researchSet });
  }
  const ids = [...new Set(books.flatMap((b) => b.researchSet))];
  const rows = ids.length
    ? await db
        .select({ id: s.securities.id, name: s.securities.name, currency: s.securities.currency, sector: s.companies.sector, industry: s.companies.industry, cik: s.companies.cik, companyId: s.companies.id, ticker: s.securityIdentifiers.value })
        .from(s.securities)
        .leftJoin(s.companies, eq(s.companies.id, s.securities.companyId))
        .leftJoin(s.securityIdentifiers, and(eq(s.securityIdentifiers.securityId, s.securities.id), eq(s.securityIdentifiers.scheme, "ticker")))
        .where(inArray(s.securities.id, ids))
    : [];
  const info = new Map<string, Info>(rows.map((r) => [r.id, { ...r, ticker: r.ticker ?? r.id.replace(/^sec_/, "").toUpperCase() }]));
  return { strat, shortlist, books, info };
}
// sharers: arms of other configs in the experiment that read the same research (D17), by mode; they share its cost.
type Ctx = Awaited<ReturnType<typeof context>> & { round: typeof s.decisionRounds.$inferSelect; cfg: AiConfig & { hash: string }; prompts: PromptSet; sharers?: { id: string; mode: Mode }[] };

/** The last part of a research report id: the whole config's hash, or (v4 on) only what research depends on. */
export function researchSuffix(cfg: AiConfig & { hash: string }): string {
  const p = promptSet(cfg.promptVersion);
  if (p.researchKey === "config") return cfg.hash.slice(0, 8);
  return sha(JSON.stringify({ researchVersion: p.researchVersion, model: cfg.model, provider: cfg.provider, research: cfg.research, documents: cfg.documents, shortlistSize: cfg.shortlistSize })).slice(0, 8);
}
const reportId = (ctx: Ctx, sec: string, mode: Mode) => `rr_${ctx.strat.snapshotId}_${sec}_${mode}_${researchSuffix(ctx.cfg)}`;
const decisionId = (roundId: string, pfId: string) => `aid_${roundId}_${pfId}`;

/** v3 (D13): the expected return, downside and size cap the code computes from a report's or position's inputs. */
export function computeV3(inputs: ReturnInputs | null, bear: number | null, confidence: number | null, price: number | null, sizing: SizingRule): Computed {
  const d = downside(bear, price);
  const cap = sizeCap(d, confidence, sizing);
  const er = expectedReturn(inputs, price);
  return { price, expectedAnnualReturn: er == null ? null : +er.toFixed(4), downside: d == null ? null : +d.toFixed(4), maxWeight: cap.maxWeight, sizingWhy: cap.why };
}
const priceOf = (ctx: Ctx, sec: string) => ctx.strat.metrics.get(sec)?.price ?? null;

// ---------------------------------------------------------------- documents (full information)

type DocRow = typeof s.documents.$inferSelect;

/** Fetches the filings a round may read for these companies, if not already stored. */
async function ensureDocuments(db: DB, ctx: Ctx, secs: string[], log: (m: string) => void) {
  let fetched = 0;
  for (const sec of secs) {
    const i = ctx.info.get(sec);
    if (!i?.cik || !i.companyId) continue;
    try {
      const wanted = selectFilings(await fetchSubmissions(i.cik), ctx.round.asOf, ctx.cfg.documents.eightKDays);
      const have = new Set((await db.select({ id: s.documents.id }).from(s.documents).where(eq(s.documents.companyId, i.companyId))).map((r) => r.id));
      for (const f of wanted) {
        if (have.has(`doc_${f.accession}`)) continue;
        const { url, sections } = await fetchFilingSections(i.cik, f, ctx.cfg.documents.maxCharsPerSection);
        await insertIgnore(db, s.documents, [{ id: `doc_${f.accession}`, companyId: i.companyId, form: f.form, filedAt: f.filedAt, reportDate: f.reportDate, url, sectionsJson: JSON.stringify(sections), chars: Object.values(sections).reduce((a, x) => a + x.length, 0), retrievedAt: new Date().toISOString() }]);
        fetched++;
      }
    } catch (err) {
      // Research goes ahead without filings; the report records what it read.
      await logEvent(db, "warn", "documents", `${sec}: ${err instanceof Error ? err.message : String(err)}`, ctx.round.id);
    }
  }
  if (fetched) log(`  fetched ${fetched} filings from EDGAR`);
}

/** The stored filings a round reads for one company: the same selection as for fetching. */
async function documentsFor(db: DB, ctx: Ctx, companyId: string | null): Promise<DocRow[]> {
  if (!companyId) return [];
  const rows = await db.select().from(s.documents).where(and(eq(s.documents.companyId, companyId), lt(s.documents.filedAt, ctx.round.asOf)));
  const refs: (FilingRef & { row: DocRow })[] = rows.map((r) => ({ accession: r.id, form: r.form, filedAt: r.filedAt, reportDate: r.reportDate, primaryDocument: r.url, items: null, row: r }));
  return (selectFilings(refs, ctx.round.asOf, ctx.cfg.documents.eightKDays) as typeof refs).map((r) => r.row);
}

// ---------------------------------------------------------------- research

type ResearchJob = { id: string; sec: string; mode: Mode; call: AiCall | null; documentIds: string[]; readers: string[] };

async function researchJobs(db: DB, ctx: Ctx, withPrompts: boolean): Promise<ResearchJob[]> {
  const jobs: ResearchJob[] = [];
  for (const mode of ["structured", "full"] as const) {
    const books = ctx.books.filter((b) => b.mode === mode);
    const secs = [...new Set(books.flatMap((b) => b.researchSet))].sort();
    for (const sec of secs) {
      const id = reportId(ctx, sec, mode);
      const i = ctx.info.get(sec)!;
      const docs = mode === "full" ? await documentsFor(db, ctx, i.companyId) : [];
      let call: AiCall | null = null;
      if (withPrompts) {
        const previousReport = ctx.prompts.generation >= 2 ? await previousReportFor(db, ctx, sec, mode) : undefined;
        const row = ctx.strat.ranking.rows.find((r) => r.securityId === sec);
        const input: ResearchInput = {
          asOf: ctx.round.asOf,
          securityId: sec,
          ticker: i.ticker,
          name: i.name,
          sector: i.sector,
          industry: i.industry,
          currency: i.currency,
          quant: row
            ? { rank: row.rank, holdRank: row.holdRank, totalScore: row.totalScore, eligible: row.eligible, failedGates: row.failed, excluded: row.excluded, factorScores: row.factors, percentiles: row.percentiles }
            : { note: "not in this round's ranking" },
          metrics: ctx.strat.metrics.get(sec) ?? {},
          documents: docs.map((d) => ({ id: d.id, form: d.form, filedAt: d.filedAt, sections: JSON.parse(d.sectionsJson) })),
          ...(previousReport !== undefined ? { previousReport } : {}),
        };
        call = { customId: customId("r", id), purpose: "research", system: ctx.prompts.researchSystem(mode), prompt: ctx.prompts.researchPrompt(input), schema: ctx.prompts.researchSchema, maxTokens: ctx.cfg.research.maxTokens, effort: ctx.cfg.research.effort };
      }
      jobs.push({ id, sec, mode, call, documentIds: docs.map((d) => d.id), readers: [...books.filter((b) => b.researchSet.includes(sec)).map((b) => b.pf.id), ...(ctx.sharers ?? []).filter((x) => x.mode === mode).map((x) => x.id)] });
    }
  }
  return jobs;
}

/** v2: the latest earlier report on this company in this mode under the same prompts, as the analyst last saw it. */
async function previousReportFor(db: DB, ctx: Ctx, sec: string, mode: Mode): Promise<Record<string, unknown> | null> {
  const [row] = await db
    .select({ r: s.researchReports, asOf: s.marketSnapshots.asOf })
    .from(s.researchReports)
    .innerJoin(s.marketSnapshots, eq(s.marketSnapshots.id, s.researchReports.snapshotId))
    .where(and(eq(s.researchReports.securityId, sec), eq(s.researchReports.infoMode, mode), eq(s.researchReports.promptVersion, ctx.prompts.researchVersion), eq(s.researchReports.valid, true), lt(s.marketSnapshots.asOf, ctx.round.asOf)))
    .orderBy(desc(s.marketSnapshots.asOf))
    .limit(1);
  if (!row) return null;
  const r = JSON.parse(row.r.reportJson!);
  return { asOf: row.asOf.slice(0, 10), recommendation: r.recommendation, classification: r.classification, fairValueLow: r.fairValueLow, fairValueHigh: r.fairValueHigh, expectedAnnualReturn: r.expectedAnnualReturn ?? null, returnInputs: r.returnInputs, bearValuePerShare: r.bearValuePerShare, confidence: r.confidence, thesis: r.thesis, valuationAssumptions: r.valuationAssumptions, invalidationConditions: r.invalidationConditions };
}

async function existingReports(db: DB, ids: string[]) {
  if (!ids.length) return new Map<string, typeof s.researchReports.$inferSelect>();
  const rows: (typeof s.researchReports.$inferSelect)[] = [];
  for (let i = 0; i < ids.length; i += 200) rows.push(...(await db.select().from(s.researchReports).where(inArray(s.researchReports.id, ids.slice(i, i + 200)))));
  return new Map(rows.map((r) => [r.id, r]));
}

async function storeResearch(db: DB, ctx: Ctx, provider: AiProvider, jobs: ResearchJob[], outcomes: AiOutcome[]) {
  const byCustom = new Map(jobs.map((j) => [customId("r", j.id), j]));
  for (const o of outcomes) {
    const j = byCustom.get(o.customId);
    if (!j) continue;
    const usageId = o.usage ? await recordUsage(db, provider, "research", ctx.round.id, `${o.customId}_0`, o.usage, j.readers, "equal shares among the portfolios that read it, or could (an arm of another config sharing the research)") : null;
    let report: ResearchReport | null = null;
    let error = o.ok ? null : o.error;
    if (o.ok) {
      const p = ctx.prompts.researchSchema.safeParse(o.json);
      if (p.success) report = { ...p.data, securityId: j.sec };
      else error = `schema: ${p.error.issues.slice(0, 3).map((x) => `${x.path.join(".")} ${x.message}`).join("; ")}`;
      if (report && ctx.prompts.generation >= 3) {
        // v3: the code computes the return and size cap from the inputs, at the snapshot price.
        const r3 = report as unknown as ResearchReportV3;
        const computed = computeV3(r3.returnInputs, r3.bearValuePerShare, r3.confidence, priceOf(ctx, j.sec), ctx.cfg.sizing!);
        report = { ...r3, expectedAnnualReturn: computed.expectedAnnualReturn, computed } as unknown as ResearchReport;
      }
    }
    await insertIgnore(db, s.researchReports, [
      {
        id: j.id, securityId: j.sec, snapshotId: ctx.strat.snapshotId, model: provider.model, promptVersion: ctx.prompts.researchVersion, infoMode: j.mode, valid: !!report, error,
        reportJson: report ? JSON.stringify(report) : null, recommendation: report?.recommendation ?? null, confidence: report?.confidence ?? null,
        fairValueLowE4: report?.fairValueLow != null ? toE4(report.fairValueLow) : null, fairValueHighE4: report?.fairValueHigh != null ? toE4(report.fairValueHigh) : null,
        documentIdsJson: JSON.stringify(j.documentIds), usageId,
      },
    ]);
  }
}

// ---------------------------------------------------------------- usage and budget

async function usdPerGbp(db: DB): Promise<number> {
  const rate = await fxOn(db, "USD", "9999-12-31");
  if (rate == null) throw new Error("No GBP/USD rate to price AI usage");
  return rate;
}

async function recordUsage(db: DB, provider: AiProvider, purpose: "research" | "decision", roundId: string, id: string, u: AiUsage, readers: string[], rule: string): Promise<string> {
  const gbp = u.costUsd / (await usdPerGbp(db));
  const usageId = `mu_${id}`;
  await insertIgnore(db, s.modelUsage, [
    { id: usageId, provider: provider.provider, model: provider.model, purpose, roundId, batch: u.batch, inputTokens: u.inputTokens, outputTokens: u.outputTokens, cacheReadTokens: u.cacheReadTokens, cacheWriteTokens: u.cacheWriteTokens, costUsdE4: toE4(u.costUsd), costGbpE4: toE4(gbp) },
  ]);
  if (readers.length) {
    const share = Math.floor(E4 / readers.length);
    await insertIgnore(db, s.costAllocations, readers.map((p) => ({ usageId, portfolioId: p, shareE4: share, costGbpE4: Math.round((toE4(gbp) * share) / E4), rule })));
  }
  return usageId;
}

/** Real spend this calendar month (UTC), across every experiment: the money is real. */
export async function monthToDateGbp(db: DB, now = new Date()): Promise<number> {
  const start = `${now.toISOString().slice(0, 7)}-01`;
  const [r] = await db.select({ v: sql<number>`coalesce(sum(${s.modelUsage.costGbpE4}), 0)` }).from(s.modelUsage).where(gte(s.modelUsage.at, start));
  return Number(r.v) / E4;
}

// ---------------------------------------------------------------- decisions

type DecisionJob = { id: string; book: Book; call: AiCall; mustAnswer: string[]; known: Set<string>; previous: Map<string, string>; v3?: V3Check };

async function decisionJobs(db: DB, ctx: Ctx, lim: ReturnType<typeof limitsFrom>): Promise<DecisionJob[]> {
  const reports = await existingReports(db, ctx.books.flatMap((b) => b.researchSet.map((sec) => reportId(ctx, sec, b.mode))));
  const digest = (sec: string, mode: Mode) => {
    const r = reports.get(reportId(ctx, sec, mode));
    return r?.valid ? ctx.prompts.digest(JSON.parse(r.reportJson!)) : { unavailable: r?.error ?? "no report" };
  };
  const rowOf = new Map(ctx.strat.ranking.rows.map((r) => [r.securityId, r]));
  const keyMetrics = (sec: string) => {
    const m = ctx.strat.metrics.get(sec) ?? {};
    return Object.fromEntries(["price", "market_cap", "margin_of_safety", "dcf_value_pessimistic", "dcf_value_base", "dcf_value_optimistic", "roic_5y_median", "fcf_yield", "pe", "net_debt_ebitda", "revenue_cagr_5y"].map((k) => [k, m[k] ?? null]));
  };
  const jobs: DecisionJob[] = [];
  for (const b of ctx.books) {
    const id = decisionId(ctx.round.id, b.pf.id);
    const held = new Set(b.holdings.map((h) => h.securityId));
    const openTheses = await openThesesFor(db, b.pf.id, held);
    const recent = await db
      .select({ d: s.decisions, asOf: s.decisionRounds.asOf })
      .from(s.decisions)
      .innerJoin(s.decisionRounds, eq(s.decisionRounds.id, s.decisions.roundId))
      .where(and(eq(s.decisions.portfolioId, b.pf.id), lt(s.decisionRounds.asOf, ctx.round.asOf)))
      .orderBy(desc(s.decisionRounds.asOf))
      .limit(60);
    const mustAnswer = [...new Set([...b.holdings.map((h) => h.securityId), ...b.qrecs.map((q) => q.securityId)])].sort();
    const name = (sec: string) => ({ securityId: sec, ticker: ctx.info.get(sec)?.ticker, name: ctx.info.get(sec)?.name, sector: ctx.info.get(sec)?.sector });
    const previous = await previousActions(db, b.pf.id, ctx.round.asOf);
    const v2 = ctx.prompts.generation >= 2;
    const basis = v2 ? await costBasis(db, b.pf.id, ctx.round.asOf) : new Map<string, { costGbp: number; firstBought: string }>();
    const v3 = ctx.prompts.generation >= 3 ? v3Context(ctx, b, reports, lim) : null;
    const data = {
      asOf: ctx.round.asOf,
      informationMode: b.mode,
      portfolio: {
        totalGbp: Math.round(b.totalGbp),
        cashGbp: Math.round(b.cashGbp),
        cashWeight: +(b.cashGbp / b.totalGbp).toFixed(4),
        holdings: b.holdings.map((h) => {
          const base = { ...name(h.securityId), valueGbp: Math.round(h.valueGbpE4 / E4), weight: +(h.valueGbpE4 / E4 / b.totalGbp).toFixed(4), quantRank: rowOf.get(h.securityId)?.rank ?? null, quantHoldRank: rowOf.get(h.securityId)?.holdRank ?? null };
          const c = basis.get(h.securityId);
          return v2 && c ? { ...base, firstBought: c.firstBought, costGbp: Math.round(c.costGbp), gainGbp: Math.round(h.valueGbpE4 / E4 - c.costGbp), gainPct: +(h.valueGbpE4 / E4 / c.costGbp - 1).toFixed(4) } : base;
        }),
      },
      ...(v2 ? { cashPolicy: ctx.cfg.cash, lastRoundDecisions: Object.fromEntries(previous) } : {}),
      ...(v3 ? { sizingRule: ctx.cfg.sizing, switchCandidates: v3.switches.map((c) => ({ ...c, sellTicker: ctx.info.get(c.sell)?.ticker, buyTicker: ctx.info.get(c.buy)?.ticker })) } : {}),
      quantRecommendations: b.qrecs.map((q) => ({ ...name(q.securityId), action: q.action, rules: q.reasons.split(","), tradeGbp: Math.round(q.estimateGbpE4 / E4) })),
      mustAnswer,
      shortlist: ctx.shortlist.map((sec) => ({ ...name(sec), rank: rowOf.get(sec)?.rank, score: rowOf.get(sec)?.totalScore, metrics: keyMetrics(sec), research: digest(sec, b.mode), ...(v3 ? { numbers: v3.numbers.get(sec) } : {}) })),
      researchOnHoldings: b.holdings.filter((h) => !ctx.shortlist.includes(h.securityId)).map((h) => ({ ...name(h.securityId), metrics: keyMetrics(h.securityId), research: digest(h.securityId, b.mode), ...(v3 ? { numbers: v3.numbers.get(h.securityId) } : {}) })),
      openTheses: openTheses.map((t) => ({ securityId: t.securityId, opened: t.opened, thesis: t.thesis, counterThesis: t.counterThesis, invalidation: JSON.parse(t.invalidationJson), lastReview: t.lastReview })),
      recentDecisions: recent.map((r) => {
        const d = JSON.parse(r.d.detailJson);
        return { asOf: r.asOf, securityId: r.d.securityId, action: r.d.action, statedAction: d.statedAction ?? null, rationale: d.rationale ?? null };
      }),
    };
    const call: AiCall = { customId: customId("d", id), purpose: "decision", system: ctx.prompts.decisionSystem(b.mode, lim, ctx.cfg.cash ?? null, ctx.cfg.sizing ?? null), prompt: ctx.prompts.decisionPrompt(data), schema: ctx.prompts.decisionSchema, maxTokens: ctx.cfg.decision.maxTokens, effort: ctx.cfg.decision.effort };
    jobs.push({ id, book: b, call, mustAnswer, known: new Set([...b.researchSet]), previous, ...(v3 ? { v3: v3.check } : {}) });
  }
  return jobs;
}

type V3Check = { price: Map<string, number | null>; research: Map<string, StoredResearchV3>; sizing: SizingRule; switches: (SwitchCandidate | SwitchCandidateV5)[] };

/** v5 (D15): the arithmetic the model kept getting wrong in prose, done by code from research's inputs. */
function v5Numbers(r: StoredResearchV3 | undefined, price: number | null, c: Computed, heldGbp: number, totalGbp: number, dividendYield: number | null, hurdle: number, r4: (x: number | null) => number | null) {
  const x = r?.returnInputs ?? null;
  const dps = dividendYield != null && price ? dividendYield * price : null;
  return {
    ownerEarningsPerShare: x?.ownerEarningsPerShare ?? null,
    currentMultiple: x && price && x.ownerEarningsPerShare > 0 ? +(price / x.ownerEarningsPerShare).toFixed(1) : null,
    exitMultiple: x?.exitMultiple ?? null,
    returnFromMultiple: r4(multipleReturn(x, price)),
    growthPerShare: x?.growthPerShare ?? null,
    priceForHurdle: (() => { const v = priceForReturn(x, hurdle); return v == null ? null : +v.toFixed(2); })(),
    dividendPerShare: dps == null ? null : +dps.toFixed(2),
    dividendCover: dps && x ? +(x.ownerEarningsPerShare / dps).toFixed(2) : null,
    bearLossGbpAtSizeCap: c.downside == null ? null : Math.round(c.downside * c.maxWeight * totalGbp),
    bearLossGbpNow: c.downside == null || !heldGbp ? null : Math.round(c.downside * heldGbp),
  };
}

/**
 * v3: the arithmetic done for the model. For each name, price against the
 * research fair value range, the computed return and downside, the weight
 * sizing allows, and the room left under the sizing, position and sector
 * limits; and the switch candidates, net of a round trip's costs.
 */
function v3Context(ctx: Ctx, b: Book, reports: Map<string, typeof s.researchReports.$inferSelect>, lim: ReturnType<typeof limitsFrom>) {
  const sizing = ctx.cfg.sizing!;
  const research = new Map<string, StoredResearchV3>();
  for (const sec of b.researchSet) {
    const r = reports.get(reportId(ctx, sec, b.mode));
    if (r?.valid) research.set(sec, JSON.parse(r.reportJson!));
  }
  const price = new Map(b.researchSet.map((sec) => [sec, priceOf(ctx, sec)]));
  const heldValue = new Map(b.holdings.map((h) => [h.securityId, h.valueGbpE4 / E4]));
  const sectorValue = (sector: string | null) => b.holdings.filter((h) => h.sector === sector).reduce((a, h) => a + h.valueGbpE4 / E4, 0);
  const numbers = new Map<string, Record<string, unknown>>();
  const r4 = (x: number | null) => (x == null || !Number.isFinite(x) ? null : +x.toFixed(4));
  for (const sec of b.researchSet) {
    const r = research.get(sec);
    const p = price.get(sec) ?? null;
    const c = r?.computed ?? computeV3(null, null, null, p, sizing);
    const lo = r?.fairValueLow ?? null;
    const hi = r?.fairValueHigh ?? null;
    const mid = lo != null && hi != null ? (lo + hi) / 2 : null;
    const held = heldValue.get(sec) ?? 0;
    const sector = b.holdings.find((h) => h.securityId === sec)?.sector ?? ctx.info.get(sec)?.sector ?? null;
    const room = Math.min(Math.min(c.maxWeight, lim.maxPositionWeight) * b.totalGbp - held, lim.maxSectorWeight * b.totalGbp - sectorValue(sector));
    numbers.set(sec, {
      price: p,
      fairValue: [lo, hi],
      priceVsFairValueLow: p && lo ? r4(p / lo - 1) : null,
      upsideToMid: p && mid ? r4(mid / p - 1) : null,
      discountToMid: p && mid ? r4((mid - p) / mid) : null,
      expectedAnnualReturn: c.expectedAnnualReturn,
      clearsHurdle: c.expectedAnnualReturn == null ? null : c.expectedAnnualReturn >= ctx.cfg.cash!.hurdleAnnualReturn,
      downsideToBear: c.downside,
      maxWeightBySizing: c.maxWeight,
      sizingBasis: c.sizingWhy,
      currentWeight: r4(held / b.totalGbp),
      roomGbp: Math.max(0, Math.floor(room)),
      ...(ctx.prompts.v5 ? v5Numbers(r, p, c, held, b.totalGbp, ctx.strat.metrics.get(sec)?.dividend_yield ?? null, ctx.cfg.cash!.hurdleAnnualReturn, r4) : {}),
    });
  }
  const er = (sec: string) => research.get(sec)?.computed?.expectedAnnualReturn ?? null;
  const roundTrip = +(2 * lim.costRate).toFixed(4);
  const switches: (SwitchCandidate | SwitchCandidateV5)[] = ctx.prompts.v5
    ? switchCandidatesV5(
        b.holdings.map((h) => ({ securityId: h.securityId, er: er(h.securityId), horizonYears: research.get(h.securityId)?.returnInputs?.horizonYears ?? null })),
        [...ctx.shortlist.filter((sec) => !heldValue.has(sec)), ...b.holdings.map((h) => h.securityId)].map((sec) => ({ securityId: sec, er: er(sec), roomGbp: (numbers.get(sec)?.roomGbp as number | undefined) ?? 0, held: heldValue.has(sec) })),
        roundTrip,
        ctx.cfg.switching?.minAdvantage ?? 0.03,
        lim.minTradeGbp,
      )
    : switchCandidates(
        b.holdings.map((h) => ({ securityId: h.securityId, er: er(h.securityId) })),
        ctx.shortlist.filter((sec) => !heldValue.has(sec)).map((sec) => ({ securityId: sec, er: er(sec) })),
        ctx.cfg.cash!.hurdleAnnualReturn,
        roundTrip,
      );
  return { numbers, switches, check: { price, research, sizing, switches } satisfies V3Check };
}

/** What the book last decided on each security: the previous round's AI decision. */
async function previousActions(db: DB, pfId: string, asOf: string): Promise<Map<string, string>> {
  const [row] = await db
    .select({ d: s.aiDecisions })
    .from(s.aiDecisions)
    .innerJoin(s.decisionRounds, eq(s.decisionRounds.id, s.aiDecisions.roundId))
    .where(and(eq(s.aiDecisions.portfolioId, pfId), eq(s.aiDecisions.valid, true), lt(s.decisionRounds.asOf, asOf)))
    .orderBy(desc(s.decisionRounds.asOf))
    .limit(1);
  const doc: DecisionDoc | null = row?.d.responseJson ? JSON.parse(row.d.responseJson) : null;
  return new Map((doc?.positions ?? []).map((p) => [p.securityId, p.action]));
}

/** Average-cost basis in GBP (costs included) and first purchase date of each holding, up to a date. */
async function costBasis(db: DB, pfId: string, asOf: string) {
  const rows = await db.select().from(s.positionLedger).where(and(eq(s.positionLedger.portfolioId, pfId), sql`${s.positionLedger.date} <= ${asOf}`)).orderBy(asc(s.positionLedger.date));
  const out = new Map<string, { qty: number; costGbp: number; firstBought: string }>();
  for (const r of rows) {
    const c = out.get(r.securityId) ?? { qty: 0, costGbp: 0, firstBought: r.date };
    if (c.qty <= 0) c.firstBought = r.date;
    if (r.kind === "trade" && r.qtyDeltaE6 > 0) c.costGbp += (r.gbpE4 ?? 0) / E4;
    else if (r.qtyDeltaE6 < 0 && c.qty > 0) c.costGbp *= Math.max(0, 1 + r.qtyDeltaE6 / c.qty);
    c.qty += r.qtyDeltaE6;
    out.set(r.securityId, c);
  }
  return new Map([...out].filter(([, c]) => c.qty > 0 && c.costGbp > 0));
}

const REVERSALS: [string[], string[]][] = [
  [["avoid", "defer"], ["buy", "add"]],
  [["buy", "add", "hold"], ["sell", "trim"]],
  [["sell", "trim"], ["buy", "add"]],
];
export const isReversal = (before: string | undefined, now: string) => !!before && REVERSALS.some(([a, b]) => a.includes(before) && b.includes(now));

export type CheckOptions = {
  schema?: typeof DecisionDoc;
  /** v2: the cash policy, last round's actions, and the round date for deferrals. */
  cash?: { hurdleAnnualReturn: number; maxCashWeight: number };
  previous?: Map<string, string>;
  asOf?: string;
  /** v3: prices, research and sizing, to compute each position's return; and the switch candidates to answer. */
  v3?: V3Check;
  /**
   * v4 (D14): the cap wins over the hurdle. A cash plan above the cap and a
   * buy below the hurdle are allowed (the code enforces the cap), and a
   * position on a security the round doesn't know is dropped, not fatal.
   */
  capWins?: boolean;
};

/** Schema plus the checks a schema can't express. */
export function checkDecision(json: unknown, mustAnswer: string[], known: Set<string>, held: Set<string>, opts: CheckOptions = {}): { doc: DecisionDoc | null; errors: string[]; dropped: string[] } {
  const p = (opts.schema ?? DecisionDoc).safeParse(json);
  if (!p.success) return { doc: null, errors: p.error.issues.slice(0, 5).map((x) => `${x.path.join(".")}: ${x.message}`), dropped: [] };
  const errors: string[] = [];
  const dropped: string[] = [];
  if (opts.capWins) {
    for (const pos of p.data.positions) if (!known.has(pos.securityId)) dropped.push(pos.securityId);
    p.data.positions = p.data.positions.filter((pos) => known.has(pos.securityId));
  }
  const seen = new Set<string>();
  for (const pos of p.data.positions) {
    if (seen.has(pos.securityId)) errors.push(`${pos.securityId} appears twice`);
    seen.add(pos.securityId);
    if (!known.has(pos.securityId)) errors.push(`${pos.securityId} is not on the shortlist, a holding or a recommendation`);
    if ((pos.action === "sell" || pos.action === "trim") && !held.has(pos.securityId)) errors.push(`${pos.securityId}: can't ${pos.action} what isn't held`);
  }
  for (const id of mustAnswer) if (!seen.has(id)) errors.push(`${id} is in mustAnswer but has no position`);

  if (opts.v3) {
    // The code computes each position's return and size cap from its inputs, or research's.
    const doc = p.data as unknown as DecisionDocV3;
    for (const pos of doc.positions) {
      const r = opts.v3.research.get(pos.securityId);
      const own = pos.returnInputs != null || pos.bearValuePerShare != null;
      const c = computeV3(pos.returnInputs ?? r?.returnInputs ?? null, pos.bearValuePerShare ?? r?.bearValuePerShare ?? null, pos.confidence, opts.v3.price.get(pos.securityId) ?? null, opts.v3.sizing);
      const researchEr = r?.computed?.expectedAnnualReturn ?? null;
      Object.assign(pos, { expectedAnnualReturn: c.expectedAnnualReturn, computed: { ...c, researchExpectedReturn: researchEr, ownInputs: own } });
      if (pos.returnInputs != null && c.expectedAnnualReturn != null && (researchEr == null || Math.abs(c.expectedAnnualReturn - researchEr) > 0.02) && pos.differsFromResearch.trim().length < 15)
        errors.push(`${pos.securityId}: your inputs give ${(c.expectedAnnualReturn * 100).toFixed(1)}% a year against research's ${researchEr == null ? "none" : `${(researchEr * 100).toFixed(1)}%`}, so differsFromResearch must name the input you changed and the evidence`);
    }
    const byPos = new Map(doc.positions.map((x) => [x.securityId, x.action]));
    for (const c of opts.v3.switches) {
      const a = doc.switchDecisions.find((x) => x.sell === c.sell && x.buy === c.buy);
      if (!a) errors.push(`switchDecisions has no answer for selling ${c.sell} to buy ${c.buy}`);
      else if (a.decision === "switch" && !(["sell", "trim"].includes(byPos.get(c.sell) ?? "") && ["buy", "add"].includes(byPos.get(c.buy) ?? ""))) errors.push(`switch ${c.sell} → ${c.buy}: positions must sell or trim ${c.sell} and buy or add ${c.buy}`);
      else if (a.decision === "keep" && a.reason.trim().length < 15) errors.push(`keeping ${c.sell} over ${c.buy} needs a specific reason`);
    }
  }

  if (opts.cash) {
    const doc = p.data as DecisionDocV2;
    const hurdle = opts.cash.hurdleAnnualReturn;
    if (!opts.capWins && doc.cashPlan.targetCashWeight > opts.cash.maxCashWeight + 0.005) errors.push(`cashPlan.targetCashWeight ${doc.cashPlan.targetCashWeight} is above the ${opts.cash.maxCashWeight} cap`);
    for (const pos of doc.positions) {
      const er = pos.expectedAnnualReturn;
      // v4: no computable return just ranks last; it doesn't fail the decision.
      if (!opts.capWins && ["buy", "add", "hold"].includes(pos.action) && er == null) errors.push(opts.v3 ? `${pos.securityId}: ${pos.action} needs returnInputs (research has none to use)` : `${pos.securityId}: ${pos.action} needs an expectedAnnualReturn`);
      if (!opts.capWins && (pos.action === "buy" || pos.action === "add") && er != null && er < hurdle - 1e-9) errors.push(`${pos.securityId}: ${pos.action} at an expected ${(er * 100).toFixed(1)}% a year is below the ${(hurdle * 100).toFixed(0)}% hurdle`);
      if (isReversal(opts.previous?.get(pos.securityId), pos.action) && pos.whatChanged.trim().length < 15) errors.push(`${pos.securityId}: ${pos.action} reverses last round's ${opts.previous!.get(pos.securityId)}, so whatChanged must name the new fact, price or assumption`);
      if (pos.action === "defer") {
        if (!pos.deferral) errors.push(`${pos.securityId}: defer needs a deferral (missing fact, source, review date)`);
        else if (!/^\d{4}-\d{2}-\d{2}$/.test(pos.deferral.reviewBy) || (opts.asOf && pos.deferral.reviewBy <= opts.asOf)) errors.push(`${pos.securityId}: deferral.reviewBy must be a date after ${opts.asOf}`);
      }
    }
  }
  return { doc: errors.length ? null : p.data, errors, dropped };
}

/** Turns a decision document into trade proposals at the snapshot values. */
export function proposalsFrom(doc: DecisionDoc, holdings: Map<string, number>, totalGbp: number): Proposal[] {
  const out: Proposal[] = [];
  for (const pos of doc.positions) {
    const current = holdings.get(pos.securityId) ?? 0;
    const target = pos.targetWeight * totalGbp;
    if (pos.action === "sell" && current > 0) out.push({ securityId: pos.securityId, tradeGbp: -current, fullExit: true, priority: pos.priority });
    else if ((pos.action === "buy" || pos.action === "add") && target > current) out.push({ securityId: pos.securityId, tradeGbp: target - current, priority: pos.priority });
    else if (pos.action === "trim" && current > target) out.push({ securityId: pos.securityId, tradeGbp: target - current, priority: pos.priority });
  }
  return out;
}

async function openThesesFor(db: DB, pfId: string, held: Set<string>) {
  const rows = await db.select({ t: s.theses, asOf: s.decisionRounds.asOf }).from(s.theses).innerJoin(s.decisionRounds, eq(s.decisionRounds.id, s.theses.openedRoundId)).where(eq(s.theses.portfolioId, pfId)).orderBy(asc(s.decisionRounds.asOf));
  const reviews = rows.length ? await db.select().from(s.thesisReviews).where(inArray(s.thesisReviews.thesisId, rows.map((r) => r.t.id))) : [];
  // The latest thesis per security, unless closed, for securities still held.
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) latest.set(r.t.securityId, r);
  return [...latest.values()]
    .filter((r) => held.has(r.t.securityId) && !reviews.some((v) => v.thesisId === r.t.id && v.status === "closed"))
    .map((r) => {
      const last = reviews.filter((v) => v.thesisId === r.t.id).sort((a, b) => (a.id < b.id ? 1 : -1))[0];
      return { ...r.t, opened: r.asOf, lastReview: last ? { status: last.status, note: last.note } : null };
    });
}

// ---------------------------------------------------------------- writing a book's round

async function writeBook(
  db: DB,
  ctx: Ctx,
  job: { id: string; book: Book; v3?: V3Check },
  costs: ExecutionCosts,
  lim: ReturnType<typeof limitsFrom>,
  result: { doc: DecisionDoc | null; error: string | null; retries: number; usageIds: string[]; requestHash: string },
  model: string,
) {
  const b = job.book;
  const held = new Map(b.holdings.map((h) => [h.securityId, h.valueGbpE4 / E4]));
  const universe = new Map(ctx.strat.ranking.rows.filter((r) => !r.excluded).map((r) => [r.securityId, r.sector]));
  const book: BookState = {
    cashGbp: b.cashGbp,
    holdings: b.holdings.map((h) => ({ securityId: h.securityId, sector: h.sector, valueGbp: h.valueGbpE4 / E4 })),
    universe,
    buyable: new Set(ctx.shortlist),
    initialBuild: JSON.parse(ctx.round.summaryJson)[b.pf.id]?.initialBuild ?? false,
  };
  // An invalid or missing decision means the arm holds; drift limits still apply to it.
  // v3 sizing (D13): a buy or add above the weight its downside allows is cut to it.
  const sizeCuts = new Map<string, { asked: number; allowed: number; why: string }>();
  const maxWeightOf = (sec: string): number => {
    const own = (result.doc?.positions.find((p) => p.securityId === sec) as { computed?: Computed } | undefined)?.computed;
    return own?.maxWeight ?? job.v3?.research.get(sec)?.computed?.maxWeight ?? ctx.cfg.sizing?.floorWeight ?? lim.maxPositionWeight;
  };
  let sized = result.doc;
  if (result.doc && job.v3) {
    sized = {
      ...result.doc,
      positions: result.doc.positions.map((p) => {
        const allowed = maxWeightOf(p.securityId);
        if (!["buy", "add"].includes(p.action) || p.targetWeight <= allowed + 1e-9) return p;
        sizeCuts.set(p.securityId, { asked: p.targetWeight, allowed, why: (p as { computed?: Computed }).computed?.sizingWhy ?? "" });
        return { ...p, targetWeight: allowed };
      }),
    };
  }
  // v4 (D14): buys below the hurdle only fill what the cap needs. Everything kept or bought
  // at or above the hurdle counts first; below-hurdle buys share the rest, best computed return first.
  const hurdleCuts = new Map<string, { asked: number; allowed: number; er: number | null }>();
  const erOf = (sec: string): number | null => (sized?.positions.find((p) => p.securityId === sec) as { expectedAnnualReturn?: number | null } | undefined)?.expectedAnnualReturn ?? job.v3?.research.get(sec)?.computed?.expectedAnnualReturn ?? null;
  if (sized && job.v3 && ctx.prompts.capWins && ctx.cfg.cash) {
    const hurdle = ctx.cfg.cash.hurdleAnnualReturn;
    const w = (sec: string) => (held.get(sec) ?? 0) / b.totalGbp;
    const below = (p: DecisionPosition) => (p.action === "buy" || p.action === "add") && (erOf(p.securityId) ?? -9) < hurdle - 1e-9;
    let invested = 0;
    for (const sec of held.keys()) {
      const p = sized.positions.find((x) => x.securityId === sec);
      if (p?.action === "sell") continue;
      invested += p && (p.action === "trim" || (p.action === "add" && !below(p))) ? p.targetWeight : w(sec);
    }
    for (const p of sized.positions) if (p.action === "buy" && !held.has(p.securityId) && !below(p)) invested += p.targetWeight;
    let room = Math.max(0, 1 - ctx.cfg.cash.maxCashWeight - invested);
    const order = sized.positions.filter(below).sort((x, y) => (erOf(y.securityId) ?? -9) - (erOf(x.securityId) ?? -9) || (x.securityId < y.securityId ? -1 : 1));
    const allowedOf = new Map<string, number>();
    for (const p of order) {
      const want = Math.max(0, p.targetWeight - w(p.securityId));
      const give = Math.min(want, room);
      room -= give;
      allowedOf.set(p.securityId, w(p.securityId) + give);
      if (give < want - 1e-9) hurdleCuts.set(p.securityId, { asked: p.targetWeight, allowed: w(p.securityId) + give, er: erOf(p.securityId) });
    }
    sized = { ...sized, positions: sized.positions.map((p) => (allowedOf.has(p.securityId) ? { ...p, targetWeight: allowedOf.get(p.securityId)! } : p)) };
    if (hurdleCuts.size) await logEvent(db, "info", "ai_hurdle_cut", `${b.pf.id}: below-hurdle buys cut, the cap being met without them: ${[...hurdleCuts].map(([sec, c]) => `${sec} ${(c.asked * 100).toFixed(1)}% → ${(c.allowed * 100).toFixed(1)}%`).join(", ")}`, ctx.round.id);
  }
  let proposals = sized ? proposalsFrom(sized, held, b.totalGbp) : [];
  let v = validate(book, proposals, lim);
  // v2 cash cap (D12): excess cash goes to the AI's own names by expected return, then
  // to shortlist names it didn't reject, in rank order. Not when the AI held.
  let topUps = new Map<string, number>();
  if (result.doc && ctx.cfg.cash) {
    const doc = result.doc as DecisionDocV2;
    const rejectedByAi = new Set(doc.positions.filter((p) => ["avoid", "defer", "sell", "trim"].includes(p.action)).map((p) => p.securityId));
    const own = doc.positions.filter((p) => ["buy", "add", "hold"].includes(p.action)).sort((x, y) => (y.expectedAnnualReturn ?? -9) - (x.expectedAnnualReturn ?? -9) || y.confidence - x.confidence || (x.securityId < y.securityId ? -1 : 1));
    const byEr = (ids: string[]) => [...ids].sort((x, y) => (erOf(y) ?? -9) - (erOf(x) ?? -9) || ctx.shortlist.indexOf(x) - ctx.shortlist.indexOf(y));
    // v4: the cap wins. Unrejected shortlist names by computed return, then, if still short, names the AI avoided or deferred.
    const avoided = doc.positions.filter((p) => p.action === "avoid" || p.action === "defer").map((p) => p.securityId);
    const candidates = ctx.prompts.capWins
      ? [...own.map((p) => p.securityId), ...byEr(ctx.shortlist.filter((id) => !rejectedByAi.has(id))), ...byEr(avoided)]
      : [...own.map((p) => p.securityId), ...ctx.shortlist.filter((id) => !rejectedByAi.has(id))];
    const up = topUpToCashCap(book, proposals, v, lim, ctx.cfg.cash.maxCashWeight, candidates, job.v3 ? maxWeightOf : undefined);
    if (up.topUps.size) {
      proposals = up.proposals;
      topUps = up.topUps;
      v = validate(book, proposals, lim);
      for (const t of v.trades) {
        const add = topUps.get(t.securityId);
        if (!add || t.side !== "buy") continue;
        t.notes.push(`cash cap: £${Math.round(add).toLocaleString("en-GB")} invested by rule${avoided.includes(t.securityId) ? " (overriding the AI's " + doc.positions.find((p) => p.securityId === t.securityId)!.action + ")" : ""}`);
        // What the AI itself asked for, so a rule top-up isn't read as the AI's sizing.
        t.proposedGbp = Math.max(0, t.proposedGbp - add);
      }
    }
    const left = cashAfter(book, v, lim) / b.totalGbp;
    for (const t of v.trades) {
      const cut = sizeCuts.get(t.securityId);
      if (!cut || t.side !== "buy") continue;
      t.notes.push(`sizing: cut from ${(cut.asked * 100).toFixed(1)}% to ${(cut.allowed * 100).toFixed(1)}% (${cut.why})`);
      // What the AI asked for, before the cut.
      t.proposedGbp = Math.max(t.proposedGbp, cut.asked * b.totalGbp - (held.get(t.securityId) ?? 0));
    }
    for (const t of v.trades) {
      const cut = hurdleCuts.get(t.securityId);
      if (!cut || t.side !== "buy") continue;
      t.notes.push(`hurdle: cut from ${(cut.asked * 100).toFixed(1)}% to ${(cut.allowed * 100).toFixed(1)}% (computed return ${cut.er == null ? "none" : `${(cut.er * 100).toFixed(1)}%`}; the cap was met without it)`);
      // What the AI asked for, before the cut.
      t.proposedGbp = Math.max(t.proposedGbp, cut.asked * b.totalGbp - (held.get(t.securityId) ?? 0));
    }
    const plan = doc.cashPlan?.targetCashWeight;
    if (ctx.prompts.capWins && plan != null && plan > ctx.cfg.cash.maxCashWeight + 0.005) await logEvent(db, "info", "ai_cash_plan", `${b.pf.id}: the AI would hold ${(plan * 100).toFixed(0)}% cash; the ${(ctx.cfg.cash.maxCashWeight * 100).toFixed(0)}% cap applied`, ctx.round.id);
    if (left > ctx.cfg.cash.maxCashWeight + 0.005) await logEvent(db, "info", "ai_cash_cap", `${b.pf.id}: ${(left * 100).toFixed(1)}% cash after the top-up; ${job.v3 ? "sizing, " : ""}position and sector caps left nowhere to invest the rest`, ctx.round.id);
  }
  await insertIgnore(db, s.aiDecisions, [
    {
      id: job.id, roundId: ctx.round.id, portfolioId: b.pf.id, model, promptVersion: ctx.cfg.promptVersion, requestHash: result.requestHash, valid: !!result.doc, retries: result.retries, error: result.error,
      responseJson: result.doc ? JSON.stringify(result.doc) : null, validationJson: JSON.stringify(v), usageIdsJson: JSON.stringify(result.usageIds),
    },
  ]);

  const positions = new Map<string, DecisionPosition>((result.doc?.positions ?? []).map((p) => [p.securityId, p]));
  const trades = new Map<string, ValidTrade>(v.trades.map((t) => [t.securityId, t]));

  // Who chose each trade, and why (recorded from v4 on; the same whether the AI anticipated the cap or the rule applied it).
  const hurdle = ctx.cfg.cash?.hurdleAnnualReturn ?? null;
  const avoidedByAi = new Set((result.doc?.positions ?? []).filter((p) => p.action === "avoid" || p.action === "defer").map((p) => p.securityId));
  const origin = (sec: string, t: ValidTrade | undefined) => {
    if (!t) return [];
    if (t.forced) return [{ by: "rule", reason: "drift_trim", gbp: t.gbp }];
    if (t.side === "sell") return [{ by: "ai", reason: "ai_choice", gbp: t.gbp }];
    const rule = topUps.get(sec) ?? 0;
    const ai = Math.max(0, t.gbp - rule);
    const er = job.v3 ? erOf(sec) : null;
    const out: { by: string; reason: string; gbp: number }[] = [];
    if (ai > 0.01) out.push({ by: "ai", reason: ctx.prompts.capWins && hurdle != null && (er ?? -9) < hurdle ? "ai_cap_required" : "ai_choice", gbp: +ai.toFixed(2) });
    if (rule > 0.01) out.push({ by: "rule", reason: avoidedByAi.has(sec) ? "rule_override_avoid" : "rule_top_up", gbp: +Math.min(rule, t.gbp).toFixed(2) });
    return out;
  };
  // What the AI asked for before any cut, from its own target weight.
  const requested = (sec: string) => {
    const p = positions.get(sec);
    if (!p || !["buy", "add", "trim"].includes(p.action)) return p?.action === "sell" ? -(held.get(sec) ?? 0) : null;
    return +(p.targetWeight * b.totalGbp - (held.get(sec) ?? 0)).toFixed(2);
  };
  const qrecs = new Map<string, QuantRec>(b.qrecs.map((q) => [q.securityId, { action: q.action, tradeGbp: q.estimateGbpE4 / E4 }]));

  // Journal and orders: a row for everything held or traded.
  const decisionsOut: (typeof s.decisions.$inferInsert)[] = [];
  const ordersOut: (typeof s.orders.$inferInsert)[] = [];
  for (const sec of [...new Set([...held.keys(), ...trades.keys()])].sort()) {
    const t = trades.get(sec);
    const pos = positions.get(sec);
    const q = qrecs.get(sec);
    const action = t ? (t.side === "buy" ? "buy" : t.fullExit ? "sell" : "trim") : "hold";
    const decId = `dec_${ctx.round.id}_${b.pf.id}_${sec}`;
    const reasons = [result.doc ? (pos ? (pos.agreesWithQuant ? "AI_agrees" : "AI_differs") : "AI_not_asked") : "AI_no_decision", ...(t?.forced ? ["V_drift_trim"] : []), ...(topUps.has(sec) ? ["V_cash_cap"] : []), ...(t?.notes.length ? ["V_adjusted"] : [])];
    decisionsOut.push({
      id: decId, roundId: ctx.round.id, portfolioId: b.pf.id, securityId: sec, action, reasons: reasons.join(","), estimateGbpE4: toE4(t ? (t.side === "buy" ? t.gbp : -t.gbp) : 0),
      detailJson: JSON.stringify({
        rank: pos?.priority ?? null, aiDecisionId: job.id, statedAction: pos?.action ?? null, targetWeight: pos?.targetWeight ?? null, rationale: pos?.rationale ?? null, confidence: pos?.confidence ?? null,
        quant: q ?? null, validation: t?.notes ?? [], proposedGbp: t?.proposedGbp ?? null, ...(topUps.has(sec) ? { cashCapTopUpGbp: topUps.get(sec) } : {}),
        ...(job.v3 ? { requestedGbp: requested(sec), origin: origin(sec, t) } : {}),
      }),
    });
    if (!t) continue;
    const secRow = await secInfo(db, sec);
    ordersOut.push({
      id: `ord_${ctx.round.id}_${b.pf.id}_${sec}_${t.side}`, roundId: ctx.round.id, portfolioId: b.pf.id, securityId: sec, decisionId: decId, side: t.side,
      targetGbpE4: t.side === "sell" && t.fullExit ? null : toE4(t.gbp), qtyE6: null, executeOn: nextSession(secRow.cal, ctx.round.asOf),
    });
  }
  await insertIgnore(db, s.decisions, decisionsOut);
  await insertIgnore(db, s.orders, ordersOut);

  // Interventions and the shadow book: only when the AI actually decided.
  if (result.doc) {
    const stated = new Map([...positions].map(([k, p]) => [k, { action: p.action, agreesWithQuant: p.agreesWithQuant }]));
    // Deviations are the AI's judgement: compare only what it asked for, not what the cash rule added.
    const judged = new Map<string, ValidTrade>();
    for (const [id, t] of trades) {
      const add = t.side === "buy" ? (topUps.get(id) ?? 0) : 0;
      if (t.gbp - add > 0.01) judged.set(id, { ...t, gbp: t.gbp - add });
    }
    const classified = classify([...qrecs.keys(), ...positions.keys(), ...judged.keys()], new Set(held.keys()), qrecs, stated, judged, lim.minTradeGbp);
    const ivs: (typeof s.aiInterventions.$inferInsert)[] = [];
    const cfs: (typeof s.counterfactuals.$inferInsert)[] = [];
    for (const c of classified) {
      const p = positions.get(c.securityId);
      const ivId = `aiv_${ctx.round.id}_${b.pf.id}_${c.securityId}`;
      ivs.push({
        id: ivId, roundId: ctx.round.id, portfolioId: b.pf.id, securityId: c.securityId, aiDecisionId: job.id, kind: c.kind, groundsJson: JSON.stringify(p?.grounds ?? []),
        quantAction: c.quantAction, aiAction: c.aiAction, quantGbpE4: toE4(c.quantGbp), aiGbpE4: toE4(c.aiGbp),
        rationale: p?.rationale ?? "", evidenceJson: JSON.stringify(p?.evidence ?? []), expectedBenefit: p?.expectedBenefit ?? "", risks: p?.risks ?? "", confidence: p?.confidence ?? 0,
      });
      const secRow = await secInfo(db, c.securityId);
      cfs.push({ id: `cf_${ivId}`, interventionId: ivId, securityId: c.securityId, refDate: nextSession(secRow.cal, ctx.round.asOf), diffGbpE4: toE4(c.aiGbp - c.quantGbp) });
    }
    await insertIgnore(db, s.aiInterventions, ivs);
    await insertIgnore(db, s.counterfactuals, cfs);

    // Theses: opened on new positions from the research; reviewed or closed otherwise.
    const reports = await existingReports(db, [...trades.keys()].map((sec) => reportId(ctx, sec, b.mode)));
    const open = await openThesesFor(db, b.pf.id, new Set(held.keys()));
    const thesesOut: (typeof s.theses.$inferInsert)[] = [];
    const reviewsOut: (typeof s.thesisReviews.$inferInsert)[] = [];
    for (const t of v.trades) {
      if (t.side === "buy" && !held.has(t.securityId)) {
        const r = reports.get(reportId(ctx, t.securityId, b.mode));
        const rep: (ResearchReport & { earlyWarnings?: StoredResearchV3["earlyWarnings"] }) | null = r?.valid ? JSON.parse(r.reportJson!) : null;
        // v3: early warnings join the conditions each review checks.
        const conditions = [...(rep?.invalidationConditions ?? []), ...(rep?.earlyWarnings ?? []).map((w) => `Early warning: ${w.signal}: ${w.threshold} (${w.source})`)];
        const p = positions.get(t.securityId);
        thesesOut.push({
          id: `th_${ctx.round.id}_${b.pf.id}_${t.securityId}`, portfolioId: b.pf.id, securityId: t.securityId, openedRoundId: ctx.round.id,
          thesis: rep?.thesis ?? p?.rationale ?? "", counterThesis: rep?.counterThesis ?? p?.risks ?? "", invalidationJson: JSON.stringify(conditions), horizon: rep?.horizon ?? "",
          fairValueLowE4: rep?.fairValueLow != null ? toE4(rep.fairValueLow) : null, fairValueHighE4: rep?.fairValueHigh != null ? toE4(rep.fairValueHigh) : null, researchReportId: r?.valid ? r.id : null,
        });
      }
    }
    for (const t of open) {
      const exit = trades.get(t.securityId);
      if (exit?.side === "sell" && exit.fullExit) reviewsOut.push({ id: `tr_${ctx.round.id}_${t.id}`, thesisId: t.id, roundId: ctx.round.id, status: "closed", note: positions.get(t.securityId)?.rationale ?? "position sold" });
      else {
        const r = result.doc.thesisReviews.find((x) => x.securityId === t.securityId);
        const v2r = r as DecisionDocV2["thesisReviews"][number] | undefined;
        const tail = v2r?.conditions ? ` [${v2r.freshEvidence ? "fresh evidence" : "no fresh evidence"}; conditions: ${v2r.conditions.map((c) => `${c.status}`).join(", ") || "none"}]` : "";
        if (r) reviewsOut.push({ id: `tr_${ctx.round.id}_${t.id}`, thesisId: t.id, roundId: ctx.round.id, status: r.status, note: r.note + tail });
      }
    }
    await insertIgnore(db, s.theses, thesesOut);
    await insertIgnore(db, s.thesisReviews, reviewsOut);
  }
  const n = (k: string) => decisionsOut.filter((d) => d.action === k).length;
  return `  ${b.pf.id}: ${result.doc ? "decided" : `held (${result.error})`}; ${n("buy")} buys, ${n("sell")} sells, ${n("trim")} trims, ${v.rejected.length} rejected by the validator`;
}

// ---------------------------------------------------------------- the stage

async function setState(db: DB, roundId: string, aiConfigId: string, v: Omit<typeof s.aiRoundState.$inferInsert, "roundId" | "aiConfigId" | "updatedAt">) {
  const row = { roundId, aiConfigId, ...v, updatedAt: new Date().toISOString() };
  await db.insert(s.aiRoundState).values(row).onConflictDoUpdate({ target: [s.aiRoundState.roundId, s.aiRoundState.aiConfigId], set: row });
}

/**
 * Runs the AI arms for one round (D17): once per AI config, each with its own
 * state row. Configs that share research (the same researchSuffix) take turns:
 * a later one waits while an earlier one's research batch is out, then finds
 * the reports cached instead of paying for them again.
 */
export async function aiStage(db: DB, exp: typeof s.experiments.$inferSelect, roundId: string, opts: AiRunOptions = {}): Promise<AiStageResult> {
  const pfs = (await db.select().from(s.portfolios).where(and(eq(s.portfolios.experimentId, exp.id), eq(s.portfolios.category, "ai")))).sort((a, b) => (a.id < b.id ? -1 : 1));
  if (!pfs.length) return { status: "none", message: "no AI portfolios" };
  const groups = new Map<string, { cfg: AiConfig & { hash: string }; pfs: typeof pfs }>();
  for (const p of pfs) {
    const cfg = parseStoredAiConfig(p.aiConfigJson!);
    const g = groups.get(cfg.id);
    if (g && g.cfg.hash !== cfg.hash) throw new Error(`${p.id}: config ${cfg.id} is stored with two different hashes in one experiment`);
    if (g) g.pfs.push(p);
    else groups.set(cfg.id, { cfg, pfs: [p] });
  }
  const results: AiStageResult[] = [];
  const researchOut = new Set<string>();
  for (const { cfg, pfs: group } of groups.values()) {
    const suffix = researchSuffix(cfg);
    if (researchOut.has(suffix)) {
      results.push({ status: "waiting", message: `${roundId}: ${cfg.id} waits for the research it shares` });
      continue;
    }
    const sharers = [...groups.values()].filter((g) => g.cfg.id !== cfg.id && researchSuffix(g.cfg) === suffix).flatMap((g) => g.pfs.map((p) => ({ id: p.id, mode: p.infoMode as Mode })));
    const r = await aiStageForConfig(db, exp, roundId, cfg, group, opts, sharers);
    const [st] = await db.select().from(s.aiRoundState).where(and(eq(s.aiRoundState.roundId, roundId), eq(s.aiRoundState.aiConfigId, cfg.id)));
    if (st?.status === "research_pending" && st.researchHandle) researchOut.add(suffix);
    results.push(r);
  }
  if (results.length === 1) return results[0];
  const status = results.some((r) => r.status === "waiting") ? "waiting" : results.every((r) => r.status === "skipped") ? "skipped" : "done";
  return { status, message: results.map((r) => r.message).join("; ") };
}

async function aiStageForConfig(db: DB, exp: typeof s.experiments.$inferSelect, roundId: string, cfg: AiConfig & { hash: string }, pfs: (typeof s.portfolios.$inferSelect)[], opts: AiRunOptions, sharers: { id: string; mode: Mode }[] = []): Promise<AiStageResult> {
  const log = opts.log ?? (() => {});
  const batch = opts.batch ?? true;
  const cid = cfg.id;
  const [round] = await db.select().from(s.decisionRounds).where(eq(s.decisionRounds.id, roundId));
  if (!round) throw new Error(`No round ${roundId}`);
  const here = and(eq(s.aiRoundState.roundId, roundId), eq(s.aiRoundState.aiConfigId, cid));
  let [state] = await db.select().from(s.aiRoundState).where(here);
  if (state?.status === "done" || state?.status === "skipped") return { status: state.status, message: `${roundId}: ${cid} already ${state.status}` };
  if (state?.status === "failed") {
    await db.delete(s.aiRoundState).where(here);
    state = undefined as never;
  }

  const provider = (opts.providerFor ?? defaultProviderFor)(cfg);
  if (provider.model !== cfg.model && provider.provider !== "mock") throw new Error(`Provider model ${provider.model} isn't the pinned ${cfg.model}`);
  const costs: ExecutionCosts = JSON.parse(exp.costsJson);
  const ctx: Ctx = { ...(await context(db, round, pfs, cfg)), round, cfg, prompts: promptSet(cfg.promptVersion), sharers };
  const paused = (await db.select().from(s.settings).where(eq(s.settings.key, "paused")))[0]?.valueJson === "true";
  const lim = limitsFrom(ctx.strat.cfg.portfolio, costs, paused);

  try {
    // 1. Research: budget check, then submit what isn't cached.
    if (!state) {
      if (ctx.books.some((b) => b.mode === "full")) await ensureDocuments(db, ctx, [...new Set(ctx.books.filter((b) => b.mode === "full").flatMap((b) => b.researchSet))], log);
      const jobs = await researchJobs(db, ctx, true);
      const cached = await existingReports(db, jobs.map((j) => j.id));
      const todo = jobs.filter((j) => !cached.has(j.id));
      const decisionGuess: AiCall[] = ctx.books.map((b) => ({ customId: "x", purpose: "decision", system: "", prompt: "x".repeat(12000 + b.researchSet.length * 3000), schema: DecisionDoc, maxTokens: cfg.decision.maxTokens * 2, effort: cfg.decision.effort }));
      const estimateGbp = (provider.estimateUsd(todo.map((j) => j.call!), batch) + provider.estimateUsd(decisionGuess, false)) / (await usdPerGbp(db));
      const spent = await monthToDateGbp(db);
      if (spent + estimateGbp > cfg.budget.monthlyCapGbp) {
        const why = `skipped: this round could cost up to £${estimateGbp.toFixed(2)} and £${spent.toFixed(2)} is already spent this month, against a £${cfg.budget.monthlyCapGbp} cap`;
        for (const b of ctx.books) await writeBook(db, ctx, { id: decisionId(roundId, b.pf.id), book: b }, costs, lim, { doc: null, error: why, retries: 0, usageIds: [], requestHash: "" }, provider.model);
        await setState(db, roundId, cid, { status: "skipped", message: why });
        await logEvent(db, "warn", "ai_budget", why, roundId);
        return { status: "skipped", message: `${roundId}: AI arms ${why}` };
      }
      log(`  research: ${todo.length} reports to write (${jobs.length - todo.length} cached), up to £${estimateGbp.toFixed(2)} this round`);
      // Nothing to write (all cached, e.g. by another config sharing the research): no batch to wait for.
      const sub = todo.length ? await provider.submit(todo.map((j) => j.call!), { batch }) : { outcomes: [] };
      if ("handle" in sub) {
        await setState(db, roundId, cid, { status: "research_pending", researchHandle: sub.handle });
        return { status: "waiting", message: `${roundId}: research batch ${sub.handle} submitted` };
      }
      await storeResearch(db, ctx, provider, todo, sub.outcomes);
      state = { roundId, aiConfigId: cid, status: "research_pending", researchHandle: null, decisionHandle: null, message: null, updatedAt: "" };
    }

    if (state.status === "research_pending") {
      if (state.researchHandle) {
        const outcomes = await provider.collect(state.researchHandle);
        if (!outcomes) return { status: "waiting", message: `${roundId}: research batch ${state.researchHandle} still running` };
        await storeResearch(db, ctx, provider, await researchJobs(db, ctx, false), outcomes);
      }
      const jobs = await decisionJobs(db, ctx, lim);
      log(`  decisions: ${jobs.length} portfolios`);
      const sub = await provider.submit(jobs.map((j) => j.call), { batch });
      if ("handle" in sub) {
        await setState(db, roundId, cid, { status: "decision_pending", researchHandle: state.researchHandle, decisionHandle: sub.handle });
        return { status: "waiting", message: `${roundId}: decision batch ${sub.handle} submitted` };
      }
      return await finishDecisions(db, ctx, provider, jobs, sub.outcomes, costs, lim, log);
    }

    // decision_pending
    const outcomes = await provider.collect(state.decisionHandle!);
    if (!outcomes) return { status: "waiting", message: `${roundId}: decision batch ${state.decisionHandle} still running` };
    return await finishDecisions(db, ctx, provider, await decisionJobs(db, ctx, lim), outcomes, costs, lim, log);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await setState(db, roundId, cid, { status: "failed", researchHandle: state?.researchHandle ?? null, decisionHandle: state?.decisionHandle ?? null, message });
    throw err;
  }
}

async function finishDecisions(db: DB, ctx: Ctx, provider: AiProvider, jobs: DecisionJob[], outcomes: AiOutcome[], costs: ExecutionCosts, lim: ReturnType<typeof limitsFrom>, log: (m: string) => void): Promise<AiStageResult> {
  const byCustom = new Map(outcomes.map((o) => [o.customId, o]));
  for (const job of jobs) {
    const held = new Set(job.book.holdings.map((h) => h.securityId));
    const usageIds: string[] = [];
    let o = byCustom.get(job.call.customId) ?? { customId: job.call.customId, ok: false as const, error: "no result returned", usage: null };
    if (o.usage) usageIds.push(await recordUsage(db, provider, "decision", ctx.round.id, `${o.customId}_0`, o.usage, [job.book.pf.id], "the deciding portfolio"));
    const checkOpts: CheckOptions = ctx.prompts.generation >= 2 ? { schema: ctx.prompts.decisionSchema as typeof DecisionDoc, cash: ctx.cfg.cash, previous: job.previous, asOf: ctx.round.asOf, v3: job.v3, capWins: ctx.prompts.capWins } : {};
    let check = o.ok ? checkDecision(o.json, job.mustAnswer, job.known, held, checkOpts) : { doc: null, errors: [o.error], dropped: [] as string[] };
    let retries = 0;
    // One structured retry, synchronously, with the reasons it failed.
    if (!check.doc && !(!o.ok && o.error === "refused")) {
      retries = 1;
      const retry: AiCall = { ...job.call, prompt: `${job.call.prompt}\n\nYour previous answer could not be used:\n- ${check.errors.join("\n- ")}\nAnswer again in full.` };
      const sub = await provider.submit([retry], { batch: false });
      o = "outcomes" in sub ? sub.outcomes[0] : { customId: retry.customId, ok: false, error: "retry did not return", usage: null };
      if (o.usage) usageIds.push(await recordUsage(db, provider, "decision", ctx.round.id, `${o.customId}_1`, o.usage, [job.book.pf.id], "the deciding portfolio"));
      check = o.ok ? checkDecision(o.json, job.mustAnswer, job.known, held, checkOpts) : { doc: null, errors: [o.error], dropped: [] as string[] };
    }
    const error = check.doc ? null : `invalid after ${retries} retr${retries === 1 ? "y" : "ies"}: ${check.errors.join("; ")}`;
    if (check.doc && check.dropped.length) await logEvent(db, "warn", "ai_unknown_security", `${job.book.pf.id}: dropped positions on ${check.dropped.join(", ")}: not on the shortlist, a holding or a recommendation`, ctx.round.id);
    log(await writeBook(db, ctx, job, costs, lim, { doc: check.doc, error, retries, usageIds, requestHash: sha(job.call.system + job.call.prompt) }, provider.model));
  }
  await setState(db, ctx.round.id, ctx.cfg.id, { status: "done" });
  return { status: "done", message: `${ctx.round.id}: ${ctx.cfg.id} done` };
}

// ---------------------------------------------------------------- reusing research (D14)

/**
 * Copies one config's stored research to another's key, when the second
 * would ask exactly the same research questions: the same research prompt
 * version, model and research settings. Used once, to give buffett-ai@4 the
 * research buffett-ai@3 paid for. The copies keep their usage record, so the
 * cost stays with the arms that paid for it.
 */
export async function copyResearch(db: DB, fromId: string, toId: string): Promise<string> {
  const from = loadAiConfig(fromId);
  const to = loadAiConfig(toId);
  const same = (k: "model" | "provider" | "research" | "documents" | "shortlistSize") => JSON.stringify(from[k]) === JSON.stringify(to[k]);
  const fromSet = promptSet(from.promptVersion);
  const toSet = promptSet(to.promptVersion);
  if (toSet.researchVersion !== fromSet.researchVersion || !(["model", "provider", "research", "documents", "shortlistSize"] as const).every(same)) throw new Error(`${toId} doesn't research the way ${fromId} does; nothing copied`);
  if (JSON.stringify(from.sizing) !== JSON.stringify(to.sizing)) throw new Error(`${toId} sizes differently from ${fromId}, so the stored computed figures wouldn't match; nothing copied`);
  const oldSuffix = researchSuffix(from);
  const newSuffix = researchSuffix(to);
  if (oldSuffix === newSuffix) return "same key already; nothing to copy";
  const rows = await db.select().from(s.researchReports).where(and(eq(s.researchReports.promptVersion, fromSet.researchVersion), like(s.researchReports.id, `%\_${oldSuffix}`)));
  const copies = rows.filter((r) => r.id.endsWith(`_${oldSuffix}`)).map((r) => ({ ...r, id: `${r.id.slice(0, -oldSuffix.length)}${newSuffix}` }));
  await insertIgnore(db, s.researchReports, copies);
  return `copied ${copies.length} research reports from ${fromId} to ${toId} (${copies.filter((c) => c.valid).length} valid)`;
}

// ---------------------------------------------------------------- counterfactual outcomes

/** Marks each intervention's shadow position to market at +30/+90/+180 days, once each. */
export async function evaluateCounterfactuals(db: DB, experimentId: string, upTo: string): Promise<number> {
  const [exp] = await db.select().from(s.experiments).where(eq(s.experiments.id, experimentId));
  const costs: ExecutionCosts = JSON.parse(exp.costsJson);
  const rows = await db
    .select({ cf: s.counterfactuals })
    .from(s.counterfactuals)
    .innerJoin(s.aiInterventions, eq(s.aiInterventions.id, s.counterfactuals.interventionId))
    .innerJoin(s.portfolios, eq(s.portfolios.id, s.aiInterventions.portfolioId))
    .where(eq(s.portfolios.experimentId, experimentId));
  if (!rows.length) return 0;
  const done = new Set((await db.select().from(s.counterfactualOutcomes).where(inArray(s.counterfactualOutcomes.counterfactualId, rows.map((r) => r.cf.id)))).map((o) => `${o.counterfactualId}:${o.horizonDays}`));
  const sonia = await db.select().from(s.interestRates).where(eq(s.interestRates.series, "SONIA")).orderBy(asc(s.interestRates.date));
  const rateBefore = (d: string) => {
    let r: number | null = null;
    for (const x of sonia) if (x.date < d) r = x.ratePct;
    return r ?? 0;
  };
  let n = 0;
  for (const { cf } of rows) {
    for (const h of HORIZONS) {
      const target = addDay(cf.refDate, h);
      if (target > upTo || done.has(`${cf.id}:${h}`)) continue;
      const sec = await secInfo(db, cf.securityId);
      const bar = await barOn(db, cf.securityId, cf.refDate);
      const open0 = bar?.open != null ? bar.open / E4 : (await lastCloseBefore(db, cf.securityId, cf.refDate, false))?.close;
      const fx0 = await fxOn(db, sec.currency, cf.refDate);
      const end = await lastCloseBefore(db, cf.securityId, target, true);
      const fxH = await fxOn(db, sec.currency, target);
      if (open0 == null || fx0 == null || !end || fxH == null) continue;
      const divs = await db.select().from(s.corporateActions).where(and(eq(s.corporateActions.securityId, cf.securityId), eq(s.corporateActions.kind, "dividend"), sql`${s.corporateActions.exDate} > ${cf.refDate} and ${s.corporateActions.exDate} <= ${target}`));
      const r = gbpReturn({ open0, fx0, closeH: end.close, fxH, dividendsLocal: divs.reduce((a, d) => a + (d.amountE4 ?? 0) / E4, 0), withholding: sec.currency === "USD" ? costs.usWithholdingRate : 0 });
      const rates: number[] = [];
      for (let d = addDay(cf.refDate); d <= target; d = addDay(d)) rates.push(rateBefore(d));
      const c = cashReturn(rates);
      await insertIgnore(db, s.counterfactualOutcomes, [
        { counterfactualId: cf.id, horizonDays: h, evaluatedOn: target, refOpenE4: toE4(open0), refFx: fx0, securityReturn: r, cashReturn: c, valueAddedGbpE4: toE4(valueAdded(cf.diffGbpE4 / E4, r, c)) },
      ]);
      n++;
    }
  }
  return n;
}
