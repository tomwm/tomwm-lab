import Link from "next/link";
import { desc } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { latestSnapshot, healthSummary } from "@/lib/queries";
import { int } from "@/lib/format";

const PHASES = [
  { n: 1, title: "Financial foundation", note: "US universe, SEC fundamentals, prices, metrics, explorer", status: "built (local)" },
  { n: 2, title: "Buffett Quant", note: "Valuation models, screening, ranking, frozen config", status: "frozen (@2)" },
  { n: 3, title: "Execution and benchmarks", note: "Paper trading engine, ledgers, VUAG / VWRP / SONIA", status: "built (dry run)" },
  { n: 4, title: "Buffett triad (MVP)", note: "Quant vs AI (structured) vs AI (full information)", status: "built (mock-tested)" },
];

export default async function Overview() {
  const [uv] = await db.select().from(s.universeVersions).orderBy(desc(s.universeVersions.version)).limit(1);
  const snap = await latestSnapshot();
  const h = await healthSummary();
  const stats = snap ? (JSON.parse(snap.statsJson) as { securities: number; fullCoverage: number }) : null;

  return (
    <div className="space-y-8">
      <section>
        <h1 className="text-2xl font-semibold tracking-tight">Laboratory overview</h1>
        <p className="text-muted mt-1 max-w-2xl text-sm">
          The experiment has not started. Portfolios, matched-pair comparisons and performance appear here once the Buffett triad goes live after Phase 4.
        </p>
      </section>

      <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat label="Universe" value={uv ? `${uv.memberCount}` : "—"} sub={uv ? `${uv.id} · S&P 500 ∪ Nasdaq-100` : "not built"} />
        <Stat label="Latest snapshot" value={snap ? snap.asOf.slice(0, 10) : "—"} sub={stats ? `${stats.fullCoverage} of ${stats.securities} fully covered` : "none yet"} />
        <Stat label="Last price date" value={h.lastPrice ?? "—"} sub={`${int(h.counts?.bars)} daily bars`} />
        <Stat label="Latest SEC filing" value={h.lastFiling ?? "—"} sub={`${int(h.counts?.facts)} reported facts`} />
      </section>

      <section>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted mb-3">Build progress</h2>
        <ol className="divide-y divide-border border border-border rounded-lg bg-surface">
          {PHASES.map((p) => (
            <li key={p.n} className="flex items-baseline gap-4 px-4 py-3">
              <span className="text-muted text-sm w-14 shrink-0">Phase {p.n}</span>
              <span className="font-medium">{p.title}</span>
              <span className="text-muted text-sm hidden md:inline">{p.note}</span>
              {p.status && <span className="ml-auto text-xs text-accent shrink-0">{p.status}</span>}
            </li>
          ))}
        </ol>
      </section>

      <section className="flex gap-4 text-sm">
        <Link href="/explorer" className="text-accent hover:underline">
          Open the market explorer →
        </Link>
        <Link href="/health" className="text-accent hover:underline">
          Check data health →
        </Link>
      </section>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="bg-surface border border-border rounded-lg px-4 py-3">
      <div className="text-xs text-muted">{label}</div>
      <div className="text-xl font-semibold mt-1 tabular-nums">{value}</div>
      <div className="text-xs text-muted mt-1 truncate">{sub}</div>
    </div>
  );
}
