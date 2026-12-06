import { and, eq, max, sql } from "drizzle-orm";
import type { DB } from "@/db/client";
import * as s from "@/db/schema";
import { fetchUniverseSources, mergeUniverse, universeHash } from "@/ingest/universe";
import { fetchCompanyFacts, extractFacts, fetchDailyFilers } from "@/ingest/edgar";
import { addDays } from "@/engine/pit";
import { fetchChart } from "@/ingest/yahoo";
import { fetchSonia } from "@/ingest/boe";
import { pool, BENCHMARK_ETFS, insertIgnore, latestUniverseVersion, logEvent, recordIngestion, seedReference, universeSecurities } from "./common";

const HISTORY_START = "2012-01-01";

/** Builds the universe and freezes a new version only if membership changed. */
export async function ingestUniverse(db: DB): Promise<string> {
  await seedReference(db);
  await db.insert(s.universes).values({ id: "us-large", name: "US large cap", description: "S&P 500 ∪ Nasdaq-100, one security per company" }).onConflictDoNothing();
  const src = await fetchUniverseSources();
  const build = mergeUniverse([src.sp500, src.ndx], src.sec);
  const hash = universeHash(build.members);
  const prev = await latestUniverseVersion(db);
  if (prev?.contentHash === hash) return `unchanged (${prev.id}, ${prev.memberCount} members)`;

  const asOf = new Date().toISOString().slice(0, 10);
  for (const m of build.members) {
    const companyId = `co_${m.cik}`;
    const securityId = `sec_${m.yahoo.toLowerCase().replace(/[^a-z0-9]/g, "_")}`;
    await db
      .insert(s.companies)
      .values({ id: companyId, name: m.name, country: "US", cik: m.cik, sector: m.sector, industry: m.industry, sectorSource: m.sectorSource, sectorAsOf: asOf })
      .onConflictDoUpdate({ target: s.companies.id, set: { name: m.name, sector: m.sector, industry: m.industry, sectorSource: m.sectorSource, sectorAsOf: asOf } });
    await db.insert(s.securities).values({ id: securityId, companyId, exchangeId: m.exchange, currency: "USD", kind: "equity", name: m.name }).onConflictDoNothing();
    await db.insert(s.securityIdentifiers).values({ securityId, scheme: "ticker", value: m.ticker, validFrom: asOf }).onConflictDoNothing();
    await db.insert(s.securityIdentifiers).values({ securityId, scheme: "yahoo", value: m.yahoo, validFrom: asOf }).onConflictDoNothing();
  }
  const version = (prev?.version ?? 0) + 1;
  const id = `us-large@${version}`;
  await db.insert(s.universeVersions).values({
    id,
    universeId: "us-large",
    version,
    memberCount: build.members.length,
    contentHash: hash,
    rulesJson: JSON.stringify({
      indexes: ["S&P 500", "Nasdaq-100"],
      membership: "current constituents on the build date (no historical membership)",
      oneSecurityPerCompany: "alphabetically first ticker where a company has several share classes",
      droppedShareClasses: build.droppedShareClasses,
      unresolvedTickers: build.unresolved,
    }),
    sourcesJson: JSON.stringify({ sp500: "Wikipedia List of S&P 500 companies", ndx: "Wikipedia List of NASDAQ-100 companies", cik: "SEC company_tickers_exchange.json", builtOn: asOf }),
  });
  await insertIgnore(
    db,
    s.universeMembers,
    build.members.map((m) => ({ universeVersionId: id, securityId: `sec_${m.yahoo.toLowerCase().replace(/[^a-z0-9]/g, "_")}`, indexes: m.indexes.join(",") })),
  );
  if (build.unresolved.length) await logEvent(db, "warn", "universe_unresolved", `No CIK for: ${build.unresolved.join(", ")}`, id);
  return `${id}: ${build.members.length} members (S&P ${src.sp500.length}, NDX ${src.ndx.length}), ${build.droppedShareClasses.length} extra share classes dropped, ${build.unresolved.length} unresolved`;
}

/** SEC companyfacts for every company in the latest universe version. */
export async function ingestFundamentals(db: DB, opts: { only?: string[]; ciks?: Set<string> } = {}): Promise<string> {
  const uv = await latestUniverseVersion(db);
  if (!uv) throw new Error("No universe yet: run the universe job first");
  let members = (await universeSecurities(db, uv.id)).filter((m) => m.cik);
  if (opts.only?.length) members = members.filter((m) => opts.only!.includes(m.yahoo));
  if (opts.ciks) members = members.filter((m) => opts.ciks!.has(m.cik!));
  let inserted = 0;
  let failed = 0;
  let noUsGaap = 0;
  // SEC responses are slow (several seconds each) but the fair-access limit
  // is 10 requests a second, so a few run at once; politeFetch still spaces
  // the starts at least 150 ms apart.
  let done = 0;
  await pool(members, 4, async (m) => {
    const startedAt = new Date().toISOString();
    try {
      const cf = await fetchCompanyFacts(m.cik!);
      if (!cf) {
        await recordIngestion(db, { provider: "sec-edgar", dataset: "companyfacts", subject: m.securityId, startedAt, rowsIn: 0, rowsRejected: 0, status: "failed", message: "no XBRL facts (404)" });
        failed++;
        return;
      }
      const { rows, rejected, taxonomies } = extractFacts(cf);
      const retrievedAt = new Date().toISOString();
      const n = await insertIgnore(
        db,
        s.financialFacts,
        rows.map((r) => ({ ...r, companyId: m.companyId!, source: "sec-edgar", retrievedAt })),
      );
      inserted += n;
      const gaap = taxonomies.includes("us-gaap");
      if (!gaap) noUsGaap++;
      await recordIngestion(db, {
        provider: "sec-edgar",
        dataset: "companyfacts",
        subject: m.securityId,
        startedAt,
        rowsIn: n,
        rowsRejected: rejected,
        status: gaap ? "ok" : "partial",
        message: gaap ? null : `no us-gaap facts (taxonomies: ${taxonomies.join(", ")}); IFRS filers are not supported in v1`,
      });
    } catch (err) {
      failed++;
      await recordIngestion(db, { provider: "sec-edgar", dataset: "companyfacts", subject: m.securityId, startedAt, rowsIn: 0, rowsRejected: 0, status: "failed", message: String(err).slice(0, 500) });
    }
    if (++done % 50 === 0) console.log(`  fundamentals ${done}/${members.length}`);
  });
  return `${members.length} companies, ${inserted} new facts, ${noUsGaap} without us-gaap, ${failed} failed`;
}

async function lastBarDate(db: DB, securityId: string) {
  const [r] = await db.select({ d: max(s.priceBars.date) }).from(s.priceBars).where(and(eq(s.priceBars.securityId, securityId), eq(s.priceBars.source, "yahoo")));
  return r?.d ?? null;
}

/** Re-fetch a few days back from the last stored bar so a late split is caught. */
function fromDate(last: string | null) {
  if (!last) return HISTORY_START;
  const d = new Date(last + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - 7);
  return d.toISOString().slice(0, 10);
}

async function ingestChart(db: DB, securityId: string, symbol: string) {
  const startedAt = new Date().toISOString();
  const last = await lastBarDate(db, securityId);
  const data = await fetchChart(symbol, fromDate(last));
  const retrievedAt = new Date().toISOString();
  const e4 = (v: number | null) => (v == null ? null : Math.round(v * 1e4));
  const bars = data.bars.map((b) => ({
    securityId,
    date: b.date,
    openE4: e4(b.open),
    highE4: e4(b.high),
    lowE4: e4(b.low),
    closeE4: e4(b.close),
    volume: b.volume,
    currency: data.currency,
    source: "yahoo",
    retrievedAt,
    quality: b.quality,
  }));
  const n = await insertIgnore(db, s.priceBars, bars);
  const actions = [
    ...data.splits.map((x) => ({ id: `ca_${securityId}_split_${x.exDate}`, securityId, kind: "split" as const, exDate: x.exDate, ratioNum: x.num, ratioDen: x.den, source: "yahoo", retrievedAt })),
    ...data.dividends.map((x) => ({ id: `ca_${securityId}_dividend_${x.exDate}`, securityId, kind: "dividend" as const, exDate: x.exDate, amountE4: Math.round(x.amount * 1e4), currency: data.currency, source: "yahoo", retrievedAt })),
  ];
  const a = await insertIgnore(db, s.corporateActions, actions);
  const bad = bars.filter((b) => b.quality !== "ok").length;
  await recordIngestion(db, { provider: "yahoo", dataset: "prices", subject: securityId, startedAt, rowsIn: n, rowsRejected: bad, status: bad ? "partial" : "ok", message: a ? `${a} new corporate actions` : null });
  if (last && data.splits.some((x) => x.exDate > last)) {
    await logEvent(db, "info", "split", `${symbol}: split after ${last}`, securityId);
  }
  return n;
}

/** Daily bars, dividends and splits for the universe and the benchmark funds. */
export async function ingestPrices(db: DB, opts: { only?: string[] } = {}): Promise<string> {
  await seedReference(db);
  const uv = await latestUniverseVersion(db);
  if (!uv) throw new Error("No universe yet: run the universe job first");
  let targets = [...(await universeSecurities(db, uv.id)).map((m) => ({ id: m.securityId, yahoo: m.yahoo })), ...BENCHMARK_ETFS.map((b) => ({ id: b.id, yahoo: b.yahoo }))];
  if (opts.only?.length) targets = targets.filter((t) => opts.only!.includes(t.yahoo));
  let bars = 0;
  let failed = 0;
  for (const [i, t] of targets.entries()) {
    try {
      bars += await ingestChart(db, t.id, t.yahoo);
    } catch (err) {
      failed++;
      await recordIngestion(db, { provider: "yahoo", dataset: "prices", subject: t.id, startedAt: new Date().toISOString(), rowsIn: 0, rowsRejected: 0, status: "failed", message: String(err).slice(0, 500) });
    }
    if ((i + 1) % 50 === 0) console.log(`  prices ${i + 1}/${targets.length}`);
  }
  return `${targets.length} securities, ${bars} new bars, ${failed} failed`;
}

/** GBP/USD daily rate (USD per GBP). */
export async function ingestFx(db: DB): Promise<string> {
  const startedAt = new Date().toISOString();
  const [last] = await db.select({ d: max(s.fxRates.date) }).from(s.fxRates).where(and(eq(s.fxRates.base, "GBP"), eq(s.fxRates.quote, "USD")));
  const data = await fetchChart("GBPUSD=X", fromDate(last?.d ?? null));
  const retrievedAt = new Date().toISOString();
  const rows = data.bars
    .filter((b) => b.close != null)
    .map((b) => ({ base: "GBP", quote: "USD", date: b.date, rate: Math.round(b.close! * 1e6) / 1e6, source: "yahoo", retrievedAt, quality: b.close! > 0.5 && b.close! < 3 ? ("ok" as const) : ("suspect" as const) }));
  const n = await insertIgnore(db, s.fxRates, rows);
  await recordIngestion(db, { provider: "yahoo", dataset: "fx", subject: "GBPUSD", startedAt, rowsIn: n, rowsRejected: rows.filter((r) => r.quality !== "ok").length, status: "ok" });
  return `${n} new GBP/USD rates`;
}

export async function ingestRates(db: DB): Promise<string> {
  const startedAt = new Date().toISOString();
  const [last] = await db.select({ d: max(s.interestRates.date) }).from(s.interestRates).where(eq(s.interestRates.series, "SONIA"));
  const rows = await fetchSonia(fromDate(last?.d ?? null));
  const retrievedAt = new Date().toISOString();
  const n = await insertIgnore(db, s.interestRates, rows.map((r) => ({ series: "SONIA", date: r.date, ratePct: r.ratePct, source: "boe", retrievedAt })));
  await recordIngestion(db, { provider: "boe", dataset: "sonia", subject: "IUDSOIA", startedAt, rowsIn: n, rowsRejected: 0, status: "ok" });
  return `${n} new SONIA fixings`;
}

/**
 * Daily incremental update: read the SEC's daily form indexes since the last
 * successful run and re-fetch facts only for universe companies that filed a
 * periodic report.
 */
export async function ingestNewFilings(db: DB, asOf: string): Promise<string> {
  const [last] = await db
    .select({ d: max(s.jobRuns.startedAt) })
    .from(s.jobRuns)
    .where(and(eq(s.jobRuns.status, "succeeded"), sql`${s.jobRuns.job} in ('filings', 'fundamentals') and ${s.jobRuns.id} not like '%only=%'`));
  const from = last?.d ? addDays(last.d.slice(0, 10), -1) : addDays(asOf, -7);
  const ciks = new Set<string>();
  for (let d = from; d <= asOf; d = addDays(d, 1)) for (const c of await fetchDailyFilers(d)) ciks.add(c);
  const summary = await ingestFundamentals(db, { ciks });
  return `indexes ${from}..${asOf}: ${ciks.size} periodic filers; ${summary}`;
}
