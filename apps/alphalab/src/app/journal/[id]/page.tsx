import Link from "next/link";
import { notFound } from "next/navigation";
import { journalView } from "@/lib/ai";

const gbp = (v: number) => (v === 0 ? "" : `${v > 0 ? "+" : "−"}£${Math.abs(v).toLocaleString("en-GB", { maximumFractionDigits: 0 })}`);

export default async function JournalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await journalView(id);
  if (!v) notFound();

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-muted">
          <Link href={`/ai?experiment=${v.pf.experimentId}`} className="hover:underline">
            AI arms
          </Link>{" "}
          ›{" "}
          <Link href={`/portfolio/${v.pf.id}`} className="hover:underline">
            {v.pf.name}
          </Link>
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">Decision journal</h1>
        <p className="text-sm text-muted mt-1">Every round: what the quant rules would have done with this book, what the AI decided and why, and what reached the order book after the constraint validator.</p>
      </div>

      {v.rounds.length === 0 && <p className="text-sm text-muted">No rounds yet.</p>}

      {v.rounds.map((r) => (
        <section key={r.round.id} className="bg-surface border border-border rounded-lg">
          <div className="px-4 pt-3 pb-2 border-b border-border">
            <h2 className="text-sm font-semibold">
              Round of {r.round.asOf} <span className="text-muted font-normal">· orders fill {r.round.executeOn}</span>
            </h2>
            {r.decision.valid ? (
              <p className="text-sm mt-1">{r.overview}</p>
            ) : (
              <p className="text-sm mt-1 text-warn">The AI held this round: {r.decision.error}</p>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-muted bg-surface-2 border-b border-border">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Company</th>
                  <th className="px-3 py-2 text-left font-medium">Quant rules</th>
                  <th className="px-3 py-2 text-left font-medium">AI</th>
                  <th className="px-3 py-2 text-left font-medium">Executed</th>
                  <th className="px-3 py-2 text-left font-medium">Rationale</th>
                </tr>
              </thead>
              <tbody>
                {r.rows.map((x) => (
                  <tr key={x.sec} className="border-b border-border last:border-0 align-top">
                    <td className="px-3 py-1.5 whitespace-nowrap">
                      <span className="font-medium">{x.ticker}</span>
                      {x.intervention && <span className="ml-2 text-xs px-1.5 py-0.5 rounded border border-accent text-accent">{x.intervention}</span>}
                    </td>
                    <td className="px-3 py-1.5 whitespace-nowrap">
                      {x.quant ? (
                        <>
                          {x.quant.action} {gbp(x.quant.gbp)} <span className="text-muted text-xs">{x.quant.rules}</span>
                        </>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5 whitespace-nowrap">
                      {x.ai ? (
                        <>
                          {x.ai.action}
                          {x.ai.targetWeight > 0 && ` to ${(x.ai.targetWeight * 100).toFixed(1)}%`}
                          <span className="text-muted text-xs"> · conf. {x.ai.confidence.toFixed(2)}</span>
                        </>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5">
                      {x.executed ? (
                        <>
                          {x.executed.action} {gbp(x.executed.gbp)}
                          {x.executed.notes.length > 0 && <div className="text-xs text-warn">{x.executed.notes.join("; ")}</div>}
                        </>
                      ) : x.rejected ? (
                        <span className="text-xs text-warn">rejected: {x.rejected}</span>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5 max-w-xl">
                      {x.ai?.rationale}
                      {x.ai?.risks && <div className="text-xs text-muted">Risks: {x.ai.risks}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(r.opened.length > 0 || r.reviews.length > 0) && (
            <div className="px-4 py-3 border-t border-border text-sm space-y-2">
              {r.opened.map((t) => (
                <div key={t.id}>
                  <span className="font-medium">Thesis opened, {t.ticker}:</span> {t.thesis} <span className="text-muted">Against: {t.counterThesis}</span>
                  {JSON.parse(t.invalidationJson).length > 0 && <div className="text-xs text-muted">Wrong if: {(JSON.parse(t.invalidationJson) as string[]).join("; ")}</div>}
                </div>
              ))}
              {r.reviews.map((t) => (
                <div key={t.id}>
                  <span className="font-medium">
                    Thesis {t.status}, {t.ticker}:
                  </span>{" "}
                  {t.note}
                </div>
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
