// Exchange trading calendars, computed from the published holiday rules so
// they work for any year without a data feed. Checked against the price
// history in tests (a weekday with no bars must be a holiday here).
//
// US (NYSE/Nasdaq): New Year, MLK, Presidents, Good Friday, Memorial,
// Juneteenth (from 2022), Independence, Labor, Thanksgiving, Christmas.
// Saturday holidays move to Friday, Sunday holidays to Monday; New Year on a
// Saturday is not moved (NYSE rule 7.2). One-off closures (national days of
// mourning) are listed in US_SPECIAL.
// UK (LSE): New Year, Good Friday, Easter Monday, early May, spring and
// summer bank holidays, Christmas, Boxing Day, with substitute days, plus
// one-off closures in UK_SPECIAL.

export type Calendar = "US" | "UK";

const US_SPECIAL = new Set(["2012-10-29", "2012-10-30", "2018-12-05", "2025-01-09"]);
const UK_SPECIAL = new Set(["2012-06-04", "2012-06-05", "2020-05-08", "2022-06-02", "2022-06-03", "2022-09-19", "2023-05-08"]);

const iso = (d: Date) => d.toISOString().slice(0, 10);
const ymd = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
const dow = (d: Date) => d.getUTCDay();
const plus = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);

/** nth weekday (0 = Sunday) of a month; n = -1 for the last. */
function nthWeekday(y: number, m: number, weekday: number, n: number): Date {
  if (n > 0) {
    const first = ymd(y, m, 1);
    return plus(first, ((weekday - dow(first) + 7) % 7) + (n - 1) * 7);
  }
  const last = plus(ymd(y, m + 1, 1), -1);
  return plus(last, -((dow(last) - weekday + 7) % 7));
}

/** Western Easter Sunday (anonymous Gregorian algorithm). */
export function easter(y: number): Date {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return ymd(y, month, day);
}

const usObserved = (d: Date) => (dow(d) === 6 ? plus(d, -1) : dow(d) === 0 ? plus(d, 1) : d);

function usHolidays(y: number): string[] {
  const out = [
    dow(ymd(y, 1, 1)) === 0 ? ymd(y, 1, 2) : ymd(y, 1, 1), // Saturday New Year: no substitute
    nthWeekday(y, 1, 1, 3),
    nthWeekday(y, 2, 1, 3),
    plus(easter(y), -2),
    nthWeekday(y, 5, 1, -1),
    usObserved(ymd(y, 7, 4)),
    nthWeekday(y, 9, 1, 1),
    nthWeekday(y, 11, 4, 4),
    usObserved(ymd(y, 12, 25)),
  ];
  if (y >= 2022) out.push(usObserved(ymd(y, 6, 19)));
  return out.filter((d) => dow(d) !== 6).map(iso);
}

function ukHolidays(y: number): string[] {
  const out: Date[] = [];
  const ny = ymd(y, 1, 1);
  out.push(dow(ny) === 6 ? ymd(y, 1, 3) : dow(ny) === 0 ? ymd(y, 1, 2) : ny);
  out.push(plus(easter(y), -2), plus(easter(y), 1));
  if (y !== 2020) out.push(nthWeekday(y, 5, 1, 1)); // 2020: moved to 8 May (special)
  if (y !== 2012 && y !== 2022) out.push(nthWeekday(y, 5, 1, -1)); // moved for jubilees (special)
  out.push(nthWeekday(y, 8, 1, -1));
  const xmas = ymd(y, 12, 25);
  const boxing = ymd(y, 12, 26);
  if (dow(xmas) === 6) out.push(ymd(y, 12, 27), ymd(y, 12, 28));
  else if (dow(xmas) === 0) out.push(ymd(y, 12, 26), ymd(y, 12, 27));
  else if (dow(xmas) === 5) out.push(xmas, ymd(y, 12, 28));
  else out.push(xmas, boxing);
  return out.map(iso);
}

const cache = new Map<string, Set<string>>();
function holidays(cal: Calendar, y: number): Set<string> {
  const key = `${cal}${y}`;
  if (!cache.has(key)) cache.set(key, new Set([...(cal === "US" ? usHolidays(y) : ukHolidays(y)), ...[...(cal === "US" ? US_SPECIAL : UK_SPECIAL)].filter((d) => d.startsWith(String(y)))]));
  return cache.get(key)!;
}

export function isSession(cal: Calendar, date: string): boolean {
  const d = new Date(`${date}T00:00:00Z`);
  if (dow(d) === 0 || dow(d) === 6) return false;
  return !holidays(cal, d.getUTCFullYear()).has(date);
}

/** The first trading session strictly after `date`. */
export function nextSession(cal: Calendar, date: string): string {
  let d = plus(new Date(`${date}T00:00:00Z`), 1);
  while (!isSession(cal, iso(d))) d = plus(d, 1);
  return iso(d);
}

/** Sessions in (from, to], in order. */
export function sessionsBetween(cal: Calendar, from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = nextSession(cal, from); d <= to; d = nextSession(cal, d)) out.push(d);
  return out;
}

export function calendarFor(exchangeId: string | null): Calendar {
  return exchangeId === "XLON" ? "UK" : "US";
}
