// Strategy jobs: preview a ranking (stores nothing), freeze a config, and
// store a frozen strategy's ranking for a snapshot.

import { and, eq } from "drizzle-orm";
import type { DB } from "@/db/client";
import * as s from "@/db/schema";
import { StrategyConfig, configHash } from "@/engine/strategy/config";
import { rankUniverse, type Ranking } from "@/engine/strategy/rank";
import { loadConfigFile, screenInputs, snapshotFor } from "@/engine/strategy/load";
import { insertIgnore } from "./common";

function report(r: Ranking, tickers: Map<string, string>, top = 25) {
  console.log("\nEligibility funnel");
  for (const f of r.funnel) console.log(`  ${String(f.remaining).padStart(4)}  ${f.step}`);
  const fails = new Map<string, number>();
  for (const row of r.rows) if (!row.excluded) for (const f of row.failed) fails.set(f, (fails.get(f) ?? 0) + 1);
  console.log("\nFailures per gate (each gate on its own)");
  for (const [k, v] of [...fails].sort()) console.log(`  ${String(v).padStart(4)}  ${k}`);
  const e4 = r.rows.filter((x) => x.gates.find((g) => g.id === "E4_debt" && g.pass && g.branch === "E4_debt_no_interest")).length;
  if (e4) console.log(`  (${e4} pass E4 on the no-interest branch, D9)`);
  console.log(`\nTop ${top} eligible`);
  for (const row of r.rows.filter((x) => x.rank != null && x.rank <= top).sort((a, b) => a.rank! - b.rank!)) {
    const f = Object.entries(row.factors).map(([k, v]) => `${k.slice(0, 4)} ${v?.toFixed(0)}`).join("  ");
    console.log(`  ${String(row.rank).padStart(3)}  ${(tickers.get(row.securityId) ?? row.securityId).padEnd(6)} ${(row.sector ?? "").padEnd(24)} ${row.totalScore!.toFixed(1)}   ${f}`);
  }
  console.log(`\nranking hash ${r.hash.slice(0, 12)}`);
}

async function tickerMap(db: DB) {
  const rows = await db.select({ id: s.securities.id }).from(s.securities);
  return new Map(rows.map((r) => [r.id, r.id.replace(/^sec_/, "").toUpperCase()]));
}

/** Runs a config file against a snapshot and prints the result. Saves nothing. */
export async function previewJob(db: DB, strategyId: string, asOf: string) {
  const cfg = loadConfigFile(strategyId);
  const snap = await snapshotFor(db, asOf, cfg.engineVersion);
  const ranking = rankUniverse(await screenInputs(db, snap.id), cfg);
  console.log(`${cfg.id} (config ${configHash(cfg).slice(0, 12)}) on ${snap.id}`);
  report(ranking, await tickerMap(db));
}

/** Freezes a config file as an immutable strategy version. */
export async function freezeJob(db: DB, strategyId: string): Promise<string> {
  const cfg = loadConfigFile(strategyId);
  const hash = configHash(cfg);
  const [existing] = await db.select().from(s.strategyVersions).where(eq(s.strategyVersions.id, cfg.id));
  if (existing) {
    if (existing.configHash === hash) return `${cfg.id} already frozen (hash ${hash.slice(0, 12)})`;
    throw new Error(`${cfg.id} is frozen with hash ${existing.configHash.slice(0, 12)} but the file now hashes to ${hash.slice(0, 12)}: make a new version instead`);
  }
  await db.insert(s.strategyVersions).values({ id: cfg.id, philosophy: cfg.philosophy, name: cfg.name, engineVersion: cfg.engineVersion, configJson: JSON.stringify(cfg), configHash: hash });
  return `${cfg.id} frozen (hash ${hash.slice(0, 12)})`;
}

/** Stores a frozen strategy's ranking for one snapshot; a rerun must reproduce it exactly. */
export async function rankJob(db: DB, strategyId: string, asOf: string): Promise<string> {
  const [sv] = await db.select().from(s.strategyVersions).where(eq(s.strategyVersions.id, strategyId));
  if (!sv) throw new Error(`${strategyId} is not frozen; preview it, then run: npm run job -- freeze --strategy=${strategyId}`);
  const cfg = StrategyConfig.parse(JSON.parse(sv.configJson));
  const snap = await snapshotFor(db, asOf, cfg.engineVersion);
  const ranking = rankUniverse(await screenInputs(db, snap.id), cfg);
  const id = `rank_${sv.id}_${snap.id}`;
  const [existing] = await db.select().from(s.rankingRuns).where(and(eq(s.rankingRuns.strategyVersionId, sv.id), eq(s.rankingRuns.snapshotId, snap.id)));
  if (existing) {
    if (existing.contentHash === ranking.hash) return `${id} reproduced identically (hash ${ranking.hash.slice(0, 12)})`;
    throw new Error(`${id} exists with hash ${existing.contentHash.slice(0, 12)} but a rerun gives ${ranking.hash.slice(0, 12)}`);
  }
  await db.insert(s.rankingRuns).values({ id, strategyVersionId: sv.id, snapshotId: snap.id, contentHash: ranking.hash, funnelJson: JSON.stringify(ranking.funnel) });
  await insertIgnore(
    db,
    s.quantRankings,
    ranking.rows.map((r) => ({
      rankingRunId: id,
      securityId: r.securityId,
      eligible: r.eligible,
      rank: r.rank,
      holdRank: r.holdRank,
      totalScore: r.totalScore,
      failed: r.failed.join(",") || null,
      detailJson: JSON.stringify({ excluded: r.excluded, gates: r.gates, factors: r.factors, percentiles: r.percentiles }),
    })),
    200,
  );
  report(ranking, await tickerMap(db), 20);
  return `${id}: ${ranking.rows.filter((r) => r.eligible).length} eligible, hash ${ranking.hash.slice(0, 12)}`;
}
