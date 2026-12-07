// Point-in-time view of one company's reported facts.
//
// Rule: a fact is visible at as-of date D only if its filing date is strictly
// before D. EDGAR stamps filings accepted up to 22:00 New York time with that
// day's date, which is after our Friday-evening snapshot, so same-day filings
// wait one day. Where a period was reported more than once (a later filing's
// comparatives or a restatement), the latest visible filing wins: the best
// figure the market had on D.

import { CONCEPTS, type ConceptName } from "./concepts";

export type Fact = {
  tag: string;
  unit: string;
  periodStart: string | null;
  periodEnd: string;
  value: number;
  filedAt: string;
  form: string;
};

/** Annual reports. Fiscal years are taken only from these, because some
 * companies (Amazon, for one) put trailing-twelve-month columns in 10-Qs. */
export const ANNUAL_FORMS = /^(10-K|10-KT|20-F|40-F)(\/A)?$/;

export type Picked = { value: number; tag: string; periodEnd: string; filedAt: string; fallback: boolean };

const DAY = 86_400_000;
export const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
export const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);

export const isAnnual = (f: { periodStart: string | null; periodEnd: string }) => f.periodStart != null && days(f.periodStart, f.periodEnd) >= 350 && days(f.periodStart, f.periodEnd) <= 380;

export class PitFacts {
  /** key: tag|unit|start|end → latest visible fact */
  private latest = new Map<string, Fact>();
  /** tag → visible facts with that tag */
  private byTag = new Map<string, Fact[]>();
  readonly fiscalYearEnds: string[]; // ascending

  constructor(facts: Fact[], asOf: string) {
    for (const f of facts) {
      if (!(f.filedAt < asOf)) continue;
      const key = `${f.tag}|${f.unit}|${f.periodStart ?? ""}|${f.periodEnd}`;
      const prev = this.latest.get(key);
      if (!prev || f.filedAt > prev.filedAt) this.latest.set(key, f);
    }
    for (const f of this.latest.values()) {
      const list = this.byTag.get(f.tag);
      if (list) list.push(f);
      else this.byTag.set(f.tag, [f]);
    }
    // Fiscal years = annual periods of the headline flow concepts.
    const anchors = new Set<string>([...CONCEPTS.revenue.tags, ...CONCEPTS.netIncome.tags, ...CONCEPTS.operatingCashFlow.tags]);
    const ends = new Set<string>();
    for (const f of this.latest.values()) if (anchors.has(f.tag) && isAnnual(f) && ANNUAL_FORMS.test(f.form)) ends.add(f.periodEnd);
    // 52/53-week years can produce near-duplicate ends from different tags; keep distinct years only.
    const sorted = [...ends].sort();
    this.fiscalYearEnds = sorted.filter((e, i) => i === sorted.length - 1 || days(e, sorted[i + 1]) > 300);
  }

  private candidates(concept: ConceptName) {
    const c = CONCEPTS[concept];
    return (c.tags as readonly string[]).map((tag, rank) => ({ tag, rank, unit: c.unit }));
  }

  private find(concept: ConceptName, match: (f: Fact) => boolean): Picked | null {
    for (const { tag, rank, unit } of this.candidates(concept)) {
      let best: Fact | null = null;
      for (const f of this.byTag.get(tag) ?? []) {
        if (f.unit !== unit || !match(f)) continue;
        if (!best || f.filedAt > best.filedAt) best = f;
      }
      if (best) return { value: best.value, tag, periodEnd: best.periodEnd, filedAt: best.filedAt, fallback: rank > 0 };
    }
    return null;
  }

  /** Value for the fiscal year ending at (about) `fyEnd`. */
  annual(concept: ConceptName, fyEnd: string): Picked | null {
    const c = CONCEPTS[concept];
    if (c.kind === "duration") return this.find(concept, (f) => isAnnual(f) && Math.abs(days(f.periodEnd, fyEnd)) <= 7);
    // Instants: balance at the year end. dei share counts are dated a few weeks after the year end.
    const window = concept === "sharesOutstanding" ? 100 : 7;
    return this.find(concept, (f) => f.periodStart == null && days(fyEnd, f.periodEnd) >= -7 && days(fyEnd, f.periodEnd) <= window);
  }

  /** Last `n` fiscal years, oldest first (fewer if not yet filed). */
  lastYears(n: number): string[] {
    return this.fiscalYearEnds.slice(-n);
  }

  /** The most recent instant value of a balance-sheet concept. */
  latestInstant(concept: ConceptName): Picked | null {
    let best: Picked | null = null;
    for (const { tag, rank, unit } of this.candidates(concept)) {
      for (const f of this.byTag.get(tag) ?? []) {
        if (f.unit !== unit || f.periodStart != null) continue;
        if (!best || f.periodEnd > best.periodEnd || (f.periodEnd === best.periodEnd && rank === 0 && best.fallback)) {
          best = { value: f.value, tag, periodEnd: f.periodEnd, filedAt: f.filedAt, fallback: rank > 0 };
        }
      }
    }
    return best;
  }

  /**
   * The most recently ended period of a duration concept, any length
   * (quarter, year-to-date or year); among equal ends the shortest period,
   * which is the most current. Used for weighted-average share counts.
   */
  latestDuration(concept: ConceptName): Picked | null {
    for (const { tag, rank, unit } of this.candidates(concept)) {
      let best: Fact | null = null;
      for (const f of this.byTag.get(tag) ?? []) {
        if (f.unit !== unit || f.periodStart == null) continue;
        const better =
          !best ||
          f.periodEnd > best.periodEnd ||
          (f.periodEnd === best.periodEnd && days(f.periodStart, f.periodEnd) < days(best.periodStart!, best.periodEnd)) ||
          (f.periodEnd === best.periodEnd && f.periodStart === best.periodStart && f.filedAt > best.filedAt);
        if (better) best = f;
      }
      if (best) return { value: best.value, tag, periodEnd: best.periodEnd, filedAt: best.filedAt, fallback: rank > 0 };
    }
    return null;
  }

  /**
   * Trailing twelve months for a flow concept: the last fiscal year plus the
   * year-to-date since it, minus the same year-to-date a year earlier.
   * Falls back to the last fiscal year when no later quarter is filed.
   */
  ttm(concept: ConceptName): (Picked & { method: "fy" | "fy+ytd" }) | null {
    const fy = this.fiscalYearEnds.at(-1);
    if (!fy) return null;
    const annual = this.annual(concept, fy);
    if (!annual) return null;
    // Latest YTD period that starts right after the fiscal year.
    const ytd = this.find(concept, (f) => f.periodStart != null && Math.abs(days(fy, f.periodStart)) <= 7 && days(f.periodStart, f.periodEnd) < 340 && days(f.periodStart, f.periodEnd) > 60);
    if (!ytd) return { ...annual, method: "fy" };
    // Pick the latest such YTD (find returns latest filed; prefer latest end).
    let latestYtd = ytd;
    for (const { tag, unit } of this.candidates(concept)) {
      for (const f of this.byTag.get(tag) ?? []) {
        if (f.unit !== unit || f.periodStart == null) continue;
        if (Math.abs(days(fy, f.periodStart)) <= 7 && days(f.periodStart, f.periodEnd) > 60 && days(f.periodStart, f.periodEnd) < 340 && f.periodEnd > latestYtd.periodEnd && tag === latestYtd.tag) {
          latestYtd = { value: f.value, tag, periodEnd: f.periodEnd, filedAt: f.filedAt, fallback: latestYtd.fallback };
        }
      }
    }
    const ytdLen = days(addDays(fy, 1), latestYtd.periodEnd);
    const prior = this.find(
      concept,
      (f) => f.tag === latestYtd.tag && f.periodStart != null && Math.abs(days(f.periodEnd, addDays(latestYtd.periodEnd, -365))) <= 10 && Math.abs(days(f.periodStart, f.periodEnd) - ytdLen) <= 10,
    );
    if (!prior) return { ...annual, method: "fy" };
    return {
      value: annual.value + latestYtd.value - prior.value,
      tag: latestYtd.tag,
      periodEnd: latestYtd.periodEnd,
      filedAt: latestYtd.filedAt > annual.filedAt ? latestYtd.filedAt : annual.filedAt,
      fallback: annual.fallback || latestYtd.fallback,
      method: "fy+ytd",
    };
  }
}
