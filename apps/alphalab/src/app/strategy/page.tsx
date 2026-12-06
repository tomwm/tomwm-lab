import Link from "next/link";
import { strategyView } from "@/lib/strategy";
import { formatMetric, money, pct, price, score } from "@/lib/format";

export default async function StrategyPage() {
  const v = await strategyView();
  const { cfg, ranking, snap } = v;
  const tick = (id: string) => v.names.get(id)?.ticker ?? id;
  const metrics = new Map(v.inputs.map((i) => [i.securityId, i.metrics]));
  const eligible = ranking ? ranking.rows.filter((r) => r.rank != null).sort((a, b) => a.rank! - b.rank!) : [];
  const failures = new Map<string, number>();
  for (const r of ranking?.rows ?? []) if (!r.excluded) for (const f of r.failed) failures.set(f, (failures.get(f) ?? 0) + 1);
  const scored = ranking ? ranking.rows.filter((r) => !r.excluded).length : 0;
  const buys = v.initial?.actions.filter((a) => a.kind === "buy") ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{cfg.name}</h1>
        <p className="text-sm text-muted mt-1 max-w-3xl">{cfg.description}</p>
        <p className="text-xs text-muted mt-2">
          {v.frozen ? (
            <>Frozen {v.frozen.frozenAt.slice(0, 10)} · </>
          ) : (
            <span className="text-warn font-medium">Draft, not frozen · </span>
          )}
          config {v.hash.slice(0, 12)} · engine v{cfg.engineVersion}
          {snap && <> · snapshot {snap.asOf.slice(0, 10)} · ranking {ranking!.hash.slice(0, 12)}</>}
        </p>
      </div>

      {!snap || !ranking ? (
        <p className="text-sm text-muted">No engine-v{cfg.engineVersion} snapshot yet. Run <code>npm run job -- snapshot</code>.</p>
      ) : (
        <>
          <section className="grid md:grid-cols-2 gap-4">
            <div className="bg-surface border border-border rounded-lg p-4">
              <h2 className="text-sm font-semibold mb-2">Eligibility funnel</h2>
              <table className="w-full text-sm">
                <tbody>
                  {ranking.funnel.map((f) => {
                    const gate = cfg.gates.find((g) => g.id === f.step);
                    return (
                      <tr key={f.step} className="border-t border-border first:border-0">
                        <td className="py-1.5 pr-3" title={gate?.description}>
                          {gate ? <span className="font-mono text-xs">{gate.id}</span> : f.step}
                          {gate && <span className="text-muted text-xs"> · {gate.description}</span>}
                        </td>
                        <td className="py-1.5 num">{f.remaining}</td>
                        <td className="py-1.5 pl-3 w-28">
                          <div className="h-1.5 rounded bg-surface-2">
                            <div className="h-1.5 rounded bg-accent" style={{ width: `${(f.remaining / ranking.funnel[0].remaining) * 100}%` }} />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="bg-surface border border-border rounded-lg p-4">
              <h2 className="text-sm font-semibold mb-2">Failures per gate, each on its own</h2>
              <p className="text-xs text-muted mb-2">Out of {scored} companies outside excluded sectors. A company can fail several.</p>
              <table className="w-full text-sm">
                <tbody>
                  {[...failures].sort().map(([k, n]) => (
                    <tr key={k} className="border-t border-border first:border-0">
                      <td className="py-1.5 font-mono text-xs">{k === "no_score" ? "incomplete score" : k}</td>
                      <td className="py-1.5 num">{n}</td>
                      <td className="py-1.5 num text-muted">{pct(n / scored, 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <h3 className="text-sm font-semibold mt-4 mb-1">Factor weights</h3>
              <ul className="text-sm space-y-0.5">
                {cfg.factors.map((f) => (
                  <li key={f.id}>
                    <span className="tabular-nums">{Math.round(f.weight * 100)}%</span> {f.label}
                    <span className="text-muted text-xs"> · {f.metrics.map((m) => m.metric).join(", ")}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <section>
            <h2 className="text-sm font-semibold mb-1">Eligible companies, ranked</h2>
            <p className="text-xs text-muted mb-2">
              Buy band: rank ≤ {cfg.portfolio.buy.maxRank} and score ≥ {cfg.portfolio.buy.minScore}. Values per share; DCF shown as a pessimistic–optimistic range with the base case.
            </p>
            <div className="overflow-x-auto border border-border rounded-lg bg-surface">
              <table className="w-full text-sm">
                <thead className="text-xs text-muted bg-surface-2 border-b border-border">
                  <tr>
                    <th className="px-3 py-2 num font-medium">Rank</th>
                    <th className="px-3 py-2 text-left font-medium">Company</th>
                    <th className="px-3 py-2 text-left font-medium">Sector</th>
                    <th className="px-3 py-2 num font-medium">Score</th>
                    {cfg.factors.map((f) => (
                      <th key={f.id} className="px-3 py-2 num font-medium" title={f.label}>
                        {f.id.replace("_", " ")}
                      </th>
                    ))}
                    <th className="px-3 py-2 num font-medium">Price</th>
                    <th className="px-3 py-2 num font-medium">DCF range (base)</th>
                    <th className="px-3 py-2 num font-medium">Margin of safety</th>
                  </tr>
                </thead>
                <tbody>
                  {eligible.map((r) => {
                    const m = metrics.get(r.securityId) ?? {};
                    const inBand = r.rank! <= cfg.portfolio.buy.maxRank && r.totalScore! >= cfg.portfolio.buy.minScore;
                    return (
                      <tr key={r.securityId} className={`border-b border-border last:border-0 ${inBand ? "" : "text-muted"}`}>
                        <td className="px-3 py-1.5 num">{r.rank}</td>
                        <td className="px-3 py-1.5">
                          <Link href={`/company/${r.securityId}`} className="hover:underline">
                            <span className="font-medium">{tick(r.securityId)}</span> <span className="text-muted">{v.names.get(r.securityId)?.name}</span>
                          </Link>
                        </td>
                        <td className="px-3 py-1.5 whitespace-nowrap">{r.sector}</td>
                        <td className="px-3 py-1.5 num font-medium">{r.totalScore!.toFixed(1)}</td>
                        {cfg.factors.map((f) => (
                          <td key={f.id} className="px-3 py-1.5 num">
                            {score(r.factors[f.id])}
                          </td>
                        ))}
                        <td className="px-3 py-1.5 num">{price(m.price)}</td>
                        <td className="px-3 py-1.5 num whitespace-nowrap">
                          {price(m.dcf_value_pessimistic)}–{price(m.dcf_value_optimistic)} <span className="text-muted">({price(m.dcf_value_base)})</span>
                        </td>
                        <td className="px-3 py-1.5 num">{formatMetric("margin_of_safety", m.margin_of_safety ?? null)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {v.initial && (
            <section className="bg-surface border border-border rounded-lg p-4">
              <h2 className="text-sm font-semibold mb-1">What a new £100,000 book would buy</h2>
              <p className="text-xs text-muted mb-3">
                Initial build at snapshot prices, before costs and FX: {buys.length} buys of {money(buys[0]?.tradeGbp ?? 0, "GBP")}, {money(v.initial.estimatedCashGbp, "GBP")} left in cash.
                {v.initial.skipped.length > 0 && <> Skipped: {v.initial.skipped.map((x) => `${tick(x.securityId)} (${x.reason})`).join(", ")}.</>}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {buys.map((b) => (
                  <Link key={b.securityId} href={`/company/${b.securityId}`} className="text-xs border border-border rounded px-2 py-1 hover:bg-surface-2">
                    {tick(b.securityId)}
                  </Link>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
