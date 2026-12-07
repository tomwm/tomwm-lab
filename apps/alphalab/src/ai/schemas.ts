// What the AI must return (SPEC §10, §11). These schemas go to the model as
// structured-output formats and are checked again here, since the API drops
// numeric bounds from the schema it enforces. Zod v4 is what the SDK's
// schema helper expects.

import { z } from "zod/v4";

const Evidence = z.object({
  claim: z.string(),
  source: z
    .string()
    .describe('Where the claim comes from: "metric:<name>" for a supplied metric, "doc:<document id>" for a supplied filing, or "background" for general knowledge you hold'),
});

export const ResearchReport = z.object({
  securityId: z.string(),
  businessSummary: z.string(),
  revenueSources: z.string(),
  competitivePosition: z.string(),
  moat: z.object({ rating: z.enum(["none", "narrow", "wide"]), explanation: z.string() }),
  pricingPower: z.string(),
  managementQuality: z.string(),
  capitalAllocation: z.string(),
  customerDependency: z.string(),
  industryDynamics: z.string(),
  growthProspects: z.string(),
  regulatoryExposure: z.string(),
  financialResilience: z.string(),
  classification: z
    .enum(["good_company_good_investment", "good_company_not_cheap", "cheap_company", "structurally_declining", "unclear"])
    .describe("Keep a good company, a good investment, a cheap company and a declining one distinct"),
  thesis: z.string(),
  counterThesis: z.string(),
  competitiveAdvantages: z.array(z.string()),
  principalRisks: z.array(z.string()),
  mispricingReasons: z.string().describe("Why the market might be wrong, or why it probably isn't"),
  keyMetrics: z.array(z.object({ metric: z.string(), value: z.number().nullable(), comment: z.string() })),
  valuationAssumptions: z.string(),
  fairValueLow: z.number().min(0).nullable().describe("Per share, in the listing currency; null if you can't estimate it"),
  fairValueHigh: z.number().min(0).nullable(),
  horizon: z.string().describe('e.g. "3-5 years"'),
  confidence: z.number().min(0).max(1),
  invalidationConditions: z.array(z.string()).describe("Observable conditions that would prove the thesis wrong"),
  recommendation: z.enum(["buy", "hold", "sell", "avoid", "investigate", "insufficient_evidence"]),
  evidence: z.array(Evidence),
});
export type ResearchReport = z.infer<typeof ResearchReport>;

export const AI_ACTIONS = ["buy", "add", "hold", "trim", "sell", "avoid", "defer"] as const;
export type AiAction = (typeof AI_ACTIONS)[number];

export const DecisionDoc = z.object({
  overview: z.string().describe("Two to four sentences on this round"),
  positions: z.array(
    z.object({
      securityId: z.string(),
      action: z
        .enum(AI_ACTIONS)
        .describe("buy: open a new position. add: increase a holding. hold: keep as is. trim: reduce a holding. sell: exit fully. avoid: don't buy a recommended name. defer: postpone a recommended trade to a later round"),
      targetWeight: z.number().min(0).max(1).describe("Weight after the trade as a fraction of the portfolio, for buy, add and trim; 0 otherwise"),
      agreesWithQuant: z.boolean(),
      rationale: z.string(),
      evidence: z.array(Evidence),
      expectedBenefit: z.string(),
      risks: z.string(),
      confidence: z.number().min(0).max(1),
      grounds: z.array(z.enum(["valuation", "risk", "quality", "other"])).describe("What the decision mainly rests on"),
      priority: z.number().int().min(1).describe("Order for buys and adds when cash runs short; 1 is first"),
    }),
  ),
  thesisReviews: z.array(
    z.object({ securityId: z.string(), status: z.enum(["intact", "weakened", "broken"]), note: z.string() }),
  ),
});
export type DecisionDoc = z.infer<typeof DecisionDoc>;
export type DecisionPosition = DecisionDoc["positions"][number];
