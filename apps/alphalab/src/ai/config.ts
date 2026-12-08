// AI arm configuration (ARCHITECTURE §5.5). One JSON file per AI strategy
// version in src/strategies/ai; the model is pinned there and copied, with
// its hash, onto every AI portfolio when an experiment is created, so a
// running experiment can't drift if the file changes later.

import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import { z } from "zod";
import { canonicalJson } from "@/engine/strategy/config";

export const AiConfig = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+@\d+$/),
    philosophy: z.string(),
    name: z.string(),
    description: z.string(),
    /** The quant strategy version whose ranking and rules this arm receives. */
    control: z.string(),
    provider: z.enum(["anthropic", "mock"]),
    model: z.string(),
    promptVersion: z.string(),
    /** Eligible names, by rank, that the arm researches and may buy. */
    shortlistSize: z.number().int().min(1).max(60),
    research: z.object({ effort: z.enum(["low", "medium", "high"]), maxTokens: z.number().int().min(1000) }).strict(),
    decision: z.object({ effort: z.enum(["low", "medium", "high"]), maxTokens: z.number().int().min(1000) }).strict(),
    documents: z.object({ maxCharsPerSection: z.number().int().min(1000), eightKDays: z.number().int().min(0) }).strict(),
    budget: z.object({ monthlyCapGbp: z.number().positive() }).strict(),
    /**
     * Cash policy (from v2, D12): buys and adds must expect at least the
     * hurdle a year, and cash above the cap after the AI's trades is
     * invested by rule. Absent in v1, which had no cash policy.
     */
    cash: z.object({ hurdleAnnualReturn: z.number().min(0).max(1), maxCashWeight: z.number().min(0).max(1) }).strict().optional(),
    /**
     * Sizing by downside (from v3, D13): the largest weight at purchase,
     * by the loss to the bear value. Absent before v3.
     */
    sizing: z
      .object({
        bands: z.array(z.object({ downside: z.number().min(-1).max(0), maxWeight: z.number().min(0).max(1) }).strict()).min(1),
        floorWeight: z.number().min(0).max(1),
        lowConfidence: z.object({ below: z.number().min(0).max(1), maxWeight: z.number().min(0).max(1) }).strict(),
      })
      .strict()
      .optional(),
    /** Switch candidates (from v5, D15): the least gain in terminal wealth over the holding's horizon, after a round trip's costs. */
    switching: z.object({ minAdvantage: z.number().min(0).max(1) }).strict().optional(),
  })
  .strict();
export type AiConfig = z.infer<typeof AiConfig>;

const DIR = path.join(process.cwd(), "src/strategies/ai");

export function loadAiConfig(id: string): AiConfig & { hash: string } {
  const cfg = AiConfig.parse(JSON.parse(fs.readFileSync(path.join(DIR, `${id}.json`), "utf8")));
  return { ...cfg, hash: createHash("sha256").update(canonicalJson(cfg)).digest("hex") };
}

export function aiConfigsFor(control: string): string[] {
  if (!fs.existsSync(DIR)) return [];
  return fs
    .readdirSync(DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.replace(/\.json$/, ""))
    .filter((id) => loadAiConfig(id).control === control)
    .sort();
}

/** The frozen copy stored on a portfolio. */
export function parseStoredAiConfig(json: string): AiConfig & { hash: string } {
  const v = JSON.parse(json);
  return { ...AiConfig.parse(v.config), hash: v.hash };
}
export const storeAiConfig = (c: AiConfig & { hash: string }) => {
  const { hash, ...config } = c;
  return canonicalJson({ config, hash });
};

// Plain arm names (D17): "AI v5 · dry powder (full information)". The style
// word says what sets the version apart; older versions go without one.
const STYLE: Record<string, string> = { "buffett-ai@5": "dry powder", "buffett-ai@6": "fully invested" };
export function aiArmName(configId: string, mode: "structured" | "full"): string {
  const v = configId.split("@")[1];
  const style = STYLE[configId];
  return `AI v${v}${style ? ` · ${style}` : ""} (${mode === "full" ? "full information" : "structured"})`;
}

/** The quant control's plain name: "Quant v2 · Buffett rules" for buffett-quant@2. */
export function quantArmName(strategyId: string): string {
  const [base, v] = strategyId.split("@");
  const philosophy = base.replace(/-quant$/, "");
  return `Quant v${v} · ${philosophy.charAt(0).toUpperCase()}${philosophy.slice(1)} rules`;
}
