import { describe, it, expect } from "vitest";
import { analyzeSource } from "../packages/analysis/src/index.ts";
import { findNode } from "./helpers.ts";

describe("full fixture smoke test", () => {
  it("analyzes the example fixture without errors", () => {
    const code = `
      async function fetchUser(id: number): Promise<{ id: number; name: string }> {
        if (id <= 0) throw new Error("Invalid");
        return { id, name: "user_" + id };
      }
      async function fetchPermissions(userId: number): Promise<string[]> {
        return userId === 1 ? ["read", "write"] : ["read"];
      }
      function saveAuditLog(action: string): Promise<void> {
        return new Promise((resolve, reject) => {
          if (!action) reject(new Error("Empty")); else resolve();
        });
      }
      async function loadUserProfile(id: number): Promise<void> {
        const user = await fetchUser(id);
        const perms = await fetchPermissions(user.id);
      }
      async function authorizeAction(reqId: number, tgtId: number, action: string): Promise<boolean> {
        let req;
        try { req = await fetchUser(reqId); } catch { return false; }
        const tgt = await fetchUser(tgtId);
        saveAuditLog("self");
        const perms = await fetchPermissions(req.id);
        return perms.includes(action);
      }
      function notifyUser(userId: number, msg: string): void {
        fetchUser(userId).then(u => u).catch(e => e);
        fetchUser(userId).then(u => u);
        fetchPermissions(userId);
      }
      async function main() {
        try { await loadUserProfile(42); } catch {}
        const ok = await authorizeAction(1, -5, "write");
        loadUserProfile(7);
        notifyUser(1, "hi");
      }
      main();
    `;
    const result = analyzeSource(code);

    const mainNode = findNode(result, "main");
    expect(mainNode).toBeDefined();
    expect(mainNode?.promiseState).toBe("synchronous");

    const loadHandled = result.nodes.find(
      (n) => n.functionName === "loadUserProfile(42)",
    );
    expect(loadHandled?.promiseState).toBe("handled");

    const auth = findNode(result, "authorizeAction");
    expect(auth?.promiseState).toBe("unhandled");

    const loadUnobserved = result.nodes.find(
      (n) => n.functionName === "loadUserProfile(7)",
    );
    expect(loadUnobserved?.promiseState).toBe("unobserved");

    const notify = findNode(result, "notifyUser");
    expect(notify?.promiseState).toBe("synchronous");

    expect(result.nodes.length).toBeGreaterThan(5);
    expect(result.edges.length).toBeGreaterThan(5);
  });
});

describe("edge cases", () => {
  it("returns empty result for code with no functions", () => {
    const code = `const x = 1;`;
    const result = analyzeSource(code);
    expect(result.nodes).toHaveLength(0);
    expect(result.edges).toHaveLength(0);
  });

  it("handles empty string input", () => {
    const result = analyzeSource("");
    expect(result.nodes).toHaveLength(0);
    expect(result.edges).toHaveLength(0);
  });
});
