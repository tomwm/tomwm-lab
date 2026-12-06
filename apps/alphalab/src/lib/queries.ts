import "server-only";
import { and, asc, desc, eq, gte, inArray, lte, max, sql } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { PitFacts } from "@/engine/pit";
import { fiscalYear } from "@/engine/metrics";

export async function latestSnapshot() {
  const [snap] = await db.select().from(s.marketSnapshots).orderBy(desc(s.marketSnapshots.asOf), desc(s.marketSnapshots.builtAt)).limit(1);
  return snap ?? null;
}

export type ExplorerRow = {
  id: string;
  ticker: string;
  name: string;
  exchange: string | null;
  sector: string | null;
  indexes: string;
  metrics: Record<string, number | null>;
};

const EXPLORER_METRICS = [
  "price", "market_cap", "quality_score", "valuation_score", "growth_score", "resilience_score", "momentum_score",
  "data_coverage", "pe", "fcf_yield", "roic_5y_median", "revenue_cagr_3y", "return_12m",
];

export async function explorerRows(snapshotId: string): Promise<ExplorerRow[]> {
  const snap = await db.select().from(s.marketSnapshots).where(eq(s.marketSnapshots.id, snapshotId));
  if (!snap.length) return [];
  const members = await db
    .select({
      id: s.securities.id,
      name: s.securities.name,
      exchange: s.securities.exchangeId,
      sector: s.companies.sector,
      indexes: s.universeMembers.indexes,
      ticker: s.securityIdentifiers.value,
    })
    .from(s.universeMembers)
    .innerJoin(s.securities, eq(s.securities.id, s.universeMembers.securityId))
    .leftJoin(s.companies, eq(s.companies.id, s.securities.companyId))
    .innerJoin(s.securityIdentifiers, and(eq(s.securityIdentifiers.securityId, s.securities.id), eq(s.securityIdentifiers.scheme, "ticker")))
    .where(eq(s.universeMembers.universeVersionId, snap[0].universeVersionId));
  const values = await db
    .select({ securityId: s.snapshotMetrics.securityId, metric: s.snapshotMetrics.metric, value: s.snapshotMetrics.value })
    .from(s.snapshotMetrics)
    .where(and(eq(s.snapshotMetrics.snapshotId, snapshotId), inArray(s.snapshotMetrics.metric, EXPLORER_METRICS)));
  const byId = new Map<string, Record<string, number | null>>();
  for (const v of values) {
    const m = byId.get(v.securityId) ?? {};
    m[v.metric] = v.value;
    byId.set(v.securityId, m);
  }
  return members.map((m) => ({ ...m, metrics: byId.get(m.id) ?? {} })).sort((a, b) => a.ticker.localeCompare(b.ticker));
}

export async function securityDetail(id: string) {
  const [sec] = await db
    .select({
      id: s.securities.id,
      name: s.securities.name,
      exchange: s.securities.exchangeId,
      currency: s.securities.currency,
      companyId: s.securities.companyId,
      cik: s.companies.cik,
      sector: s.companies.sector,
      industry: s.companies.industry,
      sectorSource: s.companies.sectorSource,
    })
    .from(s.securities)
    .leftJoin(s.companies, eq(s.companies.id, s.securities.companyId))
    .where(eq(s.securities.id, id));
  if (!sec) return null;
  const [ticker] = await db.select().from(s.securityIdentifiers).where(and(eq(s.securityIdentifiers.securityId, id), eq(s.securityIdentifiers.scheme, "ticker")));
  return { ...sec, ticker: ticker?.value ?? id };
}

export async function snapshotMetricsFor(snapshotId: string, securityId: string) {
  return db.select().from(s.snapshotMetrics).where(and(eq(s.snapshotMetrics.snapshotId, snapshotId), eq(s.snapshotMetrics.securityId, securityId)));
}

/** Split-adjusted closes (to today's share basis) for charting. */
export async function priceHistory(securityId: string, from: string) {
  const bars = await db
    .select({ date: s.priceBars.date, close: s.priceBars.closeE4 })
    .from(s.priceBars)
    .where(and(eq(s.priceBars.securityId, securityId), eq(s.priceBars.quality, "ok"), gte(s.priceBars.date, from)))
    .orderBy(asc(s.priceBars.date));
  const splits = await db.select().from(s.corporateActions).where(and(eq(s.corporateActions.securityId, securityId), eq(s.corporateActions.kind, "split")));
  return bars
    .filter((b) => b.close != null)
    .map((b) => {
      const f = splits.filter((x) => x.exDate > b.date && x.ratioNum && x.ratioDen).reduce((acc, x) => acc * (x.ratioNum! / x.ratioDen!), 1);
      return { date: b.date, close: b.close! / 1e4 / f };
    });
}

/** Annual financials as they were known on `asOf` (last six fiscal years). */
export async function annualFinancials(companyId: string, asOf: string) {
  const facts = await db
    .select({ tag: s.financialFacts.tag, unit: s.financialFacts.unit, periodStart: s.financialFacts.periodStart, periodEnd: s.financialFacts.periodEnd, value: s.financialFacts.value, filedAt: s.financialFacts.filedAt, form: s.financialFacts.form })
    .from(s.financialFacts)
    .where(and(eq(s.financialFacts.companyId, companyId), lte(s.financialFacts.filedAt, asOf)));
  const pf = new PitFacts(facts, asOf);
  return pf.lastYears(6).map((end) => fiscalYear(pf, end));
}

export async function healthSummary() {
  const [lastPrice] = await db.select({ d: max(s.priceBars.date) }).from(s.priceBars).where(eq(s.priceBars.source, "yahoo"));
  const [lastFx] = await db.select({ d: max(s.fxRates.date) }).from(s.fxRates);
  const [lastSonia] = await db.select({ d: max(s.interestRates.date) }).from(s.interestRates);
  const [lastFiling] = await db.select({ d: max(s.financialFacts.filedAt) }).from(s.financialFacts);
  const counts = await db.get<{ facts: number; bars: number; actions: number; companies: number }>(
    sql`select (select count(*) from financial_facts) as facts, (select count(*) from price_bars) as bars, (select count(*) from corporate_actions) as actions, (select count(*) from companies) as companies`,
  );
  const jobs = await db.select().from(s.jobRuns).orderBy(desc(s.jobRuns.startedAt)).limit(20);
  const problems = await db
    .select()
    .from(s.ingestionEvents)
    .where(inArray(s.ingestionEvents.status, ["partial", "failed"]))
    .orderBy(desc(s.ingestionEvents.startedAt))
    .limit(60);
  const events = await db.select().from(s.systemEvents).orderBy(desc(s.systemEvents.at)).limit(20);
  // Per security: last good price date, to flag stale ones.
  const stale = await db.all<{ security_id: string; last: string }>(
    sql`select security_id, max(date) as last from price_bars where quality = 'ok' group by security_id having max(date) < (select max(date) from price_bars) order by last limit 50`,
  );
  return { lastPrice: lastPrice?.d, lastFx: lastFx?.d, lastSonia: lastSonia?.d, lastFiling: lastFiling?.d, counts, jobs, problems, events, stale };
}
