// Machine-readable quantitative strategy configuration (SPEC §9 "common
// methodology"). A strategy is a pure function of (snapshot metrics, config):
// the same two inputs always give the same ranking. Frozen configs are stored
// with their content hash and can never change; a new rule is a new version.

import { createHash } from "crypto";
import { z } from "zod";

const Op = z.enum(["gt", "gte", "lt", "lte", "eq"]);

/** A single test on one snapshot metric. A missing metric always fails. */
const MetricTest = z.object({
  metric: z.string(),
  op: Op,
  value: z.number().optional(),
  /** Compare with the sector median of this metric instead of a constant. */
  sectorMedian: z.boolean().optional(),
});

/** `label` names a branch, so a decision records which one passed (e.g. D9's E4_debt_no_interest). */
type Cond = z.infer<typeof MetricTest> | { all: Cond[]; label?: string } | { any: Cond[]; label?: string };
const Condition: z.ZodType<Cond> = z.lazy(() =>
  z.union([MetricTest, z.object({ all: z.array(Condition), label: z.string().optional() }), z.object({ any: z.array(Condition), label: z.string().optional() })]),
);

const Gate = z.object({ id: z.string(), description: z.string(), test: Condition });

const FactorMetric = z.object({ metric: z.string(), direction: z.enum(["higher", "lower"]) });
const Factor = z.object({ id: z.string(), label: z.string(), weight: z.number().positive(), metrics: z.array(FactorMetric).min(1) });

export const StrategyConfig = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+@\d+$/),
    philosophy: z.string(),
    name: z.string(),
    description: z.string(),
    engineVersion: z.number().int(),
    universe: z.object({ excludeSectors: z.array(z.string()) }),
    gates: z.array(Gate),
    normalisation: z.object({
      method: z.literal("sector_percentile"),
      minSectorSize: z.number().int().positive(),
      winsorise: z.tuple([z.number(), z.number()]),
      minFactorCoverage: z.number().min(0).max(1),
    }),
    factors: z.array(Factor).min(1),
    tieBreak: z.array(z.enum(["factor:valuation", "market_cap_desc", "security_id_asc"])),
    portfolio: z.object({
      targetHoldings: z.number().int().positive(),
      weighting: z.literal("equal"),
      buy: z.object({ maxRank: z.number().int(), minScore: z.number() }),
      hold: z.object({ maxRank: z.number().int(), gates: z.array(z.string()) }),
      sell: z.object({
        outOfHoldBandRounds: z.number().int().positive(),
        maxPremiumToBaseValue: z.number(),
      }),
      maxPositionWeight: z.number(),
      maxSectorWeight: z.number(),
      maxHoldings: z.number().int(),
      driftTrim: z.object({ position: z.number(), sector: z.number() }),
      maxBuysPerRound: z.number().int(),
      maxSellsPerRound: z.number().int(),
      minHoldingRounds: z.number().int(),
      minTradeGbp: z.number(),
      rebalance: z.literal("weekly"),
      cash: z.literal("residual"),
    }),
  })
  .refine((c) => Math.abs(c.factors.reduce((a, f) => a + f.weight, 0) - 1) < 1e-9, "factor weights must sum to 1")
  .refine((c) => c.portfolio.hold.gates.every((g) => c.gates.some((x) => x.id === g)), "hold gates must exist");

export type StrategyConfig = z.infer<typeof StrategyConfig>;
export type Condition = Cond;

/** Canonical JSON (sorted keys) so formatting never changes the hash. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

export function configHash(c: StrategyConfig): string {
  return createHash("sha256").update(canonicalJson(c)).digest("hex");
}
