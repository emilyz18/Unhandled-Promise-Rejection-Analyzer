import { describe, it, expect } from "vitest";
import { analyzeSource } from "../packages/analysis/src/index.ts";
import type { GraphNode, GraphEdge } from "../packages/types.ts";

/**
 * The visualization filters out "all-green" subtrees — branches where
 * every node is neutral or handled. These tests verify that the analysis
 * produces the right promise states so the UI can correctly determine
 * which subtrees are safe (all green) vs unsafe.
 *
 * The filtering logic:
 *   isSafe(node) = node.promiseState is "neutral" or "handled"
 *   isSubtreeSafe(node) = isSafe(node) && all children are subtree-safe
 */

function isSafe(node: GraphNode): boolean {
  return node.promiseState === "neutral" || node.promiseState === "handled";
}

function getChildren(
  nodeId: string,
  nodes: GraphNode[],
  edges: GraphEdge[],
): GraphNode[] {
  const childIds = edges
    .filter((e) => e.source === nodeId && !e.isRecursive)
    .map((e) => e.target);
  return nodes.filter((n) => childIds.includes(n.id));
}

function isSubtreeSafe(
  nodeId: string,
  nodes: GraphNode[],
  edges: GraphEdge[],
): boolean {
  const node = nodes.find((n) => n.id === nodeId);
  if (!node || !isSafe(node)) return false;
  const children = getChildren(nodeId, nodes, edges);
  return children.every((child) => isSubtreeSafe(child.id, nodes, edges));
}

describe("green node filtering", () => {
  it("identifies an entirely safe call tree as all-green", () => {
    const code = `
      function sync() { return 1; }
      function main() { sync(); }
      main();
    `;
    const result = analyzeSource(code);
    const roots = result.nodes.filter((n) => n.isEntryPoint);
    expect(roots).toHaveLength(1);
    expect(isSubtreeSafe(roots[0].id, result.nodes, result.edges)).toBe(true);
  });

  it("identifies a tree with handled promises as all-green", () => {
    const code = `
      async function fetchData() { return 1; }
      async function main() {
        try { await fetchData(); } catch {}
      }
      main();
    `;
    const result = analyzeSource(code);
    const roots = result.nodes.filter((n) => n.isEntryPoint);
    // All non-rejection nodes should be safe
    const nonRejection = result.nodes.filter((n) => !n.isRejection);
    expect(nonRejection.every((n) => isSafe(n))).toBe(true);
  });

  it("marks a subtree as unsafe when it contains an unhandled node", () => {
    const code = `
      async function fetchData(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      async function main() {
        await fetchData();
      }
      main();
    `;
    const result = analyzeSource(code);
    const roots = result.nodes.filter((n) => n.isEntryPoint);
    // fetchData is unhandled (await without try/catch) → subtree is not safe
    expect(isSubtreeSafe(roots[0].id, result.nodes, result.edges)).toBe(false);
  });

  it("marks a subtree as unsafe when it contains an unobserved node", () => {
    const code = `
      async function fetchData(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      function main() {
        fetchData();
      }
      main();
    `;
    const result = analyzeSource(code);
    const roots = result.nodes.filter((n) => n.isEntryPoint);
    expect(isSubtreeSafe(roots[0].id, result.nodes, result.edges)).toBe(false);
  });

  it("correctly splits safe and unsafe branches in the same tree", () => {
    const code = `
      async function fetchData(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      function sync() { return 2; }
      async function main() {
        try { await fetchData(); } catch {}
        sync();
        await fetchData();
      }
      main();
    `;
    const result = analyzeSource(code);

    // The handled fetchData call and the sync call should be safe
    const handledFetch = result.nodes.find(
      (n) =>
        n.functionName.startsWith("fetchData") && n.promiseState === "handled",
    );
    const syncNode = result.nodes.find(
      (n) => n.functionName.startsWith("sync") && n.promiseState === "neutral",
    );
    expect(handledFetch).toBeDefined();
    expect(syncNode).toBeDefined();
    expect(isSafe(handledFetch!)).toBe(true);
    expect(isSafe(syncNode!)).toBe(true);

    // The unhandled fetchData call should NOT be safe
    const unhandledFetch = result.nodes.find(
      (n) =>
        n.functionName.startsWith("fetchData") &&
        n.promiseState === "unhandled",
    );
    expect(unhandledFetch).toBeDefined();
    expect(isSafe(unhandledFetch!)).toBe(false);
  });

  it("counts how many nodes would be filtered (all-green vs shown)", () => {
    const code = `
      function a() { return 1; }
      function b() { return 2; }
      async function risky(x: number) { if (x < 0) throw new Error("fail"); return 3; }
      async function main() {
        a();
        b();
        await risky();
      }
      main();
    `;
    const result = analyzeSource(code);
    const safeNodes = result.nodes.filter((n) => !n.isRejection && isSafe(n));
    const unsafeNodes = result.nodes.filter(
      (n) => !n.isRejection && !isSafe(n),
    );

    // a() and b() are neutral (safe), risky() is unhandled (unsafe)
    expect(safeNodes.length).toBeGreaterThan(0);
    expect(unsafeNodes.length).toBeGreaterThan(0);
    expect(unsafeNodes.some((n) => n.functionName.startsWith("risky"))).toBe(
      true,
    );
  });

  it("deep nested all-green subtree is correctly identified", () => {
    const code = `
      function c() { return 1; }
      function b() { c(); }
      function a() { b(); }
      function main() { a(); }
      main();
    `;
    const result = analyzeSource(code);
    const roots = result.nodes.filter((n) => n.isEntryPoint);
    // Pure sync chain → entire tree is safe
    expect(isSubtreeSafe(roots[0].id, result.nodes, result.edges)).toBe(true);
  });

  it("rejection nodes do not affect green-ness of their parent subtree classification", () => {
    // Rejection nodes (isRejection=true) are hidden by default in the UI.
    // The green filtering considers the visible tree. Rejection nodes have
    // promiseState "rejected" which would be !isSafe, but they are excluded
    // from the visible tree by the UI before filtering.
    const code = `
      async function fetchUser(id: number) {
        if (id <= 0) throw new Error("Invalid");
        return { id };
      }
      async function main() {
        try { await fetchUser(1); } catch {}
      }
      main();
    `;
    const result = analyzeSource(code);
    // Filter out rejection nodes (as the UI does)
    const visibleNodes = result.nodes.filter((n) => !n.isRejection);
    const visibleEdges = result.edges.filter(
      (e) => !result.nodes.find((n) => n.id === e.target && n.isRejection),
    );

    const roots = visibleNodes.filter((n) => n.isEntryPoint);
    expect(roots).toHaveLength(1);
    // With rejection nodes excluded, the handled tree should be all-green
    expect(isSubtreeSafe(roots[0].id, visibleNodes, visibleEdges)).toBe(true);
  });
});
