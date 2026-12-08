// The prompt version an AI config pins decides what the model is asked and
// which schemas its answers are checked against. Each version is frozen:
// changing what a version asks means a new version.

import type { z } from "zod/v4";
import { decisionPrompt, decisionSystem, PROMPT_VERSION, researchDigest, researchPrompt, RESEARCH_SYSTEM, type CashPolicy, type DecisionLimits } from "./prompts";
import { decisionSystemV2, PROMPT_VERSION_V2, researchDigestV2, RESEARCH_SYSTEM_V2 } from "./prompts-v2";
import { decisionSystemV3, PROMPT_VERSION_V3, PROMPT_VERSION_V4, PROMPT_VERSION_V5, PROMPT_VERSION_V6, researchDigestV3, RESEARCH_SYSTEM_V3 } from "./prompts-v3";
import type { SizingRule } from "@/engine/returns";
import { DecisionDoc, DecisionDocV2, DecisionDocV3, ResearchReport, ResearchReportV2, ResearchReportV3, type StoredResearchV3 } from "./schemas";

export type PromptSet = {
  version: string;
  /** What the stage feeds in and checks: 2 adds the cash policy, 3 computed returns and sizing. */
  generation: 1 | 2 | 3;
  /** The prompt version that writes research: the set's own, or an earlier one whose research it reuses unchanged. */
  researchVersion: string;
  /**
   * What a research report is keyed on. "config": the whole AI config (v1–v3),
   * so any config change re-researches. "research": only what research
   * depends on (model, research prompts and settings), so a decision-side
   * change reuses research already paid for.
   */
  researchKey: "config" | "research";
  /** v4 (D14): the cash cap wins over the hurdle. */
  capWins: boolean;
  /** v5 (D15): more arithmetic in "numbers", switch candidates at any return, trade origins. */
  v5?: boolean;
  researchSystem: (mode: "structured" | "full") => string;
  researchPrompt: typeof researchPrompt;
  researchSchema: z.ZodType<ResearchReport>;
  digest: (r: ResearchReport) => Record<string, unknown>;
  decisionSystem: (mode: "structured" | "full", lim: DecisionLimits, cash: CashPolicy | null, sizing: SizingRule | null) => string;
  decisionPrompt: typeof decisionPrompt;
  decisionSchema: z.ZodType<DecisionDoc>;
};

const SETS: Record<string, PromptSet> = {
  [PROMPT_VERSION]: {
    version: PROMPT_VERSION, generation: 1, researchVersion: PROMPT_VERSION, researchKey: "config", capWins: false,
    researchSystem: RESEARCH_SYSTEM, researchPrompt, researchSchema: ResearchReport, digest: researchDigest,
    decisionSystem: (mode, lim) => decisionSystem(mode, lim), decisionPrompt, decisionSchema: DecisionDoc,
  },
  [PROMPT_VERSION_V2]: {
    version: PROMPT_VERSION_V2, generation: 2, researchVersion: PROMPT_VERSION_V2, researchKey: "config", capWins: false,
    researchSystem: RESEARCH_SYSTEM_V2, researchPrompt, researchSchema: ResearchReportV2, digest: (r) => researchDigestV2(r as ResearchReportV2),
    decisionSystem: (mode, lim, cash) => {
      if (!cash) throw new Error(`${PROMPT_VERSION_V2} needs a cash policy in the AI config`);
      return decisionSystemV2(mode, lim, cash);
    },
    decisionPrompt, decisionSchema: DecisionDocV2,
  },
  [PROMPT_VERSION_V3]: {
    version: PROMPT_VERSION_V3, generation: 3, researchVersion: PROMPT_VERSION_V3, researchKey: "config", capWins: false,
    // The stored report has the computed return added (src/jobs/ai.ts), which the digest carries.
    researchSystem: RESEARCH_SYSTEM_V3, researchPrompt, researchSchema: ResearchReportV3 as unknown as z.ZodType<ResearchReport>, digest: (r) => researchDigestV3(r as unknown as StoredResearchV3),
    decisionSystem: (mode, lim, cash, sizing) => {
      if (!cash || !sizing) throw new Error(`${PROMPT_VERSION_V3} needs a cash policy and a sizing rule in the AI config`);
      return decisionSystemV3(mode, lim, cash, sizing);
    },
    decisionPrompt, decisionSchema: DecisionDocV3 as unknown as z.ZodType<DecisionDoc>,
  },
  // v4: v3's research, word for word (so it can reuse v3's reports), and a decision where the cap wins.
  [PROMPT_VERSION_V4]: {
    version: PROMPT_VERSION_V4, generation: 3, researchVersion: PROMPT_VERSION_V3, researchKey: "research", capWins: true,
    researchSystem: RESEARCH_SYSTEM_V3, researchPrompt, researchSchema: ResearchReportV3 as unknown as z.ZodType<ResearchReport>, digest: (r) => researchDigestV3(r as unknown as StoredResearchV3),
    decisionSystem: (mode, lim, cash, sizing) => {
      if (!cash || !sizing) throw new Error(`${PROMPT_VERSION_V4} needs a cash policy and a sizing rule in the AI config`);
      return decisionSystemV3(mode, lim, cash, sizing, true);
    },
    decisionPrompt, decisionSchema: DecisionDocV3 as unknown as z.ZodType<DecisionDoc>,
  },
  // v5: v4 with more arithmetic and wider switch candidates; still v3's research.
  [PROMPT_VERSION_V5]: {
    version: PROMPT_VERSION_V5, generation: 3, researchVersion: PROMPT_VERSION_V3, researchKey: "research", capWins: true, v5: true,
    researchSystem: RESEARCH_SYSTEM_V3, researchPrompt, researchSchema: ResearchReportV3 as unknown as z.ZodType<ResearchReport>, digest: (r) => researchDigestV3(r as unknown as StoredResearchV3),
    decisionSystem: (mode, lim, cash, sizing) => {
      if (!cash || !sizing) throw new Error(`${PROMPT_VERSION_V5} needs a cash policy and a sizing rule in the AI config`);
      return decisionSystemV3(mode, lim, cash, sizing, true, true);
    },
    decisionPrompt, decisionSchema: DecisionDocV3 as unknown as z.ZodType<DecisionDoc>,
  },
  // v6: v5 fully invested, with no return hurdle (the config sets the hurdle to 0 and the cap near 0).
  [PROMPT_VERSION_V6]: {
    version: PROMPT_VERSION_V6, generation: 3, researchVersion: PROMPT_VERSION_V3, researchKey: "research", capWins: true, v5: true,
    researchSystem: RESEARCH_SYSTEM_V3, researchPrompt, researchSchema: ResearchReportV3 as unknown as z.ZodType<ResearchReport>, digest: (r) => researchDigestV3(r as unknown as StoredResearchV3),
    decisionSystem: (mode, lim, cash, sizing) => {
      if (!cash || !sizing) throw new Error(`${PROMPT_VERSION_V6} needs a cash policy and a sizing rule in the AI config`);
      return decisionSystemV3(mode, lim, cash, sizing, true, true, true);
    },
    decisionPrompt, decisionSchema: DecisionDocV3 as unknown as z.ZodType<DecisionDoc>,
  },
};

export function promptSet(version: string): PromptSet {
  const p = SETS[version];
  if (!p) throw new Error(`Unknown prompt version ${version}`);
  return p;
}
