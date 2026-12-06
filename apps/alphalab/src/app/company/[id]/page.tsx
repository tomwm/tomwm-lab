import Link from "next/link";
import { notFound } from "next/navigation";
import { addDays } from "@/engine/pit";
import { annualFinancials, latestSnapshot, priceHistory, securityDetail, snapshotMetricsFor } from "@/lib/queries";
import { METRIC_GROUPS, METRIC_LABEL, formatMetric, money, pct, price } from "@/lib/format";
import { strategyView } from "@/lib/strategy";
import { PriceChart } from "./price-chart";

export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sec = await securityDetail(id);
  if (!sec) notFound();
  const snap = await latestSnapshot();
  const asOf = snap?.asOf.slice(0, 10) ?? new Date().toISOString().slice(0, 10);
  const [metrics, prices, years, strat] = await Promise.all([
    snap ? snapshotMetricsFor(snap.id, id) : Promise.resolve([]),
    priceHistory(id, addDays(asOf, -5 * 365)),
    sec.companyId ? annualFinancials(sec.companyId, asOf) : Promise.resolve([]),
    strategyView(),
  ]);
  const m = new Map(metrics.map((x) => [x.metric, x]));
  const ranked = strat.ranking?.rows.find((r) => r.securityId === id) ?? null;
  const val = (k: string) => m.get(k)?.value ?? null;
  const range = [val("dcf_value_pessimistic"), val("dcf_value_base"), val("dcf_value_optimistic"), val("price")].filter((x): x is number => x != null && x > 0);
  const hi = range.length ? Math.max(...range) * 1.08 : 1;
  const at = (x: number) => `${Math.max(0, Math.min(100, (x / hi) * 100))}%`;
  const scores = ["quality_score", "valuation_score", "growth_score", "resilience_score", "momentum_score"];

  return (
    <div className="space-y-6">
      <div>
        <Link href="/explorer" className="text-sm text-muted hover:text-fg">
          ← Market explorer
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight mt-2">
          {sec.name} <span className="text-muted font-normal">{sec.ticker}</span>
        </h1>
        <p className="text-sm text-muted mt-1">
          {[sec.sector, sec.industry, sec.exchange, sec.cik ? `CIK ${sec.cik}` : null].filter(Boolean).join(" · ")}
          {sec.sectorSource === "wikipedia-icb-mapped" && " (sector mapped from ICB)"}
        </p>
      </div>

      <section className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {scores.map((k) => (
          <div key={k} className="bg-surface border border-border rounded-lg px-3 py-2">
            <div className="text-xs text-muted">{METRIC_LABEL[k]}</div>
            <div className="text-xl font-semibold tabular-nums">{formatMetric(k, m.get(k)?.value ?? null)}</div>
          </div>
        ))}
      </section>

      <section className="grid md:grid-cols-2 gap-4">
        <div className="bg-surface border border-border rounded-lg p-4">
          <h2 className="text-sm font-semibold mb-1">Intrinsic value range (FCF DCF, per share)</h2>
          {val("dcf_value_base") == null ? (
            <p className="text-sm text-muted">Not computable{m.get("margin_of_safety")?.note ? `: ${m.get("margin_of_safety")!.note}` : m.get("dcf_value_base")?.note ? `: ${m.get("dcf_value_base")!.note}` : ""}.</p>
          ) : (
            <>
              <div className="relative h-10 mt-4 mb-2">
                <div className="absolute top-3 h-3 rounded bg-accent/25" style={{ left: at(val("dcf_value_pessimistic") ?? 0), width: `calc(${at(val("dcf_value_optimistic") ?? 0)} - ${at(val("dcf_value_pessimistic") ?? 0)})` }} />
                <div className="absolute top-2 h-5 w-0.5 bg-accent" style={{ left: at(val("dcf_value_base")!) }} title="Base case" />
                {val("price") != null && <div className="absolute top-0 h-9 w-0.5 bg-fg" style={{ left: at(val("price")!) }} title="Price" />}
              </div>
              <dl className="grid grid-cols-4 gap-2 text-sm">
                {([["Pessimistic", "dcf_value_pessimistic"], ["Base", "dcf_value_base"], ["Optimistic", "dcf_value_optimistic"], ["Price", "price"]] as const).map(([l, k]) => (
                  <div key={k}>
                    <dt className="text-xs text-muted">{l}</dt>
                    <dd className="tabular-nums">{price(val(k))}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-xs text-muted mt-3">
                Margin of safety {pct(val("margin_of_safety"))}. The price implies {pct(val("implied_growth"))} a year of growth for five years (base-case rates). Owner-earnings value {price(val("owner_earnings_value"))}.
              </p>
              {m.get("dcf_value_base")?.note && <p className="text-xs text-muted mt-1">Assumptions: {m.get("dcf_value_base")!.note}</p>}
            </>
          )}
        </div>
        <div className="bg-surface border border-border rounded-lg p-4">
          <h2 className="text-sm font-semibold mb-1">
            <Link href="/strategy" className="hover:underline">{strat.cfg.name}</Link>
            {!strat.frozen && <span className="text-xs text-warn font-normal"> · draft</span>}
          </h2>
          {!ranked ? (
            <p className="text-sm text-muted">Not in this snapshot.</p>
          ) : ranked.excluded ? (
            <p className="text-sm text-muted">Not scored: {ranked.excluded} is outside this strategy.</p>
          ) : (
            <>
              <p className="text-sm">
                {ranked.eligible ? <span className="text-good font-medium">Eligible, rank {ranked.rank}</span> : <span className="text-bad font-medium">Not eligible</span>}
                {ranked.totalScore != null && <span className="text-muted"> · score {ranked.totalScore.toFixed(1)}</span>}
                {ranked.holdRank != null && <span className="text-muted"> · hold rank {ranked.holdRank}</span>}
              </p>
              <ul className="text-sm mt-2 space-y-0.5">
                {ranked.gates.map((g) => (
                  <li key={g.id} title={strat.cfg.gates.find((x) => x.id === g.id)?.description}>
                    <span className={g.pass ? "text-good" : "text-bad"}>{g.pass ? "✓" : "✗"}</span> <span className="font-mono text-xs">{g.branch && g.branch !== g.id ? g.branch : g.id}</span>
                    <span className="text-muted text-xs"> · {strat.cfg.gates.find((x) => x.id === g.id)?.description}</span>
                  </li>
                ))}
                {ranked.failed.includes("no_score") && <li className="text-bad text-xs">Some factors lack the data for a score.</li>}
              </ul>
              <div className="grid grid-cols-5 gap-2 mt-3">
                {strat.cfg.factors.map((f) => (
                  <div key={f.id} title={f.label}>
                    <div className="text-xs text-muted truncate">{f.id.replace("_", " ")}</div>
                    <div className="tabular-nums">{ranked.factors[f.id] == null ? "—" : Math.round(ranked.factors[f.id]!)}</div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </section>

      <section className="bg-surface border border-border rounded-lg p-4">
        <h2 className="text-sm font-semibold mb-2">Share price, 5 years (split-adjusted, {sec.currency})</h2>
        <PriceChart data={prices} />
      </section>

      <section>
        <h2 className="text-sm font-semibold mb-2">Annual financials as filed before {asOf}</h2>
        <div className="overflow-x-auto border border-border rounded-lg bg-surface">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted bg-surface-2 border-b border-border">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Fiscal year ending</th>
                {years.map((y) => (
                  <th key={y.end} className="px-3 py-2 num font-medium">
                    {y.end}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ["Revenue", "revenue"],
                  ["Gross profit", "grossProfit"],
                  ["Operating income", "operatingIncome"],
                  ["Net income", "netIncome"],
                  ["Operating cash flow", "ocf"],
                  ["Capital expenditure", "capex"],
                  ["Free cash flow", "fcf"],
                  ["Total equity", "equity"],
                  ["Total debt", "debt"],
                  ["Cash", "cash"],
                  ["Diluted shares", "dilutedShares"],
                ] as const
              ).map(([label, key]) => (
                <tr key={key} className="border-b border-border last:border-0">
                  <td className="px-3 py-1.5">{label}</td>
                  {years.map((y) => (
                    <td key={y.end} className="px-3 py-1.5 num" title={key === "debt" && y.debtNote ? y.debtNote : undefined}>
                      {key === "dilutedShares" ? (y[key] == null ? "—" : `${(y[key]! / 1e6).toFixed(0)}M`) : money(y[key])}
                      {key === "debt" && y.debtNote?.startsWith("inferred_zero") ? "*" : ""}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {years.some((y) => y.debtNote?.startsWith("inferred_zero")) && <p className="text-xs text-muted mt-1">* No debt tagged in the filing; taken as zero.</p>}
        {years.length === 0 && <p className="text-sm text-muted mt-2">No annual reports in US-GAAP XBRL.</p>}
      </section>

      <section>
        <h2 className="text-sm font-semibold mb-2">Metrics at snapshot {asOf}</h2>
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
          {METRIC_GROUPS.map((g) => (
            <div key={g.title} className="border border-border rounded-lg bg-surface">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted px-3 pt-3 pb-1">{g.title}</h3>
              <table className="w-full text-sm">
                <tbody>
                  {g.metrics.map((k) => {
                    const row = m.get(k);
                    return (
                      <tr key={k} className="border-t border-border first:border-0">
                        <td className="px-3 py-1.5" title={row?.note ?? undefined}>
                          {METRIC_LABEL[k] ?? k}
                          {row?.note && row.value == null && <span className="text-muted text-xs"> · {row.note}</span>}
                        </td>
                        <td className="px-3 py-1.5 num">{formatMetric(k, row?.value ?? null)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
