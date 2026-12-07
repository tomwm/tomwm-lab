import { db } from "@/db/client";
import { reviewMarkdown } from "@/jobs/review-export";

export const dynamic = "force-dynamic";

/** The review pack as a Markdown download: /ai/export?experiment=<id>. */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("experiment");
  if (!id) return new Response("experiment is required", { status: 400 });
  try {
    const md = await reviewMarkdown(db, id);
    const name = `alphalab-review-${id}-${new Date().toISOString().slice(0, 10)}.md`;
    return new Response(md, { headers: { "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` } });
  } catch (err) {
    return new Response(String(err instanceof Error ? err.message : err), { status: 404 });
  }
}
