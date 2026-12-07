// Job runner: `npm run job -- <name> [--force] [--only=AAPL,MSFT] [--as-of=YYYY-MM-DD] [--strategy=buffett-quant@1]`
// Each job is idempotent per key; see withJob in common.ts.

import { eq } from "drizzle-orm";
import { createDb } from "@/db/client";
import { experiments } from "@/db/schema";
import { withJob, today } from "./common";
import { ingestUniverse, ingestFundamentals, ingestNewFilings, ingestPrices, ingestFx, ingestRates } from "./ingest";
import { buildSnapshotJob, inspectJob, ENGINE_VERSION } from "./snapshot";
import { previewJob, freezeJob, rankJob } from "./strategy";
import { advanceExperiment, createExperiment, reconcileExperiment } from "./portfolio";
import { reviewMarkdown } from "./review-export";
import { copyResearch } from "./ai";
import { mkdir, writeFile } from "node:fs/promises";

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
  // Portfolios (Phase 3). --experiment=<id>; experiment also takes --start=<Friday> --kind=live|dry_run,
  // and --ai=<config id> (or bare --ai when there is only one) to add the AI arms (Phase 4). advance takes --sync to call the AI directly instead of in batches.
  experiment: () =>
    withJob(db, "experiment", flag("experiment")!, () =>
      createExperiment(db, { id: flag("experiment")!, name: flag("name") ?? flag("experiment")!, kind: (flag("kind") as "live" | "dry_run") ?? "dry_run", startDate: flag("start")!, strategies: [strategy], ai: flag("ai") ?? args.includes("--ai") }),
      // Creating is idempotent ("already exists"), so --force only lets a failed attempt's id be reused.
      { force },
    ),
  advance: () => withJob(db, "advance", `${flag("experiment")}:${flag("to") ?? asOf}`, () => advanceExperiment(db, flag("experiment")!, flag("to"), console.log, { batch: !args.includes("--sync") }), { force: true }),
  // Copies stored research from one AI config's key to another's that researches identically (--from= --to=).
  "copy-research": () => withJob(db, "copy-research", `${flag("from")}:${flag("to")}`, () => copyResearch(db, flag("from")!, flag("to")!), { force }),
  reconcile: () => withJob(db, "reconcile", `${flag("experiment")}:${asOf}`, () => reconcileExperiment(db, flag("experiment")!), { force: true }),
  // Not recorded as a job run: writes the review pack for --experiment=<id> to data/exports/.
  export: async () => {
    const id = flag("experiment")!;
    await mkdir("data/exports", { recursive: true });
    const file = `data/exports/alphalab-review-${id}-${today()}.md`;
    await writeFile(file, await reviewMarkdown(db, id));
    console.log(`wrote ${file}`);
  },
  daily: async () => {
    for (const j of ["prices", "fx", "rates", "filings"]) await jobs[j]();
    // Then move every live experiment forward: fills, dividends, interest, valuations, and Friday rounds.
    for (const e of await db.select().from(experiments).where(eq(experiments.kind, "live"))) {
      await withJob(db, "advance", `${e.id}:${asOf}`, () => advanceExperiment(db, e.id, asOf), { force });
    }
  },
};

if (!name || !jobs[name]) {
  console.error(`Usage: npm run job -- <${Object.keys(jobs).join("|")}> [--force] [--only=TICKERS] [--as-of=YYYY-MM-DD] [--strategy=id@n]`);
  process.exit(1);
}
await jobs[name]();
