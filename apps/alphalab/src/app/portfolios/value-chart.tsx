"use client";

import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export type ChartSeries = { key: string; label: string; color: string; dash?: string; width?: number };

/** Portfolio values indexed to 100 at the start, one line per portfolio. */
export function ValueChart({ data, series }: { data: Record<string, number | string>[]; series: ChartSeries[] }) {
  if (data.length < 2) return <p className="text-sm text-muted">Not enough history to chart yet.</p>;
  return (
    <div className="h-72">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey="date" tick={{ fontSize: 11, fill: "var(--fg-muted)" }} minTickGap={50} tickFormatter={(d: string) => d.slice(5)} stroke="var(--border)" />
          <YAxis tick={{ fontSize: 11, fill: "var(--fg-muted)" }} width={44} domain={["auto", "auto"]} stroke="var(--border)" tickFormatter={(v: number) => v.toFixed(0)} />
          <Tooltip
            contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", fontSize: 12 }}
            labelStyle={{ color: "var(--fg-muted)" }}
            formatter={(v: number, key: string) => [v.toFixed(2), series.find((s) => s.key === key)?.label ?? key]}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} formatter={(key: string) => series.find((s) => s.key === key)?.label ?? key} />
          {series.map((s) => (
            <Line key={s.key} type="linear" dataKey={s.key} stroke={s.color} strokeDasharray={s.dash} strokeWidth={s.width ?? 1.5} dot={false} isAnimationActive={false} connectNulls />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
