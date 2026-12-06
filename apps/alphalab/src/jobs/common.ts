import { randomUUID } from "crypto";
import { desc, eq, sql } from "drizzle-orm";
import type { DB } from "@/db/client";
import * as s from "@/db/schema";

/**
 * Runs a job once per key. A succeeded run with the same key is skipped, a
 * failed one is retried, and every attempt is recorded in job_runs.
 */
export async function withJob(db: DB, job: string, key: string, fn: () => Promise<string>, opts: { force?: boolean } = {}) {
  const id = `${job}:${key}`;
  const [prev] = await db.select().from(s.jobRuns).where(eq(s.jobRuns.id, id));
  if (prev?.status === "succeeded" && !opts.force) {
    console.log(`${id} already succeeded; skipping (use --force to re-run)`);
    return;
  }
  const startedAt = new Date().toISOString();
  if (prev) {
    await db.update(s.jobRuns).set({ status: "running", attempts: prev.attempts + 1, startedAt, finishedAt: null, error: null }).where(eq(s.jobRuns.id, id));
  } else {
    await db.insert(s.jobRuns).values({ id, job, status: "running", startedAt });
  }
  try {
    const summary = await fn();
    await db.update(s.jobRuns).set({ status: "succeeded", finishedAt: new Date().toISOString(), summary }).where(eq(s.jobRuns.id, id));
    console.log(`${id} succeeded: ${summary}`);
  } catch (err) {
    const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
    await db.update(s.jobRuns).set({ status: "failed", finishedAt: new Date().toISOString(), error: message.slice(0, 4000) }).where(eq(s.jobRuns.id, id));
    await logEvent(db, "error", "job_failed", `${id}: ${message.split("\n")[0]}`, id);
    throw err;
  }
}

export async function logEvent(db: DB, level: "info" | "warn" | "error", kind: string, message: string, ref?: string) {
  await db.insert(s.systemEvents).values({ id: randomUUID(), level, kind, message, ref });
}

export async function recordIngestion(db: DB, e: Omit<typeof s.ingestionEvents.$inferInsert, "id">) {
  await db.insert(s.ingestionEvents).values({ id: randomUUID(), ...e });
}

/** Insert rows in chunks, ignoring rows whose primary key already exists. */
export async function insertIgnore<T extends Parameters<DB["insert"]>[0]>(db: DB, table: T, rows: T["$inferInsert"][], chunk = 200): Promise<number> {
  if (!rows.length) return 0;
  // One transaction for all chunks: far fewer disk syncs than one per chunk.
  const stmts = [];
  for (let i = 0; i < rows.length; i += chunk) stmts.push(db.insert(table).values(rows.slice(i, i + chunk)).onConflictDoNothing());
  const results = await db.batch(stmts as [ (typeof stmts)[number], ...(typeof stmts)[number][] ]);
  return results.reduce((n, r) => n + (r as { rowsAffected: number }).rowsAffected, 0);
}

export async function latestUniverseVersion(db: DB, universeId = "us-large") {
  const [v] = await db.select().from(s.universeVersions).where(eq(s.universeVersions.universeId, universeId)).orderBy(desc(s.universeVersions.version)).limit(1);
  return v ?? null;
}

export const EXCHANGES: (typeof s.exchanges.$inferInsert)[] = [
  { id: "XNYS", name: "New York Stock Exchange", country: "US", currency: "USD", timezone: "America/New_York", opens: "09:30", closes: "16:00" },
  { id: "XNAS", name: "Nasdaq", country: "US", currency: "USD", timezone: "America/New_York", opens: "09:30", closes: "16:00" },
  { id: "BATS", name: "Cboe BZX", country: "US", currency: "USD", timezone: "America/New_York", opens: "09:30", closes: "16:00" },
  { id: "XLON", name: "London Stock Exchange", country: "GB", currency: "GBP", timezone: "Europe/London", opens: "08:00", closes: "16:30" },
];

/** Accumulating, GBP-priced benchmark funds (DECISIONS.md D8). */
export const BENCHMARK_ETFS = [
  { id: "sec_vuag_l", yahoo: "VUAG.L", name: "Vanguard S&P 500 UCITS ETF (Acc)" },
  { id: "sec_vwrp_l", yahoo: "VWRP.L", name: "Vanguard FTSE All-World UCITS ETF (Acc)" },
];

export async function seedReference(db: DB) {
  await insertIgnore(db, s.exchanges, EXCHANGES);
  for (const b of BENCHMARK_ETFS) {
    await db.insert(s.securities).values({ id: b.id, exchangeId: "XLON", currency: "GBP", kind: "etf", name: b.name }).onConflictDoNothing();
    await db.insert(s.securityIdentifiers).values({ securityId: b.id, scheme: "yahoo", value: b.yahoo, validFrom: "2000-01-01" }).onConflictDoNothing();
  }
}

export const today = () => new Date().toISOString().slice(0, 10);

export async function universeSecurities(db: DB, universeVersionId: string) {
  return db
    .select({ securityId: s.securities.id, companyId: s.securities.companyId, cik: s.companies.cik, yahoo: s.securityIdentifiers.value })
    .from(s.universeMembers)
    .innerJoin(s.securities, eq(s.securities.id, s.universeMembers.securityId))
    .leftJoin(s.companies, eq(s.companies.id, s.securities.companyId))
    .innerJoin(s.securityIdentifiers, sql`${s.securityIdentifiers.securityId} = ${s.securities.id} and ${s.securityIdentifiers.scheme} = 'yahoo' and ${s.securityIdentifiers.validTo} is null`)
    .where(eq(s.universeMembers.universeVersionId, universeVersionId))
    .orderBy(s.securities.id);
}

/** Runs `fn` over `items` with at most `n` in flight. */
export async function pool<T>(items: T[], n: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
}
