// Screen, score and rank (BUFFETT_QUANT.md §4–5, generic over any config).
// Pure and deterministic: (snapshot metrics, config) → ranking. No clock, no
// randomness, no dependence on input order.

import { createHash } from "crypto";
import { percentiles } from "../scores";
import type { Condition, StrategyConfig } from "./config";

export type ScreenInput = { securityId: string; sector: string | null; metrics: Record<string, number | null> };

export type GateResult = { id: string; pass: boolean; branch?: string };

export type RankedRow = {
  securityId: string;
  sector: string | null;
  /** Why the company isn't scored at all (excluded sector), else null. */
  excluded: string | null;
  gates: GateResult[];
  factors: Record<string, number | null>;
  /** Metric percentiles behind the factors, for explanation. */
  percentiles: Record<string, number | null>;
  totalScore: number | null;
  /** Passes every gate and has a complete score. */
  eligible: boolean;
  /** Gate ids failed, plus "no_score" when a factor lacked data. */
  failed: string[];
  /** Rank among eligible companies (the buy list). */
  rank: number | null;
  /** Rank among companies passing the hold gates (the hold zone); an eligible company always has one. */
  holdRank: number | null;
};

export type Funnel = { step: string; remaining: number }[];

export type Ranking = { rows: RankedRow[]; funnel: Funnel; hash: string };

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function evaluate(c: Condition, m: Record<string, number | null>, sectorMedian: (metric: string) => number | null): { pass: boolean; branch?: string } {
  if ("all" in c) {
    for (const x of c.all) if (!evaluate(x, m, sectorMedian).pass) return { pass: false };
    return { pass: true, branch: c.label };
  }
  if ("any" in c) {
    for (const x of c.any) {
      const r = evaluate(x, m, sectorMedian);
      if (r.pass) return { pass: true, branch: r.branch ?? c.label };
    }
    return { pass: false };
  }
  const v = m[c.metric];
  const ref = c.sectorMedian ? sectorMedian(c.metric) : c.value;
  if (v == null || !Number.isFinite(v) || ref == null) return { pass: false };
  switch (c.op) {
    case "gt": return { pass: v > ref };
    case "gte": return { pass: v >= ref };
    case "lt": return { pass: v < ref };
    case "lte": return { pass: v <= ref };
    case "eq": return { pass: v === ref };
  }
}

/** Every metric a condition reads, for sector medians. */
function sectorMedianMetrics(c: Condition, out = new Set<string>()): Set<string> {
  if ("all" in c) c.all.forEach((x) => sectorMedianMetrics(x, out));
  else if ("any" in c) c.any.forEach((x) => sectorMedianMetrics(x, out));
  else if (c.sectorMedian) out.add(c.metric);
  return out;
}

export function rankUniverse(input: ScreenInput[], cfg: StrategyConfig): Ranking {
  const rows = [...input].sort((a, b) => (a.securityId < b.securityId ? -1 : 1));
  const excluded = new Set(cfg.universe.excludeSectors);
  const scored = rows.filter((r) => !excluded.has(r.sector ?? ""));
  const group = (r: ScreenInput) => r.sector ?? "Unknown";

  // Sector medians over the scored universe.
  const medians = new Map<string, number | null>();
  const medMetrics = new Set<string>();
  cfg.gates.forEach((g) => sectorMedianMetrics(g.test, medMetrics));
  for (const metric of medMetrics) {
    const bySector = new Map<string, number[]>();
    for (const r of scored) {
      const v = r.metrics[metric];
      if (v != null && Number.isFinite(v)) bySector.set(group(r), [...(bySector.get(group(r)) ?? []), v]);
    }
    for (const [sector, vals] of bySector) medians.set(`${sector}|${metric}`, median(vals));
  }

  // Percentiles and factor scores over the whole scored universe (not just eligible names).
  const { minSectorSize, winsorise, minFactorCoverage } = cfg.normalisation;
  const pct = new Map<string, Map<string, number>>();
  for (const f of cfg.factors) {
    for (const fm of f.metrics) {
      if (pct.has(fm.metric + "|" + fm.direction)) continue;
      pct.set(fm.metric + "|" + fm.direction, percentiles(scored.map((r) => ({ id: r.securityId, group: group(r), value: r.metrics[fm.metric] ?? null })), fm.direction, minSectorSize, winsorise));
    }
  }

  const out: RankedRow[] = rows.map((r) => {
    if (excluded.has(r.sector ?? "")) {
      return { securityId: r.securityId, sector: r.sector, excluded: `sector ${r.sector}`, gates: [], factors: {}, percentiles: {}, totalScore: null, eligible: false, failed: ["excluded"], rank: null, holdRank: null };
    }
    const gates = cfg.gates.map((g) => ({ id: g.id, ...evaluate(g.test, r.metrics, (metric) => medians.get(`${group(r)}|${metric}`) ?? null) }));
    const percs: Record<string, number | null> = {};
    const factors: Record<string, number | null> = {};
    for (const f of cfg.factors) {
      const vals: number[] = [];
      for (const fm of f.metrics) {
        const p = pct.get(fm.metric + "|" + fm.direction)!.get(r.securityId) ?? null;
        percs[fm.metric] = p;
        if (p != null) vals.push(p);
      }
      factors[f.id] = vals.length >= Math.ceil(f.metrics.length * minFactorCoverage) && vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    }
    const complete = cfg.factors.every((f) => factors[f.id] != null);
    const totalScore = complete ? cfg.factors.reduce((a, f) => a + f.weight * factors[f.id]!, 0) : null;
    const failed = gates.filter((g) => !g.pass).map((g) => g.id);
    if (!complete) failed.push("no_score");
    return { securityId: r.securityId, sector: r.sector, excluded: null, gates, factors, percentiles: percs, totalScore, eligible: failed.length === 0, failed, rank: null, holdRank: null };
  });

  // Deterministic order: score, then the config's tie-breaks.
  const mcap = new Map(rows.map((r) => [r.securityId, r.metrics.market_cap ?? null]));
  const cmp = (a: RankedRow, b: RankedRow) => {
    if (a.totalScore !== b.totalScore) return b.totalScore! - a.totalScore!;
    for (const t of cfg.tieBreak) {
      if (t === "factor:valuation") {
        const [x, y] = [a.factors.valuation ?? -Infinity, b.factors.valuation ?? -Infinity];
        if (x !== y) return y - x;
      } else if (t === "market_cap_desc") {
        const [x, y] = [mcap.get(a.securityId) ?? -Infinity, mcap.get(b.securityId) ?? -Infinity];
        if (x !== y) return y - x;
      } else if (a.securityId !== b.securityId) return a.securityId < b.securityId ? -1 : 1;
    }
    return 0;
  };
  out.filter((r) => r.eligible).sort(cmp).forEach((r, i) => (r.rank = i + 1));
  const holdGates = new Set(cfg.portfolio.hold.gates);
  out
    .filter((r) => !r.excluded && r.totalScore != null && r.gates.every((g) => g.pass || !holdGates.has(g.id)))
    .sort(cmp)
    .forEach((r, i) => (r.holdRank = i + 1));

  // Eligibility funnel: gates applied cumulatively in config order.
  const funnel: Funnel = [{ step: "universe", remaining: out.length }];
  let left = out.filter((r) => !r.excluded);
  funnel.push({ step: `excluding ${cfg.universe.excludeSectors.join(", ")}`, remaining: left.length });
  for (const g of cfg.gates) {
    left = left.filter((r) => r.gates.find((x) => x.id === g.id)!.pass);
    funnel.push({ step: g.id, remaining: left.length });
  }
  left = left.filter((r) => r.totalScore != null);
  funnel.push({ step: "complete score", remaining: left.length });
  const { maxRank, minScore } = cfg.portfolio.buy;
  funnel.push({ step: `buy band (rank ≤ ${maxRank}, score ≥ ${minScore})`, remaining: left.filter((r) => r.rank! <= maxRank && r.totalScore! >= minScore).length });

  return { rows: out, funnel, hash: rankingHash(out) };
}

export function rankingHash(rows: RankedRow[]): string {
  const f = (x: number | null) => (x == null ? "null" : x.toPrecision(12));
  const lines = rows
    .map((r) => `${r.securityId}|${r.eligible ? 1 : 0}|${r.rank ?? "-"}|${r.holdRank ?? "-"}|${f(r.totalScore)}|${r.failed.join(",")}`)
    .sort();
  return createHash("sha256").update(lines.join("\n")).digest("hex");
}
