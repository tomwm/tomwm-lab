// The prompt version an AI config pins decides what the model is asked and
// which schemas its answers are checked against. Each version is frozen:
// changing what a version asks means a new version.

import type { z } from "zod/v4";
import { decisionPrompt, decisionSystem, PROMPT_VERSION, researchDigest, researchPrompt, RESEARCH_SYSTEM, type CashPolicy, type DecisionLimits } from "./prompts";
import { decisionSystemV2, PROMPT_VERSION_V2, researchDigestV2, RESEARCH_SYSTEM_V2 } from "./prompts-v2";
import { DecisionDoc, DecisionDocV2, ResearchReport, ResearchReportV2 } from "./schemas";

export type PromptSet = {
  version: string;
  /** 1 or 2: what the stage feeds in and checks. */
  generation: 1 | 2;
  researchSystem: (mode: "structured" | "full") => string;
  researchPrompt: typeof researchPrompt;
  researchSchema: z.ZodType<ResearchReport>;
  digest: (r: ResearchReport) => Record<string, unknown>;
  decisionSystem: (mode: "structured" | "full", lim: DecisionLimits, cash: CashPolicy | null) => string;
  decisionPrompt: typeof decisionPrompt;
  decisionSchema: z.ZodType<DecisionDoc>;
};

const SETS: Record<string, PromptSet> = {
  [PROMPT_VERSION]: {
    version: PROMPT_VERSION, generation: 1,
    researchSystem: RESEARCH_SYSTEM, researchPrompt, researchSchema: ResearchReport, digest: researchDigest,
    decisionSystem: (mode, lim) => decisionSystem(mode, lim), decisionPrompt, decisionSchema: DecisionDoc,
  },
  [PROMPT_VERSION_V2]: {
    version: PROMPT_VERSION_V2, generation: 2,
    researchSystem: RESEARCH_SYSTEM_V2, researchPrompt, researchSchema: ResearchReportV2, digest: (r) => researchDigestV2(r as ResearchReportV2),
    decisionSystem: (mode, lim, cash) => {
      if (!cash) throw new Error(`${PROMPT_VERSION_V2} needs a cash policy in the AI config`);
      return decisionSystemV2(mode, lim, cash);
    },
    decisionPrompt, decisionSchema: DecisionDocV2,
  },
};

export function promptSet(version: string): PromptSet {
  const p = SETS[version];
  if (!p) throw new Error(`Unknown prompt version ${version}`);
  return p;
}
