// Filing text for the full-information AI arm (ARCHITECTURE §5.2): the
// business, risk-factor and MD&A sections of the latest 10-K, the MD&A and
// risk updates of the latest 10-Q, and recent 8-Ks, from EDGAR. Point in
// time: a round sees only documents filed before its as-of date. Section
// text is truncated; 8-K exhibits (where press releases live) aren't read.

import * as cheerio from "cheerio";
import { edgarUserAgent, politeFetchText } from "./http";

export type FilingRef = { accession: string; form: string; filedAt: string; reportDate: string | null; primaryDocument: string; items: string | null };

export async function fetchSubmissions(cik: string): Promise<FilingRef[]> {
  const text = await politeFetchText(`https://data.sec.gov/submissions/CIK${cik}.json`, { minGapMs: 150, userAgent: edgarUserAgent(), accept: "application/json" });
  const r = JSON.parse(text).filings?.recent ?? {};
  const n = (r.accessionNumber ?? []).length;
  const out: FilingRef[] = [];
  for (let i = 0; i < n; i++) {
    out.push({ accession: r.accessionNumber[i], form: r.form[i], filedAt: r.filingDate[i], reportDate: r.reportDate?.[i] || null, primaryDocument: r.primaryDocument[i], items: r.items?.[i] || null });
  }
  return out;
}

export const filingUrl = (cik: string, f: FilingRef) => `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${f.accession.replace(/-/g, "")}/${f.primaryDocument}`;

/** The filings a round reads, all filed strictly before `asOf`. */
export function selectFilings(all: FilingRef[], asOf: string, eightKDays: number): FilingRef[] {
  const before = all.filter((f) => f.filedAt < asOf && f.primaryDocument);
  const latest = (form: string) => before.filter((f) => f.form === form).sort((a, b) => (a.filedAt < b.filedAt ? 1 : -1))[0];
  const k = latest("10-K");
  const q = latest("10-Q");
  const since = new Date(Date.parse(`${asOf}T00:00:00Z`) - eightKDays * 86400000).toISOString().slice(0, 10);
  const eightKs = before
    .filter((f) => f.form === "8-K" && f.filedAt >= since)
    .sort((a, b) => (a.filedAt < b.filedAt ? 1 : -1))
    .slice(0, 5);
  return [k, q && (!k || q.filedAt > k.filedAt) ? q : undefined, ...eightKs].filter((f): f is FilingRef => !!f);
}

export function htmlToText(html: string): string {
  const $ = cheerio.load(html);
  $("script, style, ix\\:header").remove();
  $("p, div, tr, li, br, h1, h2, h3, h4, h5, h6, table").each((_, el) => {
    $(el).append("\n");
  });
  return $.root()
    .text()
    .replace(/[ \t ​]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

/**
 * The longest span from a heading to the next heading: the table of contents
 * repeats every heading, so the shortest match is usually the contents line.
 */
export function extractSection(text: string, start: RegExp, end: RegExp): string | null {
  const re = new RegExp(start.source, "gi");
  let best: string | null = null;
  for (const m of text.matchAll(re)) {
    const from = m.index!;
    const rest = text.slice(from + m[0].length);
    const e = rest.search(new RegExp(end.source, "i"));
    const chunk = text.slice(from, e < 0 ? Math.min(text.length, from + 400_000) : from + m[0].length + e).trim();
    if (!best || chunk.length > best.length) best = chunk;
  }
  return best && best.length > 400 ? best : null;
}

const truncate = (s: string | null, max: number) => (s == null ? null : s.length <= max ? s : `${s.slice(0, max)}\n[… truncated at ${max} characters of ${s.length}]`);

const K = {
  business: [/item\s*1\.?\s*business\b/, /item\s*1a\.?\s*risk\s*factors/],
  risk: [/item\s*1a\.?\s*risk\s*factors/, /item\s*1b\.?|item\s*1c\.?\s*cybersecurity|item\s*2\.?\s*properties/],
  mdna: [/item\s*7\.?\s*management['’]?s\s*discussion/, /item\s*7a\.?|item\s*8\.?\s*financial\s*statements/],
} as const;
const Q = {
  mdna: [/item\s*2\.?\s*management['’]?s\s*discussion/, /item\s*3\.?\s*quantitative|item\s*4\.?\s*controls/],
  risk: [/item\s*1a\.?\s*risk\s*factors/, /item\s*2\.?\s*unregistered|item\s*3\.?\s*defaults|item\s*5\.?\s*other|item\s*6\.?\s*exhibits/],
} as const;

export function sectionsFor(form: string, text: string, items: string | null, maxChars: number): Record<string, string> {
  const out: Record<string, string | null> = {};
  if (form === "10-K") for (const [k, [a, b]] of Object.entries(K)) out[k] = truncate(extractSection(text, a, b), maxChars);
  else if (form === "10-Q") for (const [k, [a, b]] of Object.entries(Q)) out[k] = truncate(extractSection(text, a, b), maxChars);
  else {
    out.items = items;
    out.text = truncate(text, Math.min(maxChars, 6000));
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v != null)) as Record<string, string>;
}

export async function fetchFilingSections(cik: string, f: FilingRef, maxChars: number) {
  const url = filingUrl(cik, f);
  const html = await politeFetchText(url, { minGapMs: 150, userAgent: edgarUserAgent(), accept: "text/html" });
  const sections = sectionsFor(f.form, htmlToText(html), f.items, maxChars);
  return { url, sections };
}
