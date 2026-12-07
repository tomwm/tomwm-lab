import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { isSession } from "@/engine/calendar";
import { concentration, dailyReturns, maxDrawdown, riskMeasures, twr, type ValuePoint } from "@/engine/performance";

const E4 = 1e4;
const E6 = 1e6;

export async function experimentsList() {
  return db.select().from(s.experiments).orderBy(desc(s.experiments.createdAt));
}

/** Daily values on US trading days (weekends and holidays carry no new prices). */
async function series(portfolioId: string): Promise<ValuePoint[]> {
  const rows = await db.select({ date: s.portfolioValues.date, total: s.portfolioValues.totalGbpE4 }).from(s.portfolioValues).where(eq(s.portfolioValues.portfolioId, portfolioId)).orderBy(asc(s.portfolioValues.date));
  return rows.filter((r, i) => i === 0 || isSession("US", r.date)).map((r) => ({ date: r.date, total: r.total / E4 }));
}

export async function experimentView(experimentId: string) {
  const [exp] = await db.select().from(s.experiments).where(eq(s.experiments.id, experimentId));
  if (!exp) return null;
  const pfs = await db.select().from(s.portfolios).where(eq(s.portfolios.experimentId, experimentId)).orderBy(asc(s.portfolios.id));
  const all = new Map(await Promise.all(pfs.map(async (p) => [p.id, await series(p.id)] as const)));
  const cashPf = pfs.find((p) => p.category === "passive" && !p.benchmarkSecurityId);
  const vuagPf = pfs.find((p) => p.benchmarkSecurityId === "sec_vuag_l");
  const rf = cashPf ? dailyReturns(all.get(cashPf.id)!) : [];
  const bench = vuagPf ? dailyReturns(all.get(vuagPf.id)!) : [];
  const rounds = await db.select().from(s.decisionRounds).where(eq(s.decisionRounds.experimentId, experimentId)).orderBy(asc(s.decisionRounds.asOf));
  const rows = pfs.map((p) => {
    const ser = all.get(p.id)!;
    const rets = dailyReturns(ser);
    return {
      portfolio: p,
      start: p.startingCapitalE4 / E4,
      value: ser.at(-1)?.total ?? p.startingCapitalE4 / E4,
      asOf: ser.at(-1)?.date ?? null,
      totalReturn: ser.length ? ser.at(-1)!.total / (p.startingCapitalE4 / E4) - 1 : 0,
      twr: twr(rets.map((r) => r.r)),
      maxDrawdown: maxDrawdown(ser).depth,
      risk: riskMeasures(rets, rf, bench),
    };
  });
  // Chart: every portfolio indexed to 100 at the start, by date.
  const dates = [...new Set([...all.values()].flatMap((x) => x.map((p) => p.date)))].sort();
  const chart = dates.map((d) => {
    const row: Record<string, number | string> = { date: d };
    for (const p of pfs) {
      const pt = all.get(p.id)!.find((x) => x.date === d);
      if (pt) row[p.id] = (pt.total / (p.startingCapitalE4 / E4)) * 100;
    }
    return row;
  });
  return { exp, rows, chart, rounds };
}

export async function portfolioView(portfolioId: string) {
  const [pf] = await db.select().from(s.portfolios).where(eq(s.portfolios.id, portfolioId));
  if (!pf) return null;
  const exp = await experimentView(pf.experimentId);
  const me = exp!.rows.find((r) => r.portfolio.id === pf.id)!;
  const [latest] = await db.select().from(s.portfolioValues).where(eq(s.portfolioValues.portfolioId, pf.id)).orderBy(desc(s.portfolioValues.date)).limit(1);
  const holdings: { securityId: string; qtyE6: number; price: number; priceDate: string; fx: number; valueGbpE4: number }[] = latest ? JSON.parse(latest.holdingsJson) : [];
  const total = latest ? latest.totalGbpE4 / E4 : pf.startingCapitalE4 / E4;

  // Names, tickers, sectors.
  const ids = [...new Set([...holdings.map((h) => h.securityId), pf.benchmarkSecurityId].filter(Boolean) as string[])];
  const posRows = await db.select().from(s.positionLedger).where(eq(s.positionLedger.portfolioId, pf.id)).orderBy(asc(s.positionLedger.date), asc(s.positionLedger.id));
  const allIds = [...new Set([...ids, ...posRows.map((r) => r.securityId)])];
  const info = new Map(
    (
      await db
        .select({ id: s.securities.id, name: s.securities.name, currency: s.securities.currency, sector: s.companies.sector, ticker: s.securityIdentifiers.value })
        .from(s.securities)
        .leftJoin(s.companies, eq(s.companies.id, s.securities.companyId))
        .leftJoin(s.securityIdentifiers, and(eq(s.securityIdentifiers.securityId, s.securities.id), inArray(s.securityIdentifiers.scheme, ["ticker"])))
        .where(allIds.length ? inArray(s.securities.id, allIds) : eq(s.securities.id, ""))
    ).map((r) => [r.id, { ...r, ticker: r.ticker ?? r.id.replace(/^sec_/, "").replace(/_l$/, "").toUpperCase() }]),
  );

  // Average-cost basis, realised gains.
  const basis = new Map<string, { qty: number; cost: number }>();
  let realised = 0;
  for (const r of posRows) {
    const b = basis.get(r.securityId) ?? { qty: 0, cost: 0 };
    if (r.kind === "trade" && r.qtyDeltaE6 > 0) {
      b.qty += r.qtyDeltaE6;
      b.cost += (r.gbpE4 ?? 0) / E4;
    } else if (r.qtyDeltaE6 < 0) {
      const share = b.qty > 0 ? -r.qtyDeltaE6 / b.qty : 0;
      const costOut = b.cost * share;
      realised += -(r.gbpE4 ?? 0) / E4 - costOut;
      b.qty += r.qtyDeltaE6;
      b.cost -= costOut;
    } else b.qty += r.qtyDeltaE6; // split
    basis.set(r.securityId, b);
  }
  const holdingRows = holdings
    .map((h) => {
      const i = info.get(h.securityId);
      const value = h.valueGbpE4 / E4;
      const cost = basis.get(h.securityId)?.cost ?? null;
      return { ...h, name: i?.name ?? h.securityId, ticker: i?.ticker ?? h.securityId, sector: i?.sector ?? (pf.category === "passive" ? "Fund" : null), currency: i?.currency ?? "GBP", value, weight: value / total, cost, gain: cost == null ? null : value - cost };
    })
    .sort((a, b) => b.value - a.value);
  const sectors = new Map<string, number>();
  for (const h of holdingRows) sectors.set(h.sector ?? "Unknown", (sectors.get(h.sector ?? "Unknown") ?? 0) + h.weight);
  const currency = new Map<string, number>([["GBP", latest ? latest.cashGbpE4 / E4 / total : 1]]);
  for (const h of holdingRows) currency.set(h.currency, (currency.get(h.currency) ?? 0) + h.weight);

  // Income and costs from the ledgers.
  const cash = await db.select().from(s.cashLedger).where(eq(s.cashLedger.portfolioId, pf.id)).orderBy(desc(s.cashLedger.date), desc(s.cashLedger.id));
  const sum = (k: string) => cash.filter((c) => c.kind === k).reduce((a, c) => a + c.amountGbpE4, 0) / E4;
  const fills = await db
    .select({ fill: s.fills, order: s.orders })
    .from(s.fills)
    .innerJoin(s.orders, eq(s.orders.id, s.fills.orderId))
    .where(eq(s.orders.portfolioId, pf.id))
    .orderBy(desc(s.fills.date), asc(s.orders.side), asc(s.orders.securityId));
  const costs = fills.reduce((a, f) => a + (f.fill.commissionGbpE4 + f.fill.stampDutyGbpE4 + f.fill.fxFeeGbpE4) / E4, 0);
  // Spread and slippage are in the fill price; this is their cost against the open.
  const spreadCost = fills.reduce((a, f) => a + (Math.abs(f.fill.priceE4 - f.fill.openE4) / E4) * (f.fill.qtyE6 / E6) / f.fill.fxRate, 0);

  const decisions = await db
    .select({ d: s.decisions, round: s.decisionRounds })
    .from(s.decisions)
    .innerJoin(s.decisionRounds, eq(s.decisionRounds.id, s.decisions.roundId))
    .where(eq(s.decisions.portfolioId, pf.id))
    .orderBy(desc(s.decisionRounds.asOf), asc(s.decisions.action), asc(s.decisions.securityId));
  const events = await db
    .select({ e: s.orderEvents, o: s.orders })
    .from(s.orderEvents)
    .innerJoin(s.orders, eq(s.orders.id, s.orderEvents.orderId))
    .where(and(eq(s.orders.portfolioId, pf.id), inArray(s.orderEvents.status, ["deferred", "cancelled"])))
    .orderBy(desc(s.orderEvents.date));

  const unrealised = holdingRows.reduce((a, h) => a + (h.gain ?? 0), 0);
  return {
    pf,
    exp: exp!,
    me,
    latest,
    total,
    holdings: holdingRows,
    sectors: [...sectors].sort((a, b) => b[1] - a[1]),
    currency: [...currency].sort((a, b) => b[1] - a[1]),
    concentration: concentration(holdingRows.map((h) => h.weight)),
    income: { dividends: sum("dividend"), withholding: sum("withholding"), interest: sum("interest") },
    costs: { fees: costs, spread: spreadCost },
    gains: { realised, unrealised },
    fills,
    decisions,
    events,
    info,
  };
}
