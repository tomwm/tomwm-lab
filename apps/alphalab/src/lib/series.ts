import type { ChartSeries } from "@/app/portfolios/value-chart";

/** Line styles by portfolio category: quant and AI bold, benchmarks grey (VUAG solid, VWRP dashed, cash dotted). */
export function seriesStyle(p: { id: string; category: string; benchmarkSecurityId: string | null; name: string }): ChartSeries {
  if (p.category === "quant") return { key: p.id, label: p.name, color: "var(--cat-quant)", width: 2.25 };
  if (p.category === "ai") return { key: p.id, label: p.name, color: "var(--cat-ai)", width: 2.25 };
  if (p.benchmarkSecurityId === "sec_vuag_l") return { key: p.id, label: p.name, color: "var(--cat-passive)" };
  if (p.benchmarkSecurityId) return { key: p.id, label: p.name, color: "var(--cat-passive)", dash: "6 3" };
  return { key: p.id, label: p.name, color: "var(--cat-passive)", dash: "2 3" };
}
