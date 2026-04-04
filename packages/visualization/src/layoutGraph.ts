import dagre from "@dagrejs/dagre";
import type { AnalysisResult } from "../../types.ts";

const NODE_WIDTH = 200;
const NODE_HEIGHT = 60;
const NODE_SEP = 30;
const RANK_SEP = 100;

/**
 * Compute a top-down hierarchical layout for the call graph using dagre.
 * Returns a new AnalysisResult with position fields populated on each node.
 */
export function layoutGraph(result: AnalysisResult): AnalysisResult {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: "TB", nodesep: NODE_SEP, ranksep: RANK_SEP });
  g.setDefaultEdgeLabel(() => ({}));

  for (const node of result.nodes) {
    g.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }

  for (const edge of result.edges) {
    // Exclude recursive back-edges from layout to maintain tree structure
    if (!edge.isRecursive) {
      g.setEdge(edge.source, edge.target);
    }
  }

  dagre.layout(g);

  const positionedNodes = result.nodes.map((node) => {
    const pos = g.node(node.id);
    return {
      ...node,
      // dagre returns center coordinates but React Flow uses top-left
      position: { x: pos.x - NODE_WIDTH / 2, y: pos.y - NODE_HEIGHT / 2 },
    };
  });

  return { nodes: positionedNodes, edges: result.edges };
}
