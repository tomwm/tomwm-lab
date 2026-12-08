// Portfolio operations (Phase 3): experiments, weekly decision rounds, and
// the daily processing that fills orders, posts corporate actions and
// interest, and values every portfolio. Everything written here is
// append-only except portfolio_values, which is derived and rebuildable.
//
// Daily order of events for a portfolio:
//   1. interest on the previous day's closing cash (SONIA, actual/365)
//   2. splits with ex-date today adjust quantity, never cash
//   3. orders due today fill at the open: sells first, then buys by rank
//   4. dividends with ex-date today: entitlement is the quantity held at
//      the previous close (after today's split), credited the same day
//   5. delistings cash out at the last close
//   6. value at today's close

import { and, asc, desc, eq, inArray, lt, lte, sql, type SQL } from "drizzle-orm";
import type { DB } from "@/db/client";
import * as s from "@/db/schema";
import { calendarFor, isSession, nextSession, type Calendar } from "@/engine/calendar";
import { DEFAULT_COSTS, dailyInterest, dividendCash, execute, type ExecutionCosts, type Market, type OrderRequest } from "@/engine/execution";
import { StrategyConfig } from "@/engine/strategy/config";
import { screenInputs } from "@/engine/strategy/load";
import { rankUniverse, type Ranking } from "@/engine/strategy/rank";
import { recommend, type Holding } from "@/engine/strategy/recommend";
import { aiArmName, quantArmName, aiConfigsFor, loadAiConfig, storeAiConfig } from "@/ai/config";
import { BENCHMARK_ETFS, insertIgnore, latestUniverseVersion } from "./common";
import { buildSnapshotJob, ENGINE_VERSION } from "./snapshot";

const E4 = 1e4;
const E6 = 1e6;
const toE4 = (x: number) => Math.round(x * E4);
const toE6 = (x: number) => Math.round(x * E6);
const addDay = (d: string, n = 1) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const isFriday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay() === 5;

// ---------------------------------------------------------------- experiments

export async function createExperiment(
  db: DB,
  opts: { id: string; name: string; kind: "live" | "dry_run"; startDate: string; strategies: string[]; capitalGbp?: number; costs?: ExecutionCosts; ai?: boolean | string | string[] },
): Promise<string> {
  if (!isFriday(opts.startDate)) throw new Error("An experiment starts on a Friday: its first weekly round");
  const [existing] = await db.select().from(s.experiments).where(eq(s.experiments.id, opts.id));
  if (existing) return `${opts.id} already exists`;
  for (const id of opts.strategies) {
    const [sv] = await db.select().from(s.strategyVersions).where(eq(s.strategyVersions.id, id));
    if (!sv) throw new Error(`${id} is not frozen`);
  }
  const capital = toE4(opts.capitalGbp ?? 100_000);
  await db.insert(s.experiments).values({ id: opts.id, name: opts.name, kind: opts.kind, startDate: opts.startDate, costsJson: JSON.stringify(opts.costs ?? DEFAULT_COSTS) });
  const pfs: (typeof s.portfolios.$inferInsert)[] = [
    ...opts.strategies.map((id) => ({ id: `pf_${opts.id}_${id.replace("@", "-v")}`, experimentId: opts.id, name: quantArmName(id), category: "quant" as const, strategyVersionId: id, startingCapitalE4: capital })),
    ...BENCHMARK_ETFS.map((b) => ({ id: `pf_${opts.id}_${b.yahoo.split(".")[0].toLowerCase()}`, experimentId: opts.id, name: `${b.yahoo.split(".")[0]} benchmark`, category: "passive" as const, benchmarkSecurityId: b.id, startingCapitalE4: capital })),
    { id: `pf_${opts.id}_cash`, experimentId: opts.id, name: "Cash (SONIA)", category: "passive" as const, startingCapitalE4: capital },
  ];
  // AI arms: for each quant strategy, every AI config that names it as its
  // control, once per information mode (the triad, ARCHITECTURE §5.2).
  if (opts.ai) {
    for (const sid of opts.strategies) {
      // Name the configs (--ai=buffett-ai@5,buffett-ai@6), or leave it to the only one there is.
      const all = aiConfigsFor(sid);
      if (!all.length) throw new Error(`No AI config in src/strategies/ai has control ${sid}`);
      const named = typeof opts.ai === "string" ? opts.ai.split(",").map((x) => x.trim()).filter(Boolean) : Array.isArray(opts.ai) ? opts.ai : null;
      for (const id of named ?? []) if (!all.includes(id)) throw new Error(`${id} isn't an AI config with control ${sid} (have ${all.join(", ")})`);
      if (!named && all.length > 1) throw new Error(`Several AI configs have control ${sid}: name them with --ai=<id>[,<id>] (${all.join(", ")})`);
      const configs = named ?? all;
      for (const aid of configs) {
        const cfg = loadAiConfig(aid);
        for (const mode of ["structured", "full"] as const) {
          pfs.push({
            id: `pf_${opts.id}_${aid.replace("@", "-v")}-${mode}`, experimentId: opts.id, name: aiArmName(aid, mode),
            category: "ai", strategyVersionId: sid, startingCapitalE4: capital, infoMode: mode, controlPortfolioId: `pf_${opts.id}_${sid.replace("@", "-v")}`, aiConfigJson: storeAiConfig(cfg),
          });
        }
      }
    }
  }
  await db.insert(s.portfolios).values(pfs);
  await insertIgnore(db, s.cashLedger, pfs.map((p) => ({ id: `cl_${p.id}_deposit_start`, portfolioId: p.id!, date: opts.startDate, kind: "deposit" as const, amountGbpE4: capital, currency: "GBP", refId: "start" })));
  return `${opts.id}: ${pfs.length} portfolios, £${(capital / E4).toLocaleString("en-GB")} each, first round ${opts.startDate}`;
}

// ---------------------------------------------------------------- market data helpers

type SecInfo = { id: string; currency: string; kind: string; exchangeId: string | null; sector: string | null; cal: Calendar };
const secCache = new Map<string, SecInfo>();
export async function secInfo(db: DB, id: string): Promise<SecInfo> {
  if (!secCache.has(id)) {
    const [r] = await db
      .select({ id: s.securities.id, currency: s.securities.currency, kind: s.securities.kind, exchangeId: s.securities.exchangeId, sector: s.companies.sector })
      .from(s.securities)
      .leftJoin(s.companies, eq(s.companies.id, s.securities.companyId))
      .where(eq(s.securities.id, id));
    if (!r) throw new Error(`Unknown security ${id}`);
    secCache.set(id, { ...r, cal: calendarFor(r.exchangeId) });
  }
  return secCache.get(id)!;
}

const bars = (db: DB, id: string, ...cond: SQL[]) =>
  db
    .select({ date: s.priceBars.date, open: s.priceBars.openE4, close: s.priceBars.closeE4, volume: s.priceBars.volume })
    .from(s.priceBars)
    .where(and(eq(s.priceBars.securityId, id), eq(s.priceBars.source, "yahoo"), ...cond));

export async function barOn(db: DB, id: string, date: string) {
  const [b] = await bars(db, id, eq(s.priceBars.date, date));
  return b ?? null;
}

export async function lastCloseBefore(db: DB, id: string, date: string, inclusive: boolean) {
  const [b] = await bars(db, id, inclusive ? lte(s.priceBars.date, date) : lt(s.priceBars.date, date), sql`${s.priceBars.closeE4} is not null`)
    .orderBy(desc(s.priceBars.date))
    .limit(1);
  return b ? { date: b.date, close: b.close! / E4 } : null;
}

async function advLocal(db: DB, id: string, before: string): Promise<number | null> {
  const rows = await bars(db, id, lt(s.priceBars.date, before)).orderBy(desc(s.priceBars.date)).limit(20);
  const vals = rows.filter((r) => r.close != null && r.volume != null).map((r) => (r.close! / E4) * r.volume!);
  return vals.length >= 10 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

/** Local currency units per GBP on a date (latest published on or before). */
export async function fxOn(db: DB, currency: string, date: string): Promise<number | null> {
  if (currency === "GBP") return 1;
  const [r] = await db.select().from(s.fxRates).where(and(eq(s.fxRates.base, "GBP"), eq(s.fxRates.quote, currency), lte(s.fxRates.date, date))).orderBy(desc(s.fxRates.date)).limit(1);
  return r?.rate ?? null;
}

async function soniaBefore(db: DB, date: string): Promise<number | null> {
  const [r] = await db.select().from(s.interestRates).where(and(eq(s.interestRates.series, "SONIA"), lt(s.interestRates.date, date))).orderBy(desc(s.interestRates.date)).limit(1);
  return r?.ratePct ?? null;
}

async function actionsOn(db: DB, ids: string[], date: string) {
  if (!ids.length) return [];
  return db.select().from(s.corporateActions).where(and(inArray(s.corporateActions.securityId, ids), eq(s.corporateActions.exDate, date)));
}

// ---------------------------------------------------------------- ledgers

export async function cashAt(db: DB, pf: string, date: string, inclusive = true): Promise<number> {
  const [r] = await db
    .select({ v: sql<number>`coalesce(sum(${s.cashLedger.amountGbpE4}), 0)` })
    .from(s.cashLedger)
    .where(and(eq(s.cashLedger.portfolioId, pf), inclusive ? lte(s.cashLedger.date, date) : lt(s.cashLedger.date, date)));
  return Number(r.v);
}

/** Quantities in e6 by security; ledger rows with date < `date`, plus rows on `date` of the given kinds. */
export async function positionsAt(db: DB, pf: string, date: string, sameDayKinds: ("trade" | "split" | "delisting")[] = ["trade", "split", "delisting"]): Promise<Map<string, number>> {
  const rows = await db.select().from(s.positionLedger).where(and(eq(s.positionLedger.portfolioId, pf), lte(s.positionLedger.date, date)));
  const out = new Map<string, number>();
  for (const r of rows) {
    if (r.date === date && !sameDayKinds.includes(r.kind)) continue;
    out.set(r.securityId, (out.get(r.securityId) ?? 0) + r.qtyDeltaE6);
  }
  for (const [k, v] of out) if (v === 0) out.delete(k);
  return out;
}

// ---------------------------------------------------------------- daily processing

export async function processDay(db: DB, pf: typeof s.portfolios.$inferSelect, date: string, costs: ExecutionCosts, startDate: string) {
  // 1. Interest on yesterday's closing cash.
  if (date > startDate) {
    const rate = await soniaBefore(db, date);
    const cash = (await cashAt(db, pf.id, date, false)) / E4;
    const interest = rate == null ? 0 : dailyInterest(cash, rate);
    if (interest > 0) await insertIgnore(db, s.cashLedger, [{ id: `cl_${pf.id}_interest_${date}`, portfolioId: pf.id, date, kind: "interest", amountGbpE4: toE4(interest), currency: "GBP", refId: `SONIA ${rate}` }]);
  }

  // 2. Splits.
  const heldBefore = await positionsAt(db, pf.id, date, []);
  for (const a of await actionsOn(db, [...heldBefore.keys()], date)) {
    if (a.kind !== "split" || !a.ratioNum || !a.ratioDen) continue;
    const qty = heldBefore.get(a.securityId)!;
    const delta = Math.floor((qty * a.ratioNum) / a.ratioDen) - qty;
    await insertIgnore(db, s.positionLedger, [{ id: `pl_${pf.id}_split_${a.id}`, portfolioId: pf.id, securityId: a.securityId, date, qtyDeltaE6: delta, kind: "split", refId: a.id }]);
  }

  // 3. Orders due.
  await fillOrders(db, pf, date, costs);

  // 4. Dividends on what was held at the previous close (after today's split).
  const entitled = await positionsAt(db, pf.id, date, ["split"]);
  for (const a of await actionsOn(db, [...entitled.keys()], date)) {
    if (a.kind !== "dividend" || a.amountE4 == null) continue;
    const sec = await secInfo(db, a.securityId);
    const currency = a.currency ?? sec.currency;
    const fx = await fxOn(db, currency, date);
    if (fx == null) throw new Error(`No ${currency} rate for a dividend on ${date}`);
    const rate = currency === "USD" ? costs.usWithholdingRate : 0;
    const d = dividendCash(entitled.get(a.securityId)! / E6, a.amountE4 / E4, fx, rate);
    const rows: (typeof s.cashLedger.$inferInsert)[] = [{ id: `cl_${pf.id}_dividend_${a.id}`, portfolioId: pf.id, date, kind: "dividend", amountGbpE4: toE4(d.grossGbp), currency, amountLocalE4: toE4(d.grossLocal), fxRate: fx, refId: a.id }];
    if (d.withheldLocal > 0) rows.push({ id: `cl_${pf.id}_withholding_${a.id}`, portfolioId: pf.id, date, kind: "withholding", amountGbpE4: -toE4(d.withheldGbp), currency, amountLocalE4: -toE4(d.withheldLocal), fxRate: fx, refId: a.id });
    await insertIgnore(db, s.cashLedger, rows);
  }

  // 5. Delistings: cash out at the last close.
  const held = await positionsAt(db, pf.id, date);
  for (const a of await actionsOn(db, [...held.keys()], date)) {
    if (a.kind !== "delisting") continue;
    const sec = await secInfo(db, a.securityId);
    const last = await lastCloseBefore(db, a.securityId, date, true);
    const fx = await fxOn(db, sec.currency, date);
    const qty = held.get(a.securityId)!;
    const gbp = last && fx ? Math.floor(((qty / E6) * last.close * E4) / fx) : 0;
    await db.batch([
      db.insert(s.positionLedger).values({ id: `pl_${pf.id}_delisting_${a.id}`, portfolioId: pf.id, securityId: a.securityId, date, qtyDeltaE6: -qty, kind: "delisting", gbpE4: -gbp, refId: a.id }).onConflictDoNothing(),
      db.insert(s.cashLedger).values({ id: `cl_${pf.id}_delisting_${a.id}`, portfolioId: pf.id, date, kind: "delisting", amountGbpE4: gbp, currency: sec.currency, fxRate: fx, refId: a.id }).onConflictDoNothing(),
    ]);
  }

  // 6. Value at the close.
  await valuePortfolio(db, pf.id, date);
}

async function fillOrders(db: DB, pf: typeof s.portfolios.$inferSelect, date: string, costs: ExecutionCosts) {
  const due = await db.select().from(s.orders).where(and(eq(s.orders.portfolioId, pf.id), lte(s.orders.executeOn, date))).orderBy(asc(s.orders.id));
  if (!due.length) return;
  const ids = due.map((o) => o.id);
  const events = await db.select().from(s.orderEvents).where(inArray(s.orderEvents.orderId, ids));
  const filled = new Set((await db.select({ id: s.fills.orderId }).from(s.fills).where(inArray(s.fills.orderId, ids))).map((r) => r.id));
  const ranks = new Map((await db.select({ id: s.decisions.id, detail: s.decisions.detailJson }).from(s.decisions).where(inArray(s.decisions.id, due.map((o) => o.decisionId ?? "")))).map((d) => [d.id, (JSON.parse(d.detail).rank as number | null) ?? 9999]));
  const open = due.filter((o) => !filled.has(o.id) && !events.some((e) => e.orderId === o.id && (e.status === "cancelled" || e.date === date)));
  open.sort((a, b) => (a.side !== b.side ? (a.side === "sell" ? -1 : 1) : (ranks.get(a.decisionId ?? "") ?? 9999) - (ranks.get(b.decisionId ?? "") ?? 9999) || (a.id < b.id ? -1 : 1)));

  let cash = (await cashAt(db, pf.id, date)) / E4;
  const positions = await positionsAt(db, pf.id, date);
  for (const o of open) {
    const sec = await secInfo(db, o.securityId);
    if (!isSession(sec.cal, date)) continue;
    const deferrals = events.filter((e) => e.orderId === o.id && e.status === "deferred").length;
    const event = (status: "deferred" | "filled" | "cancelled", reason: string | null) => db.insert(s.orderEvents).values({ id: `oe_${o.id}_${date}`, orderId: o.id, date, status, reason });

    let request: OrderRequest;
    const held = (positions.get(o.securityId) ?? 0) / E6;
    if (o.side === "buy") {
      const budget = Math.min(o.targetGbpE4! / E4, cash);
      if (budget < costs.minTradeGbp) {
        await event("cancelled", `cash £${cash.toFixed(2)} below the £${costs.minTradeGbp} minimum trade`);
        continue;
      }
      request = { side: "buy", budgetGbp: budget };
    } else {
      if (held <= 0) {
        await event("cancelled", "nothing held");
        continue;
      }
      request = o.qtyE6 == null && o.targetGbpE4 != null ? { side: "sell", grossGbp: o.targetGbpE4 / E4, held } : { side: "sell", qty: held };
    }

    const bar = await barOn(db, o.securityId, date);
    const prev = await lastCloseBefore(db, o.securityId, date, false);
    const split = (await actionsOn(db, [o.securityId], date)).some((a) => a.kind === "split");
    const market: Market = {
      date,
      bar: bar ? { date: bar.date, open: bar.open == null ? null : bar.open / E4 } : null,
      prevClose: prev?.close ?? null,
      splitToday: split,
      advLocal: await advLocal(db, o.securityId, date),
      fx: await fxOn(db, sec.currency, date),
      currency: sec.currency,
      ukEquity: sec.currency === "GBP" && sec.kind === "equity",
    };
    const r = execute(request, market, costs);
    if (!r.ok) {
      await event(deferrals ? "cancelled" : "deferred", deferrals ? `${r.reason} (second session; cancelled)` : r.reason);
      continue;
    }
    const f = r.fill;
    const qtyE6 = toE6(f.qty);
    const netE4 = toE4(f.netGbp);
    await db.batch([
      db.insert(s.fills).values({
        orderId: o.id, date, currency: sec.currency, openE4: toE4(f.open), priceE4: toE4(f.price), qtyE6, grossLocalE4: toE4(f.grossLocal), fxRate: f.fx, grossGbpE4: toE4(f.grossGbp),
        spreadBp: f.spreadBp, slippageBp: f.slippageBp, commissionGbpE4: toE4(f.commissionGbp), stampDutyGbpE4: toE4(f.stampDutyGbp), fxFeeGbpE4: toE4(f.fxFeeGbp), netGbpE4: netE4, liquidityCut: f.liquidityCut,
      }),
      event("filled", f.liquidityCut ? "cut to 1% of 20-day traded value" : null),
      db.insert(s.cashLedger).values({ id: `cl_${pf.id}_trade_${o.id}`, portfolioId: pf.id, date, kind: "trade", amountGbpE4: netE4, currency: sec.currency, amountLocalE4: toE4(o.side === "buy" ? -f.grossLocal : f.grossLocal), fxRate: f.fx, refId: o.id }),
      db.insert(s.positionLedger).values({ id: `pl_${pf.id}_trade_${o.id}`, portfolioId: pf.id, securityId: o.securityId, date, qtyDeltaE6: o.side === "buy" ? qtyE6 : -qtyE6, kind: "trade", gbpE4: -netE4, refId: o.id }),
    ]);
    cash += f.netGbp;
    positions.set(o.securityId, (positions.get(o.securityId) ?? 0) + (o.side === "buy" ? qtyE6 : -qtyE6));
  }
}

export type HoldingValue = { securityId: string; qtyE6: number; price: number; priceDate: string; fx: number; valueGbpE4: number };

/** Values a portfolio at the close from its ledgers alone; pure apart from price lookups. */
export async function computeValue(db: DB, pfId: string, date: string) {
  const cash = await cashAt(db, pfId, date);
  const holdings: HoldingValue[] = [];
  let stale = false;
  for (const [id, qty] of [...(await positionsAt(db, pfId, date))].sort()) {
    const sec = await secInfo(db, id);
    const last = await lastCloseBefore(db, id, date, true);
    const fx = await fxOn(db, sec.currency, date);
    if (!last || fx == null) throw new Error(`No price or FX to value ${id} on ${date}`);
    if (last.date < date && isSession(sec.cal, date)) stale = true;
    holdings.push({ securityId: id, qtyE6: qty, price: last.close, priceDate: last.date, fx, valueGbpE4: Math.round(((qty / E6) * last.close * E4) / fx) });
  }
  const holdingsE4 = holdings.reduce((a, h) => a + h.valueGbpE4, 0);
  return { cash, holdings, holdingsE4, total: cash + holdingsE4, stale };
}

export async function valuePortfolio(db: DB, pfId: string, date: string) {
  const v = await computeValue(db, pfId, date);
  const row = { portfolioId: pfId, date, cashGbpE4: v.cash, holdingsGbpE4: v.holdingsE4, totalGbpE4: v.total, holdingsJson: JSON.stringify(v.holdings), stale: v.stale };
  await db.insert(s.portfolioValues).values(row).onConflictDoUpdate({ target: [s.portfolioValues.portfolioId, s.portfolioValues.date], set: row });
}

// ---------------------------------------------------------------- weekly round

/** A strategy's frozen config and its ranking of the round's snapshot, built once per round. */
export type StrategyRanking = { cfg: StrategyConfig; ranking: Ranking; metrics: Map<string, Record<string, number | null>>; snapshotId: string };
export async function strategyRanking(db: DB, strategyVersionId: string, asOf: string, cache?: Map<string, StrategyRanking>): Promise<StrategyRanking> {
  if (cache?.has(strategyVersionId)) return cache.get(strategyVersionId)!;
  const [sv] = await db.select().from(s.strategyVersions).where(eq(s.strategyVersions.id, strategyVersionId));
  const cfg = StrategyConfig.parse(JSON.parse(sv.configJson));
  if (cfg.engineVersion !== ENGINE_VERSION) throw new Error(`${sv.id} needs engine v${cfg.engineVersion}, this code is v${ENGINE_VERSION}`);
  const snapshotId = `snap_${(await latestUniverseVersion(db))!.id}_${asOf}_e${ENGINE_VERSION}`;
  const [snap] = await db.select().from(s.marketSnapshots).where(eq(s.marketSnapshots.id, snapshotId));
  if (!snap) await buildSnapshotJob(db, asOf);
  const inputs = await screenInputs(db, snapshotId);
  const ranking = rankUniverse(inputs, cfg);
  const metrics = new Map(inputs.map((i) => [i.securityId, i.metrics]));
  const out = { cfg, ranking, metrics, snapshotId };
  cache?.set(strategyVersionId, out);
  return out;
}

export async function runRound(db: DB, exp: typeof s.experiments.$inferSelect, asOf: string): Promise<string> {
  const roundId = `round_${exp.id}_${asOf}`;
  const [existing] = await db.select().from(s.decisionRounds).where(eq(s.decisionRounds.id, roundId));
  if (existing) return `${roundId} already run`;
  const pfs = await db.select().from(s.portfolios).where(eq(s.portfolios.experimentId, exp.id)).orderBy(asc(s.portfolios.id));
  const prevRounds = await db.select().from(s.decisionRounds).where(and(eq(s.decisionRounds.experimentId, exp.id), lt(s.decisionRounds.asOf, asOf))).orderBy(asc(s.decisionRounds.asOf));
  const initialBuild = prevRounds.length === 0;
  const costs: ExecutionCosts = JSON.parse(exp.costsJson);
  const executeOn = nextSession("US", asOf);

  const decisionsOut: (typeof s.decisions.$inferInsert)[] = [];
  const qrecsOut: (typeof s.quantRecommendations.$inferInsert)[] = [];
  const rankings = new Map<string, StrategyRanking>();
  const ordersOut: (typeof s.orders.$inferInsert)[] = [];
  const summary: Record<string, unknown> = {};
  let snapshotId: string | null = null;

  for (const pf of pfs) {
    const [val] = await db.select().from(s.portfolioValues).where(and(eq(s.portfolioValues.portfolioId, pf.id), eq(s.portfolioValues.date, asOf)));
    if (!val) throw new Error(`${pf.id} has no valuation for ${asOf}; process the day first`);
    const values: HoldingValue[] = JSON.parse(val.holdingsJson);

    if (pf.category === "passive") {
      if (pf.benchmarkSecurityId && values.length === 0 && val.cashGbpE4 >= costs.minTradeGbp * E4) {
        const sec = await secInfo(db, pf.benchmarkSecurityId);
        const decId = `dec_${roundId}_${pf.id}_${sec.id}`;
        decisionsOut.push({ id: decId, roundId, portfolioId: pf.id, securityId: sec.id, action: "buy", reasons: "P_initial", estimateGbpE4: val.cashGbpE4, detailJson: JSON.stringify({ rank: null }) });
        ordersOut.push({ id: `ord_${roundId}_${pf.id}_${sec.id}_buy`, roundId, portfolioId: pf.id, securityId: sec.id, decisionId: decId, side: "buy", targetGbpE4: val.cashGbpE4, executeOn: nextSession(sec.cal, asOf) });
      }
      continue;
    }

    // Quant and AI books: frozen config → snapshot → ranking (once per
    // strategy, shared by every book) → recommendation for this book.
    const { cfg, ranking, metrics, snapshotId: snapId } = await strategyRanking(db, pf.strategyVersionId!, asOf, rankings);
    snapshotId = snapId;

    // Book state: rounds held and out-of-band counts come from the journal
    // (the quant book) or the record of quant_rec[A] (an AI book).
    const prevDecisions: { securityId: string; detailJson: string }[] = !prevRounds.length
      ? []
      : pf.category === "ai"
        ? await db.select().from(s.quantRecommendations).where(and(eq(s.quantRecommendations.portfolioId, pf.id), eq(s.quantRecommendations.roundId, prevRounds.at(-1)!.id)))
        : await db.select().from(s.decisions).where(and(eq(s.decisions.portfolioId, pf.id), eq(s.decisions.roundId, prevRounds.at(-1)!.id)));
    const holdings: Holding[] = [];
    for (const h of values) {
      const firstBuy = await db.select({ date: s.positionLedger.date }).from(s.positionLedger).where(and(eq(s.positionLedger.portfolioId, pf.id), eq(s.positionLedger.securityId, h.securityId))).orderBy(asc(s.positionLedger.date)).limit(1);
      const opened = firstBuy[0]?.date ?? asOf;
      const prev = prevDecisions.find((d) => d.securityId === h.securityId);
      holdings.push({
        securityId: h.securityId,
        sector: (await secInfo(db, h.securityId)).sector,
        valueGbp: h.valueGbpE4 / E4,
        roundsHeld: prevRounds.filter((r) => r.asOf > opened).length + 1,
        roundsOutOfBand: prev ? (JSON.parse(prev.detailJson).outOfBand ?? 0) : 0,
      });
    }
    const rec = recommend(cfg, ranking.rows, metrics, { holdings, cashGbp: val.cashGbpE4 / E4, initialBuild });
    if (pf.category === "ai") {
      // quant_rec[A]: the baseline the AI accepts, modifies or rejects. Its
      // orders come from the AI stage, after the round is recorded.
      for (const a of rec.actions) {
        qrecsOut.push({
          id: `qr_${roundId}_${pf.id}_${a.securityId}`, roundId, portfolioId: pf.id, securityId: a.securityId, action: a.kind, reasons: a.reasons.join(","), estimateGbpE4: toE4(a.tradeGbp),
          detailJson: JSON.stringify({ rank: a.rank, holdRank: a.holdRank, outOfBand: rec.roundsOutOfBand[a.securityId] ?? 0 }),
        });
      }
      summary[pf.id] = { rankingHash: ranking.hash, quantRecs: rec.actions.length, skipped: rec.skipped, estimatedCashGbp: rec.estimatedCashGbp, initialBuild };
      continue;
    }
    for (const a of rec.actions) {
      const decId = `dec_${roundId}_${pf.id}_${a.securityId}`;
      const m = metrics.get(a.securityId) ?? {};
      decisionsOut.push({
        id: decId, roundId, portfolioId: pf.id, securityId: a.securityId, action: a.kind, reasons: a.reasons.join(","), estimateGbpE4: toE4(a.tradeGbp),
        detailJson: JSON.stringify({
          rank: a.rank, holdRank: a.holdRank, outOfBand: rec.roundsOutOfBand[a.securityId] ?? 0,
          score: ranking.rows.find((r) => r.securityId === a.securityId)?.totalScore ?? null,
          price: m.price ?? null, dcf: [m.dcf_value_pessimistic ?? null, m.dcf_value_base ?? null, m.dcf_value_optimistic ?? null], marginOfSafety: m.margin_of_safety ?? null,
        }),
      });
      if (a.kind === "hold") continue;
      const sec = await secInfo(db, a.securityId);
      const side = a.kind === "buy" ? "buy" : "sell";
      ordersOut.push({
        id: `ord_${roundId}_${pf.id}_${a.securityId}_${side}`, roundId, portfolioId: pf.id, securityId: a.securityId, decisionId: decId, side,
        targetGbpE4: a.kind === "sell" ? null : toE4(Math.abs(a.tradeGbp)), qtyE6: null, executeOn: nextSession(sec.cal, asOf),
      });
    }
    summary[pf.id] = { rankingHash: ranking.hash, eligible: ranking.rows.filter((r) => r.eligible).length, skipped: rec.skipped, estimatedCashGbp: rec.estimatedCashGbp, initialBuild };
  }

  await db.insert(s.decisionRounds).values({ id: roundId, experimentId: exp.id, asOf, snapshotId, executeOn, summaryJson: JSON.stringify(summary) });
  await insertIgnore(db, s.decisions, decisionsOut);
  await insertIgnore(db, s.orders, ordersOut);
  await insertIgnore(db, s.quantRecommendations, qrecsOut);
  const n = (k: string) => decisionsOut.filter((d) => d.action === k).length;
  return `${roundId}: ${n("buy")} buys, ${n("sell")} sells, ${n("trim")} trims, ${n("hold")} holds → fill ${executeOn}`;
}

// ---------------------------------------------------------------- the loop

/** Last date with prices for the whole universe (the newest complete session). */
async function lastPriceDate(db: DB): Promise<string> {
  const [r] = await db.select({ d: sql<string>`max(${s.priceBars.date})` }).from(s.priceBars).where(eq(s.priceBars.securityId, "sec_aapl"));
  return r.d;
}

/**
 * Advances an experiment day by day up to `to` (default: the last price
 * date): process each day, then run the weekly round on Fridays. Safe to
 * rerun: every write is keyed, rounds are run once, and days already
 * processed are processed again identically.
 */
export async function advanceExperiment(db: DB, experimentId: string, to?: string, log: (m: string) => void = console.log, ai: import("./ai").AiRunOptions = {}): Promise<string> {
  const [exp] = await db.select().from(s.experiments).where(eq(s.experiments.id, experimentId));
  if (!exp) throw new Error(`No experiment ${experimentId}`);
  const costs: ExecutionCosts = JSON.parse(exp.costsJson);
  const end = [to ?? "9999-12-31", await lastPriceDate(db)].sort()[0];
  const pfs = await db.select().from(s.portfolios).where(eq(s.portfolios.experimentId, exp.id)).orderBy(asc(s.portfolios.id));
  const [done] = await db.select({ d: sql<string | null>`max(${s.portfolioValues.date})` }).from(s.portfolioValues).where(inArray(s.portfolioValues.portfolioId, pfs.map((p) => p.id)));
  // Restart on the last processed day: reprocessing is idempotent, and it
  // picks up a round that failed after its day was valued.
  let date = done.d ?? exp.startDate;
  let days = 0;
  for (; date <= end; date = addDay(date)) {
    for (const pf of pfs) await processDay(db, pf, date, costs, exp.startDate);
    if (isFriday(date) && date >= exp.startDate) {
      log(await runRound(db, exp, date));
      if (pfs.some((p) => p.category === "ai")) {
        // Imported here: the AI stage builds on this module's helpers.
        const { aiStage } = await import("./ai");
        const r = await aiStage(db, exp, `round_${exp.id}_${date}`, { log, ...ai });
        log(r.message);
        // Monday's fills need the AI's orders: stop here until the batch is back.
        if (r.status === "waiting") return `${experimentId}: paused at ${date} for the AI batch; run advance again to collect it`;
      }
    }
    days++;
  }
  if (pfs.some((p) => p.category === "ai")) {
    const { evaluateCounterfactuals } = await import("./ai");
    const n = await evaluateCounterfactuals(db, exp.id, end);
    if (n) log(`${n} counterfactual outcomes marked to market`);
  }
  return `${experimentId}: processed ${days} days to ${end}`;
}

/** Rebuilds every stored valuation from the ledgers and checks it matches (SPEC §29). */
export async function reconcileExperiment(db: DB, experimentId: string): Promise<string> {
  const pfs = await db.select().from(s.portfolios).where(eq(s.portfolios.experimentId, experimentId));
  let checked = 0;
  const bad: string[] = [];
  for (const pf of pfs) {
    const vals = await db.select().from(s.portfolioValues).where(eq(s.portfolioValues.portfolioId, pf.id));
    for (const v of vals) {
      const r = await computeValue(db, pf.id, v.date);
      checked++;
      if (r.total !== v.totalGbpE4 || r.cash !== v.cashGbpE4) bad.push(`${pf.id} ${v.date}: stored ${v.totalGbpE4}, replay ${r.total}`);
      if (r.cash < 0) bad.push(`${pf.id} ${v.date}: negative cash`);
    }
  }
  if (bad.length) throw new Error(`Reconciliation failed for ${bad.length} of ${checked} valuations:\n${bad.slice(0, 10).join("\n")}`);
  return `${experimentId}: ${checked} daily valuations replayed from the ledgers, all match, cash never negative`;
}

