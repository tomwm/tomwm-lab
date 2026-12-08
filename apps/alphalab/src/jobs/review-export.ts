// Review pack: one Markdown file with everything the AI arms did in an
// experiment, for an outside reviewer (Tom uploads it to ChatGPT). Read-only.
// Used by the /ai/export route and `npm run job -- export`.

import { and, asc, eq, inArray } from "drizzle-orm";
import { researchSuffix } from "./ai";
import { promptSet } from "@/ai/prompt-sets";
import type { DB } from "@/db/client";
import * as s from "@/db/schema";
import type { DecisionDoc } from "@/ai/schemas";
import { parseStoredAiConfig } from "@/ai/config";
import { repeatIds } from "@/engine/interventions";
import { strategyRanking } from "./portfolio";
import { cashEffect } from "./attribution";
import type { DecisionDocV2 } from "@/ai/schemas";

const E4 = 1e4;
const E6 = 1e6;

const gbp = (v: number) => `${v < 0 ? "−" : ""}£${Math.abs(v).toLocaleString("en-GB", { maximumFractionDigits: 0 })}`;
const signed = (v: number) => (v === 0 ? "£0" : `${v > 0 ? "+" : ""}${gbp(v)}`);
const pct = (v: number, dp = 1) => `${(v * 100).toFixed(dp)}%`;
/** Table cells can't hold pipes or newlines. */
const cell = (v: unknown) => String(v ?? "").replace(/\|/g, "/").replace(/\s*\n\s*/g, " ");

/** When the classifier began counting "agrees, but a different size" as an allocation (commit 82f6e5c). */
const CLASSIFIER_FIX_AT = "2026-12-07T19:45:00Z";

const REVIEWER_BRIEF = `You are reviewing a simulated-money investing experiment. Nothing here is real money.

AI portfolios (for each AI version, a structured and a full-information arm) run beside a deterministic quantitative portfolio ("Buffett Quant") with the same starting cash, universe, limits and trading costs. Each week the quant rules rank companies and say what they would buy and sell; each AI arm sees that, plus research reports, and may accept, resize, reject, defer, or pick other names from the shortlist. The **structured** arm reads only financial data; the **full-information** arm also reads SEC filing text. Comparing the structured arm with the quant measures the value of reasoning; comparing the two AI arms measures the value of reading filings.

Please evaluate the AI arms' decisions. In particular:

1. **Decision quality vs outcome.** For the most important calls, say whether each was a good or poor decision given what was knowable on its date, separately from whether it turned out well. Use the four boxes: good decision/good outcome, good decision/poor outcome, poor decision/good outcome, poor decision/poor outcome.
2. **Where the AI deviated from the quant** (rejections, selections, resizing, timing, retentions, exits): were the reasons specific and evidenced, or generic? Did the deviations help or hurt so far?
3. **Patterns and biases.** Recurring reasoning (for example "margin of safety too thin", "peak-cycle earnings"), too much cash, too little conviction, sector tilts, anchoring on the research reports, inconsistency between rounds.
4. **Missed opportunities and wrong assumptions**, including valuation estimates that look off.
5. **Structured vs full information.** Did reading filings change any decision, and was it better for it?
6. **Theses.** Are they falsifiable, and are the weekly reviews honest?
7. **Concrete suggestions** for the next version of the AI's instructions or rules (sizing, cash policy, what to read, when to defer). Say which suggestions you'd test first.

You know about market events after these decision dates; the AI did not. Judge decisions only on information available at the time, and flag clearly wherever you use hindsight. Short-horizon returns (weeks) are mostly noise: say so where it matters, and don't over-read them.`;

/** The metrics the AI sees, as AlphaLab computes them (src/engine/metrics.ts). */
const METRIC_DEFINITIONS: [string, string][] = [
  ["price", "Last close on the decision date, in the listing currency."],
  ["market_cap", "Price × diluted shares outstanding."],
  ["pe", "Market cap ÷ trailing-12-month net income (blank if loss-making)."],
  ["fcf_yield", "Trailing-12-month free cash flow (operating cash flow − capex) ÷ **enterprise value** (market cap + net debt). Not the reciprocal of P/FCF, which uses market cap."],
  ["earnings_yield", "Trailing-12-month operating income ÷ **enterprise value**. Not the reciprocal of P/E."],
  ["dcf_value_pessimistic / base / optimistic", "Per-share values from a 10-year free-cash-flow DCF, net debt subtracted. Starting cash flow: pessimistic = lower of TTM and the 3-year average; base = 3-year average; optimistic = TTM. Years 1–5 growth = 5-year revenue CAGR capped at 10% (base), half that (pessimistic), base + 3 points capped at 15% (optimistic), then fading to terminal. Discount rates 10/9/8%, terminal growth 2/2.5/3%. No adjustment for cycles, one-offs or share-based pay."],
  ["margin_of_safety", "(base DCF value − price) ÷ base DCF value: a discount to value, not upside (upside = value ÷ price − 1). Note: the v1 prompts (buffett-ai-prompts@1) wrongly described it to the model as upside; v2 corrects this."],
  ["roic_5y_median", "Median return on invested capital over up to the last five fiscal years."],
  ["net_debt_ebitda", "Net debt ÷ trailing-12-month EBITDA (negative means net cash)."],
  ["revenue_cagr_5y", "Five-year compound annual revenue growth from annual filings."],
];

async function names(db: DB, ids: string[]) {
  if (!ids.length) return new Map<string, { ticker: string; name: string; sector: string | null }>();
  const rows = await db
    .select({ id: s.securities.id, name: s.securities.name, sector: s.companies.sector, ticker: s.securityIdentifiers.value })
    .from(s.securities)
    .leftJoin(s.companies, eq(s.companies.id, s.securities.companyId))
    .leftJoin(s.securityIdentifiers, and(eq(s.securityIdentifiers.securityId, s.securities.id), eq(s.securityIdentifiers.scheme, "ticker")))
    .where(inArray(s.securities.id, ids));
  return new Map(rows.map((r) => [r.id, { name: r.name, sector: r.sector, ticker: r.ticker ?? r.id.replace(/^sec_/, "").toUpperCase() }]));
}

export async function reviewMarkdown(db: DB, experimentId: string): Promise<string> {
  const [exp] = await db.select().from(s.experiments).where(eq(s.experiments.id, experimentId));
  if (!exp) throw new Error(`No experiment ${experimentId}`);
  const pfs = await db.select().from(s.portfolios).where(eq(s.portfolios.experimentId, exp.id)).orderBy(asc(s.portfolios.id));
  const ai = pfs.filter((p) => p.category === "ai");
  if (!ai.length) throw new Error(`${experimentId} has no AI arms`);
  const pfIds = pfs.map((p) => p.id);
  const aiIds = ai.map((p) => p.id);
  const armName = (id: string) => pfs.find((p) => p.id === id)?.name ?? id;
  const quant = pfs.find((p) => p.id === ai[0].controlPortfolioId);

  const rounds = await db.select().from(s.decisionRounds).where(eq(s.decisionRounds.experimentId, exp.id)).orderBy(asc(s.decisionRounds.asOf));
  const values = await db.select().from(s.portfolioValues).where(inArray(s.portfolioValues.portfolioId, pfIds)).orderBy(asc(s.portfolioValues.date));
  const aiDecisions = await db.select().from(s.aiDecisions).where(inArray(s.aiDecisions.portfolioId, aiIds));
  const journal = await db.select().from(s.decisions).where(inArray(s.decisions.portfolioId, [...aiIds, ...(quant ? [quant.id] : [])]));
  const qrecs = await db.select().from(s.quantRecommendations).where(inArray(s.quantRecommendations.portfolioId, aiIds));
  const ivs = await db.select().from(s.aiInterventions).where(inArray(s.aiInterventions.portfolioId, aiIds));
  const cfs = ivs.length ? await db.select().from(s.counterfactuals).where(inArray(s.counterfactuals.interventionId, ivs.map((i) => i.id))) : [];
  const outcomes = cfs.length ? await db.select().from(s.counterfactualOutcomes).where(inArray(s.counterfactualOutcomes.counterfactualId, cfs.map((c) => c.id))) : [];
  const theses = await db.select().from(s.theses).where(inArray(s.theses.portfolioId, aiIds));
  const reviews = theses.length ? await db.select().from(s.thesisReviews).where(inArray(s.thesisReviews.thesisId, theses.map((t) => t.id))) : [];
  const fills = await db
    .select({ o: s.orders, f: s.fills })
    .from(s.orders)
    .innerJoin(s.fills, eq(s.fills.orderId, s.orders.id))
    .where(inArray(s.orders.portfolioId, [...aiIds, ...(quant ? [quant.id] : [])]))
    .orderBy(asc(s.fills.date));
  const orders = await db.select().from(s.orders).where(inArray(s.orders.portfolioId, [...aiIds, ...(quant ? [quant.id] : [])]));
  const ledger = await db.select().from(s.cashLedger).where(inArray(s.cashLedger.portfolioId, pfIds));
  const roundIndex = new Map(rounds.map((r, i) => [r.id, i]));
  const repeats = repeatIds(ivs.map((iv) => ({ ...iv, roundIndex: roundIndex.get(iv.roundId) ?? 0 })));
  // Several AI configs may share an experiment (D17): policy lines per config, each arm read with its own.
  const cfgOf = (p: (typeof ai)[number]) => (p.aiConfigJson ? parseStoredAiConfig(p.aiConfigJson) : null);
  const cfgs = [...new Map(ai.map(cfgOf).filter((c) => c != null).map((c) => [c.id, c])).values()];
  const cfg0 = cfgs[0] ?? null;
  // The shortlist each round: the quant ranking's top eligible names, as the AI saw them.
  const shortlists = new Map<string, string[]>();
  // Recomputed from the stored snapshot and frozen rules: rounds rank in memory and don't always store a ranking run.
  for (const r of rounds) {
    if (!quant?.strategyVersionId) continue;
    const { ranking } = await strategyRanking(db, quant.strategyVersionId, r.asOf);
    shortlists.set(
      r.id,
      ranking.rows
        .filter((x) => x.eligible)
        .sort((a, b) => a.rank! - b.rank!)
        .slice(0, cfg0?.shortlistSize ?? 25)
        .map((x) => x.securityId),
    );
  }
  const usage = rounds.length ? await db.select().from(s.modelUsage).where(inArray(s.modelUsage.roundId, rounds.map((r) => r.id))) : [];
  const snapIds = [...new Set(rounds.map((r) => r.snapshotId).filter((x): x is string => !!x))];
  const reports = snapIds.length ? await db.select().from(s.researchReports).where(inArray(s.researchReports.snapshotId, snapIds)) : [];

  const latest = new Map<string, (typeof values)[number]>();
  for (const v of values) latest.set(v.portfolioId, v);
  const secIds = [
    ...new Set([...journal.map((j) => j.securityId), ...qrecs.map((q) => q.securityId), ...theses.map((t) => t.securityId), ...fills.map((x) => x.o.securityId), ...[...shortlists.values()].flat(), ...[...latest.values()].flatMap((v) => (JSON.parse(v.holdingsJson) as { securityId: string }[]).map((h) => h.securityId))]),
  ];
  const info = await names(db, secIds);
  const tk = (id: string) => info.get(id)?.ticker ?? id;
  const asOfDate = latest.size ? [...latest.values()].map((v) => v.date).sort().at(-1)! : exp.startDate;
  /** What became of the order a decision made: filled (with the net amount), or still to fill after this pack's cutoff. */
  const orderStatus = (roundId: string, pfId: string, sec: string, action: string, estGbp: number) => {
    const o = orders.find((x) => x.roundId === roundId && x.portfolioId === pfId && x.securityId === sec);
    if (!o) return `${action} ${gbp(estGbp)} (no order)`;
    const f = fills.find((x) => x.o.id === o.id);
    return f ? `${o.side} filled ${f.f.date}, ${gbp(Math.abs(f.f.netGbpE4) / E4)}` : `${o.side} ordered ${gbp(estGbp)}, fills ${o.executeOn} (after this pack)`;
  };

  // The research id suffix each arm reads under: the config hash (v1–v3) or the research key (v4 on).
  const armHashes = new Map(ai.map((p) => [p.id, p.aiConfigJson ? researchSuffix(parseStoredAiConfig(p.aiConfigJson)) : ""]));
  const armHash = (pfId: string) => armHashes.get(pfId) ?? "";
  // Rounds classified before the allocation fix (2026-12-07 19:45 UTC): only the first two rounds of ai-trial.
  const preFix = [...new Set(aiDecisions.filter((d) => d.createdAt < CLASSIFIER_FIX_AT).map((d) => rounds.find((r) => r.id === d.roundId)?.asOf).filter(Boolean))].sort();

  const out: string[] = [];
  const line = (x = "") => out.push(x);

  line(`# AlphaLab review pack: ${exp.name}`);
  line();
  line(`Experiment \`${exp.id}\` (${exp.kind === "dry_run" ? "dry run: a machinery check, not evidence" : "live"}), started ${exp.startDate}, values to ${asOfDate}. ${rounds.length} weekly decision rounds. Exported ${new Date().toISOString().slice(0, 10)}.`);
  line();
  line(`**Valuation cutoff: ${asOfDate}.** Values, holdings and fills run to that date. Orders from the last round may fill after it and are marked as not yet filled.`);
  line();
  line("## Instructions for the reviewer");
  line();
  line(REVIEWER_BRIEF);
  line();

  // ---- How it works
  line("## How the experiment works");
  line();
  line("* Every portfolio starts with £100,000 of simulated cash. Decisions are made each Friday on that day's data and fill at the next session's open, with spreads, slippage, FX fees and stamp duty charged.");
  line(`* Limits for every arm: no shorting or leverage; at most 10% in one company and 30% in one sector at purchase (drift above 12% / 35% is trimmed back); at most 25 holdings; £1,000 minimum trade; after the first round, at most 4 new positions and 4 exits a round; AI buys only from the quant's top-25 shortlist.`);
  line(`* AI model: ${[...new Set(cfgs.map((c) => c.model))].join(", ") || "n/a"}, prompts ${cfgs.map((c) => c.promptVersion).join(" and ") || "n/a"}. The AI's own instructions and settings are frozen for the whole experiment.`);
  line("* Each AI arm sees: its holdings and cash; what the quant rules would do with *its own* book; the shortlist with research digests; its open theses; its recent decisions. It does not see its past returns.");
  line("* Deviation kinds: **selection** (bought a name the rules didn't), **rejection** (didn't buy a name the rules bought), **allocation** (different size), **timing** (deferred a recommended trade), **retention** (kept a name the rules sold), **exit** (sold a name the rules kept).");
  line("* **Two quant comparisons, answering different questions.** (1) The *Buffett Quant portfolio* runs its own book from the same start: the portfolio-level comparison. (2) The *quant recommendation for the AI's own book* (what the rules would do holding exactly what the AI holds) is the decision-level comparison, and is what every deviation is measured against. Once the books differ, (2) differs from what the quant portfolio itself trades.");
  line("* **Shadow book.** Each deviation stores the signed difference *AI trade − quant trade* in GBP (a rejected £5,000 buy is −£5,000; an extra selection is +£5,000). At +30, +90 and +180 days that amount is marked from the open of the session the order would have filled (the next session after the decision; the same price and FX whether or not an order was placed), as GBP total return with dividends net of withholding, minus SONIA over the same days. Value added = difference × (security return − cash return), so **positive always means the AI's choice beat the quant's**. Trading costs are excluded. Entries are event studies: they overlap and are never summed into portfolio returns.");
  line("* **Repeats.** A rejection, deferral or retention that continues the same call from the round before (the quant recommends buying PAYX every week the AI doesn't own it) is marked *repeat* and left out of totals, since its exposure overlaps the first.");
  line(`* **Allocation threshold.** A size difference counts as an allocation deviation only if it exceeds the larger of £1,000 and 25% of the quant's trade; smaller tilts appear in the round tables but aren't deviations.${preFix.length ? ` (Rounds of ${preFix.join(" and ")} were classified before a fix: where the AI said it agreed but asked for a different size, the allocation wasn't recorded, and the stored records weren't changed afterwards. The round tables show the true sizes.)` : ""}`);
  for (const cfg of cfgs) {
    if (cfgs.length > 1) line(`* **Policy of ${cfg.id}** (arms named "AI v${cfg.id.split("@")[1]}"):`);
    if (cfg?.cash) line(`* **Cash policy (v2):** buys and adds need an expected return of at least ${pct(cfg.cash.hurdleAnnualReturn, 0)} a year. Cash may be at most ${pct(cfg.cash.maxCashWeight, 0)} after the AI's trades; any excess is invested by rule (the AI's own buy/add/hold names by expected return, then shortlist names it didn't reject, in rank order, within the position and sector caps) and marked "cash cap" in the round tables. Rule top-ups are not counted as AI deviations. The AI must also explain reversals, give each deferral a missing fact and review date, and check each thesis condition.`);
    if (cfg?.promptVersion === "buffett-ai-prompts@5") line(`* **v5:** as v4, plus switch candidates that pair each holding with the best feasible alternative at any return (an unheld shortlist name or an add to another holding), where the alternative's base case gives at least ${pct(cfg.switching?.minAdvantage ?? 0.03, 0)} more terminal wealth over the holding's horizon after a round trip's costs; and more arithmetic for each name (today's multiple against the exit multiple and the return a year from that change, the price giving the hurdle, dividend cover, and the £ loss in the bear case). The "Chosen by" column says who chose each trade: the AI above the hurdle, the AI because of the cap, the rule's top-up, or the rule overriding an avoid. In practice this strategy is *at least 75% invested, preferring base-case returns of 10% or more*, not a strict 10% hurdle.`);
    if (cfg?.promptVersion === "buffett-ai-prompts@6") line(`* **v6, fully invested:** v5's machinery with no return hurdle and cash at most ${pct(cfg.cash?.maxCashWeight ?? 0.02, 0)} after its trades, the rest invested by rule. It tests stock selection alone against the fully invested quant, so its *gap to quant, both fully invested* is close to its actual gap. In the "Chosen by" column, "AI, because of the cap" means a name with a negative base case bought to stay invested.`);
    if (cfg && promptSet(cfg.promptVersion).capWins && cfg.promptVersion !== "buffett-ai-prompts@6") line("* **The cap wins (v4):** a cash plan above the cap is recorded, not rejected. Buys below the hurdle are allowed only to fill what the cap needs (excess cut, \"hurdle: cut\" in the notes). Cash left above the cap is invested by rule: the AI's names, then unrejected shortlist names, then, only if still short, names the AI avoided or deferred (\"overriding the AI's avoid\"), all by computed return and within sizing. v4 reads the same research as v3.");
    if (cfg?.sizing) line(`* **Computed returns and sizing (v3):** the model supplies return inputs (normalised owner earnings per share, per-share growth, dividend payout, exit multiple, horizon) and a bear-case value; the code computes the expected return, ER = ((exit multiple × E_h + Σ payout × E_t) ÷ price)^(1/h) − 1, and tests the hurdle on that. The downside to the bear value caps the weight at purchase: ${cfg.sizing.bands.map((b) => `down no more than ${pct(-b.downside, 0)}: ${pct(b.maxWeight, 0)}`).join("; ")}; worse or none: ${pct(cfg.sizing.floorWeight, 0)}; confidence below ${cfg.sizing.lowConfidence.below}: at most ${pct(cfg.sizing.lowConfidence.maxWeight, 0)}. Larger targets are cut ("sizing: cut" in the validator notes), and the cash-cap top-up respects the same caps. The decision must answer each code-computed switch candidate (a holding below the hurdle against the best unheld name that clears it, by more than a round trip's costs) and explain any departure of more than 2 points from research's computed return. Research also names early warnings, which join each thesis's conditions.`);
  }
  line("* **Cash effect (method).** For each book, a hypothetical series starts at the book's value and, from the first day it holds anything, compounds the daily return of its holdings sleeve: (holdings value today − holdings value yesterday − net purchases at cost today + dividends net of withholding today) ÷ holdings value yesterday. Before the first holding it follows the actual book (all cash). It assumes cash was always invested in proportion to the book's holdings at that day's weights, rebalanced daily, with no extra trading costs, interest or position limits: a diagnostic, not a portfolio the rules would allow. Cash effect = actual value − that series. The quant's own small cash balance gets the same treatment, so *gap to quant, both fully invested* compares like with like.");
  line("* **AI costs** (model calls) are tracked separately and are **not** deducted from portfolio values. Cash earns SONIA daily; that interest and any dividends are listed under Performance.");
  line();
  line("### Metric definitions");
  line();
  for (const [k, d] of METRIC_DEFINITIONS) line(`* \`${k}\`: ${d}`);
  line();
  line(cfgs.some((c) => c.cash)
    ? "Fair-value ranges in research reports are the research model's own estimates. From v2 it sees its previous report on the company and must explain any material change (changeFromPrevious)."
    : "Fair-value ranges in research reports are the research model's own estimates, written afresh each week without sight of the previous week's report.");
  line();

  // ---- Performance
  line("## Performance");
  line();
  line("| Portfolio | Kind | Value | Return | Cash | Cash weight | Holdings | Cash effect | Gap to quant, both fully invested | Interest | Dividends (net) | AI cost (not in value) |");
  line("|---|---|---|---|---|---|---|---|---|---|---|---|");
  const costBy = new Map<string, number>();
  const allocs = aiIds.length ? await db.select().from(s.costAllocations).where(inArray(s.costAllocations.portfolioId, aiIds)) : [];
  for (const a of allocs) costBy.set(a.portfolioId, (costBy.get(a.portfolioId) ?? 0) + a.costGbpE4 / E4);
  // Research this arm read but another run paid for (copied between configs, D14): its cost, so this run's spend isn't read as the whole cost.
  const reusedBy = new Map<string, number>();
  {
    const readIds = new Map(ai.map((p) => [p.id, reports.filter((x) => x.infoMode === p.infoMode && x.id.endsWith(`_${armHash(p.id)}`) && x.usageId)]));
    const usageIds = [...new Set([...readIds.values()].flat().map((x) => x.usageId!))];
    const paid = usageIds.length ? await db.select().from(s.costAllocations).where(inArray(s.costAllocations.usageId, usageIds)) : [];
    for (const p of ai) {
      let gbpReused = 0;
      for (const x of readIds.get(p.id) ?? []) {
        const al = paid.filter((a) => a.usageId === x.usageId);
        if (!al.some((a) => aiIds.includes(a.portfolioId))) gbpReused += al.reduce((acc, a) => acc + a.costGbpE4 / E4, 0);
      }
      if (gbpReused > 0) reusedBy.set(p.id, gbpReused);
    }
  }
  const effects = new Map<string, Awaited<ReturnType<typeof cashEffect>>>();
  for (const p of pfs) if (p.category === "ai" || p.category === "quant") effects.set(p.id, await cashEffect(db, p.id));
  for (const p of pfs) {
    const v = latest.get(p.id);
    if (!v) continue;
    const total = v.totalGbpE4 / E4;
    const start = p.startingCapitalE4 / E4;
    const n = (JSON.parse(v.holdingsJson) as unknown[]).length;
    const sum = (kinds: string[]) => ledger.filter((l) => l.portfolioId === p.id && kinds.includes(l.kind)).reduce((a, l) => a + l.amountGbpE4, 0) / E4;
    const kind = p.category === "ai" ? (p.infoMode === "full" ? "AI, full information" : "AI, structured data") : p.category === "quant" ? "quant control" : "benchmark";
    line(`| ${cell(p.name)} | ${kind} | ${gbp(total)} | ${pct(total / start - 1, 2)} | ${gbp(v.cashGbpE4 / E4)} | ${pct(v.cashGbpE4 / v.totalGbpE4)} | ${n} | ${effects.get(p.id) ? signed(Math.round(effects.get(p.id)!.effect)) : "—"} | ${p.category === "ai" && quant && effects.get(p.id) && effects.get(quant.id) ? signed(Math.round(effects.get(p.id)!.fullyInvested - effects.get(quant.id)!.fullyInvested)) : "—"} | £${sum(["interest"]).toFixed(2)} | £${sum(["dividend", "withholding"]).toFixed(2)} | ${p.category === "ai" ? `£${(costBy.get(p.id) ?? 0).toFixed(2)}${reusedBy.has(p.id) ? ` (+£${reusedBy.get(p.id)!.toFixed(2)} research reused from another run)` : ""}` : "—"} |`);
  }
  line();
  line("Returns are simple (value / starting cash − 1); there are no deposits or withdrawals.");
  line();

  // Weekly values at each round date.
  if (rounds.length) {
    line("### Value at each decision date");
    line();
    line(`| Date | ${pfs.map((p) => cell(p.name)).join(" | ")} |`);
    line(`|---|${pfs.map(() => "---").join("|")}|`);
    const dates = [...rounds.map((r) => r.asOf), asOfDate].filter((d, i, a) => a.indexOf(d) === i);
    for (const d of dates) {
      const row = pfs.map((p) => {
        const v = values.filter((x) => x.portfolioId === p.id && x.date <= d).at(-1);
        return v ? gbp(v.totalGbpE4 / E4) : "—";
      });
      line(`| ${d} | ${row.join(" | ")} |`);
    }
    line();
  }

  // ---- Holdings now
  line("## Current holdings");
  line();
  for (const p of [...ai, ...(quant ? [quant] : [])]) {
    const v = latest.get(p.id);
    if (!v) continue;
    const hs = (JSON.parse(v.holdingsJson) as { securityId: string; qtyE6: number; price: number; valueGbpE4: number }[]).sort((a, b) => b.valueGbpE4 - a.valueGbpE4);
    line(`### ${p.name} (${v.date})`);
    line();
    line(`Cash ${gbp(v.cashGbpE4 / E4)} (${pct(v.cashGbpE4 / v.totalGbpE4)}).`);
    line();
    if (!hs.length) {
      line("No holdings.");
      line();
      continue;
    }
    line("| Company | Sector | Shares | Price | Value | Weight |");
    line("|---|---|---|---|---|---|");
    for (const h of hs) line(`| ${tk(h.securityId)} (${cell(info.get(h.securityId)?.name)}) | ${cell(info.get(h.securityId)?.sector ?? "")} | ${(h.qtyE6 / E6).toFixed(2)} | ${h.price.toFixed(2)} | ${gbp(h.valueGbpE4 / E4)} | ${pct(h.valueGbpE4 / v.totalGbpE4)} |`);
    line();
  }

  // ---- Rounds
  line("## Decision rounds");
  line();
  for (const r of rounds) {
    line(`### Round of ${r.asOf} (orders fill ${r.executeOn})`);
    line();
    if (quant) {
      const qj = journal.filter((j) => j.portfolioId === quant.id && j.roundId === r.id && j.action !== "hold");
      line(`**${quant.name} (its own book):** ${qj.length ? qj.map((j) => `${tk(j.securityId)} ${orderStatus(r.id, quant.id, j.securityId, j.action, j.estimateGbpE4 / E4)}`).join("; ") : "no trades"}.`);
      line();
      const sl = shortlists.get(r.id);
      if (sl) line(`**Shortlist** (top ${sl.length} eligible by quant rank; the AI may buy only these): ${sl.map((x) => tk(x)).join(", ")}.`);
      line();
    }
    for (const p of ai) {
      const d = aiDecisions.find((x) => x.roundId === r.id && x.portfolioId === p.id);
      line(`#### ${p.name}`);
      line();
      if (!d) {
        line("No AI decision recorded for this round.");
        line();
        continue;
      }
      if (!d.valid) {
        line(`The AI held this round: ${cell(d.error)}`);
        line();
        continue;
      }
      const doc: DecisionDoc = JSON.parse(d.responseJson!);
      const validation: { trades: { securityId: string; notes: string[] }[]; rejected: { securityId: string; reason: string; proposedGbp: number }[] } = d.validationJson ? JSON.parse(d.validationJson) : { trades: [], rejected: [] };
      line(`**AI overview:** ${doc.overview}`);
      line();
      const plan = (doc as DecisionDocV2).cashPlan;
      if (plan) {
        line(`**Cash plan:** target ${pct(plan.targetCashWeight)} cash. ${plan.reasoning} Would invest when: ${plan.deployWhen}`);
        line();
      }
      line("| Company | Quant rules | AI decision | Target | Conf. | AI asked for | Order (after validator) | Chosen by | Deviation |");
      line("|---|---|---|---|---|---|---|---|---|");
      // The book as the AI saw it, to turn its target weights back into the amounts it asked for, before any cut.
      const seen = values.find((x) => x.portfolioId === p.id && x.date === r.asOf);
      const seenTotal = seen ? seen.totalGbpE4 / E4 : null;
      const seenHeld = new Map(seen ? (JSON.parse(seen.holdingsJson) as { securityId: string; valueGbpE4: number }[]).map((h) => [h.securityId, h.valueGbpE4 / E4]) : []);
      const cfg = cfgOf(p);
      const hurdleOf = cfg?.cash?.hurdleAnnualReturn ?? null;
      const capWins = cfg ? promptSet(cfg.promptVersion).capWins : false;
      const chosenBy = (sec: string, j: (typeof journal)[number] | undefined, pos: (typeof doc.positions)[number] | undefined) => {
        if (!j) return "";
        const det = JSON.parse(j.detailJson);
        let parts: { by: string; reason: string; gbp: number }[] | undefined = det.origin;
        if (!parts) {
          // Records from before origins were stored: derived the same way.
          const rule = det.cashCapTopUpGbp ?? 0;
          const ai = Math.abs(j.estimateGbpE4 / E4) - rule;
          const er = (pos as { expectedAnnualReturn?: number | null } | undefined)?.expectedAnnualReturn ?? null;
          parts = [];
          if (j.reasons.includes("V_drift_trim")) parts.push({ by: "rule", reason: "drift_trim", gbp: ai + rule });
          else {
            if (ai > 0.01) parts.push({ by: "ai", reason: capWins && hurdleOf != null && j.action === "buy" && (er ?? -9) < hurdleOf ? "ai_cap_required" : "ai_choice", gbp: ai });
            if (rule > 0.01) parts.push({ by: "rule", reason: pos && (pos.action === "avoid" || pos.action === "defer") ? "rule_override_avoid" : "rule_top_up", gbp: rule });
          }
        }
        const label: Record<string, string> = { ai_choice: "AI", ai_cap_required: "AI, because of the cap", rule_top_up: "rule (cash cap)", rule_override_avoid: "rule, overriding the AI's avoid", drift_trim: "rule (drift trim)" };
        return parts.map((x) => (parts!.length > 1 ? `${label[x.reason] ?? x.reason} ${gbp(x.gbp)}` : label[x.reason] ?? x.reason)).join("; ");
      };
      const secs = [...new Set([...qrecs.filter((q) => q.roundId === r.id && q.portfolioId === p.id).map((q) => q.securityId), ...doc.positions.map((x) => x.securityId)])].sort((a, b) => tk(a).localeCompare(tk(b)));
      const asked = (sec: string, pos: (typeof doc.positions)[number] | undefined, j: (typeof journal)[number] | undefined, rej: { proposedGbp: number } | undefined) => {
        // From the AI's own target weight, before sizing, hurdle or validator cuts; stored records only as a fallback.
        if (pos && seenTotal && ["buy", "add", "trim"].includes(pos.action)) {
          const want = pos.targetWeight * seenTotal - (seenHeld.get(sec) ?? 0);
          return Math.abs(want) >= 1 ? gbp(Math.abs(want)) : "";
        }
        if (pos?.action === "sell") return seenHeld.has(sec) ? gbp(seenHeld.get(sec)!) : "";
        const v = j ? (JSON.parse(j.detailJson).proposedGbp as number | null | undefined) : rej?.proposedGbp;
        return v ? gbp(Math.abs(v)) : "";
      };
      for (const sec of secs) {
        const q = qrecs.find((x) => x.roundId === r.id && x.portfolioId === p.id && x.securityId === sec);
        const pos = doc.positions.find((x) => x.securityId === sec);
        const j = journal.find((x) => x.roundId === r.id && x.portfolioId === p.id && x.securityId === sec && x.action !== "hold");
        const iv = ivs.find((x) => x.roundId === r.id && x.portfolioId === p.id && x.securityId === sec);
        const rej = validation.rejected.find((x) => x.securityId === sec);
        line(
          `| ${tk(sec)} | ${q ? `${q.action}${q.estimateGbpE4 ? ` ${gbp(q.estimateGbpE4 / E4)}` : ""}` : "—"} | ${pos?.action ?? "—"} | ${pos && pos.targetWeight > 0 ? pct(pos.targetWeight) : ""} | ${pos ? pos.confidence.toFixed(2) : ""} | ${asked(sec, pos, j, rej)} | ${j ? orderStatus(r.id, p.id, sec, j.action, j.estimateGbpE4 / E4) : rej ? `rejected by validator: ${cell(rej.reason)}` : "—"} | ${chosenBy(sec, j, pos)} | ${iv ? `${iv.kind}${repeats.has(iv.id) ? " (repeat)" : ""}` : ""} |`,
        );
      }
      line();
      // v3 on: the arithmetic for every name the arm could choose from, so a reviewer can check its picks against the alternatives.
      const slx = shortlists.get(r.id) ?? [];
      const arith = [...new Set([...slx, ...seenHeld.keys()])]
        .map((sec) => ({ sec, rj: (() => { const x = reports.find((y) => y.id === `rr_${r.snapshotId}_${sec}_${p.infoMode}_${armHash(p.id)}` && y.valid); return x?.reportJson ? JSON.parse(x.reportJson) : null; })() }))
        .filter((x) => x.rj?.computed);
      if (arith.length) {
        line("Every name it could choose from: the shortlist and its holdings (base-case annualised return computed by code from research's inputs; one scenario, not a probability-weighted expectation):");
        line();
        line("| Company | Rank | Held | Price | Fair value | Base-case return | of which from multiple change | Downside to bear | Size cap | Research |");
        line("|---|---|---|---|---|---|---|---|---|---|");
        for (const { sec, rj } of arith.sort((a, b) => (b.rj.computed.expectedAnnualReturn ?? -9) - (a.rj.computed.expectedAnnualReturn ?? -9))) {
          const c = rj.computed;
          const ri = rj.returnInputs;
          const mult = ri && c.price && ri.ownerEarningsPerShare > 0 ? (ri.exitMultiple / (c.price / ri.ownerEarningsPerShare)) ** (1 / ri.horizonYears) - 1 : null;
          line(`| ${tk(sec)} | ${slx.includes(sec) ? slx.indexOf(sec) + 1 : "—"} | ${seenHeld.has(sec) && seenTotal ? pct(seenHeld.get(sec)! / seenTotal) : ""} | ${c.price ?? "—"} | ${rj.fairValueLow ?? "?"}–${rj.fairValueHigh ?? "?"} | ${c.expectedAnnualReturn == null ? "—" : pct(c.expectedAnnualReturn)} | ${mult == null ? "—" : pct(mult)} | ${c.downside == null ? "—" : pct(c.downside)} | ${pct(c.maxWeight, 0)} | ${rj.recommendation} |`);
        }
        line();
      }
      line("Reasoning, position by position (research view in brackets: the report's recommendation and fair value range per share):");
      line();
      for (const pos of [...doc.positions].sort((a, b) => tk(a.securityId).localeCompare(tk(b.securityId)))) {
        // The exact report this arm read: same snapshot, mode and AI config (another config's report on the same date is not it).
        const rep = reports.find((x) => x.id === `rr_${r.snapshotId}_${pos.securityId}_${p.infoMode}_${armHash(p.id)}` && x.valid);
        const fv = rep && rep.fairValueLowE4 != null && rep.fairValueHighE4 != null ? `, fair value ${(rep.fairValueLowE4 / E4).toFixed(0)}–${(rep.fairValueHighE4 / E4).toFixed(0)}` : "";
        const notes = validation.trades.find((t) => t.securityId === pos.securityId)?.notes ?? [];
        const p2 = pos as DecisionDocV2["positions"][number];
        const rj = rep?.reportJson ? JSON.parse(rep.reportJson) : null;
        const p3 = pos as typeof p2 & { computed?: { downside: number | null; maxWeight: number; ownInputs: boolean }; returnInputs?: { ownerEarningsPerShare: number; growthPerShare: number; payoutRatio: number; exitMultiple: number; horizonYears: number; basis: string } | null; differsFromResearch?: string };
        const er = p2.expectedAnnualReturn != null ? `, ${p3.computed ? "base-case return" : "expects"} ${pct(p2.expectedAnnualReturn)} a year${p3.computed ? ` (${p3.computed.ownInputs ? "its own inputs" : "research's inputs"}${p3.computed.downside != null ? `, downside ${pct(p3.computed.downside)}` : ""}, size cap ${pct(p3.computed.maxWeight, 0)})` : ""}` : "";
        const rer = rj?.expectedAnnualReturn != null ? `, expected ${pct(rj.expectedAnnualReturn)} a year` : "";
        line(`* **${tk(pos.securityId)}: ${pos.action}**${pos.targetWeight > 0 ? ` to ${pct(pos.targetWeight)}` : ""}, confidence ${pos.confidence.toFixed(2)}${er}, ${pos.agreesWithQuant ? "agrees" : "disagrees"} with the quant${rep ? ` [research: ${rep.recommendation}${fv}${rer}]` : ""}.`);
        line(`  ${pos.rationale}`);
        if (p3.returnInputs) line(`  Its own return inputs: owner earnings ${p3.returnInputs.ownerEarningsPerShare}/share, growth ${pct(p3.returnInputs.growthPerShare)}, payout ${pct(p3.returnInputs.payoutRatio, 0)}, exit ${p3.returnInputs.exitMultiple}×, ${p3.returnInputs.horizonYears} years. ${p3.differsFromResearch ?? ""}`);
        if (rj?.returnInputs && !p3.returnInputs && p3.computed) line(`  Research inputs: owner earnings ${rj.returnInputs.ownerEarningsPerShare}/share, growth ${pct(rj.returnInputs.growthPerShare)}, payout ${pct(rj.returnInputs.payoutRatio, 0)}, exit ${rj.returnInputs.exitMultiple}×, ${rj.returnInputs.horizonYears} years; bear value ${rj.bearValuePerShare ?? "none"}. ${rj.returnInputs.basis}`);
        if (p2.whatChanged) line(`  What changed since last round: ${p2.whatChanged}`);
        if (p2.deferral) line(`  Deferred until ${p2.deferral.reviewBy}, waiting for: ${p2.deferral.missingFact} (from ${p2.deferral.source})`);
        if (rj?.changeFromPrevious && !/^no (material change|previous report)/i.test(rj.changeFromPrevious)) line(`  Research change from its previous report: ${rj.changeFromPrevious}`);
        if (pos.evidence.length) line(`  Evidence: ${pos.evidence.map((e) => `${e.claim} (${e.source})`).join("; ")}`);
        if (pos.expectedBenefit) line(`  Expected benefit: ${pos.expectedBenefit}`);
        if (pos.risks) line(`  Risks: ${pos.risks}`);
        if (pos.grounds.length) line(`  Grounds: ${pos.grounds.join(", ")}`);
        if (notes.length) line(`  Validator: ${notes.join("; ")}`);
      }
      line();
      const sw = (doc as DecisionDoc & { switchDecisions?: { sell: string; buy: string; decision: string; reason: string }[] }).switchDecisions;
      if (sw?.length) {
        line("Switch candidates (computed by code) and the AI's answers:");
        line();
        for (const x of sw) line(`* ${tk(x.sell)} → ${tk(x.buy)}: **${x.decision}**. ${x.reason}`);
        line();
      }
      if (doc.thesisReviews.length) {
        line("Thesis reviews this round:");
        line();
        for (const t of doc.thesisReviews as DecisionDocV2["thesisReviews"]) {
          line(`* ${tk(t.securityId)}: **${t.status}**${t.freshEvidence === undefined ? "" : t.freshEvidence ? " (fresh evidence)" : " (no fresh evidence)"}. ${t.note}`);
          for (const c of t.conditions ?? []) line(`  - ${c.condition}: **${c.status.replace(/_/g, " ")}**. ${c.latestObservation}`);
        }
        line();
      }
    }
  }

  // ---- Deviations and the shadow book
  line("## Deviations from the quant and their outcomes");
  line();
  if (!ivs.length) line("None yet.");
  else {
    const marked = outcomes.length;
    line(`${ivs.length} deviations, of which ${repeats.size} repeat the round before (shown, left out of totals). ${marked ? `${marked} shadow-book marks so far.` : "No shadow-book marks yet: the first come 30 days after a deviation's reference session."}`);
    line();
    line("| Round | Arm | Company | Kind | Quant → AI | Conf. | Grounds | +30d | +90d | +180d |");
    line("|---|---|---|---|---|---|---|---|---|---|");
    const roundOf = new Map(rounds.map((r) => [r.id, r.asOf]));
    for (const iv of [...ivs].sort((a, b) => (roundOf.get(a.roundId) ?? "").localeCompare(roundOf.get(b.roundId) ?? "") || a.portfolioId.localeCompare(b.portfolioId) || tk(a.securityId).localeCompare(tk(b.securityId)))) {
      const cf = cfs.find((c) => c.interventionId === iv.id);
      const at = (h: number) => {
        const o = outcomes.find((x) => x.counterfactualId === cf?.id && x.horizonDays === h);
        return o ? signed(o.valueAddedGbpE4 / E4) : "—";
      };
      line(`| ${roundOf.get(iv.roundId)} | ${cell(armName(iv.portfolioId))} | ${tk(iv.securityId)} | ${iv.kind}${repeats.has(iv.id) ? " (repeat)" : ""} | ${iv.quantAction} ${gbp(iv.quantGbpE4 / E4)} → ${iv.aiAction} ${gbp(iv.aiGbpE4 / E4)} | ${iv.confidence.toFixed(2)} | ${(JSON.parse(iv.groundsJson) as string[]).join(", ")} | ${at(30)} | ${at(90)} | ${at(180)} |`);
    }
  }
  line();

  // ---- Theses
  line("## Theses");
  line();
  if (!theses.length) line("None yet.");
  for (const p of ai) {
    const mine = theses.filter((t) => t.portfolioId === p.id);
    if (!mine.length) continue;
    line(`### ${p.name}`);
    line();
    for (const t of mine.sort((a, b) => tk(a.securityId).localeCompare(tk(b.securityId)))) {
      const opened = rounds.find((r) => r.id === t.openedRoundId)?.asOf ?? "";
      const fv = t.fairValueLowE4 != null && t.fairValueHighE4 != null ? ` Fair value ${(t.fairValueLowE4 / E4).toFixed(0)}–${(t.fairValueHighE4 / E4).toFixed(0)} per share.` : "";
      line(`* **${tk(t.securityId)}**, opened ${opened}, horizon ${t.horizon}.${fv}`);
      line(`  Thesis: ${t.thesis}`);
      line(`  Against: ${t.counterThesis}`);
      const inv = JSON.parse(t.invalidationJson) as string[];
      if (inv.length) line(`  Wrong if: ${inv.join("; ")}`);
      const rv = reviews.filter((x) => x.thesisId === t.id).map((x) => ({ ...x, asOf: rounds.find((r) => r.id === x.roundId)?.asOf ?? "" })).sort((a, b) => a.asOf.localeCompare(b.asOf));
      for (const x of rv) line(`  ${x.asOf}: ${x.status}. ${x.note}`);
    }
    line();
  }

  // ---- Fills
  line("## Fills");
  line();
  if (!fills.length) line("None yet.");
  else {
    line("| Date | Portfolio | Side | Company | Shares | Fill price | FX (per £) | Costs | Net |");
    line("|---|---|---|---|---|---|---|---|---|");
    for (const { o, f } of fills) {
      const costs = (f.commissionGbpE4 + f.stampDutyGbpE4 + f.fxFeeGbpE4) / E4;
      line(`| ${f.date} | ${cell(armName(o.portfolioId))} | ${o.side} | ${tk(o.securityId)} | ${(f.qtyE6 / E6).toFixed(2)} | ${(f.priceE4 / E4).toFixed(2)} ${f.currency} | ${f.fxRate} | ${gbp(costs)} | ${gbp(f.netGbpE4 / E4)} |`);
    }
  }
  line();

  // ---- Model usage
  line("## AI usage and cost by round");
  line();
  line("Research calls write one report per company and information mode (shared by any arm that reads it); decision calls are one per AI arm. Costs are split equally among the arms that read a call.");
  line();
  line("| Round | Research calls | Research cost | Decision calls | Decision cost | Tokens in | Tokens out | Total |");
  line("|---|---|---|---|---|---|---|---|");
  for (const r of rounds) {
    const u = usage.filter((x) => x.roundId === r.id);
    if (!u.length) continue;
    const part = (purpose: string) => u.filter((x) => x.purpose === purpose);
    const cost = (xs: typeof u) => `£${(xs.reduce((a, x) => a + x.costGbpE4, 0) / E4).toFixed(2)}`;
    line(`| ${r.asOf} | ${part("research").length} | ${cost(part("research"))} | ${part("decision").length} | ${cost(part("decision"))} | ${u.reduce((a, x) => a + x.inputTokens + x.cacheReadTokens + x.cacheWriteTokens, 0).toLocaleString("en-GB")} | ${u.reduce((a, x) => a + x.outputTokens, 0).toLocaleString("en-GB")} | £${(u.reduce((a, x) => a + x.costGbpE4, 0) / E4).toFixed(2)} |`);
  }
  line();

  return out.join("\n");
}
