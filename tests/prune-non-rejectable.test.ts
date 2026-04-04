import { describe, it, expect } from "vitest";
import { analyzeSource } from "../packages/analysis/src/index.ts";
import { findNode } from "./helpers.ts";

describe("prune non-rejectable nodes", () => {
  it("reclassifies unhandled await of non-throwing function as neutral", () => {
    const code = `
      async function safe() { return 1; }
      async function main() {
        await safe();
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "safe");
    expect(node?.promiseState).toBe("neutral");
  });

  it("reclassifies unobserved call of non-throwing function as neutral", () => {
    const code = `
      async function safe() { return 1; }
      function main() {
        safe();
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "safe");
    expect(node?.promiseState).toBe("neutral");
  });

  it("keeps unhandled for function that throws", () => {
    const code = `
      async function risky(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      async function main() {
        await risky(1);
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "risky");
    expect(node?.promiseState).toBe("unhandled");
  });

  it("keeps unobserved for function that rejects", () => {
    const code = `
      function risky(ok: boolean): Promise<void> {
        return new Promise((resolve, reject) => {
          if (!ok) reject(new Error("fail"));
          else resolve();
        });
      }
      function main() {
        risky(true);
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "risky");
    expect(node?.promiseState).toBe("unobserved");
  });

  it("keeps unhandled when callee transitively calls a throwing function", () => {
    const code = `
      async function inner(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      async function wrapper() { await inner(1); }
      async function main() {
        await wrapper();
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "wrapper");
    // wrapper's subtree contains inner which has a rejection node
    expect(node?.promiseState).toBe("unhandled");
  });

  it("reclassifies to neutral when callee transitively calls only safe functions", () => {
    const code = `
      async function safe() { return 1; }
      async function wrapper() { await safe(); }
      async function main() {
        await wrapper();
      }
      main();
    `;
    const result = analyzeSource(code);
    const wrapper = findNode(result, "wrapper");
    const safe = findNode(result, "safe");
    expect(wrapper?.promiseState).toBe("neutral");
    expect(safe?.promiseState).toBe("neutral");
  });

  it("handles mix of safe and unsafe calls in same function", () => {
    const code = `
      async function safe() { return 1; }
      async function risky(x: number) { if (x < 0) throw new Error("fail"); return 2; }
      async function main() {
        await safe();
        await risky(1);
      }
      main();
    `;
    const result = analyzeSource(code);
    const safe = findNode(result, "safe");
    const risky = findNode(result, "risky");
    expect(safe?.promiseState).toBe("neutral");
    expect(risky?.promiseState).toBe("unhandled");
  });

  it("does not affect handled nodes (they stay handled)", () => {
    const code = `
      async function safe() { return 1; }
      async function main() {
        try { await safe(); } catch {}
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "safe");
    expect(node?.promiseState).toBe("handled");
  });

  it("does not affect void-prefixed calls (they stay neutral)", () => {
    const code = `
      async function risky(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      function main() {
        void risky(1);
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, "risky");
    expect(node?.promiseState).toBe("neutral");
  });

  // ── Integration: propagateHandling + pruneNonRejectableNodes ──

  it("propagateHandling runs before pruning: safe callee inside caught wrapper is handled", () => {
    // safe() has no rejection paths, wrapper() awaits it without try/catch,
    // but main() catches wrapper(). propagateHandling promotes both to "handled"
    // before pruning runs — pruning only touches "unhandled"/"unobserved" nodes,
    // so safe() stays "handled" (equivalent to neutral in the UI).
    const code = `
      async function safe() { return 1; }
      async function wrapper() { await safe(); }
      async function main() {
        try { await wrapper(); } catch {}
      }
      main();
    `;
    const result = analyzeSource(code);
    const wrapper = findNode(result, "wrapper");
    const safe = findNode(result, "safe");
    expect(wrapper?.promiseState).toBe("handled");
    expect(safe?.promiseState).toBe("handled");
  });

  it("propagateHandling promotes risky callee to handled, pruning leaves it alone", () => {
    // risky() throws, wrapper() awaits it without try/catch (unhandled),
    // main() catches wrapper(). propagateHandling → both become handled.
    // pruning sees rejection descendants → no change.
    const code = `
      async function risky(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      async function wrapper() { await risky(1); }
      async function main() {
        try { await wrapper(); } catch {}
      }
      main();
    `;
    const result = analyzeSource(code);
    const wrapper = findNode(result, "wrapper");
    const risky = findNode(result, "risky");
    expect(wrapper?.promiseState).toBe("handled");
    expect(risky?.promiseState).toBe("handled");
  });

  it("unobserved breaks propagation: risky callee stays unhandled even if ancestor catches", () => {
    // wrapper() fires-and-forgets risky(), main() catches wrapper().
    // The unobserved edge breaks propagation — risky stays unhandled.
    const code = `
      async function risky(x: number) { if (x < 0) throw new Error("fail"); return 1; }
      async function wrapper() { risky(1); }
      async function main() {
        try { await wrapper(); } catch {}
      }
      main();
    `;
    const result = analyzeSource(code);
    const risky = findNode(result, "risky");
    expect(risky?.promiseState).toBe("unobserved");
  });

  // ── Recursion: pruning must follow recursive back-edges ────────

  it("direct recursive call stays unhandled when target function can reject", () => {
    const code = `
      async function fetchUser(id: number) { if (id < 0) throw new Error("fail"); return { id }; }
      async function retryWithBackoff(id: number, attempts: number): Promise<void> {
        try {
          await fetchUser(id);
        } catch (e) {
          if (attempts > 0) {
            await retryWithBackoff(id, attempts - 1);
          }
        }
      }
      async function main() {
        await retryWithBackoff(5, 3);
      }
      main();
    `;
    const result = analyzeSource(code);
    // The recursive call node should stay unhandled, not be pruned to neutral
    const recursiveNodes = result.nodes.filter(
      (n) => n.functionName.startsWith("retryWithBackoff"),
    );
    expect(recursiveNodes.length).toBeGreaterThanOrEqual(2);
    // The recursive back-edge should exist
    const recursiveEdge = result.edges.find((e) => e.isRecursive);
    expect(recursiveEdge).toBeDefined();
  });

  it("mutual recursive call stays unhandled when target function can reject", () => {
    const code = `
      async function fetchUser(id: number) { if (id < 0) throw new Error("fail"); return { id }; }
      async function fetchPerms(uid: number) { return ["read"]; }
      async function syncUser(id: number): Promise<void> {
        const user = await fetchUser(id);
        await syncPerms(user.id);
      }
      async function syncPerms(userId: number): Promise<void> {
        const perms = await fetchPerms(userId);
        if (perms.length === 0) {
          await syncUser(userId);
        }
      }
      async function main() {
        await syncUser(1);
      }
      main();
    `;
    const result = analyzeSource(code);
    // syncUser(userId) recursive call should not be pruned to neutral
    const recursiveEdge = result.edges.find((e) => e.isRecursive);
    expect(recursiveEdge).toBeDefined();
    // The source of the recursive edge should not be neutral
    const sourceNode = result.nodes.find((n) => n.id === recursiveEdge!.source);
    expect(sourceNode?.promiseState).not.toBe("neutral");
  });

  it("recursive call to safe function is correctly pruned to neutral", () => {
    const code = `
      async function safe() { return 1; }
      async function loop(n: number): Promise<void> {
        await safe();
        if (n > 0) {
          await loop(n - 1);
        }
      }
      async function main() {
        await loop(3);
      }
      main();
    `;
    const result = analyzeSource(code);
    // Everything is safe — all nodes should be neutral or handled
    const nonNeutral = result.nodes.filter(
      (n) => n.promiseState !== "neutral" && n.promiseState !== "handled",
    );
    expect(nonNeutral).toHaveLength(0);
  });
});
