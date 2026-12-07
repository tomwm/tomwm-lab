// Portfolio-level attribution helpers shared by the AI pages and the review pack.

import { asc, eq } from "drizzle-orm";
import type { DB } from "@/db/client";
import * as s from "@/db/schema";
import { fullyInvestedSeries } from "@/engine/performance";

const E4 = 1e4;

/** What holding cash added (+) or cost (−): actual value minus the same book fully invested pro rata (D12). */
export async function cashEffect(db: DB, portfolioId: string): Promise<{ actual: number; fullyInvested: number; effect: number } | null> {
  const values = await db.select().from(s.portfolioValues).where(eq(s.portfolioValues.portfolioId, portfolioId)).orderBy(asc(s.portfolioValues.date));
  if (!values.length) return null;
  const ledger = await db.select().from(s.cashLedger).where(eq(s.cashLedger.portfolioId, portfolioId));
  const flows = new Map<string, { netBuys: number; dividends: number }>();
  for (const l of ledger) {
    const f = flows.get(l.date) ?? { netBuys: 0, dividends: 0 };
    if (l.kind === "trade") f.netBuys -= l.amountGbpE4 / E4;
    else if (l.kind === "dividend" || l.kind === "withholding") f.dividends += l.amountGbpE4 / E4;
    flows.set(l.date, f);
  }
  const series = fullyInvestedSeries(values.map((v) => ({ date: v.date, holdings: v.holdingsGbpE4 / E4, total: v.totalGbpE4 / E4 })), flows);
  const actual = values.at(-1)!.totalGbpE4 / E4;
  const fullyInvested = series.at(-1)!.value;
  return { actual, fullyInvested, effect: actual - fullyInvested };
}
