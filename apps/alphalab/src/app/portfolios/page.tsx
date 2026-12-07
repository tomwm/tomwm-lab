import Link from "next/link";
import { experimentView, experimentsList } from "@/lib/portfolios";
import { money, pct, ratio } from "@/lib/format";
import { seriesStyle } from "@/lib/series";
import { ValueChart } from "./value-chart";

export default async function PortfoliosPage({ searchParams }: { searchParams: Promise<{ experiment?: string }> }) {
  const { experiment } = await searchParams;
  const exps = await experimentsList();
  const id = experiment ?? exps.find((e) => e.kind === "live")?.id ?? exps[0]?.id;
  const v = id ? await experimentView(id) : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Portfolios</h1>
        {exps.length > 1 && (
          <div className="flex gap-2 mt-2 text-sm">
            {exps.map((e) => (
              <Link key={e.id} href={`/portfolios?experiment=${e.id}`} className={`px-2 py-0.5 rounded border ${e.id === id ? "border-accent text-fg" : "border-border text-muted hover:text-fg"}`}>
                {e.name}
              </Link>
            ))}
          </div>
        )}
      </div>
      {!v ? (
        <p className="text-sm text-muted">No experiment yet. Create one with <code>npm run job -- experiment --experiment=&lt;id&gt; --start=&lt;Friday&gt;</code>.</p>
      ) : (
        <>
          <p className="text-sm text-muted">
            {v.exp.name}
            {v.exp.kind === "dry_run" && <span className="text-warn"> · dry run: checks the machinery on recent data; not the experiment and not evidence of anything</span>}
            {" · "}started {v.exp.startDate} · {v.rounds.length} weekly rounds · valued to {v.rows[0]?.asOf ?? "—"}
          </p>
          <section className="bg-surface border border-border rounded-lg p-4">
            <h2 className="text-sm font-semibold mb-2">Value, indexed to 100 at the start (GBP, after costs, dividends reinvested as cash)</h2>
            <ValueChart data={v.chart} series={v.rows.map((r) => seriesStyle(r.portfolio))} />
          </section>
          <section className="overflow-x-auto border border-border rounded-lg bg-surface">
            <table className="w-full text-sm">
              <thead className="text-xs text-muted bg-surface-2 border-b border-border">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Portfolio</th>
                  <th className="px-3 py-2 text-left font-medium">Category</th>
                  <th className="px-3 py-2 num font-medium">Value</th>
                  <th className="px-3 py-2 num font-medium">Return</th>
                  <th className="px-3 py-2 num font-medium">Max drawdown</th>
                  <th className="px-3 py-2 num font-medium">Volatility</th>
                  <th className="px-3 py-2 num font-medium">Sharpe</th>
                  <th className="px-3 py-2 num font-medium">Beta to VUAG</th>
                </tr>
              </thead>
              <tbody>
                {[...v.rows].sort((a, b) => b.totalReturn - a.totalReturn).map((r) => (
                  <tr key={r.portfolio.id} className="border-b border-border last:border-0">
                    <td className="px-3 py-1.5">
                      <Link href={`/portfolio/${r.portfolio.id}`} className="font-medium hover:underline">
                        {r.portfolio.name}
                      </Link>
                    </td>
                    <td className="px-3 py-1.5 text-muted">{r.portfolio.category}</td>
                    <td className="px-3 py-1.5 num">{money(r.value, "GBP")}</td>
                    <td className={`px-3 py-1.5 num ${r.totalReturn >= 0 ? "text-good" : "text-bad"}`}>{pct(r.totalReturn, 2)}</td>
                    <td className="px-3 py-1.5 num">{pct(r.maxDrawdown, 2)}</td>
                    <td className="px-3 py-1.5 num">{pct(r.risk.volatility)}</td>
                    <td className="px-3 py-1.5 num">{ratio(r.risk.sharpe, 2).replace("×", "")}</td>
                    <td className="px-3 py-1.5 num">{ratio(r.risk.beta, 2).replace("×", "")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <p className="text-xs text-muted">
            Risk measures need at least 20 trading days; annualised from daily returns on US trading days. Sharpe and Sortino are against the cash portfolio (SONIA). With weeks rather than years of history these numbers are noise.
          </p>
        </>
      )}
    </div>
  );
}
