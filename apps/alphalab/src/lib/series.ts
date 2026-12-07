import type { ChartSeries } from "@/app/portfolios/value-chart";

/** Line styles by portfolio category: quant and AI bold (AI full information dashed), benchmarks grey (VUAG solid, VWRP dashed, cash dotted). */
export function seriesStyle(p: { id: string; category: string; benchmarkSecurityId: string | null; name: string; infoMode?: string | null }): ChartSeries {
  if (p.category === "quant") return { key: p.id, label: p.name, color: "var(--cat-quant)", width: 2.25 };
  // The two AI arms: structured data solid, full information dashed.
  if (p.category === "ai") return { key: p.id, label: p.name, color: "var(--cat-ai)", width: 2.25, ...(p.infoMode === "full" ? { dash: "8 3" } : {}) };
  if (p.benchmarkSecurityId === "sec_vuag_l") return { key: p.id, label: p.name, color: "var(--cat-passive)" };
  if (p.benchmarkSecurityId) return { key: p.id, label: p.name, color: "var(--cat-passive)", dash: "6 3" };
  return { key: p.id, label: p.name, color: "var(--cat-passive)", dash: "2 3" };
}
