// SEC EDGAR XBRL "companyfacts": every value each filing reported, with the
// date the filing became public. This is what makes the fundamentals
// point-in-time. Fair-access rule: at most 10 requests a second with a
// declared contact; we stay well under it.

import { createHash } from "crypto";
import { politeFetch, politeFetchText, edgarUserAgent, HttpError } from "./http";
import { INGESTED_TAGS } from "@/engine/concepts";

export const companyFactsUrl = (cik: string) => `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`;

/** Facts for periods ending before this are not ingested. */
export const EARLIEST_PERIOD_END = "2010-01-01";

type RawFact = { start?: string; end: string; val: number; accn: string; fy?: number; fp?: string; form: string; filed: string };

export type CompanyFacts = {
  cik: number;
  entityName: string;
  facts: Record<string, Record<string, { units: Record<string, RawFact[]> }>>;
};

export type FactRow = {
  id: string;
  tag: string;
  unit: string;
  periodStart: string | null;
  periodEnd: string;
  value: number;
  form: string;
  fiscalYear: number | null;
  fiscalPeriod: string | null;
  accession: string;
  filedAt: string;
};

const ACCEPTED_FORMS = /^(10-K|10-Q|10-KT|10-QT|20-F|40-F|8-K)(\/A)?$/;

export function extractFacts(cf: CompanyFacts): { rows: FactRow[]; rejected: number; taxonomies: string[] } {
  const rows: FactRow[] = [];
  let rejected = 0;
  const cik = String(cf.cik).padStart(10, "0");
  for (const [taxonomy, tags] of Object.entries(cf.facts ?? {})) {
    for (const [name, body] of Object.entries(tags)) {
      const tag = `${taxonomy}:${name}`;
      if (!INGESTED_TAGS.has(tag)) continue;
      for (const [unit, facts] of Object.entries(body.units)) {
        for (const f of facts) {
          if (f.end < EARLIEST_PERIOD_END) continue;
          if (!ACCEPTED_FORMS.test(f.form) || typeof f.val !== "number" || !Number.isFinite(f.val) || !f.filed) {
            rejected++;
            continue;
          }
          const key = [cik, tag, unit, f.start ?? "", f.end, f.accn].join("|");
          rows.push({
            id: "ff_" + createHash("sha1").update(key).digest("hex").slice(0, 24),
            tag,
            unit,
            periodStart: f.start ?? null,
            periodEnd: f.end,
            value: f.val,
            form: f.form,
            fiscalYear: f.fy ?? null,
            fiscalPeriod: f.fp ?? null,
            accession: f.accn,
            filedAt: f.filed,
          });
        }
      }
    }
  }
  return { rows, rejected, taxonomies: Object.keys(cf.facts ?? {}) };
}

export async function fetchCompanyFacts(cik: string): Promise<CompanyFacts | null> {
  try {
    const text = await politeFetchText(companyFactsUrl(cik), { minGapMs: 150, userAgent: edgarUserAgent(), accept: "application/json" });
    return JSON.parse(text) as CompanyFacts;
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) return null; // no XBRL facts for this filer
    throw err;
  }
}

// ------------------------------------------------------------ daily index

const PERIODIC_FORMS = new Set(["10-K", "10-K/A", "10-Q", "10-Q/A", "10-KT", "20-F", "20-F/A", "40-F"]);

export function dailyIndexUrl(date: string): string {
  const [y, m, d] = date.split("-");
  const qtr = Math.floor((Number(m) - 1) / 3) + 1;
  return `https://www.sec.gov/Archives/edgar/daily-index/${y}/QTR${qtr}/form.${y}${m}${d}.idx`;
}

/** CIKs (10-digit) that filed a periodic report in one day's form index. */
export function parseFormIndex(text: string): Set<string> {
  const ciks = new Set<string>();
  const body = text.split(/\n-{20,}\n/)[1] ?? "";
  for (const line of body.split("\n")) {
    const m = /^(\S+(?: \S+)*?)\s{2,}.+?\s{2,}(\d+)\s{2,}\d{8}\s{2,}\S+/.exec(line);
    if (m && PERIODIC_FORMS.has(m[1])) ciks.add(m[2].padStart(10, "0"));
  }
  return ciks;
}

/** Periodic filers on `date`; an empty set for weekends and holidays (no index). */
export async function fetchDailyFilers(date: string): Promise<Set<string>> {
  try {
    const res = await politeFetch(dailyIndexUrl(date), { minGapMs: 150, userAgent: edgarUserAgent() });
    return parseFormIndex(await res.text());
  } catch (err) {
    // SEC answers 403 (not 404) for days with no index. A blocked User-Agent
    // would also be 403, but the companyfacts fetches that follow would then
    // fail loudly, so it can't go unnoticed.
    if (err instanceof HttpError && (err.status === 404 || err.status === 403)) return new Set();
    throw err;
  }
}
