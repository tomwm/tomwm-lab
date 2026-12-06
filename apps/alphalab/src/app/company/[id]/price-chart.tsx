"use client";

import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, CartesianGrid } from "recharts";

export function PriceChart({ data }: { data: { date: string; close: number }[] }) {
  if (!data.length) return <p className="text-sm text-muted">No price history.</p>;
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey="date" tick={{ fontSize: 11, fill: "var(--fg-muted)" }} minTickGap={60} tickFormatter={(d: string) => d.slice(0, 7)} stroke="var(--border)" />
          <YAxis tick={{ fontSize: 11, fill: "var(--fg-muted)" }} width={56} domain={["auto", "auto"]} stroke="var(--border)" />
          <Tooltip
            contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", fontSize: 12 }}
            formatter={(v: number) => [v.toFixed(2), "Close"]}
          />
          <Line type="monotone" dataKey="close" stroke="var(--accent)" dot={false} strokeWidth={1.5} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
