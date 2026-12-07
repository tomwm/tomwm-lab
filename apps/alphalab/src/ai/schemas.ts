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

// ---------------------------------------------------------------- v2 (buffett-ai-prompts@2)
// Supersets of v1, so code that reads a v1 document reads a v2 one too.

export const ResearchReportV2 = ResearchReport.extend({
  expectedAnnualReturn: z
    .number()
    .min(-1)
    .max(2)
    .nullable()
    .describe("Base-case expected total return a year over the horizon at today's price (price change plus dividends, as a fraction: 0.1 = 10%); null if you can't estimate it"),
  changeFromPrevious: z
    .string()
    .describe('If previousReport is given and your fair value range or recommendation changed materially (midpoint moved more than 10%, or a different recommendation), name exactly which inputs or assumptions changed and by how much. Otherwise "no material change" or "no previous report"'),
});
export type ResearchReportV2 = z.infer<typeof ResearchReportV2>;

const ConditionCheck = z.object({
  condition: z.string().describe("The invalidation condition, as written in the thesis"),
  latestObservation: z.string().describe('The latest relevant data point and its date or period, e.g. "Q3 retention 84% (10-Q filed 2026-11-05)"; or "no new data since the thesis was opened"'),
  status: z.enum(["not_triggered", "triggered", "not_assessable"]),
});

export const DecisionDocV2 = z.object({
  overview: z.string().describe("Two to four sentences on this round"),
  cashPlan: z.object({
    targetCashWeight: z.number().min(0).max(1).describe("Cash you intend to hold after this round's trades, as a fraction of the portfolio"),
    reasoning: z.string().describe("Why this much cash, in terms of the hurdle: what clears it and what doesn't"),
    deployWhen: z.string().describe("What would make you invest the cash: prices, names or events"),
  }),
  positions: z.array(
    DecisionDoc.shape.positions.element.extend({
      expectedAnnualReturn: z
        .number()
        .min(-1)
        .max(2)
        .nullable()
        .describe("Your expected total return a year from today's price, as a fraction. Required for buy, add and hold; may be null for avoid, defer, sell and trim"),
      whatChanged: z
        .string()
        .describe('If this reverses your previous decision on this security (avoid or defer → buy or add; buy, add or hold → sell or trim; sell or trim → buy or add), the new fact, price or assumption that justifies it, with the source. Otherwise ""'),
      deferral: z
        .object({ missingFact: z.string(), source: z.string().describe("Where that fact will come from, e.g. the next 10-Q"), reviewBy: z.string().describe("YYYY-MM-DD") })
        .nullable()
        .describe("Required when the action is defer; null otherwise"),
    }),
  ),
  thesisReviews: z.array(
    z.object({
      securityId: z.string(),
      status: z.enum(["intact", "weakened", "broken"]),
      freshEvidence: z.boolean().describe("True only if there is new information since the last review; restating the thesis is not evidence"),
      conditions: z.array(ConditionCheck).describe("One entry per invalidation condition of the thesis"),
      note: z.string().describe("Separate business developments from changes in price or valuation"),
    }),
  ),
});
export type DecisionDocV2 = z.infer<typeof DecisionDocV2>;
export type DecisionPositionV2 = DecisionDocV2["positions"][number];
