import Link from "next/link";
import { notFound } from "next/navigation";
import { portfolioView } from "@/lib/portfolios";
import { money, pct, price, ratio } from "@/lib/format";
import { seriesStyle } from "@/lib/series";
import { ValueChart } from "@/app/portfolios/value-chart";

const E4 = 1e4;
const E6 = 1e6;

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" | "bad" }) {
  return (
    <div className="bg-surface border border-border rounded-lg px-3 py-2">
      <div className="text-xs text-muted">{label}</div>
      <div className={`text-lg font-semibold tabular-nums ${tone === "good" ? "text-good" : tone === "bad" ? "text-bad" : ""}`}>{value}</div>
      {sub && <div className="text-xs text-muted">{sub}</div>}
    </div>
  );
}

function Bars({ rows }: { rows: [string, number][] }) {
  return (
    <ul className="space-y-1.5 text-sm">
      {rows.map(([k, w]) => (
        <li key={k}>
          <div className="flex justify-between">
            <span>{k}</span>
            <span className="tabular-nums text-muted">{pct(w, 1)}</span>
          </div>
          <div className="h-1.5 rounded bg-surface-2">
            <div className="h-1.5 rounded bg-accent" style={{ width: `${Math.min(100, w * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default async function PortfolioPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await portfolioView(id);
  if (!v) notFound();
  const { pf, me } = v;
  const tick = (sid: string) => v.info.get(sid)?.ticker ?? sid.replace(/^sec_/, "").toUpperCase();
  const others = v.exp.rows.filter((r) => r.portfolio.id !== pf.id);
  // An AI arm is charted with its quant control as well as the benchmarks.
  const chartSeries = [seriesStyle(pf), ...others.filter((r) => r.portfolio.category === "passive" || r.portfolio.id === pf.controlPortfolioId).map((r) => seriesStyle(r.portfolio))];
  const rounds = [...new Set(v.decisions.map((d) => d.round.asOf))].slice(0, 6);
  const cashGbp = v.latest ? v.latest.cashGbpE4 / E4 : pf.startingCapitalE4 / E4;

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/portfolios?experiment=${pf.experimentId}`} className="text-sm text-muted hover:text-fg">
          ← {v.exp.exp.name}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight mt-2">{pf.name}</h1>
        <p className="text-sm text-muted mt-1">
          {pf.category === "quant" ? (
            <>
              Quantitative control · strategy <Link href="/strategy" className="underline">{pf.strategyVersionId}</Link> (frozen)
            </>
          ) : pf.category === "ai" ? (
            <>
              AI arm ({pf.infoMode === "full" ? "full information: structured data and filings" : "structured data only"}) · control {pf.controlPortfolioId?.replace(`pf_${pf.experimentId}_`, "")} ·{" "}
              <Link href={`/journal/${pf.id}`} className="underline">
                decision journal
              </Link>
            </>
          ) : pf.benchmarkSecurityId ? (
            <>Passive benchmark · buys and holds {v.info.get(pf.benchmarkSecurityId)?.name ?? pf.benchmarkSecurityId}</>
          ) : (
            <>Passive benchmark · cash earning SONIA daily</>
          )}
          {v.exp.exp.kind === "dry_run" && <span className="text-warn"> · dry run</span>}
          {v.latest && <> · valued {v.latest.date}{v.latest.stale && " (some prices stale)"}</>}
        </p>
      </div>

      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <Stat label="Value" value={money(v.total, "GBP")} sub={`from ${money(pf.startingCapitalE4 / E4, "GBP")}`} />
        <Stat label="Return" value={pct(me.totalReturn, 2)} tone={me.totalReturn >= 0 ? "good" : "bad"} sub="time-weighted, GBP" />
        <Stat label="Cash" value={money(cashGbp, "GBP")} sub={pct(cashGbp / v.total, 1) + " of value"} />
        <Stat label="Max drawdown" value={pct(me.maxDrawdown, 2)} />
        <Stat label="Dividends (net)" value={money(v.income.dividends + v.income.withholding, "GBP")} sub={`${money(-v.income.withholding, "GBP")} withheld`} />
        <Stat label="Interest" value={money(v.income.interest, "GBP")} sub="SONIA on cash" />
      </section>

      <section className="bg-surface border border-border rounded-lg p-4">
        <h2 className="text-sm font-semibold mb-2">Value against the benchmarks, indexed to 100</h2>
        <ValueChart data={v.exp.chart} series={chartSeries} />
      </section>

      <section className="grid lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <h2 className="text-sm font-semibold mb-2">Holdings ({v.holdings.length})</h2>
          <div className="overflow-x-auto border border-border rounded-lg bg-surface">
            <table className="w-full text-sm">
              <thead className="text-xs text-muted bg-surface-2 border-b border-border">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Holding</th>
                  <th className="px-3 py-2 text-left font-medium">Sector</th>
                  <th className="px-3 py-2 num font-medium">Shares</th>
                  <th className="px-3 py-2 num font-medium">Price</th>
                  <th className="px-3 py-2 num font-medium">Value</th>
                  <th className="px-3 py-2 num font-medium">Weight</th>
                  <th className="px-3 py-2 num font-medium">Gain</th>
                </tr>
              </thead>
              <tbody>
                {v.holdings.map((h) => (
                  <tr key={h.securityId} className="border-b border-border last:border-0">
                    <td className="px-3 py-1.5">
                      <Link href={`/company/${h.securityId}`} className="hover:underline">
                        <span className="font-medium">{h.ticker}</span> <span className="text-muted">{h.name}</span>
                      </Link>
                    </td>
                    <td className="px-3 py-1.5 whitespace-nowrap">{h.sector ?? "—"}</td>
                    <td className="px-3 py-1.5 num">{(h.qtyE6 / E6).toLocaleString("en-GB", { maximumFractionDigits: 3 })}</td>
                    <td className="px-3 py-1.5 num">
                      {price(h.price)} <span className="text-muted text-xs">{h.currency}</span>
                    </td>
                    <td className="px-3 py-1.5 num">{money(h.value, "GBP")}</td>
                    <td className="px-3 py-1.5 num">{pct(h.weight, 1)}</td>
                    <td className={`px-3 py-1.5 num ${h.gain == null ? "" : h.gain >= 0 ? "text-good" : "text-bad"}`}>{h.gain == null ? "—" : money(h.gain, "GBP")}</td>
                  </tr>
                ))}
                {!v.holdings.length && (
                  <tr>
                    <td colSpan={7} className="px-3 py-3 text-muted">
                      No holdings{pf.category === "passive" && !pf.benchmarkSecurityId ? ": this portfolio is cash by design" : ""}.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted mt-1">
            Gains are against average cost including trading costs. Realised {money(v.gains.realised, "GBP")}, unrealised {money(v.gains.unrealised, "GBP")}. Costs so far: {money(v.costs.fees, "GBP")} in FX fees and duty, about {money(v.costs.spread, "GBP")} in spread and slippage.
          </p>
        </div>
        <div className="space-y-4">
          <div className="bg-surface border border-border rounded-lg p-4">
            <h2 className="text-sm font-semibold mb-2">Sectors</h2>
            <Bars rows={v.sectors} />
          </div>
          <div className="bg-surface border border-border rounded-lg p-4">
            <h2 className="text-sm font-semibold mb-2">Currency exposure</h2>
            <Bars rows={v.currency} />
            <p className="text-xs text-muted mt-2">US shares are held unhedged, so GBP/USD moves are part of the return. All geography is US for now (D1).</p>
          </div>
          <div className="bg-surface border border-border rounded-lg p-4">
            <h2 className="text-sm font-semibold mb-2">Risk</h2>
            <dl className="grid grid-cols-2 gap-y-1 text-sm">
              <dt className="text-muted">Volatility</dt>
              <dd className="num">{pct(me.risk.volatility)}</dd>
              <dt className="text-muted">Sharpe</dt>
              <dd className="num">{ratio(me.risk.sharpe, 2).replace("×", "")}</dd>
              <dt className="text-muted">Sortino</dt>
              <dd className="num">{ratio(me.risk.sortino, 2).replace("×", "")}</dd>
              <dt className="text-muted">Beta to VUAG</dt>
              <dd className="num">{ratio(me.risk.beta, 2).replace("×", "")}</dd>
              <dt className="text-muted">Tracking error</dt>
              <dd className="num">{pct(me.risk.trackingError)}</dd>
              <dt className="text-muted">Concentration (HHI)</dt>
              <dd className="num">{v.holdings.length ? v.concentration.toFixed(3) : "—"}</dd>
            </dl>
            <p className="text-xs text-muted mt-2">{me.risk.points} daily returns. Measures appear after 20.</p>
          </div>
        </div>
      </section>

      {pf.category !== "passive" && (
        <section>
          <h2 className="text-sm font-semibold mb-2">Decision journal (latest rounds)</h2>
          <div className="space-y-3">
            {rounds.map((asOf) => {
              const ds = v.decisions.filter((d) => d.round.asOf === asOf);
              const trades = ds.filter((d) => d.d.action !== "hold");
              const holds = ds.filter((d) => d.d.action === "hold");
              return (
                <div key={asOf} className="bg-surface border border-border rounded-lg p-3">
                  <div className="text-sm font-medium">
                    Round {asOf} <span className="text-muted font-normal">· orders fill {ds[0]?.round.executeOn}</span>
                  </div>
                  <ul className="text-sm mt-1 space-y-0.5">
                    {trades.map(({ d }) => {
                      const det = JSON.parse(d.detailJson);
                      return (
                        <li key={d.id}>
                          <span className={d.action === "buy" ? "text-good" : "text-bad"}>{d.action}</span> <Link href={`/company/${d.securityId}`} className="font-medium hover:underline">{tick(d.securityId)}</Link>{" "}
                          <span className="text-muted">
                            ~{money(Math.abs(d.estimateGbpE4) / E4, "GBP")} · {d.reasons.replaceAll(",", ", ")}
                            {det.rank != null && ` · rank ${det.rank}`}
                            {det.score != null && ` · score ${det.score.toFixed(1)}`}
                            {det.marginOfSafety != null && ` · margin of safety ${pct(det.marginOfSafety, 0)}`}
                          </span>
                        </li>
                      );
                    })}
                    {!trades.length && <li className="text-muted">No trades: doing nothing is a decision.</li>}
                  </ul>
                  {holds.length > 0 && <p className="text-xs text-muted mt-1">Held: {holds.map((h) => tick(h.d.securityId)).join(", ")}</p>}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section>
        <h2 className="text-sm font-semibold mb-2">Transactions</h2>
        <div className="overflow-x-auto border border-border rounded-lg bg-surface">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted bg-surface-2 border-b border-border">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Date</th>
                <th className="px-3 py-2 text-left font-medium">Side</th>
                <th className="px-3 py-2 text-left font-medium">Security</th>
                <th className="px-3 py-2 num font-medium">Shares</th>
                <th className="px-3 py-2 num font-medium">Open</th>
                <th className="px-3 py-2 num font-medium">Fill price</th>
                <th className="px-3 py-2 num font-medium">FX (per £)</th>
                <th className="px-3 py-2 num font-medium">Fees</th>
                <th className="px-3 py-2 num font-medium">Cash</th>
              </tr>
            </thead>
            <tbody>
              {v.fills.map(({ fill: f, order: o }) => (
                <tr key={o.id} className="border-b border-border last:border-0">
                  <td className="px-3 py-1.5 whitespace-nowrap">{f.date}</td>
                  <td className={`px-3 py-1.5 ${o.side === "buy" ? "text-good" : "text-bad"}`}>{o.side}{f.liquidityCut && " (cut)"}</td>
                  <td className="px-3 py-1.5">{tick(o.securityId)}</td>
                  <td className="px-3 py-1.5 num">{(f.qtyE6 / E6).toLocaleString("en-GB", { maximumFractionDigits: 3 })}</td>
                  <td className="px-3 py-1.5 num">{price(f.openE4 / E4)}</td>
                  <td className="px-3 py-1.5 num">{price(f.priceE4 / E4)}</td>
                  <td className="px-3 py-1.5 num">{f.fxRate === 1 ? "—" : f.fxRate.toFixed(4)}</td>
                  <td className="px-3 py-1.5 num">{money((f.fxFeeGbpE4 + f.stampDutyGbpE4 + f.commissionGbpE4) / E4, "GBP")}</td>
                  <td className="px-3 py-1.5 num">{money(f.netGbpE4 / E4, "GBP")}</td>
                </tr>
              ))}
              {!v.fills.length && (
                <tr>
                  <td colSpan={9} className="px-3 py-3 text-muted">
                    No trades yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {v.events.length > 0 && (
          <ul className="text-xs text-muted mt-2 space-y-0.5">
            {v.events.slice(0, 10).map(({ e, o }) => (
              <li key={e.id}>
                {e.date}: {o.side} {tick(o.securityId)} {e.status} ({e.reason})
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
