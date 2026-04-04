import { analyzeSource } from "../packages/analysis/src/index.ts";

export type AnalysisResult = ReturnType<typeof analyzeSource>;

export function findNode(result: AnalysisResult, name: string) {
  return result.nodes.find((n) => n.functionName.startsWith(name));
}

export function findEdge(
  result: AnalysisResult,
  sourceName: string,
  targetName: string,
) {
  const src = findNode(result, sourceName);
  const tgt = findNode(result, targetName);
  if (!src || !tgt) return undefined;
  return result.edges.find((e) => e.source === src.id && e.target === tgt.id);
}
