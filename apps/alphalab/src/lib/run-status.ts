import "server-only";
import { and, eq, gte, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";

/** A job marked running for longer than this has almost certainly died: shown as stale. */
const STALE_MS = 3 * 60 * 60 * 1000;

export type RunStatus = {
  jobs: { id: string; job: string; experimentId: string | null; startedAt: string; stale: boolean }[];
  rounds: { experimentId: string; aiConfigId: string; asOf: string; status: "research_pending" | "decision_pending" | "failed"; since: string; message: string | null }[];
};

/** What's in progress: jobs running now, and AI rounds waiting on a batch or stopped by an error. */
export async function runStatus(now = Date.now()): Promise<RunStatus> {
  const jobRows = await db.select().from(s.jobRuns).where(and(eq(s.jobRuns.status, "running"), gte(s.jobRuns.startedAt, new Date(now - 24 * 3600 * 1000).toISOString())));
  const states = await db.select({ st: s.aiRoundState, r: s.decisionRounds }).from(s.aiRoundState).innerJoin(s.decisionRounds, eq(s.decisionRounds.id, s.aiRoundState.roundId)).where(inArray(s.aiRoundState.status, ["research_pending", "decision_pending", "failed"]));
  return {
    jobs: jobRows.map((j) => ({ id: j.id, job: j.job, experimentId: j.job === "advance" || j.job === "reconcile" ? (j.id.split(":")[1] ?? null) : null, startedAt: j.startedAt, stale: now - Date.parse(j.startedAt) > STALE_MS })),
    rounds: states.map(({ st, r }) => ({ experimentId: r.experimentId, aiConfigId: st.aiConfigId, asOf: r.asOf, status: st.status as RunStatus["rounds"][number]["status"], since: st.updatedAt, message: st.message })),
  };
}
