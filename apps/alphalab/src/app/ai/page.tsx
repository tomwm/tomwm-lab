import Link from "next/link";
import { aiView } from "@/lib/ai";
import { experimentsList } from "@/lib/portfolios";
import { money, pct } from "@/lib/format";
import { ExperimentPicker } from "../experiment-picker";

const KIND_NOTE: Record<string, string> = {
  selection: "bought a name the rules didn't",
  rejection: "didn't buy a name the rules bought",
  allocation: "different size",
  timing: "deferred a recommended trade",
  retention: "kept a name the rules sold",
  exit: "sold a name the rules kept",
};

const signed = (v: number | null | undefined) => (v == null ? "—" : `${v >= 0 ? "+" : "−"}£${Math.abs(v).toLocaleString("en-GB", { maximumFractionDigits: 0 })}`);
const tone = (v: number | null | undefined) => (v == null || v === 0 ? "" : v > 0 ? "text-good" : "text-bad");

export default async function AiPage({ searchParams }: { searchParams: Promise<{ experiment?: string }> }) {
  const { experiment } = await searchParams;
  const exps = await experimentsList();
  const views = await Promise.all(exps.map(async (e) => ({ e, v: await aiView(e.id) })));
  const withAi = views.filter((x) => x.v && x.v.arms.length);
  const id = experiment ?? withAi.find((x) => x.e.kind === "live")?.e.id ?? withAi[0]?.e.id;
  const v = withAi.find((x) => x.e.id === id)?.v;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">AI arms</h1>
        <p className="text-sm text-muted mt-1 max-w-3xl">
          Each AI arm gets Buffett Quant&apos;s ranking and what its rules would do with the AI&apos;s own book, and may accept, change or reject it within the same limits. The structured arm sees the same data as the quant; the
          full-information arm also reads filings. Structured vs quant shows what AI judgement adds (selection, sizing, timing and cash together); full information vs structured shows what reading adds, though the two books drift apart after the first round. The cash effect separates holding cash from picking stocks.
        </p>
        <ExperimentPicker exps={withAi.map((x) => x.e)} current={id} base="/ai" />
      </div>

      {!v ? (
        <p className="text-sm text-muted">
          No experiment with AI arms yet. Create one with <code>npm run job -- experiment --experiment=&lt;id&gt; --start=&lt;Friday&gt; --strategy=buffett-quant@1 --ai=buffett-ai@5,buffett-ai@6</code>.
        </p>
      ) : (
        <>
          <p className="text-sm text-muted">
            {v.exp.exp.name}
            {v.exp.exp.kind === "dry_run" && <span className="text-warn"> · dry run: checks the machinery; not the experiment and not evidence of anything</span>}
            {" · "}model {[...new Set(v.cfgs!.map((c) => c.model))].join(", ")} · prompts {v.cfgs!.map((c) => c.promptVersion).join(", ")} · AI spend this month {money(v.budget!.spentGbp, "GBP")} of the {money(v.budget!.capGbp, "GBP")} cap
          </p>
          <p className="text-sm">
            <a href={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/ai/export?experiment=${v.exp.exp.id}`} className="inline-block px-3 py-1 rounded border border-accent text-accent hover:bg-surface-2">
              Export for review
            </a>
            <span className="text-muted ml-2">One Markdown file with every decision, rationale, thesis and outcome, plus instructions for an outside reviewer such as ChatGPT.</span>
          </p>

          <section className="overflow-x-auto border border-border rounded-lg bg-surface">
            <table className="w-full text-sm">
              <thead className="text-xs text-muted bg-surface-2 border-b border-border">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Portfolio</th>
                  <th className="px-3 py-2 num font-medium">Value</th>
                  <th className="px-3 py-2 num font-medium">Return</th>
                  <th className="px-3 py-2 num font-medium">vs Buffett Quant</th>
                  <th className="px-3 py-2 num font-medium" title="Actual value minus the same book with its cash invested pro rata in its own holdings">Cash effect</th>
                  <th className="px-3 py-2 num font-medium">AI cost</th>
                  <th className="px-3 py-2 num font-medium">Net of AI cost</th>
                  <th className="px-3 py-2 num font-medium">Rounds decided / held / skipped</th>
                  <th className="px-3 py-2 text-left font-medium">Journal</th>
                </tr>
              </thead>
              <tbody>
                {v.arms[0]?.control && (
                  <tr className="border-b border-border">
                    <td className="px-3 py-1.5">
                      <Link href={`/portfolio/${v.arms[0].control.portfolio.id}`} className="font-medium hover:underline">
                        {v.arms[0].control.portfolio.name}
                      </Link>
                      <span className="text-muted"> (control)</span>
                    </td>
                    <td className="px-3 py-1.5 num">{money(v.arms[0].control.value, "GBP")}</td>
                    <td className={`px-3 py-1.5 num ${tone(v.arms[0].control.totalReturn)}`}>{pct(v.arms[0].control.totalReturn, 2)}</td>
                    <td className="px-3 py-1.5 num text-muted">—</td>
                    <td className={`px-3 py-1.5 num ${tone(v.arms[0].controlCash?.effect)}`}>{signed(v.arms[0].controlCash?.effect)}</td>
                    <td className="px-3 py-1.5 num text-muted">£0</td>
                    <td className="px-3 py-1.5 num text-muted">—</td>
                    <td className="px-3 py-1.5 num text-muted">—</td>
                    <td />
                  </tr>
                )}
                {v.arms.map((a) => (
                  <tr key={a.portfolio.id} className="border-b border-border last:border-0">
                    <td className="px-3 py-1.5">
                      <Link href={`/portfolio/${a.portfolio.id}`} className="font-medium hover:underline">
                        {a.portfolio.name}
                      </Link>
                    </td>
                    <td className="px-3 py-1.5 num">{money(a.value, "GBP")}</td>
                    <td className={`px-3 py-1.5 num ${tone(a.totalReturn)}`}>{pct(a.totalReturn, 2)}</td>
                    <td className={`px-3 py-1.5 num ${tone(a.valueDiff)}`}>{signed(a.valueDiff)}</td>
                    <td className={`px-3 py-1.5 num ${tone(a.cash?.effect)}`}>{signed(a.cash?.effect)}</td>
                    <td className="px-3 py-1.5 num">{money(a.costGbp, "GBP")}</td>
                    <td className={`px-3 py-1.5 num ${tone(a.netOfCost)}`}>{signed(a.netOfCost)}</td>
                    <td className="px-3 py-1.5 num">
                      {a.rounds.decided} / {a.rounds.held} / {a.rounds.skipped}
                    </td>
                    <td className="px-3 py-1.5">
                      <Link href={`/journal/${a.portfolio.id}`} className="text-accent hover:underline">
                        decisions
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <p className="text-xs text-muted max-w-3xl">
            Cash effect: actual value minus the same book with its cash always invested pro rata in its own holdings. Negative means holding cash cost money; the rest of the gap to the quant is selection, sizing and timing.
          </p>

          <section className="grid md:grid-cols-2 gap-4">
            {v.arms.map((a) => (
              <div key={a.portfolio.id} className="bg-surface border border-border rounded-lg p-4 space-y-3">
                <h2 className="text-sm font-semibold">{a.portfolio.name}: where it differed</h2>
                {a.byKind.length === 0 ? (
                  <p className="text-sm text-muted">No deviations from the quant recommendations yet.</p>
                ) : (
                  <ul className="text-sm space-y-0.5">
                    {a.byKind.map(([k, n, rep]) => (
                      <li key={k}>
                        <span className="font-medium">{n}</span> {k} <span className="text-muted">({KIND_NOTE[k]})</span>
                        {rep > 0 && <span className="text-muted"> · {rep} repeated from the round before</span>}
                      </li>
                    ))}
                  </ul>
                )}
                <table className="w-full text-sm">
                  <thead className="text-xs text-muted">
                    <tr>
                      <th className="text-left font-medium">Shadow book, after</th>
                      <th className="num font-medium">Marked</th>
                      <th className="num font-medium">Helped / hurt</th>
                      <th className="num font-medium">Value added</th>
                    </tr>
                  </thead>
                  <tbody>
                    {a.horizons.map((h) => (
                      <tr key={h.h}>
                        <td>{h.h} days</td>
                        <td className="num">{h.n}</td>
                        <td className="num">
                          {h.helped} / {h.hurt}
                        </td>
                        <td className={`num ${tone(h.total)}`}>{h.n ? signed(h.total) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </section>
          <p className="text-xs text-muted max-w-3xl">
            The shadow book prices each deviation from the same open the real order used: the money the AI put in (or kept out) against holding it as cash at SONIA, dividends included net of withholding, trading costs excluded.
            These are decision-level estimates; they are never added up into portfolio returns. A rejection, deferral or retention that repeats the round before is shown but left out of the totals, since it overlaps the first.
          </p>

          <section className="overflow-x-auto border border-border rounded-lg bg-surface">
            <h2 className="text-sm font-semibold px-3 pt-3">Interventions</h2>
            <table className="w-full text-sm mt-2">
              <thead className="text-xs text-muted bg-surface-2 border-y border-border">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Round</th>
                  <th className="px-3 py-2 text-left font-medium">Arm</th>
                  <th className="px-3 py-2 text-left font-medium">Company</th>
                  <th className="px-3 py-2 text-left font-medium">Kind</th>
                  <th className="px-3 py-2 text-left font-medium">Quant → AI</th>
                  <th className="px-3 py-2 text-left font-medium">Why</th>
                  <th className="px-3 py-2 num font-medium">Conf.</th>
                  <th className="px-3 py-2 num font-medium">30d</th>
                  <th className="px-3 py-2 num font-medium">90d</th>
                  <th className="px-3 py-2 num font-medium">180d</th>
                </tr>
              </thead>
              <tbody>
                {v.interventions.length === 0 && (
                  <tr>
                    <td colSpan={10} className="px-3 py-3 text-muted">
                      None yet.
                    </td>
                  </tr>
                )}
                {v.interventions.map((x) => (
                  <tr key={x.id} className="border-b border-border last:border-0 align-top">
                    <td className="px-3 py-1.5 whitespace-nowrap">{x.asOf}</td>
                    <td className="px-3 py-1.5 whitespace-nowrap">{x.arm.infoMode === "full" ? "full info" : "structured"}</td>
                    <td className="px-3 py-1.5 whitespace-nowrap">
                      <span className="font-medium">{x.ticker}</span>
                    </td>
                    <td className="px-3 py-1.5">
                      {x.kind}
                      {x.repeat && <span className="text-muted text-xs"> (repeat)</span>}
                    </td>
                    <td className="px-3 py-1.5 whitespace-nowrap">
                      {x.quantAction} {x.quantGbpE4 ? signed(x.quantGbpE4 / 1e4) : ""} → {x.aiAction} {x.aiGbpE4 ? signed(x.aiGbpE4 / 1e4) : ""}
                    </td>
                    <td className="px-3 py-1.5 max-w-md">
                      {x.rationale}
                      {x.grounds.length > 0 && <span className="text-muted"> · {x.grounds.join(", ")}</span>}
                    </td>
                    <td className="px-3 py-1.5 num">{x.confidence.toFixed(2)}</td>
                    {[30, 90, 180].map((h) => (
                      <td key={h} className={`px-3 py-1.5 num ${tone(x.outcomes[h])}`}>
                        {x.outcomes[h] == null ? "—" : signed(x.outcomes[h])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="overflow-x-auto border border-border rounded-lg bg-surface">
            <h2 className="text-sm font-semibold px-3 pt-3">Rounds and model usage</h2>
            <table className="w-full text-sm mt-2">
              <thead className="text-xs text-muted bg-surface-2 border-y border-border">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Round</th>
                  <th className="px-3 py-2 text-left font-medium">AI stage</th>
                  <th className="px-3 py-2 num font-medium">Calls</th>
                  <th className="px-3 py-2 num font-medium">Tokens in</th>
                  <th className="px-3 py-2 num font-medium">Tokens out</th>
                  <th className="px-3 py-2 num font-medium">Cost</th>
                </tr>
              </thead>
              <tbody>
                {[...v.rounds].reverse().map((r) => (
                  <tr key={r.round.id} className="border-b border-border last:border-0">
                    <td className="px-3 py-1.5">{r.round.asOf}</td>
                    <td className="px-3 py-1.5">
                      {!r.states.length && "—"}
                      {r.states.map((st) => (
                        <div key={st.aiConfigId} className={st.status === "skipped" || st.status === "failed" ? "text-warn" : ""}>
                          {r.states.length > 1 && <span className="text-muted">v{st.aiConfigId.split("@")[1]}: </span>}
                          {st.status}
                          {st.message && <span className="text-muted"> · {st.message}</span>}
                        </div>
                      ))}
                    </td>
                    <td className="px-3 py-1.5 num">{r.calls}</td>
                    <td className="px-3 py-1.5 num">{r.tokensIn.toLocaleString("en-GB")}</td>
                    <td className="px-3 py-1.5 num">{r.tokensOut.toLocaleString("en-GB")}</td>
                    <td className="px-3 py-1.5 num">{money(r.costGbp, "GBP")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}
