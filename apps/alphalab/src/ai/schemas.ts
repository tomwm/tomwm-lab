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

// ---------------------------------------------------------------- v3 (buffett-ai-prompts@3, D13)
// The model supplies the inputs; the code computes the expected return,
// the downside and the size cap (src/engine/returns.ts). The computed
// figures are added to the stored documents, so code that reads a v2
// document's expectedAnnualReturn reads a v3 one too.

export const ReturnInputs = z.object({
  ownerEarningsPerShare: z
    .number()
    .describe("Normalised owner earnings per share today, in the listing currency: free cash flow after maintenance capex, less share-based pay, adjusted for cycle and one-offs. Not simply TTM"),
  growthPerShare: z
    .number()
    .min(-0.5)
    .max(0.5)
    .describe("Annual growth of owner earnings PER SHARE over the horizon, as a fraction. Buybacks and dilution count here, once"),
  payoutRatio: z.number().min(0).max(1).describe("Share of each year's owner earnings paid as dividends, as a fraction. Buybacks are in growthPerShare, not here"),
  exitMultiple: z.number().min(0).max(100).describe("Price ÷ owner earnings per share you expect at the end of the horizon"),
  horizonYears: z.number().int().min(3).max(10),
  basis: z.string().describe("One or two sentences: where each input comes from (cite metrics or filings)"),
});
export type ReturnInputs = z.infer<typeof ReturnInputs>;

const EarlyWarning = z.object({
  signal: z.string().describe("A leading indicator that would show the thesis weakening before the invalidation conditions are hit"),
  threshold: z.string().describe('The level that counts as a warning, e.g. "gross margin below 38% for a quarter"'),
  source: z.string().describe("Where it will be observed, e.g. the 10-Q"),
});

export const ResearchReportV3 = ResearchReportV2.omit({ expectedAnnualReturn: true }).extend({
  returnInputs: ReturnInputs.nullable().describe("Base-case inputs for the expected return, which the code computes; null if you can't estimate them"),
  bearValuePerShare: z.number().min(0).nullable().describe("What a share would be worth if the bear case played out, in the listing currency; null if you can't estimate it. Not a floor: it sizes the position"),
  earlyWarnings: z.array(EarlyWarning).describe("Two to four leading indicators to check each round"),
});
export type ResearchReportV3 = z.infer<typeof ResearchReportV3>;

/** What the code adds to a v3 report or position. */
export type Computed = { price: number | null; expectedAnnualReturn: number | null; downside: number | null; maxWeight: number; sizingWhy: string };
export type StoredResearchV3 = ResearchReportV3 & { expectedAnnualReturn: number | null; computed: Computed };

export const DecisionDocV3 = DecisionDocV2.extend({
  positions: z.array(
    DecisionDocV2.shape.positions.element.omit({ expectedAnnualReturn: true }).extend({
      returnInputs: ReturnInputs.nullable().describe("null = the research report's inputs, unchanged. Give your own only if you disagree with research, and say why in differsFromResearch"),
      bearValuePerShare: z.number().min(0).nullable().describe("null = the research report's"),
      differsFromResearch: z
        .string()
        .describe('If your inputs give an expected return more than 2 points from research\'s, the input you changed and the evidence. Otherwise ""'),
    }),
  ),
  switchDecisions: z
    .array(
      z.object({
        sell: z.string(),
        buy: z.string(),
        decision: z.enum(["switch", "keep"]),
        reason: z.string().describe("Why switch, or why keep a holding that the numbers say is beaten"),
      }),
    )
    .describe("One entry per switchCandidates pair, in any order; [] if there are none"),
});
export type DecisionDocV3 = z.infer<typeof DecisionDocV3>;
