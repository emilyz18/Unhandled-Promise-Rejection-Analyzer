import { describe, it, expect } from "vitest";
import { analyzeSource } from "../packages/analysis/src/index.ts";
import { findNode } from "./helpers.ts";

describe("loop analysis", () => {
  it("tracks path condition for a for loop", () => {
    const code = `
      async function fetchData(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      async function main() {
        for (let i = 0; i < 3; i++) {
          await fetchData();
        }
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "fetchData");
    expect(node).toBeDefined();
    expect(node?.promiseState).toBe("unhandled");
    expect(node?.pathConditions.some((pc) => pc.startsWith("loop(for:"))).toBe(
      true,
    );
  });

  it("tracks path condition for a while loop", () => {
    const code = `
      async function fetchData(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      async function main() {
        let hasMore = true;
        while (hasMore) {
          await fetchData();
        }
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "fetchData");
    expect(node).toBeDefined();
    expect(node?.promiseState).toBe("unhandled");
    expect(
      node?.pathConditions.some((pc) => pc.startsWith("loop(while:")),
    ).toBe(true);
  });

  it("tracks path condition for a do-while loop", () => {
    const code = `
      async function fetchData(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      async function main() {
        do {
          await fetchData();
        } while (false);
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "fetchData");
    expect(node).toBeDefined();
    expect(node?.promiseState).toBe("unhandled");
    expect(
      node?.pathConditions.some((pc) => pc.startsWith("loop(do-while:")),
    ).toBe(true);
  });

  it("tracks path condition for a for-of loop", () => {
    const code = `
      async function fetchData(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      async function main() {
        const urls = ["a", "b"];
        for (const url of urls) {
          await fetchData();
        }
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "fetchData");
    expect(node).toBeDefined();
    expect(
      node?.pathConditions.some((pc) => pc.startsWith("loop(for-of:")),
    ).toBe(true);
  });

  it("tracks path condition for a for-in loop", () => {
    const code = `
      async function fetchData(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      async function main() {
        const obj = { a: 1, b: 2 };
        for (const key in obj) {
          await fetchData();
        }
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "fetchData");
    expect(node).toBeDefined();
    expect(
      node?.pathConditions.some((pc) => pc.startsWith("loop(for-in:")),
    ).toBe(true);
  });

  it("tracks path condition for a for-await-of loop", () => {
    const code = `
      async function process(item: any) { return item; }
      async function main() {
        const stream: any = [];
        for await (const item of stream) {
          await process(item);
        }
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "process");
    expect(node).toBeDefined();
    expect(
      node?.pathConditions.some((pc) => pc.startsWith("loop(for-await-of:")),
    ).toBe(true);
  });

  it("terminates on infinite loop (while true)", () => {
    const code = `
      async function fetchData(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      async function main() {
        while (true) {
          await fetchData();
        }
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "fetchData");
    expect(node).toBeDefined();
    expect(node?.promiseState).toBe("unhandled");
    expect(node?.pathConditions.some((pc) => pc === "loop(while: true)")).toBe(
      true,
    );
  });

  it("accumulates path conditions for nested loops", () => {
    const code = `
      async function fetchData(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      async function main() {
        while (true) {
          for (let i = 0; i < 3; i++) {
            await fetchData();
          }
        }
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "fetchData");
    expect(node).toBeDefined();
    const loopConds = node?.pathConditions.filter((pc) =>
      pc.startsWith("loop("),
    );
    expect(loopConds?.length).toBe(2);
  });

  it("marks await in loop inside try/catch as handled", () => {
    const code = `
      async function fetchData(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      async function main() {
        try {
          for (const x of [1, 2, 3]) {
            await fetchData();
          }
        } catch (e) {}
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "fetchData");
    expect(node).toBeDefined();
    expect(node?.promiseState).toBe("handled");
    expect(
      node?.pathConditions.some((pc) => pc.startsWith("loop(for-of:")),
    ).toBe(true);
  });

  it("marks bare call in loop as unobserved", () => {
    const code = `
      async function fetchData(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      function main() {
        for (let i = 0; i < 3; i++) {
          fetchData();
        }
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "fetchData");
    expect(node).toBeDefined();
    expect(node?.promiseState).toBe("unobserved");
  });
});
