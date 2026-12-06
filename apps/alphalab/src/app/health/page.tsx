import { healthSummary, latestSnapshot } from "@/lib/queries";
import { int } from "@/lib/format";
import { days } from "@/engine/pit";

function Fresh({ label, date, maxDays }: { label: string; date?: string | null; maxDays: number }) {
  const today = new Date().toISOString().slice(0, 10);
  const age = date ? days(date, today) : null;
  const ok = age != null && age <= maxDays;
  return (
    <div className="bg-surface border border-border rounded-lg px-4 py-3">
      <div className="text-xs text-muted">{label}</div>
      <div className="text-lg font-semibold tabular-nums">{date ?? "—"}</div>
      <div className={`text-xs ${ok ? "text-good" : "text-bad"}`}>{age == null ? "no data" : ok ? `${age} days old` : `stale: ${age} days old (limit ${maxDays})`}</div>
    </div>
  );
}

export default async function HealthPage() {
  const h = await healthSummary();
  const snap = await latestSnapshot();
  const stats = snap ? (JSON.parse(snap.statsJson) as Record<string, number>) : null;
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Data health</h1>

      <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Fresh label="Last price bar" date={h.lastPrice} maxDays={4} />
        <Fresh label="Last GBP/USD rate" date={h.lastFx} maxDays={4} />
        <Fresh label="Last SONIA fixing" date={h.lastSonia} maxDays={6} />
        <Fresh label="Last SEC filing seen" date={h.lastFiling} maxDays={45} />
      </section>

      <section className="grid md:grid-cols-2 gap-4">
        <div className="border border-border rounded-lg bg-surface p-4 text-sm space-y-1">
          <h2 className="font-semibold mb-2">Stored data</h2>
          <p>{int(h.counts?.companies)} companies · {int(h.counts?.facts)} reported facts</p>
          <p>{int(h.counts?.bars)} daily price bars · {int(h.counts?.actions)} dividends and splits</p>
        </div>
        <div className="border border-border rounded-lg bg-surface p-4 text-sm space-y-1">
          <h2 className="font-semibold mb-2">Latest snapshot {snap ? snap.asOf.slice(0, 10) : ""}</h2>
          {stats ? (
            <>
              <p>{stats.securities} securities, {stats.fullCoverage} with every key input</p>
              <p>{stats.noPrice} without a current price · {stats.debtInferredZero} with debt taken as zero (none tagged)</p>
              <p className="text-xs text-muted font-mono break-all">hash {snap!.contentHash}</p>
            </>
          ) : (
            <p className="text-muted">None built yet.</p>
          )}
        </div>
      </section>

      <section>
        <h2 className="text-sm font-semibold mb-2">Recent jobs</h2>
        <Table
          head={["Job", "Status", "Attempts", "Started", "Summary"]}
          rows={h.jobs.map((j) => [j.id, j.status, String(j.attempts), j.startedAt.slice(0, 16).replace("T", " "), j.error?.split("\n")[0] ?? j.summary ?? ""])}
          tone={(r) => (r[1] === "failed" ? "text-bad" : r[1] === "running" ? "text-warn" : "")}
        />
      </section>

      <section>
        <h2 className="text-sm font-semibold mb-2">Ingestion problems ({h.problems.length})</h2>
        {h.problems.length ? (
          <Table
            head={["When", "Provider", "Dataset", "Subject", "Status", "Detail"]}
            rows={h.problems.map((p) => [p.startedAt.slice(0, 16).replace("T", " "), p.provider, p.dataset, p.subject ?? "", p.status, p.message ?? `${p.rowsRejected} rows flagged`])}
            tone={(r) => (r[4] === "failed" ? "text-bad" : "text-warn")}
          />
        ) : (
          <p className="text-sm text-muted">None.</p>
        )}
      </section>

      <section>
        <h2 className="text-sm font-semibold mb-2">Securities with prices behind the latest date ({h.stale.length})</h2>
        {h.stale.length ? <Table head={["Security", "Last good bar"]} rows={h.stale.map((x) => [x.security_id, x.last])} /> : <p className="text-sm text-muted">None.</p>}
      </section>
    </div>
  );
}

function Table({ head, rows, tone }: { head: string[]; rows: string[][]; tone?: (r: string[]) => string }) {
  return (
    <div className="overflow-x-auto border border-border rounded-lg bg-surface">
      <table className="w-full text-sm">
        <thead className="text-xs text-muted bg-surface-2 border-b border-border">
          <tr>{head.map((h) => <th key={h} className="px-3 py-2 text-left font-medium">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={`border-b border-border last:border-0 ${tone?.(r) ?? ""}`}>
              {r.map((c, j) => <td key={j} className="px-3 py-1.5 align-top">{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
