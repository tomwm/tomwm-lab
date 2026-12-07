// Accounting on a real (temporary) database: SPEC §29 validation tests for
// duplicate orders, dividends, FX, splits and ledger replay.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient } from "@libsql/client";
import { migrate } from "drizzle-orm/libsql/migrator";
import { eq } from "drizzle-orm";
import fs from "fs";
import os from "os";
import path from "path";
import { createDb } from "@/db/client";
import * as s from "@/db/schema";
import { DEFAULT_COSTS } from "@/engine/execution";
import { cashAt, computeValue, positionsAt, processDay } from "./portfolio";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alphalab-pf-"));
const db = createDb(createClient({ url: `file:${path.join(dir, "t.db")}` }));
const PF = "pf_t_quant";
const E4 = 1e4;
let pf: typeof s.portfolios.$inferSelect;

// Mon 7 Dec 2026 → Fri 11 Dec. A 2-for-1 split on Wed 9th, a dividend of
// $0.50 (post-split) ex Thu 10th. GBP/USD 1.25 all week, SONIA 3.65%.
const BARS: [string, number, number][] = [
  ["2026-12-04", 100, 100],
  ["2026-12-07", 100, 102],
  ["2026-12-08", 102, 104],
  ["2026-12-09", 52, 53],
  ["2026-12-10", 53, 54],
  // no bar on the 11th: valuation must use the 10th and say it's stale
];

beforeAll(async () => {
  await migrate(db, { migrationsFolder: path.join(__dirname, "../../drizzle") });
  await db.insert(s.exchanges).values({ id: "XNAS", name: "Nasdaq", country: "US", currency: "USD", timezone: "America/New_York", opens: "09:30", closes: "16:00" });
  await db.insert(s.securities).values([
    { id: "sec_t", exchangeId: "XNAS", currency: "USD", kind: "equity", name: "Test Co" },
    { id: "sec_gap", exchangeId: "XNAS", currency: "USD", kind: "equity", name: "Gappy Co" },
  ]);
  const bar = (id: string, date: string, open: number, close: number) => ({ securityId: id, date, openE4: open * E4, highE4: null, lowE4: null, closeE4: close * E4, volume: 10_000_000, currency: "USD", source: "yahoo", retrievedAt: "x", quality: "ok" as const });
  await db.insert(s.priceBars).values(BARS.map(([d, o, c]) => bar("sec_t", d, o, c)));
  // Opens at 3× the prior close with no split, then publishes no bar the next day.
  await db.insert(s.priceBars).values([bar("sec_gap", "2026-12-04", 10, 10), bar("sec_gap", "2026-12-07", 30, 30)]);
  for (let d = 1; d <= 11; d++) {
    const date = `2026-12-${String(d).padStart(2, "0")}`;
    await db.insert(s.fxRates).values({ base: "GBP", quote: "USD", date, rate: 1.25, source: "t", retrievedAt: "x", quality: "ok" });
    await db.insert(s.interestRates).values({ series: "SONIA", date, ratePct: 3.65, source: "t", retrievedAt: "x" });
  }
  await db.insert(s.corporateActions).values([
    { id: "ca_split", securityId: "sec_t", kind: "split", exDate: "2026-12-09", ratioNum: 2, ratioDen: 1, source: "t", retrievedAt: "x" },
    { id: "ca_div", securityId: "sec_t", kind: "dividend", exDate: "2026-12-10", amountE4: 0.5 * E4, currency: "USD", source: "t", retrievedAt: "x" },
  ]);
  await db.insert(s.experiments).values({ id: "t", name: "t", kind: "dry_run", startDate: "2026-12-04", costsJson: JSON.stringify(DEFAULT_COSTS) });
  [pf] = await db.insert(s.portfolios).values({ id: PF, experimentId: "t", name: "q", category: "quant", startingCapitalE4: 100_000 * E4 }).returning();
  await db.insert(s.cashLedger).values({ id: `cl_${PF}_deposit_start`, portfolioId: PF, date: "2026-12-04", kind: "deposit", amountGbpE4: 100_000 * E4, currency: "GBP" });
  await db.insert(s.decisionRounds).values({ id: "r1", experimentId: "t", asOf: "2026-12-04", executeOn: "2026-12-07", summaryJson: "{}" });
  await db.insert(s.orders).values([
    { id: "ord_buy", roundId: "r1", portfolioId: PF, securityId: "sec_t", side: "buy", targetGbpE4: 5000 * E4, executeOn: "2026-12-07" },
    { id: "ord_gap", roundId: "r1", portfolioId: PF, securityId: "sec_gap", side: "buy", targetGbpE4: 5000 * E4, executeOn: "2026-12-07" },
  ]);
  for (const d of ["2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"]) await processDay(db, pf, d, DEFAULT_COSTS, "2026-12-04");
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("orders and fills", () => {
  it("fills at the next session's open, not the decision's close", async () => {
    const [f] = await db.select().from(s.fills).where(eq(s.fills.orderId, "ord_buy"));
    expect(f.date).toBe("2026-12-07");
    expect(f.openE4).toBe(100 * E4);
    // Under ten days of volume history counts as thinly traded: 25 bp half-spread + 5 bp slippage.
    expect(f.spreadBp).toBe(25);
    expect(f.priceE4).toBe(Math.round(100 * 1.003 * E4));
  });

  it("never fills an order twice, however often the day is reprocessed", async () => {
    await processDay(db, pf, "2026-12-07", DEFAULT_COSTS, "2026-12-04");
    await processDay(db, pf, "2026-12-07", DEFAULT_COSTS, "2026-12-04");
    expect(await db.select().from(s.fills).where(eq(s.fills.orderId, "ord_buy"))).toHaveLength(1);
    expect(await db.select().from(s.cashLedger).where(eq(s.cashLedger.refId, "ord_buy"))).toHaveLength(1);
  });

  it("rejects a second order with the same id", async () => {
    await expect(db.insert(s.orders).values({ id: "ord_buy", roundId: "r1", portfolioId: PF, securityId: "sec_t", side: "buy", targetGbpE4: 1, executeOn: "2026-12-07" })).rejects.toThrow();
  });

  it("defers a fill on a suspicious price, then cancels it on the second session", async () => {
    const ev = await db.select().from(s.orderEvents).where(eq(s.orderEvents.orderId, "ord_gap"));
    expect(ev.map((e) => [e.date, e.status])).toEqual([
      ["2026-12-07", "deferred"],
      ["2026-12-08", "cancelled"],
    ]);
    expect(await db.select().from(s.fills).where(eq(s.fills.orderId, "ord_gap"))).toHaveLength(0);
  });

  it("keeps ledgers immutable", async () => {
    await expect(db.update(s.cashLedger).set({ amountGbpE4: 0 })).rejects.toThrow();
    await expect(db.delete(s.fills)).rejects.toThrow();
  });
});

describe("corporate actions", () => {
  it("doubles the quantity on a split without touching cash", async () => {
    const [f] = await db.select().from(s.fills).where(eq(s.fills.orderId, "ord_buy"));
    expect((await positionsAt(db, PF, "2026-12-09")).get("sec_t")).toBe(f.qtyE6 * 2);
    expect(await cashAt(db, PF, "2026-12-09")).toBe((await cashAt(db, PF, "2026-12-08")) + (await interestOn("2026-12-09")));
  });

  it("pays the dividend on the shares held at the previous close, less 15% US withholding, at the day's rate", async () => {
    const [f] = await db.select().from(s.fills).where(eq(s.fills.orderId, "ord_buy"));
    const qty = (f.qtyE6 * 2) / 1e6;
    const rows = await db.select().from(s.cashLedger).where(eq(s.cashLedger.refId, "ca_div"));
    const gross = rows.find((r) => r.kind === "dividend")!;
    const wht = rows.find((r) => r.kind === "withholding")!;
    expect(gross.amountLocalE4! / E4).toBeCloseTo(qty * 0.5, 3);
    expect(gross.amountGbpE4 / E4).toBeCloseTo((qty * 0.5) / 1.25, 3);
    expect(-wht.amountGbpE4 / gross.amountGbpE4).toBeCloseTo(0.15, 3);
  });
});

describe("valuation", () => {
  it("replays every stored valuation exactly from the ledgers", async () => {
    const stored = await db.select().from(s.portfolioValues).where(eq(s.portfolioValues.portfolioId, PF));
    expect(stored.length).toBe(8);
    for (const v of stored) {
      const r = await computeValue(db, PF, v.date);
      expect([v.date, r.total, r.cash]).toEqual([v.date, v.totalGbpE4, v.cashGbpE4]);
    }
  });

  it("converts holdings to GBP at the day's rate and flags a missing close as stale", async () => {
    const [v] = await db.select().from(s.portfolioValues).where(eq(s.portfolioValues.date, "2026-12-11"));
    const h = JSON.parse(v.holdingsJson)[0];
    expect(h.priceDate).toBe("2026-12-10");
    expect(h.valueGbpE4).toBe(Math.round(((h.qtyE6 / 1e6) * 54 * E4) / 1.25));
    expect(v.stale).toBe(true);
  });

  it("earns SONIA on cash every calendar day, weekends included", async () => {
    const interest = await db.select().from(s.cashLedger).where(eq(s.cashLedger.kind, "interest"));
    expect(interest.map((r) => r.date)).toContain("2026-12-06");
    expect(interest.find((r) => r.date === "2026-12-05")!.amountGbpE4 / E4).toBeCloseTo(10, 2); // £100k × 3.65% / 365
  });
});

async function interestOn(date: string) {
  const [r] = await db.select().from(s.cashLedger).where(eq(s.cashLedger.id, `cl_${PF}_interest_${date}`));
  return r?.amountGbpE4 ?? 0;
}
