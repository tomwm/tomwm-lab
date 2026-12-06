// Loading strategy configs and snapshot metrics for the ranking engine.
// Shared by the jobs and the web pages.

import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import { desc, eq } from "drizzle-orm";
import type { DB } from "@/db/client";
import * as s from "@/db/schema";
import { StrategyConfig } from "./config";
import type { ScreenInput } from "./rank";

const STRATEGY_DIR = join(process.cwd(), "src/strategies");

/** Strategy config files in the repo (drafts until frozen in strategy_versions). */
export function listConfigFiles(): string[] {
  return readdirSync(STRATEGY_DIR).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
}

export function loadConfigFile(id: string): StrategyConfig {
  const file = readdirSync(STRATEGY_DIR).find((f) => f === `${id}.json`);
  if (!file) throw new Error(`No config file src/strategies/${id}.json`);
  return StrategyConfig.parse(JSON.parse(readFileSync(join(STRATEGY_DIR, file), "utf8")));
}

/** Loads one snapshot's metrics in the shape the ranking engine takes. */
export async function screenInputs(db: DB, snapshotId: string): Promise<ScreenInput[]> {
  const rows = await db
    .select({ securityId: s.snapshotMetrics.securityId, metric: s.snapshotMetrics.metric, value: s.snapshotMetrics.value, sector: s.companies.sector })
    .from(s.snapshotMetrics)
    .innerJoin(s.securities, eq(s.securities.id, s.snapshotMetrics.securityId))
    .leftJoin(s.companies, eq(s.companies.id, s.securities.companyId))
    .where(eq(s.snapshotMetrics.snapshotId, snapshotId));
  const by = new Map<string, ScreenInput>();
  for (const r of rows) {
    const x = by.get(r.securityId) ?? { securityId: r.securityId, sector: r.sector, metrics: {} };
    x.metrics[r.metric] = r.value;
    by.set(r.securityId, x);
  }
  return [...by.values()];
}

export async function snapshotFor(db: DB, asOf: string, engineVersion: number) {
  const snaps = await db.select().from(s.marketSnapshots).orderBy(desc(s.marketSnapshots.asOf));
  const snap = snaps.find((x) => x.asOf.startsWith(asOf) && x.id.endsWith(`_e${engineVersion}`));
  if (!snap) throw new Error(`No engine-v${engineVersion} snapshot for ${asOf}; run: npm run job -- snapshot --as-of=${asOf}`);
  return snap;
}

