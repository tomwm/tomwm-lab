import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { monthToDateGbp } from "@/jobs/ai";
import { parseStoredAiConfig } from "@/ai/config";
import { repeatIds } from "@/engine/interventions";
import { cashEffect } from "@/jobs/attribution";
import { experimentView } from "./portfolios";

const E4 = 1e4;

async function names(ids: string[]) {
  if (!ids.length) return new Map<string, { ticker: string; name: string }>();
  const rows = await db
    .select({ id: s.securities.id, name: s.securities.name, ticker: s.securityIdentifiers.value })
    .from(s.securities)
    .leftJoin(s.securityIdentifiers, and(eq(s.securityIdentifiers.securityId, s.securities.id), eq(s.securityIdentifiers.scheme, "ticker")))
    .where(inArray(s.securities.id, ids));
  return new Map(rows.map((r) => [r.id, { name: r.name, ticker: r.ticker ?? r.id.replace(/^sec_/, "").toUpperCase() }]));
}

/** The triad (ARCHITECTURE §5.2): quant vs AI structured vs AI full information, with attribution and cost. */
export async function aiView(experimentId: string) {
  const exp = await experimentView(experimentId);
  if (!exp) return null;
  const ai = exp.rows.filter((r) => r.portfolio.category === "ai");
  if (!ai.length) return { exp, arms: [], interventions: [], rounds: [], budget: null };
  // An experiment may run several AI configs side by side (D17).
  const cfgs = [...new Map(ai.map((r) => parseStoredAiConfig(r.portfolio.aiConfigJson!)).map((c) => [c.id, c])).values()];
  const cfg = cfgs[0];
  const ids = ai.map((r) => r.portfolio.id);

  const cost = await db.select({ a: s.costAllocations, u: s.modelUsage }).from(s.costAllocations).innerJoin(s.modelUsage, eq(s.modelUsage.id, s.costAllocations.usageId)).where(inArray(s.costAllocations.portfolioId, ids));
  const decisions = await db.select().from(s.aiDecisions).where(inArray(s.aiDecisions.portfolioId, ids));
  const ivs = await db
    .select({ iv: s.aiInterventions, asOf: s.decisionRounds.asOf })
    .from(s.aiInterventions)
    .innerJoin(s.decisionRounds, eq(s.decisionRounds.id, s.aiInterventions.roundId))
    .where(inArray(s.aiInterventions.portfolioId, ids))
    .orderBy(desc(s.decisionRounds.asOf), asc(s.aiInterventions.securityId));
  const cfs = ivs.length ? await db.select().from(s.counterfactuals).where(inArray(s.counterfactuals.interventionId, ivs.map((x) => x.iv.id))) : [];
  const outcomes = cfs.length ? await db.select().from(s.counterfactualOutcomes).where(inArray(s.counterfactualOutcomes.counterfactualId, cfs.map((c) => c.id))) : [];
  const info = await names([...new Set(ivs.map((x) => x.iv.securityId))]);
  const roundIndex = new Map(exp.rounds.map((r, i) => [r.id, i]));
  const repeats = repeatIds(ivs.map((x) => ({ ...x.iv, roundIndex: roundIndex.get(x.iv.roundId) ?? 0 })));

  const effects = new Map(await Promise.all([...ai, ...exp.rows.filter((x) => ai.some((a) => a.portfolio.controlPortfolioId === x.portfolio.id))].map(async (r) => [r.portfolio.id, await cashEffect(db, r.portfolio.id)] as const)));
  const arms = ai.map((r) => {
    const control = exp.rows.find((x) => x.portfolio.id === r.portfolio.controlPortfolioId);
    const mine = decisions.filter((d) => d.portfolioId === r.portfolio.id);
    const costGbp = cost.filter((c) => c.a.portfolioId === r.portfolio.id).reduce((a, c) => a + c.a.costGbpE4, 0) / E4;
    const valueDiff = control ? r.value - control.value : null;
    const myIvs = ivs.filter((x) => x.iv.portfolioId === r.portfolio.id);
    return {
      ...r,
      control,
      cash: effects.get(r.portfolio.id) ?? null,
      controlCash: control ? (effects.get(control.portfolio.id) ?? null) : null,
      costGbp,
      valueDiff,
      netOfCost: valueDiff == null ? null : valueDiff - costGbp,
      rounds: { decided: mine.filter((d) => d.valid).length, held: mine.filter((d) => !d.valid && !(d.error ?? "").startsWith("skipped")).length, skipped: mine.filter((d) => (d.error ?? "").startsWith("skipped")).length },
      // [kind, new deviations, repeats of last round's]
      byKind: Object.entries(
        myIvs.reduce<Record<string, [number, number]>>((a, x) => {
          const k = (a[x.iv.kind] ??= [0, 0]);
          k[repeats.has(x.iv.id) ? 1 : 0]++;
          return a;
        }, {}),
      )
        .map(([k, [n, rep]]) => [k, n, rep] as const)
        .sort(),
      // Repeats overlap the first entry of their run, so they're left out of the totals.
      horizons: [30, 90, 180].map((h) => {
        const os = outcomes.filter((o) => o.horizonDays === h && cfs.some((c) => c.id === o.counterfactualId && !repeats.has(c.interventionId) && myIvs.some((x) => x.iv.id === c.interventionId)));
        return { h, n: os.length, total: os.reduce((a, o) => a + o.valueAddedGbpE4, 0) / E4, helped: os.filter((o) => o.valueAddedGbpE4 > 0).length, hurt: os.filter((o) => o.valueAddedGbpE4 < 0).length };
      }),
    };
  });

  const interventions = ivs.map((x) => {
    const cf = cfs.find((c) => c.interventionId === x.iv.id);
    return {
      ...x.iv,
      asOf: x.asOf,
      repeat: repeats.has(x.iv.id),
      ticker: info.get(x.iv.securityId)?.ticker ?? x.iv.securityId,
      name: info.get(x.iv.securityId)?.name ?? "",
      arm: ai.find((r) => r.portfolio.id === x.iv.portfolioId)!.portfolio,
      grounds: JSON.parse(x.iv.groundsJson) as string[],
      diffGbp: cf ? cf.diffGbpE4 / E4 : null,
      outcomes: Object.fromEntries(outcomes.filter((o) => o.counterfactualId === cf?.id).map((o) => [o.horizonDays, o.valueAddedGbpE4 / E4])) as Record<number, number>,
    };
  });

  const states = await db.select().from(s.aiRoundState).where(inArray(s.aiRoundState.roundId, exp.rounds.map((r) => r.id)));
  const usage = await db.select().from(s.modelUsage).where(inArray(s.modelUsage.roundId, exp.rounds.map((r) => r.id)));
  const rounds = exp.rounds.map((r) => {
    const u = usage.filter((x) => x.roundId === r.id);
    return {
      round: r,
      states: states.filter((x) => x.roundId === r.id).sort((a, b) => (a.aiConfigId < b.aiConfigId ? -1 : 1)),
      calls: u.length,
      tokensIn: u.reduce((a, x) => a + x.inputTokens + x.cacheReadTokens + x.cacheWriteTokens, 0),
      tokensOut: u.reduce((a, x) => a + x.outputTokens, 0),
      costGbp: u.reduce((a, x) => a + x.costGbpE4, 0) / E4,
    };
  });

  return { exp, arms, interventions, rounds, cfgs, budget: { capGbp: cfg.budget.monthlyCapGbp, spentGbp: await monthToDateGbp(db) } };
}

/** One AI portfolio's decision journal: each round's decision beside the quant recommendation. */
export async function journalView(portfolioId: string) {
  const [pf] = await db.select().from(s.portfolios).where(eq(s.portfolios.id, portfolioId));
  if (!pf || pf.category !== "ai") return null;
  const rounds = await db.select().from(s.decisionRounds).where(eq(s.decisionRounds.experimentId, pf.experimentId)).orderBy(desc(s.decisionRounds.asOf));
  const decisions = await db.select().from(s.aiDecisions).where(eq(s.aiDecisions.portfolioId, pf.id));
  const journal = await db.select().from(s.decisions).where(eq(s.decisions.portfolioId, pf.id));
  const qrecs = await db.select().from(s.quantRecommendations).where(eq(s.quantRecommendations.portfolioId, pf.id));
  const ivs = await db.select().from(s.aiInterventions).where(eq(s.aiInterventions.portfolioId, pf.id));
  const theses = await db.select().from(s.theses).where(eq(s.theses.portfolioId, pf.id));
  const reviews = theses.length ? await db.select().from(s.thesisReviews).where(inArray(s.thesisReviews.thesisId, theses.map((t) => t.id))) : [];
  const info = await names([...new Set([...journal, ...qrecs, ...ivs].map((x) => x.securityId))]);
  const label = (id: string) => info.get(id)?.ticker ?? id;

  return {
    pf,
    rounds: rounds
      .map((r) => {
        const d = decisions.find((x) => x.roundId === r.id);
        if (!d) return null;
        const doc = d.responseJson ? JSON.parse(d.responseJson) : null;
        const validation = d.validationJson ? JSON.parse(d.validationJson) : { trades: [], rejected: [] };
        const secs = [...new Set([...qrecs.filter((q) => q.roundId === r.id).map((q) => q.securityId), ...(doc?.positions ?? []).map((p: { securityId: string }) => p.securityId), ...journal.filter((j) => j.roundId === r.id).map((j) => j.securityId)])].sort((a, b) => label(a).localeCompare(label(b)));
        const rows = secs.map((sec) => {
          const q = qrecs.find((x) => x.roundId === r.id && x.securityId === sec);
          const p = doc?.positions.find((x: { securityId: string }) => x.securityId === sec) ?? null;
          const j = journal.find((x) => x.roundId === r.id && x.securityId === sec);
          const iv = ivs.find((x) => x.roundId === r.id && x.securityId === sec);
          const rej = validation.rejected.find((x: { securityId: string }) => x.securityId === sec);
          return { sec, ticker: label(sec), name: info.get(sec)?.name ?? "", quant: q ? { action: q.action, gbp: q.estimateGbpE4 / E4, rules: q.reasons } : null, ai: p, executed: j ? { action: j.action, gbp: j.estimateGbpE4 / E4, notes: JSON.parse(j.detailJson).validation as string[] } : null, intervention: iv?.kind ?? null, rejected: rej?.reason ?? null };
        });
        const roundTheses = theses.filter((t) => t.openedRoundId === r.id);
        const roundReviews = reviews.filter((v) => v.roundId === r.id).map((v) => ({ ...v, ticker: label(theses.find((t) => t.id === v.thesisId)!.securityId) }));
        return { round: r, decision: d, overview: doc?.overview ?? null, rows, opened: roundTheses.map((t) => ({ ...t, ticker: label(t.securityId) })), reviews: roundReviews };
      })
      .filter((x): x is NonNullable<typeof x> => !!x),
  };
}
