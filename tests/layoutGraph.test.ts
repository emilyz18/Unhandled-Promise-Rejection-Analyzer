import { describe, it, expect } from "vitest";
import { layoutGraph } from "../packages/visualization/src/layoutGraph.ts";
import type { AnalysisResult } from "../packages/types.ts";

function makeResult(
  nodeIds: string[],
  edgePairs: [string, string][] = [],
): AnalysisResult {
  return {
    nodes: nodeIds.map((id) => ({
      id,
      functionName: id,
      filePath: "test.ts",
      lineRange: [1, 1] as [number, number],
      promiseState: "neutral" as const,
      pathConditions: { resolve: [], reject: [] },
    })),
    edges: edgePairs.map(([s, t]) => ({
      id: `e_${s}_${t}`,
      source: s,
      target: t,
    })),
  };
}

describe("layoutGraph", () => {
  it("assigns positions to all nodes", () => {
    const input = makeResult(
      ["a", "b", "c"],
      [
        ["a", "b"],
        ["a", "c"],
      ],
    );
    const result = layoutGraph(input);

    for (const node of result.nodes) {
      expect(node.position).toBeDefined();
      expect(typeof node.position!.x).toBe("number");
      expect(typeof node.position!.y).toBe("number");
    }
  });

  it("preserves edges unchanged", () => {
    const input = makeResult(["a", "b"], [["a", "b"]]);
    const result = layoutGraph(input);
    expect(result.edges).toEqual(input.edges);
  });

  it("places parent above child in top-down layout", () => {
    const input = makeResult(["parent", "child"], [["parent", "child"]]);
    const result = layoutGraph(input);

    const parentNode = result.nodes.find((n) => n.id === "parent")!;
    const childNode = result.nodes.find((n) => n.id === "child")!;
    expect(parentNode.position!.y).toBeLessThan(childNode.position!.y);
  });

  it("handles single node without edges", () => {
    const input = makeResult(["solo"]);
    const result = layoutGraph(input);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].position).toBeDefined();
  });

  it("handles disconnected components", () => {
    const input = makeResult(
      ["a", "b", "c", "d"],
      [
        ["a", "b"],
        ["c", "d"],
      ],
    );
    const result = layoutGraph(input);

    for (const node of result.nodes) {
      expect(node.position).toBeDefined();
    }
  });

  it("does not modify the original input", () => {
    const input = makeResult(["a", "b"], [["a", "b"]]);
    const origNodeIds = input.nodes.map((n) => n.id);
    layoutGraph(input);
    expect(input.nodes[0].position).toBeUndefined();
    expect(input.nodes.map((n) => n.id)).toEqual(origNodeIds);
  });

  it("preserves all node properties besides position", () => {
    const input = makeResult(["a"]);
    input.nodes[0].promiseState = "unhandled";
    input.nodes[0].functionName = "fetchData()";

    const result = layoutGraph(input);
    expect(result.nodes[0].promiseState).toBe("unhandled");
    expect(result.nodes[0].functionName).toBe("fetchData()");
    expect(result.nodes[0].id).toBe("a");
  });
});
