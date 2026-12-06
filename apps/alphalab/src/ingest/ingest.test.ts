import { describe, expect, it } from "vitest";
import { parseChart } from "./yahoo";
import { parseSoniaCsv } from "./boe";
import { mergeUniverse, type IndexMember, type SecTicker } from "./universe";
import { extractFacts } from "./edgar";

const ts = (d: string) => Date.parse(d + "T14:30:00Z") / 1000;

describe("yahoo chart", () => {
  const json = (currency = "USD", live?: { start: number; end: number }) => ({
    chart: {
      error: null,
      result: [
        {
          meta: { currency, exchangeTimezoneName: "America/New_York", currentTradingPeriod: live ? { regular: live } : undefined },
          timestamp: [ts("2024-06-07"), ts("2024-06-10"), ts("2024-06-11")],
          indicators: { quote: [{ open: [120, 121, 122], high: [121, 122, 123], low: [119, 120, 121], close: [120.9, 121.8, 122.5], volume: [400, 300, 200] }] },
          events: { splits: { x: { date: ts("2024-06-10"), numerator: 10, denominator: 1 } }, dividends: { y: { date: ts("2024-06-07"), amount: 0.01 } } },
        },
      ],
    },
  });

  it("undoes split adjustment so bars are raw", () => {
    const d = parseChart(json(), ts("2024-06-12"));
    expect(d.bars[0]).toMatchObject({ date: "2024-06-07", close: 1209 });
    expect(d.bars[0].volume).toBe(40);
    expect(d.bars[1].close).toBeCloseTo(121.8, 10);
    expect(d.dividends[0].amount).toBeCloseTo(0.1, 10);
  });

  it("drops a session still in progress", () => {
    const d = parseChart(json("USD", { start: ts("2024-06-11"), end: ts("2024-06-11") + 6 * 3600 }), ts("2024-06-11") + 60);
    expect(d.bars.map((b) => b.date)).toEqual(["2024-06-07", "2024-06-10"]);
  });

  it("converts pence quotes to pounds", () => {
    const d = parseChart(json("GBp"), ts("2024-06-12"));
    expect(d.currency).toBe("GBP");
    expect(d.bars[2].close).toBeCloseTo(1.225, 10);
  });
});

describe("SONIA csv", () => {
  it("parses dates and rates", () => {
    expect(parseSoniaCsv("DATE,IUDSOIA\n02 Nov 2026,3.7352\n03 Nov 2026,3.7342\n")).toEqual([
      { date: "2026-11-02", ratePct: 3.7352 },
      { date: "2026-11-03", ratePct: 3.7342 },
    ]);
  });
});

describe("universe merge", () => {
  const m = (ticker: string, index: "SP500" | "NDX", cik: string | null): IndexMember => ({ ticker, name: ticker, index, cik, sector: "Tech", industry: null, sectorSource: "t", isin: null });
  const sec = new Map<string, SecTicker>([
    ["GOOG", { cik: "0001652044", name: "Alphabet", ticker: "GOOG", exchange: "Nasdaq" }],
    ["GOOGL", { cik: "0001652044", name: "Alphabet", ticker: "GOOGL", exchange: "Nasdaq" }],
    ["ARM", { cik: "0001973239", name: "Arm", ticker: "ARM", exchange: "Nasdaq" }],
  ]);
  it("keeps one security per company and merges index tags", () => {
    const b = mergeUniverse([[m("GOOGL", "SP500", "0001652044"), m("GOOG", "SP500", "0001652044"), m("BRK.B", "SP500", "0001067983")], [m("GOOGL", "NDX", null), m("ARM", "NDX", null), m("ZZZ", "NDX", null)]], sec);
    expect(b.members.map((x) => x.ticker)).toEqual(["ARM", "BRK.B", "GOOG"]);
    expect(b.members.find((x) => x.ticker === "GOOG")!.indexes).toEqual(["NDX", "SP500"]);
    expect(b.members.find((x) => x.ticker === "BRK.B")!.yahoo).toBe("BRK-B");
    expect(b.droppedShareClasses).toEqual([{ ticker: "GOOGL", keptTicker: "GOOG" }]);
    expect(b.unresolved).toEqual(["ZZZ"]);
  });
});

describe("EDGAR extraction", () => {
  it("keeps only whitelisted tags and recent periods, with stable ids", () => {
    const cf = {
      cik: 320193,
      entityName: "Apple",
      facts: {
        "us-gaap": {
          Revenues: { units: { USD: [{ start: "2023-10-01", end: "2024-09-28", val: 391e9, accn: "a1", form: "10-K", filed: "2024-11-01" }, { start: "2008-10-01", end: "2009-09-26", val: 1, accn: "a0", form: "10-K", filed: "2009-11-01" }] } },
          SomethingElse: { units: { USD: [{ end: "2024-09-28", val: 5, accn: "a1", form: "10-K", filed: "2024-11-01" }] } },
        },
      },
    };
    const a = extractFacts(cf);
    const b = extractFacts(cf);
    expect(a.rows).toHaveLength(1);
    expect(a.rows[0].id).toBe(b.rows[0].id);
    expect(a.rows[0].filedAt).toBe("2024-11-01");
  });
});

import { parseFormIndex, dailyIndexUrl } from "./edgar";
describe("EDGAR daily index", () => {
  it("finds periodic filers and ignores other forms", () => {
    const idx = [
      "Form Type   Company Name   CIK",
      "-----------------------------------------------------------",
      "1-A              MINISTRY PARTNERS INVESTMENT COMPANY, LLC                     944130      20261204    edgar/data/944130/x.txt",
      "10-Q             ABERCROMBIE & FITCH CO /DE/                                   1018840     20261204    edgar/data/1018840/y.txt",
      "SC 13G           SOME  HOLDER                                                  5555        20261204    edgar/data/5555/z.txt",
      "10-K/A           APPLE INC                                                     320193      20261204    edgar/data/320193/w.txt",
    ].join("\n");
    expect([...parseFormIndex(idx)].sort()).toEqual(["0000320193", "0001018840"]);
  });
  it("builds the quarter path", () => {
    expect(dailyIndexUrl("2026-12-04")).toBe("https://www.sec.gov/Archives/edgar/daily-index/2026/QTR4/form.20261204.idx");
  });
});
