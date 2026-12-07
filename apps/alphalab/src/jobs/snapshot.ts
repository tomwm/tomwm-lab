// Builds the frozen market snapshot for one as-of date: every metric and
// factor score for every universe member, computed only from data that was
// public before that date. The content hash makes rebuilds verifiable: the
// same date must always produce the same hash, however much newer data has
// been loaded since.

import { createHash } from "crypto";
import { and, asc, eq, gte, lte } from "drizzle-orm";
import type { DB } from "@/db/client";
import * as s from "@/db/schema";
import { PitFacts, addDays } from "@/engine/pit";
import { computeMetrics, type Metrics } from "@/engine/metrics";
import { factorScores } from "@/engine/scores";
import { insertIgnore, latestUniverseVersion } from "./common";

export const SNAPSHOT_TIME_UTC = "22:30:00Z";

/**
 * Bumped whenever a metric's definition changes. It is part of the snapshot
 * id, so snapshots stay reproducible: same data + same engine version →
 * same hash. Old snapshots are kept, never rewritten.
 * 1: first build. 2: fiscal years only from annual reports; EBIT fallback;
 *    more capex tags. 3: valuation models (DCF range, margin of safety,
 *    reverse DCF, owner earnings) and Buffett inputs.
 * 4: split fixes: share counts, EPS and share-count change restated into
 *    today's shares; volatility and moving averages divided (not multiplied)
 *    by later splits. Superseded before any strategy used it.
 * 5: as 4, and a cover-page share count over 400 days old is replaced by the
 *    latest diluted weighted-average count (multi-class companies).
 *    Superseded before any strategy used it.
 * 6: as 5, and the diluted fallback must also be under 400 days old;
 *    otherwise shares (and market cap) are unknown.
 */
export const ENGINE_VERSION = 6;

export type SnapshotRow = { securityId: string; metric: string; value: number | null; note: string | null };

export function snapshotHash(asOf: string, universeVersionId: string, rows: SnapshotRow[]): string {
  const lines = rows
    .map((r) => `${r.securityId}|${r.metric}|${r.value == null ? "null" : r.value.toPrecision(12)}`)
    .sort();
  return createHash("sha256").update(`${asOf}|${universeVersionId}\n${lines.join("\n")}`).digest("hex");
}

/** Pure: computes all rows for a snapshot from loaded inputs. */
export async function computeSnapshotRows(db: DB, asOf: string, universeVersionId: string, only?: string[]): Promise<SnapshotRow[]> {
  const all = await db
    .select({ securityId: s.securities.id, companyId: s.securities.companyId, sector: s.companies.sector })
    .from(s.universeMembers)
    .innerJoin(s.securities, eq(s.securities.id, s.universeMembers.securityId))
    .leftJoin(s.companies, eq(s.companies.id, s.securities.companyId))
    .where(eq(s.universeMembers.universeVersionId, universeVersionId))
    .orderBy(asc(s.securities.id));
  const members = only ? all.filter((m) => only.includes(m.securityId)) : all;

  const priceFrom = addDays(asOf, -420);
  const perSecurity: { id: string; sector: string | null; metrics: Metrics }[] = [];
  for (const m of members) {
    const facts = m.companyId
      ? await db
          .select({ tag: s.financialFacts.tag, unit: s.financialFacts.unit, periodStart: s.financialFacts.periodStart, periodEnd: s.financialFacts.periodEnd, value: s.financialFacts.value, filedAt: s.financialFacts.filedAt, form: s.financialFacts.form })
          .from(s.financialFacts)
          .where(and(eq(s.financialFacts.companyId, m.companyId), lte(s.financialFacts.filedAt, asOf)))
      : [];
    const bars = await db
      .select({ date: s.priceBars.date, close: s.priceBars.closeE4, volume: s.priceBars.volume })
      .from(s.priceBars)
      .where(and(eq(s.priceBars.securityId, m.securityId), eq(s.priceBars.source, "yahoo"), eq(s.priceBars.quality, "ok"), gte(s.priceBars.date, priceFrom), lte(s.priceBars.date, asOf)))
      .orderBy(asc(s.priceBars.date));
    const actions = await db
      .select()
      .from(s.corporateActions)
      .where(and(eq(s.corporateActions.securityId, m.securityId), lte(s.corporateActions.exDate, asOf)))
      .orderBy(asc(s.corporateActions.exDate));

    const metrics = computeMetrics({
      facts: new PitFacts(facts, asOf),
      bars: bars.filter((b) => b.close != null).map((b) => ({ date: b.date, close: b.close! / 1e4 })),
      volumes: bars.map((b) => ({ date: b.date, volume: b.volume })),
      splits: actions.filter((a) => a.kind === "split" && a.ratioNum && a.ratioDen).map((a) => ({ exDate: a.exDate, ratio: a.ratioNum! / a.ratioDen! })),
      dividends: actions.filter((a) => a.kind === "dividend" && a.amountE4 != null).map((a) => ({ exDate: a.exDate, amount: a.amountE4! / 1e4 })),
      asOf,
    });
    perSecurity.push({ id: m.securityId, sector: m.sector, metrics });
  }

  const scores = factorScores(perSecurity.map((p) => ({ id: p.id, sector: p.sector, metrics: Object.fromEntries(Object.entries(p.metrics).map(([k, v]) => [k, v.value])) })));
  const rows: SnapshotRow[] = [];
  for (const p of perSecurity) {
    for (const [metric, mv] of Object.entries(p.metrics)) rows.push({ securityId: p.id, metric, value: mv.value, note: mv.note ?? null });
    for (const [metric, value] of Object.entries(scores.get(p.id) ?? {})) rows.push({ securityId: p.id, metric, value, note: null });
    // Data coverage: share of the explorer's key inputs that could be computed.
    const keys = ["price", "market_cap", "revenue_ttm", "fcf_ttm", "roic_5y_median", "net_debt", "return_12m"];
    const have = keys.filter((k) => p.metrics[k]?.value != null).length;
    rows.push({ securityId: p.id, metric: "data_coverage", value: have / keys.length, note: keys.filter((k) => p.metrics[k]?.value == null).join(",") || null });
  }
  return rows;
}

export async function buildSnapshotJob(db: DB, asOf: string): Promise<string> {
  const uv = await latestUniverseVersion(db);
  if (!uv) throw new Error("No universe yet");
  const id = `snap_${uv.id}_${asOf}_e${ENGINE_VERSION}`;
  const rows = await computeSnapshotRows(db, asOf, uv.id);
  const hash = snapshotHash(asOf, uv.id, rows);

  const [existing] = await db.select().from(s.marketSnapshots).where(eq(s.marketSnapshots.id, id));
  if (existing) {
    if (existing.contentHash === hash) return `${id} rebuilt identically (hash ${hash.slice(0, 12)})`;
    throw new Error(`${id} exists with hash ${existing.contentHash.slice(0, 12)} but a rebuild gives ${hash.slice(0, 12)}: inputs for this date changed`);
  }
  const secs = new Set(rows.map((r) => r.securityId));
  const coverage = rows.filter((r) => r.metric === "data_coverage");
  const stats = {
    securities: secs.size,
    rows: rows.length,
    fullCoverage: coverage.filter((r) => r.value === 1).length,
    noPrice: rows.filter((r) => r.metric === "price" && r.value == null).length,
    debtInferredZero: rows.filter((r) => r.metric === "total_debt" && r.note?.startsWith("inferred_zero")).length,
  };
  await db.insert(s.marketSnapshots).values({ id, asOf: `${asOf}T${SNAPSHOT_TIME_UTC}`, universeVersionId: uv.id, contentHash: hash, statsJson: JSON.stringify(stats) });
  await insertIgnore(db, s.snapshotMetrics, rows.map((r) => ({ snapshotId: id, ...r })), 500);
  return `${id}: ${stats.securities} securities, ${stats.rows} values, ${stats.fullCoverage} with full coverage, hash ${hash.slice(0, 12)}`;
}

/** Prints metrics for a few securities without saving anything (for checking). */
export async function inspectJob(db: DB, asOf: string, securityIds: string[]) {
  const uv = await latestUniverseVersion(db);
  if (!uv) throw new Error("No universe yet");
  const rows = await computeSnapshotRows(db, asOf, uv.id, securityIds);
  for (const id of securityIds) {
    console.log(`\n${id} as of ${asOf}`);
    for (const r of rows.filter((x) => x.securityId === id)) console.log(`  ${r.metric.padEnd(22)} ${r.value == null ? "null" : Number(r.value.toPrecision(6))}${r.note ? "   (" + r.note + ")" : ""}`);
  }
}
