import {describe, it, expect} from 'vitest';
import {analyzeSource} from '../packages/analysis/src/index.ts';

// ── Helper ──────────────────────────────────────────────────────────────────

function findNode(result: ReturnType<typeof analyzeSource>, name: string) {
  return result.nodes.find(n => n.functionName.startsWith(name));
}

function findEdge(
  result: ReturnType<typeof analyzeSource>,
  sourceName: string,
  targetName: string,
) {
  const src = findNode(result, sourceName);
  const tgt = findNode(result, targetName);
  if (!src || !tgt) return undefined;
  return result.edges.find(e => e.source === src.id && e.target === tgt.id);
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe('analyzeSource', () => {
  // ── Basic graph construction ────────────────────────────────────────────

  it('creates a root node for a top-level call', () => {
    const code = `
      async function main() {}
      main();
    `;
    const result = analyzeSource(code);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].functionName).toBe('main()');
    expect(result.nodes[0].promiseState).toBe('synchronous');
  });

  it('falls back to all functions as roots when no entry point', () => {
    const code = `
      function a() {}
      function b() {}
    `;
    const result = analyzeSource(code);
    expect(result.nodes).toHaveLength(2);
    expect(result.nodes.map(n => n.functionName).sort()).toEqual([
      'a()',
      'b()',
    ]);
  });

  it('builds edges for function calls', () => {
    const code = `
      async function child() {}
      async function parent() { await child(); }
      parent();
    `;
    const result = analyzeSource(code);
    expect(result.edges).toHaveLength(1);
    expect(findEdge(result, 'parent', 'child')).toBeDefined();
  });

  it('records function arguments in node name', () => {
    const code = `
      function greet(name: string) {}
      greet("world");
    `;
    const result = analyzeSource(code);
    expect(result.nodes.some(n => n.functionName === 'greet("world")')).toBe(
      true,
    );
  });

  // ── Promise state detection ─────────────────────────────────────────────

  it('marks non-promise calls as neutral', () => {
    const code = `
      function sync() { return 1; }
      function main() { sync(); }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, 'sync');
    expect(node?.promiseState).toBe('synchronous');
  });

  it('marks awaited call inside try/catch as handled', () => {
    const code = `
      async function fetchData() { return 1; }
      async function main() {
        try {
          await fetchData();
        } catch (e) {}
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, 'fetchData');
    expect(node?.promiseState).toBe('handled');
  });

  it('marks awaited call without try/catch as unhandled', () => {
    const code = `
      async function fetchData() { return 1; }
      async function main() {
        await fetchData();
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, 'fetchData');
    expect(node?.promiseState).toBe('unhandled');
  });

  it('marks non-awaited, non-chained promise call as unobserved', () => {
    const code = `
      async function fetchData() { return 1; }
      function main() {
        fetchData();
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, 'fetchData');
    expect(node?.promiseState).toBe('unobserved');
  });

  // ── Promise chain detection (.then/.catch) ──────────────────────────────

  it('marks .then().catch() chain as handled', () => {
    const code = `
      async function fetchData() { return 1; }
      function main() {
        fetchData().then(r => r).catch(e => e);
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, 'fetchData');
    expect(node?.promiseState).toBe('handled');
  });

  it('marks .then() without .catch() as unhandled', () => {
    const code = `
      async function fetchData() { return 1; }
      function main() {
        fetchData().then(r => r);
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, 'fetchData');
    expect(node?.promiseState).toBe('unhandled');
  });

  it('marks .then() with two arguments as handled', () => {
    const code = `
      async function fetchData() { return 1; }
      function main() {
        fetchData().then(r => r, e => e);
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, 'fetchData');
    expect(node?.promiseState).toBe('handled');
  });

  // ── Explicit Promise constructor ────────────────────────────────────────

  it('detects functions returning new Promise() as promise-returning', () => {
    const code = `
      function delayed(): Promise<void> {
        return new Promise((resolve) => resolve());
      }
      function main() {
        delayed();
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, 'delayed');
    expect(node?.promiseState).toBe('unobserved');
  });

  // ── Cycle prevention ───────────────────────────────────────────────────

  it('does not loop infinitely on recursive calls', () => {
    const code = `
      async function recurse() { await recurse(); }
      recurse();
    `;
    const result = analyzeSource(code);
    // root + one recursive child, but no infinite expansion
    expect(result.nodes.length).toBeLessThanOrEqual(2);
  });

  it('does not loop on mutual recursion', () => {
    const code = `
      async function a() { await b(); }
      async function b() { await a(); }
      a();
    `;
    const result = analyzeSource(code);
    // Entry tree: a (root) -> b -> a (stopped)
    // Standalone roots: b -> a -> b (stopped)
    // Total: 6 nodes, but no infinite expansion
    expect(result.nodes.length).toBeLessThanOrEqual(6);
  });

  // ── Nested try/catch ───────────────────────────────────────────────────

  it('marks awaited call in nested try/catch as handled', () => {
    const code = `
      async function fetchData() { return 1; }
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
    const node = findNode(result, 'fetchData');
    expect(node?.promiseState).toBe('handled');
  });

  // ── Multi-call in single function ───────────────────────────────────────

  it('creates separate nodes for multiple calls to the same function', () => {
    const code = `
      async function fetchData() { return 1; }
      async function main() {
        try { await fetchData(); } catch {}
        await fetchData();
      }
      main();
    `;
    const result = analyzeSource(code);
    // Entry tree: main -> fetchData (handled), fetchData (unhandled)
    // Standalone root: fetchData (synchronous)
    const fetchNodes = result.nodes.filter(n =>
      n.functionName.startsWith('fetchData'),
    );
    expect(fetchNodes).toHaveLength(3);
    const states = fetchNodes.map(n => n.promiseState).sort();
    expect(states).toEqual(['handled', 'synchronous', 'unhandled']);
  });

  // ── Deep call chain ─────────────────────────────────────────────────────

  it('expands multi-level call chains', () => {
    const code = `
      async function c() { return 1; }
      async function b() { await c(); }
      async function a() { await b(); }
      a();
    `;
    const result = analyzeSource(code);
    // Entry tree: a (root) -> b -> c
    // Standalone roots: b -> c, c (standalone leaf)
    expect(result.nodes).toHaveLength(6);
    expect(result.edges).toHaveLength(3);
  });

  // ── Skips nested scopes ─────────────────────────────────────────────────

  it('does not pick up calls inside arrow function callbacks', () => {
    const code = `
      async function inner() { return 1; }
      function main() {
        const fn = () => { inner(); };
      }
      main();
    `;
    const result = analyzeSource(code);
    // main (root) — inner() is inside an arrow fn, should be skipped
    // Standalone root: inner (no children)
    expect(result.nodes).toHaveLength(2);
    // No edges from main; inner standalone has no calls either
    expect(result.edges).toHaveLength(0);
  });

  // ── Full fixture smoke test ─────────────────────────────────────────────

  it('analyzes the example fixture without errors', () => {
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

    // Verify key promise states
    const mainNode = findNode(result, 'main');
    expect(mainNode).toBeDefined();
    expect(mainNode?.promiseState).toBe('synchronous');

    // loadUserProfile(42) inside try/catch -> handled
    const loadHandled = result.nodes.find(
      n => n.functionName === 'loadUserProfile(42)',
    );
    expect(loadHandled?.promiseState).toBe('handled');

    // authorizeAction without try/catch -> unhandled
    const auth = findNode(result, 'authorizeAction');
    expect(auth?.promiseState).toBe('unhandled');

    // loadUserProfile(7) bare call -> unobserved
    const loadUnobserved = result.nodes.find(
      n => n.functionName === 'loadUserProfile(7)',
    );
    expect(loadUnobserved?.promiseState).toBe('unobserved');

    // notifyUser is not async -> synchronous
    const notify = findNode(result, 'notifyUser');
    expect(notify?.promiseState).toBe('synchronous');

    // Should have reasonable number of nodes/edges
    expect(result.nodes.length).toBeGreaterThan(5);
    expect(result.edges.length).toBeGreaterThan(5);
  });

  // ── Edge cases ──────────────────────────────────────────────────────────

  it('returns empty result for code with no functions', () => {
    const code = `const x = 1;`;
    const result = analyzeSource(code);
    expect(result.nodes).toHaveLength(0);
    expect(result.edges).toHaveLength(0);
  });

  it('handles empty string input', () => {
    const result = analyzeSource('');
    expect(result.nodes).toHaveLength(0);
    expect(result.edges).toHaveLength(0);
  });

  // ── Loop analysis ───────────────────────────────────────────────────────

  it('tracks path condition for a for loop', () => {
    const code = `
      async function fetchData() { return 1; }
      async function main() {
        for (let i = 0; i < 3; i++) {
          await fetchData();
        }
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, 'fetchData');
    expect(node).toBeDefined();
    expect(node?.promiseState).toBe('unhandled');
    expect(node?.pathConditions.some(pc => pc.startsWith('loop(for:'))).toBe(
      true,
    );
  });

  it('tracks path condition for a while loop', () => {
    const code = `
      async function fetchData() { return 1; }
      async function main() {
        let hasMore = true;
        while (hasMore) {
          await fetchData();
        }
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, 'fetchData');
    expect(node).toBeDefined();
    expect(node?.promiseState).toBe('unhandled');
    expect(node?.pathConditions.some(pc => pc.startsWith('loop(while:'))).toBe(
      true,
    );
  });

  it('tracks path condition for a do-while loop', () => {
    const code = `
      async function fetchData() { return 1; }
      async function main() {
        do {
          await fetchData();
        } while (false);
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, 'fetchData');
    expect(node).toBeDefined();
    expect(node?.promiseState).toBe('unhandled');
    expect(
      node?.pathConditions.some(pc => pc.startsWith('loop(do-while:')),
    ).toBe(true);
  });

  it('tracks path condition for a for-of loop', () => {
    const code = `
      async function fetchData() { return 1; }
      async function main() {
        const urls = ["a", "b"];
        for (const url of urls) {
          await fetchData();
        }
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, 'fetchData');
    expect(node).toBeDefined();
    expect(node?.pathConditions.some(pc => pc.startsWith('loop(for-of:'))).toBe(
      true,
    );
  });

  it('tracks path condition for a for-in loop', () => {
    const code = `
      async function fetchData() { return 1; }
      async function main() {
        const obj = { a: 1, b: 2 };
        for (const key in obj) {
          await fetchData();
        }
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, 'fetchData');
    expect(node).toBeDefined();
    expect(node?.pathConditions.some(pc => pc.startsWith('loop(for-in:'))).toBe(
      true,
    );
  });

  it('tracks path condition for a for-await-of loop', () => {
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
    const node = findNode(result, 'process');
    expect(node).toBeDefined();
    expect(
      node?.pathConditions.some(pc => pc.startsWith('loop(for-await-of:')),
    ).toBe(true);
  });

  it('terminates on infinite loop (while true)', () => {
    const code = `
      async function fetchData() { return 1; }
      async function main() {
        while (true) {
          await fetchData();
        }
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, 'fetchData');
    expect(node).toBeDefined();
    expect(node?.promiseState).toBe('unhandled');
    expect(node?.pathConditions.some(pc => pc === 'loop(while: true)')).toBe(
      true,
    );
  });

  it('accumulates path conditions for nested loops', () => {
    const code = `
      async function fetchData() { return 1; }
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
    const node = findNode(result, 'fetchData');
    expect(node).toBeDefined();
    const loopConds = node?.pathConditions.filter(pc => pc.startsWith('loop('));
    expect(loopConds?.length).toBe(2);
  });

  it('marks await in loop inside try/catch as handled', () => {
    const code = `
      async function fetchData() { return 1; }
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
    const node = findNode(result, 'fetchData');
    expect(node).toBeDefined();
    expect(node?.promiseState).toBe('handled');
    expect(node?.pathConditions.some(pc => pc.startsWith('loop(for-of:'))).toBe(
      true,
    );
  });

  it('marks bare call in loop as unobserved', () => {
    const code = `
      async function fetchData() { return 1; }
      function main() {
        for (let i = 0; i < 3; i++) {
          fetchData();
        }
      }
      main();
    `;
    const result = analyzeSource(code);
    const node = findNode(result, 'fetchData');
    expect(node).toBeDefined();
    expect(node?.promiseState).toBe('unobserved');
  });
});
