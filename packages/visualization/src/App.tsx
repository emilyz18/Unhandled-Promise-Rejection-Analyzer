import {
  ReactFlow,
  Background,
  Controls,
  type Node,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { AnalysisResult } from "@promise-analyzer/shared";

// Hardcoded analysis output — replace with real analysis later
const mockResult: AnalysisResult = {
  nodes: [
    {
      id: "func_main",
      functionName: "main",
      filePath: "simple.ts",
      lineRange: [11, 23],
      promiseState: "unhandled",
      pathConditions: { resolve: [], reject: [] },
    },
    {
      id: "func_fetchUser",
      functionName: "fetchUser",
      filePath: "simple.ts",
      lineRange: [4, 9],
      promiseState: "unresolved",
      pathConditions: {
        resolve: ["id > 0"],
        reject: ["id <= 0"],
      },
    },
  ],
  edges: [
    {
      id: "edge_main_fetchUser_15",
      source: "func_main",
      target: "func_fetchUser",
      label: "line 15 (handled)",
    },
    {
      id: "edge_main_fetchUser_21",
      source: "func_main",
      target: "func_fetchUser",
      label: "line 21 (unhandled)",
    },
  ],
};

const stateColors: Record<string, string> = {
  handled: "#22c55e",
  unhandled: "#ef4444",
  resolved: "#22c55e",
  rejected: "#f97316",
  unresolved: "#eab308",
};

function toFlowNodes(result: AnalysisResult): Node[] {
  return result.nodes.map((n, i) => ({
    id: n.id,
    position: { x: 300 * i, y: 150 * i },
    data: {
      label: `${n.functionName}\n[${n.promiseState}]\n${n.filePath}:${n.lineRange[0]}-${n.lineRange[1]}`,
    },
    style: {
      background: stateColors[n.promiseState] || "#94a3b8",
      color: "#fff",
      padding: 16,
      borderRadius: 8,
      fontFamily: "monospace",
      fontSize: 12,
      whiteSpace: "pre-wrap" as const,
      width: 220,
    },
  }));
}

function toFlowEdges(result: AnalysisResult): Edge[] {
  return result.edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    label: e.label,
    animated: true,
    style: {
      stroke: e.label?.includes("unhandled") ? "#ef4444" : "#22c55e",
    },
  }));
}

export default function App() {
  return (
    <div style={{ width: "100%", height: "100%" }}>
      <ReactFlow
        nodes={toFlowNodes(mockResult)}
        edges={toFlowEdges(mockResult)}
        fitView
      >
        <Background />
        <Controls />
      </ReactFlow>
    </div>
  );
}
