import Link from "next/link";
import { runStatus } from "@/lib/run-status";
import { AutoRefresh } from "./auto-refresh";

const STAGE: Record<string, string> = { research_pending: "AI research", decision_pending: "AI decisions" };
const short = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};

/** Header pill: what's running now, refreshed every 30 seconds until it's finished. */
export async function RunIndicator() {
  const st = await runStatus();
  const live = st.jobs.filter((j) => !j.stale);
  const waiting = st.rounds.filter((r) => r.status !== "failed");
  const failed = st.rounds.filter((r) => r.status === "failed");
  const stale = st.jobs.filter((j) => j.stale);
  if (!live.length && !waiting.length && !failed.length && !stale.length) return null;

  const items: { key: string; tone: "run" | "warn"; text: string; title: string; href: string | null }[] = [
    ...live.map((j) => ({ key: j.id, tone: "run" as const, text: `${j.job}${j.experimentId ? ` ${j.experimentId}` : ""} running`, title: `${j.id}, started ${ago(j.startedAt)} ago`, href: j.experimentId ? `/ai?experiment=${j.experimentId}` : "/health" })),
    ...waiting.map((r) => ({ key: `${r.experimentId}${r.asOf}${r.aiConfigId}`, tone: "run" as const, text: `${STAGE[r.status]} · ${r.experimentId} · AI v${r.aiConfigId.split("@")[1]} · ${short(r.asOf)}`, title: `Waiting on Anthropic for ${ago(r.since)}. The next advance (or the weekly run's loop) collects it.`, href: `/ai?experiment=${r.experimentId}` })),
    ...failed.map((r) => ({ key: `f${r.experimentId}${r.asOf}${r.aiConfigId}`, tone: "warn" as const, text: `AI v${r.aiConfigId.split("@")[1]} failed · ${r.experimentId} · ${short(r.asOf)}`, title: `${r.message ?? ""} It is retried on the next advance.`, href: `/ai?experiment=${r.experimentId}` })),
    ...stale.map((j) => ({ key: `s${j.id}`, tone: "warn" as const, text: `${j.job} stuck?`, title: `${j.id} has been marked running for ${ago(j.startedAt)}: it probably stopped without finishing.`, href: "/health" })),
  ];

  return (
    <div className="flex items-center gap-2 shrink-0 text-xs">
      {(live.length > 0 || waiting.length > 0) && <AutoRefresh seconds={30} />}
      {items.map((x) => {
        const body = (
          <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border ${x.tone === "run" ? "border-accent text-accent" : "border-warn text-warn"}`} title={x.title}>
            {x.tone === "run" ? <span className="h-1.5 w-1.5 rounded-full bg-current animate-pulse" /> : <span aria-hidden>!</span>}
            {x.text}
          </span>
        );
        return x.href ? (
          <Link key={x.key} href={x.href} className="hover:opacity-80">
            {body}
          </Link>
        ) : (
          <span key={x.key}>{body}</span>
        );
      })}
    </div>
  );
}
