// Bank of England database: SONIA (series IUDSOIA), the rate cash earns in
// every portfolio and the cash benchmark.

import { politeFetch, GENERIC_UA } from "./http";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function soniaUrl(fromDate: string): string {
  const [y, m, d] = fromDate.split("-");
  const from = `${d}/${MONTHS[Number(m) - 1]}/${y}`;
  return `https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=${from}&Dateto=now&SeriesCodes=IUDSOIA&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N`;
}

export function parseSoniaCsv(csv: string): { date: string; ratePct: number }[] {
  const lines = csv.trim().split(/\r?\n/);
  if (!/^DATE,IUDSOIA/.test(lines[0] ?? "")) throw new Error("Unexpected SONIA CSV header: " + lines[0]);
  return lines.slice(1).flatMap((line) => {
    const [dateStr, rate] = line.split(",");
    const m = /^(\d{2}) (\w{3}) (\d{4})$/.exec(dateStr.trim());
    const v = Number(rate);
    if (!m || !Number.isFinite(v)) return [];
    const month = String(MONTHS.indexOf(m[2]) + 1).padStart(2, "0");
    return [{ date: `${m[3]}-${month}-${m[1]}`, ratePct: v }];
  });
}

export async function fetchSonia(fromDate: string) {
  const res = await politeFetch(soniaUrl(fromDate), { minGapMs: 1000, userAgent: GENERIC_UA });
  return parseSoniaCsv(await res.text());
}
