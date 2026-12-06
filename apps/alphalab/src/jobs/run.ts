// Job runner: `npm run job -- <name> [--force] [--only=AAPL,MSFT] [--as-of=YYYY-MM-DD] [--strategy=buffett-quant@1]`
// Each job is idempotent per key; see withJob in common.ts.

import { createDb } from "@/db/client";
import { withJob, today } from "./common";
import { ingestUniverse, ingestFundamentals, ingestNewFilings, ingestPrices, ingestFx, ingestRates } from "./ingest";
import { buildSnapshotJob, inspectJob, ENGINE_VERSION } from "./snapshot";
import { previewJob, freezeJob, rankJob } from "./strategy";

const args = process.argv.slice(2);
const name = args.find((a) => !a.startsWith("--"));
const flag = (f: string) => args.find((a) => a.startsWith(`--${f}=`))?.split("=")[1];
const force = args.includes("--force");
const only = flag("only")?.split(",").filter(Boolean);
const asOf = flag("as-of") ?? today();
const strategy = flag("strategy") ?? "buffett-quant@1";

const db = createDb();
// Keys: daily jobs run once per day; --only runs are ad hoc and keyed apart.
const key = only ? `${asOf}:only=${only.join(",")}` : asOf;

const jobs: Record<string, () => Promise<void>> = {
  universe: () => withJob(db, "universe", key, () => ingestUniverse(db), { force }),
  fundamentals: () => withJob(db, "fundamentals", key, () => ingestFundamentals(db, { only }), { force }),
  filings: () => withJob(db, "filings", asOf, () => ingestNewFilings(db, asOf), { force }),
  prices: () => withJob(db, "prices", key, () => ingestPrices(db, { only }), { force }),
  fx: () => withJob(db, "fx", key, () => ingestFx(db), { force }),
  rates: () => withJob(db, "rates", key, () => ingestRates(db), { force }),
  snapshot: () => withJob(db, "snapshot", `${asOf}:e${ENGINE_VERSION}`, () => buildSnapshotJob(db, asOf), { force }),
  // Not recorded as a job run: prints metrics for --only=sec_ids without saving.
  inspect: () => inspectJob(db, asOf, only ?? []),
  // Runs a strategy config file on a snapshot and prints the funnel and top names. Saves nothing.
  preview: () => previewJob(db, strategy, asOf),
  freeze: () => withJob(db, "freeze", strategy, () => freezeJob(db, strategy), { force }),
  rank: () => withJob(db, "rank", `${strategy}:${asOf}`, () => rankJob(db, strategy, asOf), { force }),
  daily: async () => {
    for (const j of ["prices", "fx", "rates", "filings"]) await jobs[j]();
  },
};

if (!name || !jobs[name]) {
  console.error(`Usage: npm run job -- <${Object.keys(jobs).join("|")}> [--force] [--only=TICKERS] [--as-of=YYYY-MM-DD] [--strategy=id@n]`);
  process.exit(1);
}
await jobs[name]();
