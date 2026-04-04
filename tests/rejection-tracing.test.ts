import { describe, it, expect } from "vitest";
import { analyzeSource } from "../packages/analysis/src/index.ts";
import { findNode, findEdge } from "./helpers.ts";

describe("rejection path tracing", () => {
  it("creates a rejection node for a throw statement", () => {
    const code = `
      async function fetchUser(id: number) {
        if (id <= 0) throw new Error("Invalid");
        return { id };
      }
      async function main() {
        await fetchUser(1);
      }
      main();
    `;
    const result = analyzeSource(code);
    const rejectionNodes = result.nodes.filter((n) => n.isRejection);
    expect(rejectionNodes.length).toBeGreaterThanOrEqual(1);

    const throwNode = rejectionNodes.find(
      (n) => n.functionName === "throw Error",
    );
    expect(throwNode).toBeDefined();
    expect(throwNode?.promiseState).toBe("rejected");
  });

  it("creates a rejection node for a reject() call in new Promise", () => {
    const code = `
      function saveLog(action: string): Promise<void> {
        return new Promise((resolve, reject) => {
          if (!action) reject(new Error("Empty"));
          else resolve();
        });
      }
      async function main() {
        await saveLog("test");
      }
      main();
    `;
    const result = analyzeSource(code);
    const rejectionNodes = result.nodes.filter((n) => n.isRejection);
    expect(rejectionNodes.length).toBeGreaterThanOrEqual(1);

    const rejectNode = rejectionNodes.find(
      (n) => n.functionName === "reject(err)",
    );
    expect(rejectNode).toBeDefined();
    expect(rejectNode?.promiseState).toBe("rejected");
  });

  it("creates edges labeled 'may throw' for throw rejections", () => {
    const code = `
      async function fetchUser(id: number) {
        if (id <= 0) throw new Error("Invalid");
        return { id };
      }
      async function main() {
        await fetchUser(1);
      }
      main();
    `;
    const result = analyzeSource(code);
    const rejectionEdges = result.edges.filter((e) => e.label === "may throw");
    expect(rejectionEdges.length).toBeGreaterThanOrEqual(1);

    // The rejection edge should point to a rejected node
    const targetId = rejectionEdges[0].target;
    const targetNode = result.nodes.find((n) => n.id === targetId);
    expect(targetNode?.promiseState).toBe("rejected");
    expect(targetNode?.isRejection).toBe(true);
  });

  it("creates edges labeled 'may reject' for reject() rejections", () => {
    const code = `
      function delayed(ok: boolean): Promise<void> {
        return new Promise((resolve, reject) => {
          if (!ok) reject(new Error("fail"));
          else resolve();
        });
      }
      async function main() {
        await delayed(true);
      }
      main();
    `;
    const result = analyzeSource(code);
    const rejectEdges = result.edges.filter((e) => e.label === "may reject");
    expect(rejectEdges.length).toBeGreaterThanOrEqual(1);
  });

  it("attaches path conditions from the if-guard to rejection nodes", () => {
    const code = `
      async function fetchUser(id: number) {
        if (id <= 0) throw new Error("Invalid");
        return { id };
      }
      async function main() {
        await fetchUser(-1);
      }
      main();
    `;
    const result = analyzeSource(code);
    const rejectionNode = result.nodes.find(
      (n) => n.isRejection && n.functionName === "throw Error",
    );
    expect(rejectionNode).toBeDefined();
    expect(rejectionNode?.pathConditions.length).toBeGreaterThan(0);
    expect(
      rejectionNode?.pathConditions.some((pc) => pc.includes("id <= 0")),
    ).toBe(true);
  });

  it("creates rejection nodes for both throw and reject in the same function", () => {
    const code = `
      function complex(x: number): Promise<number> {
        if (x < 0) throw new Error("negative");
        return new Promise((resolve, reject) => {
          if (x === 0) reject(new Error("zero"));
          else resolve(x);
        });
      }
      async function main() {
        await complex(1);
      }
      main();
    `;
    const result = analyzeSource(code);
    const rejectionNodes = result.nodes.filter((n) => n.isRejection);
    const throwNodes = rejectionNodes.filter(
      (n) => n.functionName === "throw Error",
    );
    const rejectNodes = rejectionNodes.filter(
      (n) => n.functionName === "reject(err)",
    );
    expect(throwNodes.length).toBeGreaterThanOrEqual(1);
    expect(rejectNodes.length).toBeGreaterThanOrEqual(1);
  });

  it("attaches rejection nodes to each call site of the same function", () => {
    const code = `
      async function fetchUser(id: number) {
        if (id <= 0) throw new Error("Invalid");
        return { id };
      }
      async function main() {
        await fetchUser(1);
        await fetchUser(2);
      }
      main();
    `;
    const result = analyzeSource(code);
    // Each call to fetchUser should have its own rejection node
    const rejectionNodes = result.nodes.filter(
      (n) => n.isRejection && n.functionName === "throw Error",
    );
    // At least 2: one per call site (plus possibly one on the root)
    expect(rejectionNodes.length).toBeGreaterThanOrEqual(2);
  });
});
