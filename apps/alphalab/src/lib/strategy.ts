import "server-only";
import { cache } from "react";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { StrategyConfig, configHash } from "@/engine/strategy/config";
import { listConfigFiles, loadConfigFile, screenInputs } from "@/engine/strategy/load";
import { rankUniverse } from "@/engine/strategy/rank";
import { recommend } from "@/engine/strategy/recommend";

export const DEFAULT_STRATEGY = "buffett-quant@2";

/**
 * A strategy applied to the newest snapshot built with its engine version.
 * Frozen versions come from strategy_versions; drafts from the config file.
 * The ranking is computed live: it is a pure function of the two, and the
 * stored rankings (rank job) are checked against the same hash.
 */
export const strategyView = cache(async (id: string = DEFAULT_STRATEGY) => {
  const [frozen] = await db.select().from(s.strategyVersions).where(eq(s.strategyVersions.id, id));
  const cfg = frozen ? StrategyConfig.parse(JSON.parse(frozen.configJson)) : loadConfigFile(id);
  const snaps = await db.select().from(s.marketSnapshots).orderBy(desc(s.marketSnapshots.asOf), desc(s.marketSnapshots.builtAt));
  const snap = snaps.find((x) => x.id.endsWith(`_e${cfg.engineVersion}`)) ?? null;
  if (!snap) return { cfg, frozen: frozen ?? null, hash: configHash(cfg), snap: null, ranking: null, inputs: [], initial: null, names: new Map<string, { ticker: string; name: string }>() };
  const inputs = await screenInputs(db, snap.id);
  const ranking = rankUniverse(inputs, cfg);
  const metrics = new Map(inputs.map((i) => [i.securityId, i.metrics]));
  const initial = recommend(cfg, ranking.rows, metrics, { holdings: [], cashGbp: 100_000, initialBuild: true });
  const names = new Map(
    (
      await db
        .select({ id: s.securities.id, name: s.securities.name, ticker: s.securityIdentifiers.value })
        .from(s.securities)
        .innerJoin(s.securityIdentifiers, eq(s.securityIdentifiers.securityId, s.securities.id))
        .where(eq(s.securityIdentifiers.scheme, "ticker"))
    ).map((r) => [r.id, { ticker: r.ticker, name: r.name }]),
  );
  return { cfg, frozen: frozen ?? null, hash: configHash(cfg), snap, ranking, inputs, initial, names };
});

export function strategyIds() {
  return listConfigFiles();
}
