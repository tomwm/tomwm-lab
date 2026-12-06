"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { ExplorerRow } from "@/lib/queries";
import { formatMetric } from "@/lib/format";

const COLUMNS: { key: string; label: string; title?: string }[] = [
  { key: "price", label: "Price" },
  { key: "market_cap", label: "Mkt cap" },
  { key: "quality_score", label: "Quality" },
  { key: "valuation_score", label: "Value" },
  { key: "growth_score", label: "Growth" },
  { key: "resilience_score", label: "Resil." , title: "Financial resilience" },
  { key: "momentum_score", label: "Mom." , title: "Momentum" },
  { key: "pe", label: "P/E" },
  { key: "fcf_yield", label: "FCF yld" },
  { key: "roic_5y_median", label: "ROIC 5y", title: "Median return on invested capital, last 5 fiscal years" },
  { key: "return_12m", label: "12m" },
  { key: "data_coverage", label: "Data", title: "Share of key inputs available" },
];

export function ExplorerTable({ rows }: { rows: ExplorerRow[] }) {
  const [q, setQ] = useState("");
  const [sector, setSector] = useState("");
  const [sort, setSort] = useState<{ key: string; desc: boolean }>({ key: "market_cap", desc: true });

  const sectors = useMemo(() => [...new Set(rows.map((r) => r.sector ?? "Unknown"))].sort(), [rows]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const filtered = rows.filter(
      (r) => (!sector || (r.sector ?? "Unknown") === sector) && (!needle || r.ticker.toLowerCase().includes(needle) || r.name.toLowerCase().includes(needle)),
    );
    const val = (r: ExplorerRow) => (sort.key === "ticker" ? r.ticker : sort.key === "sector" ? (r.sector ?? "") : r.metrics[sort.key]);
    return filtered.sort((a, b) => {
      const x = val(a);
      const y = val(b);
      // Missing values always sort last, whichever direction.
      if (x == null && y == null) return a.ticker.localeCompare(b.ticker);
      if (x == null) return 1;
      if (y == null) return -1;
      const c = typeof x === "string" ? x.localeCompare(y as string) : (x as number) - (y as number);
      return (sort.desc ? -c : c) || a.ticker.localeCompare(b.ticker);
    });
  }, [rows, q, sector, sort]);

  const header = (key: string, label: string, title?: string, align = "text-right") => (
    <th key={key} title={title} className={`px-2 py-2 font-medium ${align} whitespace-nowrap`}>
      <button
        className={`hover:text-fg ${sort.key === key ? "text-fg" : ""}`}
        onClick={() => setSort((sOld) => ({ key, desc: sOld.key === key ? !sOld.desc : key !== "ticker" && key !== "sector" }))}
      >
        {label}
        {sort.key === key ? (sort.desc ? " ↓" : " ↑") : ""}
      </button>
    </th>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search ticker or name"
          className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm w-full sm:w-64 focus:outline-none focus:ring-2 focus:ring-accent"
        />
        <select value={sector} onChange={(e) => setSector(e.target.value)} className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm">
          <option value="">All sectors</option>
          {sectors.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <span className="text-sm text-muted self-center">{shown.length} shown</span>
      </div>
      <div className="overflow-x-auto border border-border rounded-lg bg-surface">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted border-b border-border bg-surface-2">
            <tr>
              {header("ticker", "Ticker", undefined, "text-left")}
              <th className="px-2 py-2 font-medium text-left">Company</th>
              {header("sector", "Sector", undefined, "text-left")}
              {COLUMNS.map((c) => header(c.key, c.label, c.title))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className="border-b border-border last:border-0 hover:bg-surface-2">
                <td className="px-2 py-1.5 font-medium">
                  <Link href={`/company/${r.id}`} className="text-accent hover:underline">
                    {r.ticker}
                  </Link>
                </td>
                <td className="px-2 py-1.5 max-w-56 truncate" title={r.name}>
                  {r.name}
                </td>
                <td className="px-2 py-1.5 text-muted whitespace-nowrap">{r.sector ?? "—"}</td>
                {COLUMNS.map((c) => (
                  <td key={c.key} className={`px-2 py-1.5 num ${c.key === "data_coverage" && (r.metrics[c.key] ?? 0) < 1 ? "text-warn" : ""}`}>
                    {formatMetric(c.key, r.metrics[c.key] ?? null)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
