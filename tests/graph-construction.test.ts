import { describe, it, expect } from "vitest";
import { analyzeSource } from "../packages/analysis/src/index.ts";
import { findEdge } from "./helpers.ts";

describe("graph construction", () => {
  it("creates a root node for a top-level call", () => {
    const code = `
      async function main() {}
      main();
    `;
    const result = analyzeSource(code);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].functionName).toBe("main()");
    expect(result.nodes[0].promiseState).toBe("neutral");
  });

  it("falls back to all functions as roots when no entry point", () => {
    const code = `
      function a() {}
      function b() {}
    `;
    const result = analyzeSource(code);
    expect(result.nodes).toHaveLength(2);
    expect(result.nodes.map((n) => n.functionName).sort()).toEqual([
      "a()",
      "b()",
    ]);
  });

  it("builds edges for function calls", () => {
    const code = `
      async function child() {}
      async function parent() { await child(); }
      parent();
    `;
    const result = analyzeSource(code);
    expect(result.edges).toHaveLength(1);
    expect(findEdge(result, "parent", "child")).toBeDefined();
  });

  it("records function arguments in node name", () => {
    const code = `
      function greet(name: string) {}
      greet("world");
    `;
    const result = analyzeSource(code);
    expect(result.nodes.some((n) => n.functionName === 'greet("world")')).toBe(
      true,
    );
  });

  it("does not loop infinitely on recursive calls", () => {
    const code = `
      async function recurse() { await recurse(); }
      recurse();
    `;
    const result = analyzeSource(code);
    expect(result.nodes.length).toBeLessThanOrEqual(2);
  });

  it("does not loop on mutual recursion", () => {
    const code = `
      async function a() { await b(); }
      async function b() { await a(); }
      a();
    `;
    const result = analyzeSource(code);
    expect(result.nodes.length).toBeLessThanOrEqual(6);
  });

  it("creates separate nodes for multiple calls to the same function", () => {
    const code = `
      async function fetchData(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      async function main() {
        try { await fetchData(); } catch {}
        await fetchData();
      }
      main();
    `;
    const result = analyzeSource(code);
    const fetchNodes = result.nodes.filter((n) =>
      n.functionName.startsWith("fetchData"),
    );
    expect(fetchNodes).toHaveLength(3);
    const states = fetchNodes.map((n) => n.promiseState).sort();
    expect(states).toEqual(["handled", "neutral", "unhandled"]);
  });

  it("expands multi-level call chains", () => {
    const code = `
      async function c() { return 1; }
      async function b() { await c(); }
      async function a() { await b(); }
      a();
    `;
    const result = analyzeSource(code);
    expect(result.nodes).toHaveLength(6);
    expect(result.edges).toHaveLength(3);
  });

  it("does not pick up calls inside arrow function callbacks", () => {
    const code = `
      async function inner() { return 1; }
      function main() {
        const fn = () => { inner(); };
      }
      main();
    `;
    const result = analyzeSource(code);
    expect(result.nodes).toHaveLength(2);
    expect(result.edges).toHaveLength(0);
  });
});
