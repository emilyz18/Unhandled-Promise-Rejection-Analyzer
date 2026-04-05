import { describe, it, expect } from "vitest";
import { analyzeSource } from "../packages/analysis/src/index.ts";
import { findNode } from "./helpers.ts";

describe("promise state detection", () => {
  it("marks non-promise calls as synchronous", () => {
    const code = `
      function sync() { return 1; }
      function main() { sync(); }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "sync");
    expect(node?.promiseState).toBe("neutral");
  });

  it("marks awaited call inside try/catch as handled", () => {
    const code = `
      async function fetchData(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      async function main() {
        try {
          await fetchData();
        } catch (e) {}
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "fetchData");
    expect(node?.promiseState).toBe("handled");
  });

  it("marks awaited call without try/catch as unhandled", () => {
    const code = `
      async function fetchData(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      async function main() {
        await fetchData();
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "fetchData");
    expect(node?.promiseState).toBe("unhandled");
  });

  it("marks non-awaited, non-chained promise call as unobserved", () => {
    const code = `
      async function fetchData(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      function main() {
        fetchData();
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "fetchData");
    expect(node?.promiseState).toBe("unobserved");
  });

  it("marks awaited call in nested try/catch as handled", () => {
    const code = `
      async function fetchData(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      async function main() {
        try {
          try {
            await fetchData();
          } catch (inner) {}
        } catch (outer) {}
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "fetchData");
    expect(node?.promiseState).toBe("handled");
  });

  it("detects functions returning new Promise() as promise-returning", () => {
    const code = `
      function delayed(ok: boolean): Promise<void> {
        return new Promise((resolve, reject) => {
          if (!ok) reject(new Error("fail"));
          else resolve();
        });
      }
      function main() {
        delayed();
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "delayed");
    expect(node?.promiseState).toBe("unobserved");
  });
});

describe("promise chain detection", () => {
  it("marks .then().catch() chain as handled", () => {
    const code = `
      async function fetchData(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      function main() {
        fetchData().then(r => r).catch(e => e);
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "fetchData");
    expect(node?.promiseState).toBe("handled");
  });

  it("marks .then() without .catch() as unhandled", () => {
    const code = `
      async function fetchData(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      function main() {
        fetchData().then(r => r);
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "fetchData");
    expect(node?.promiseState).toBe("unhandled");
  });

  it("marks .then() with two arguments as handled", () => {
    const code = `
      async function fetchData(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      function main() {
        fetchData().then(r => r, e => e);
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "fetchData");
    expect(node?.promiseState).toBe("handled");
  });
});
