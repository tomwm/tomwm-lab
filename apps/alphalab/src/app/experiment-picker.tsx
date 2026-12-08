import Link from "next/link";

type Exp = { id: string; name: string; kind: "live" | "dry_run" };

/** Live experiments first; dry runs, which only check the machinery, folded away under Archive. */
export function ExperimentPicker({ exps, current, base }: { exps: Exp[]; current: string | undefined; base: string }) {
  if (exps.length < 2) return null;
  const live = exps.filter((e) => e.kind === "live");
  const archive = exps.filter((e) => e.kind !== "live");
  const pill = (e: Exp) => (
    <Link key={e.id} href={`${base}?experiment=${e.id}`} className={`px-2 py-0.5 rounded border ${e.id === current ? "border-accent text-fg" : "border-border text-muted hover:text-fg"}`}>
      {e.name}
    </Link>
  );
  return (
    <div className="mt-2 text-sm space-y-2">
      {live.length > 0 && <div className="flex flex-wrap gap-2">{live.map(pill)}</div>}
      {archive.length > 0 && (
        <details open={archive.some((e) => e.id === current) || !live.length}>
          <summary className="cursor-pointer text-xs text-muted hover:text-fg select-none">
            Archive: {archive.length} dry run{archive.length === 1 ? "" : "s"}
          </summary>
          <div className="flex flex-wrap gap-2 mt-2">{archive.map(pill)}</div>
        </details>
      )}
    </div>
  );
}
