import { describe, it, expect } from "vitest";
import { analyzeSource } from "../packages/analysis/src/index.ts";

/**
 * The unobserved promises panel in the UI displays all nodes with
 * promiseState === "unobserved". These tests verify that the analysis
 * correctly identifies exactly which promises are unobserved so the
 * panel can render them accurately.
 */
describe("unobserved promises collection", () => {
  it("collects bare async calls as unobserved", () => {
    const code = `
      async function fetchData(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      function main() {
        fetchData();
      }
      main();
    `;
    const result = analyzeSource(code);
    const unobserved = result.nodes.filter(
      (n) => n.promiseState === "unobserved",
    );
    expect(unobserved).toHaveLength(1);
    expect(unobserved[0].functionName).toBe("fetchData()");
  });

  it("collects multiple unobserved promises", () => {
    const code = `
      async function fetchA(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      async function fetchB(x: number) { if (x < 0) throw new Error("fail"); return 2; }
      function main() {
        fetchA();
        fetchB();
      }
      main();
    `;
    const result = analyzeSource(code);
    const unobserved = result.nodes.filter(
      (n) => n.promiseState === "unobserved",
    );
    expect(unobserved).toHaveLength(2);
    const names = unobserved.map((n) => n.functionName).sort();
    expect(names).toEqual(["fetchA()", "fetchB()"]);
  });

  it("does not include awaited calls in unobserved list", () => {
    const code = `
      async function fetchData() { return 1; }
      async function main() {
        await fetchData();
      }
      main();
    `;
    const result = analyzeSource(code);
    const unobserved = result.nodes.filter(
      (n) => n.promiseState === "unobserved",
    );
    expect(unobserved).toHaveLength(0);
  });

  it("does not include .then()-chained calls in unobserved list", () => {
    const code = `
      async function fetchData() { return 1; }
      function main() {
        fetchData().then(r => r).catch(e => e);
      }
      main();
    `;
    const result = analyzeSource(code);
    const unobserved = result.nodes.filter(
      (n) => n.promiseState === "unobserved",
    );
    expect(unobserved).toHaveLength(0);
  });

  it("does not include void-prefixed calls in unobserved list", () => {
    const code = `
      async function fireAndForget() { return 1; }
      function main() {
        void fireAndForget();
      }
      main();
    `;
    const result = analyzeSource(code);
    const unobserved = result.nodes.filter(
      (n) => n.promiseState === "unobserved",
    );
    expect(unobserved).toHaveLength(0);
  });

  it("does not include non-promise calls in unobserved list", () => {
    const code = `
      function sync() { return 1; }
      function main() {
        sync();
      }
      main();
    `;
    const result = analyzeSource(code);
    const unobserved = result.nodes.filter(
      (n) => n.promiseState === "unobserved",
    );
    expect(unobserved).toHaveLength(0);
  });

  it("includes callLine for each unobserved promise (panel shows line numbers)", () => {
    const code = `
      async function fetchData(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      function main() {
        fetchData();
      }
      main();
    `;
    const result = analyzeSource(code);
    const unobserved = result.nodes.filter(
      (n) => n.promiseState === "unobserved",
    );
    expect(unobserved).toHaveLength(1);
    expect(unobserved[0].callLine).toBeDefined();
    expect(typeof unobserved[0].callLine).toBe("number");
  });

  it("mixes observed and unobserved calls correctly", () => {
    const code = `
      async function fetchUser(id: number) { if (id < 0) throw new Error("fail"); return { id }; }
      async function fetchPerms(uid: number) { if (uid < 0) throw new Error("fail"); return ["read"]; }
      async function main() {
        const user = await fetchUser(1);
        fetchPerms(user.id);
      }
      main();
    `;
    const result = analyzeSource(code);
    const unobserved = result.nodes.filter(
      (n) => n.promiseState === "unobserved",
    );
    expect(unobserved).toHaveLength(1);
    expect(unobserved[0].functionName).toBe("fetchPerms(user.id)");
  });
});
