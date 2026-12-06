// Builds the US large-cap universe: S&P 500 ∪ Nasdaq-100, one security per
// company. Membership lists come from Wikipedia (current constituents only;
// historical membership is not available for free). CIKs and listing
// exchanges come from the SEC's ticker files.

import * as cheerio from "cheerio";
import { createHash } from "crypto";
import { politeFetch, GENERIC_UA, edgarUserAgent } from "./http";

export type IndexMember = {
  ticker: string; // display form, e.g. BRK.B
  name: string;
  index: "SP500" | "NDX";
  cik: string | null;
  sector: string | null;
  industry: string | null;
  sectorSource: string;
  isin: string | null;
};

export const SP500_URL = "https://en.wikipedia.org/wiki/List_of_S%26P_500_companies";
export const NDX_URL = "https://en.wikipedia.org/wiki/List_of_NASDAQ-100_companies";
export const SEC_TICKERS_URL = "https://www.sec.gov/files/company_tickers_exchange.json";

const clean = (s: string) => s.replace(/\[\d+\]/g, "").replace(/\s+/g, " ").trim();
export const padCik = (cik: string | number) => String(cik).replace(/\D/g, "").padStart(10, "0");
/** SEC and Yahoo write class shares with a dash: BRK.B → BRK-B. */
export const dashTicker = (t: string) => t.replace(/\./g, "-").toUpperCase();

/** ICB industries (Nasdaq-100 page) mapped to the nearest GICS sector. */
const ICB_TO_GICS: Record<string, string> = {
  Technology: "Information Technology",
  Telecommunications: "Communication Services",
  "Health Care": "Health Care",
  Financials: "Financials",
  "Real Estate": "Real Estate",
  "Consumer Discretionary": "Consumer Discretionary",
  "Consumer Staples": "Consumer Staples",
  Industrials: "Industrials",
  "Basic Materials": "Materials",
  Energy: "Energy",
  Utilities: "Utilities",
};

function headerIndex($: cheerio.CheerioAPI, table: cheerio.Cheerio<never>) {
  const headers = table
    .find("tr")
    .first()
    .find("th")
    .map((_, th) => clean($(th).text()))
    .get();
  return (name: RegExp) => {
    const i = headers.findIndex((h) => name.test(h));
    if (i < 0) throw new Error(`column ${name} not found in [${headers.join(", ")}]`);
    return i;
  };
}

export function parseSp500(html: string): IndexMember[] {
  const $ = cheerio.load(html);
  const table = $("#constituents") as cheerio.Cheerio<never>;
  if (!table.length) throw new Error("S&P 500 constituents table not found");
  const col = headerIndex($, table);
  const [cSym, cName, cSector, cInd, cCik] = [/^Symbol/, /^Security/, /GICS Sector/, /GICS Sub-Industry/, /^CIK/].map(col);
  const out: IndexMember[] = [];
  table.find("tbody tr").each((_, tr) => {
    const td = $(tr).find("td");
    if (td.length < 5) return;
    const cell = (i: number) => clean($(td[i]).text());
    out.push({
      ticker: cell(cSym),
      name: cell(cName),
      index: "SP500",
      cik: cell(cCik) ? padCik(cell(cCik)) : null,
      sector: cell(cSector) || null,
      industry: cell(cInd) || null,
      sectorSource: "wikipedia-gics",
      isin: null,
    });
  });
  return out;
}

export function parseNdx(html: string): IndexMember[] {
  const $ = cheerio.load(html);
  const table = $("#constituents") as cheerio.Cheerio<never>;
  if (!table.length) throw new Error("Nasdaq-100 constituents table not found");
  const col = headerIndex($, table);
  const [cSym, cName, cIsin, cInd, cSub] = [/^Ticker/, /^Company/, /^ISIN/, /ICB Industry/, /ICB Subsector/].map(col);
  const out: IndexMember[] = [];
  table.find("tbody tr").each((_, tr) => {
    const td = $(tr).find("td");
    if (td.length < 4) return;
    const cell = (i: number) => clean($(td[i]).text());
    const icb = cell(cInd);
    out.push({
      ticker: cell(cSym),
      name: cell(cName),
      index: "NDX",
      cik: null,
      sector: ICB_TO_GICS[icb] ?? (icb || null),
      industry: cell(cSub) || null,
      sectorSource: "wikipedia-icb-mapped",
      isin: cell(cIsin) || null,
    });
  });
  return out;
}

export type SecTicker = { cik: string; name: string; ticker: string; exchange: string | null };

export function parseSecTickers(json: { fields: string[]; data: unknown[][] }): Map<string, SecTicker> {
  const f = (n: string) => json.fields.indexOf(n);
  const map = new Map<string, SecTicker>();
  for (const row of json.data) {
    const ticker = String(row[f("ticker")]).toUpperCase();
    if (!map.has(ticker)) {
      map.set(ticker, {
        cik: padCik(row[f("cik")] as number),
        name: String(row[f("name")]),
        ticker,
        exchange: row[f("exchange")] ? String(row[f("exchange")]) : null,
      });
    }
  }
  return map;
}

export const EXCHANGE_MIC: Record<string, string> = { NYSE: "XNYS", Nasdaq: "XNAS", CBOE: "BATS" };

export type UniverseMember = {
  ticker: string;
  yahoo: string;
  name: string;
  cik: string;
  exchange: string | null; // MIC
  indexes: string[];
  sector: string | null;
  industry: string | null;
  sectorSource: string;
  isin: string | null;
};

export type UniverseBuild = {
  members: UniverseMember[];
  droppedShareClasses: { ticker: string; keptTicker: string }[];
  unresolved: string[]; // tickers with no CIK
};

/**
 * Merge both lists into one security per company (by CIK). Where a company
 * has several share classes (GOOG/GOOGL, FOX/FOXA, NWS/NWSA) the
 * alphabetically first ticker is kept: arbitrary but deterministic, and
 * recorded in the version's rules.
 */
export function mergeUniverse(lists: IndexMember[][], sec: Map<string, SecTicker>): UniverseBuild {
  const byTicker = new Map<string, IndexMember[]>();
  for (const m of lists.flat()) {
    const k = dashTicker(m.ticker);
    byTicker.set(k, [...(byTicker.get(k) ?? []), m]);
  }
  const unresolved: string[] = [];
  const byCik = new Map<string, UniverseMember[]>();
  for (const [dash, entries] of [...byTicker.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const sp = entries.find((e) => e.index === "SP500");
    const ndx = entries.find((e) => e.index === "NDX");
    const secRow = sec.get(dash);
    const cik = sp?.cik ?? secRow?.cik ?? null;
    if (!cik) {
      unresolved.push(dash);
      continue;
    }
    const primary = sp ?? ndx!;
    const member: UniverseMember = {
      ticker: primary.ticker.replace(/-/g, "."),
      yahoo: dash,
      name: primary.name,
      cik,
      exchange: secRow?.exchange ? (EXCHANGE_MIC[secRow.exchange] ?? null) : null,
      indexes: [...new Set(entries.map((e) => e.index))].sort(),
      sector: primary.sector,
      industry: primary.industry,
      sectorSource: primary.sectorSource,
      isin: ndx?.isin ?? null,
    };
    byCik.set(cik, [...(byCik.get(cik) ?? []), member]);
  }
  const members: UniverseMember[] = [];
  const droppedShareClasses: UniverseBuild["droppedShareClasses"] = [];
  for (const group of byCik.values()) {
    const [kept, ...rest] = group.sort((a, b) => a.ticker.localeCompare(b.ticker));
    kept.indexes = [...new Set(group.flatMap((g) => g.indexes))].sort();
    members.push(kept);
    for (const r of rest) droppedShareClasses.push({ ticker: r.ticker, keptTicker: kept.ticker });
  }
  members.sort((a, b) => a.ticker.localeCompare(b.ticker));
  return { members, droppedShareClasses, unresolved };
}

export function universeHash(members: UniverseMember[]): string {
  const canonical = members.map((m) => `${m.cik}|${m.ticker}|${m.indexes.join(",")}`).join("\n");
  return createHash("sha256").update(canonical).digest("hex");
}

export async function fetchUniverseSources() {
  const [sp, ndx, sec] = await Promise.all([
    politeFetch(SP500_URL, { minGapMs: 500, userAgent: GENERIC_UA }).then((r) => r.text()),
    politeFetch(NDX_URL, { minGapMs: 500, userAgent: GENERIC_UA }).then((r) => r.text()),
    politeFetch(SEC_TICKERS_URL, { minGapMs: 150, userAgent: edgarUserAgent(), accept: "application/json" }).then((r) => r.json()),
  ]);
  return { sp500: parseSp500(sp), ndx: parseNdx(ndx), sec: parseSecTickers(sec) };
}
