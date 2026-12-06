import { latestSnapshot, explorerRows } from "@/lib/queries";
import { ExplorerTable } from "./table";

export default async function ExplorerPage() {
  const snap = await latestSnapshot();
  if (!snap) {
    return <p className="text-muted">No snapshot yet. Run <code>npm run job -- snapshot</code>.</p>;
  }
  const rows = await explorerRows(snap.id);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Market explorer</h1>
        <p className="text-sm text-muted mt-1">
          {rows.length} companies as of {snap.asOf.slice(0, 10)}. Scores are sector-relative percentiles (0–100, higher is better), built only from filings made before
          that date.
        </p>
      </div>
      <ExplorerTable rows={rows} />
    </div>
  );
}
