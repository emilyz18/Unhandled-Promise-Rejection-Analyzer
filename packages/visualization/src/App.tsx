import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  Panel,
  useReactFlow,
  ReactFlowProvider,
  type Node,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import CodeMirror from "@uiw/react-codemirror";
import { javascript } from "@codemirror/lang-javascript";
import type { AnalysisResult, GraphNode } from "../../types.ts";
import { Legend } from "./components/legend/Legend.tsx";
import { FunctionSelector } from "./components/function-selector/FunctionSelector.tsx";
import { layoutGraph } from "./layoutGraph.ts";
import { type Theme, tokens } from "./theme.ts";
import "./App.css";

// ── Default example code ─────────────────────────────────────────────────────

const EXAMPLE_CODE = `\
// ── Rejection sources: throw + reject() ─────────────────────────

async function fetchUser(id: number): Promise<{ id: number; name: string }> {
  if (id <= 0) throw new Error("Invalid user ID");
  return { id, name: "user_" + id };
}

const saveAuditLog = (action: string): Promise<void> => {
  return new Promise((resolve, reject) => {
    if (!action) reject(new Error("Empty action"));
    else resolve();
  });
};

const fetchPermissions = async (userId: number): Promise<string[]> => {
  return userId === 1 ? ["read", "write"] : ["read"];
};

// ── Helper chain: Helper → Logger ────────────────────────────────

const logAndValidate = async (userId: number, action: string): Promise<boolean> => {
  const perms = await fetchPermissions(userId);
  return perms.includes("write");
};

const enrichUserData = async (userId: number): Promise<any> => {
  const user = await fetchUser(userId);
  const perms = await fetchPermissions(userId);
  return { ...user, permissions: perms };
};

// ── Simple service class ────────────────────────────────────────

class UserService {
  async updateUser(id: number, name: string): Promise<void> {
    const user = await fetchUser(id);
    user.name = name;
  }
}

// ── Handled: await inside try/catch ─────────────────────────────

async function loadUserSafe(id: number): Promise<void> {
  try {
    const user = await enrichUserData(id);
    console.log(user);
  } catch (e) {
    console.error("Failed:", e);
  }
}

// ── Unhandled: await without try/catch ──────────────────────────

async function loadUserUnsafe(id: number): Promise<void> {
  enrichUserData(1)
  await saveAuditLog(\`viewed_user_\${id}\`);
}

// ── Unobserved: promise never awaited ───────────────────────────

function fireAndForget(userId: number): void {
  fetchUser(userId);
  void saveAuditLog("background_task");
}

// ── If/else path conditions ─────────────────────────────────────

async function conditionalFetch(isAdmin: boolean): Promise<void> {
  if (isAdmin) {
    const perms = await fetchPermissions(1);
    if (perms.includes("write")) {
      await saveAuditLog("admin_accessed");
    }
  } else {
    saveAuditLog("unauthorized access attempt");
  }
}

// ── Loops: for-of, while, for ───────────────────────────────────

async function processUsers(ids: number[]): Promise<void> {
  for (const id of ids) {
    const user = await enrichUserData(id);
  }
}

async function retryFetch(maxRetries: number): Promise<void> {
  let i = 0;
  while (i < maxRetries) {
    try {
      await fetchUser(1);
      break;
    } catch (e) {
      await saveAuditLog(\`retry_\${i}\`);
      i++;
    }
  }
}

const batchAudit = async (actions: string[]): Promise<void> => {
  for (let i = 0; i < actions.length; i++) {
    await logAndValidate(1, actions[i]);
  }
};

// ── Direct recursion ────────────────────────────────────────────

async function retryWithBackoff(id: number, attempts: number): Promise<void> {
  try {
    const user = await enrichUserData(id);
    await saveAuditLog("fetch_success");
  } catch (e) {
    if (attempts > 0) {
      await saveAuditLog(\`attempt_\${attempts}\`);
      await retryWithBackoff(id, attempts - 1);
    }
  }
}

// ── Mutual recursion ────────────────────────────────────────────

async function syncUser(id: number): Promise<void> {
  await syncPermissions(user.id);
}

async function syncPermissions(userId: number): Promise<void> {
  const perms = await fetchPermissions(userId);
  if (perms.length === 0) {
    await saveAuditLog("re_syncing_user");
    await syncUser(userId);
  }
}

// ── Entry point ─────────────────────────────────────────────────

async function main() {
  const service = new UserService();
  
  await loadUserSafe(42);

  try {
    await loadUserUnsafe(-5);
  } catch (e) {
      console.error("Failed:", e);
  }

  await loadUserUnsafe(-5);
  let y = 0;

  if (y > 0)
    await service.updateUser(2, "Alice");

  await conditionalFetch(true);
  fireAndForget(99);

  await processUsers([1, 2, 3]);

  await retryFetch(3);
  await batchAudit(["login", "logout"]);
  await retryWithBackoff(5, 3);
  await syncUser(1);
}

main();
`;

// ── Constants ────────────────────────────────────────────────────────────────

const EDITOR_DEFAULT_WIDTH = 480;
const EDITOR_MIN_WIDTH = 300;
const EDITOR_MAX_WIDTH = 900;
const PANEL_TRANSITION_MS = 250;
const FIT_VIEW_PADDING = 0.12;
const FIT_VIEW_DURATION = 400;
const FIT_VIEW_SETTLE_MS = 100;
const FIT_VIEW_MAX_ZOOM = 1.0; // Prevent excessive zoom for shallow trees
const GRID_GAP = 20;
const NODE_LABEL_PADDING = 4;
const NODE_LABEL_MIN_WIDTH = 18;
const NODE_LABEL_MAX_WIDTH = 38; // Maximum width in characters to prevent excessively wide nodes
const FONT_MONO = "monospace";
const tsExtensions = [javascript({ typescript: true, jsx: true })];

// Root anchor for tree layout (passed to toFlowNodes)
const rootAnchor = { x: 560, y: -160 };

// ── Theme toggle button ──────────────────────────────────────────────────────

function ThemeToggle({
  theme,
  onToggle,
  t,
}: {
  theme: Theme;
  onToggle: () => void;
  t: typeof tokens.light;
}) {
  return (
    <button
      onClick={onToggle}
      title={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
      className="btn-secondary"
      style={{
        fontSize: 15,
        borderColor: t.btnSecBorder,
        color: t.textMuted,
      }}
    >
      {theme === "light" ? "\u263E" : "\u2600"}
    </button>
  );
}

// ── Converters ───────────────────────────────────────────────────────────────

function toFlowNodes(
  result: AnalysisResult,
  t: typeof tokens.light,
  rootAnchorTopLeft: { x: number; y: number },
  nodesWithHiddenRejections?: Set<string>,
  rejectionParentIds?: Set<string>,
): Node[] {
  type XY = { x: number; y: number };
  type EdgeT = (typeof result.edges)[number];

  const neutralStyle = {
    background: t.nodeNeutralBg,
    border: t.nodeNeutralBorder,
    color: t.nodeNeutralText,
  };
  const stateStyles: Record<
    GraphNode["promiseState"],
    { background: string; border: string; color: string }
  > = {
    neutral: neutralStyle,
    handled: neutralStyle,
    unhandled: {
      background: t.nodeUnhandledBg,
      border: t.nodeUnhandledBorder,
      color: t.nodeUnhandledText,
    },
    unobserved: {
      background: t.nodeUnobservedBg,
      border: t.nodeUnobservedBorder,
      color: t.nodeUnobservedText,
    },
    rejected: {
      background: t.nodeRejectedBg,
      border: t.nodeRejectedBorder,
      color: t.nodeRejectedText,
    },
  };

  const nodeById = new Map(result.nodes.map((n) => [n.id, n]));

  // Collect the incoming and outgoing edges for each node.
  const incoming = new Map<string, EdgeT[]>();
  const outgoing = new Map<string, EdgeT[]>();
  for (const n of result.nodes) {
    incoming.set(n.id, []);
    outgoing.set(n.id, []);
  }
  for (const e of result.edges) {
    // Exclude recursive edges from layout calculation to maintain tree structure
    if (!e.isRecursive) {
      incoming.get(e.target)!.push(e);
      outgoing.get(e.source)!.push(e);
    }
  }

  // Root = node with no incoming edges (graph entrypoint).
  const roots = result.nodes.filter(
    (n) => (incoming.get(n.id)?.length ?? 0) === 0,
  );

  // Precompute labels and an estimated width for each node so we can lay out centers.
  const nodeMeta = new Map<string, { lines: string[]; widthCh: number }>();

  for (const n of result.nodes) {
    const lines: string[] = [n.functionName];

    if (n.callLine) lines.push(`Line: ${n.callLine}`);
    if (n.ifCondition) lines.push(n.ifCondition);

    if (n.pathConditions.length) {
      lines.push(`Path conditions: ${n.pathConditions.join(', ')}`);
    }
      
    if (nodesWithHiddenRejections?.has(n.id)) {
      lines.push("\u26A0 may reject (click to show)");
    } else if (rejectionParentIds?.has(n.id)) {
      lines.push("\u26A0 click to hide rejections");
    }

    const maxLineChars = Math.max(...lines.map((l) => l.length));
    const widthCh = Math.min(
      Math.max(
        maxLineChars + NODE_LABEL_PADDING,
        NODE_LABEL_MIN_WIDTH,
      ),
      NODE_LABEL_MAX_WIDTH,
    );

    // Now add separator line if we have path conditions, using the calculated width
    if (n.pathConditions.length) {
      const separatorLength = Math.max(widthCh - NODE_LABEL_PADDING, 1);
      lines.splice(
        lines.indexOf(`Path conditions: ${n.pathConditions.join(', ')}`),
        0,
        "─".repeat(separatorLength),
      );
    }

    nodeMeta.set(n.id, { lines, widthCh });
  }

  const yStep = 180;
  const xUnit = 220; // Base horizontal spacing (in React Flow px units).
  const overlapGapPx = 40; // Minimum horizontal gap between neighboring nodes (React Flow px).
  const charPx = 7; // Rough estimate of monospace `ch` width at fontSize=11.

  // Depth by shortest path from root(s) (for consistent vertical tiers).
  // When viewing all functions, start from all root nodes (nodes with no incoming edges).
  const depth = new Map<string, number>();

  // Initialize BFS queue with all roots
  const q: string[] = roots.map((r) => r.id);
  for (const rootNodeId of q) {
    depth.set(rootNodeId, 0);
  }

  // BFS from all roots
  let qIdx = 0;
  while (qIdx < q.length) {
    const u = q[qIdx++];
    const du = depth.get(u)!;
    // Traverse the outgoing edges of the current node.
    for (const e of outgoing.get(u) ?? []) {
      const v = e.target;
      const dv = du + 1;
      if (!depth.has(v) || dv < (depth.get(v) ?? Number.POSITIVE_INFINITY)) {
        depth.set(v, dv);
        q.push(v);
      }
    }
  }

  // Assign depth to any unreached nodes (shouldn't happen, but be safe)
  if (depth.size < result.nodes.length) {
    let maxDepth = Math.max(...Array.from(depth.values()), 0);
    for (const n of result.nodes) {
      if (!depth.has(n.id)) {
        depth.set(n.id, maxDepth + 1);
      }
    }
  }

  // Choose a primary parent per node so the graph behaves like a rooted tree for x layout.
  const primaryParent = new Map<string, string | null>();

  // Mark all roots as having no parent
  for (const root of roots) {
    primaryParent.set(root.id, null);
  }

  const primaryChildren = new Map<string, string[]>();
  for (const n of result.nodes) primaryChildren.set(n.id, []);

  for (const n of result.nodes) {
    if (roots.some((r) => r.id === n.id)) continue; // Skip root nodes
    const incEdges = incoming.get(n.id) ?? [];
    if (!incEdges.length) continue;

    const primary = incEdges
      .map((e) => e.source)
      .sort((a, b) => {
        const na = nodeById.get(a)!;
        const nb = nodeById.get(b)!;
        return (na.callLine ?? 0) - (nb.callLine ?? 0) || a.localeCompare(b);
      })[0]!;

    primaryParent.set(n.id, primary);
    primaryChildren.get(primary)!.push(n.id);
  }

  // Order primary children deterministically.
  for (const [u, children] of primaryChildren.entries()) {
    children.sort(
      (a, b) =>
        (nodeById.get(a)!.callLine ?? 0) - (nodeById.get(b)!.callLine ?? 0),
    );
    primaryChildren.set(u, children);
  }

  // Compute the number of leaf nodes for each node.
  const leafCountMemo = new Map<string, number>();
  const leafCount = (id: string): number => {
    const cached = leafCountMemo.get(id);
    if (cached != null) return cached;
    const kids = primaryChildren.get(id) ?? [];
    if (kids.length === 0) {
      leafCountMemo.set(id, 1);
      return 1;
    }

    // Sum the number of leaf nodes for the children.
    const sum = kids.reduce((acc, k) => acc + leafCount(k), 0);
    leafCountMemo.set(id, sum);
    return sum;
  };

  // Layout in terms of React Flow top-left coordinates.
  const xById = new Map<string, number>();

  // For each root, layout its tree starting at x=0 to calculate actual widths needed
  // Then shift trees horizontally to avoid overlap
  for (const root of roots) {
    xById.set(root.id, 0); // Start each tree at x=0
  }

  // Layout the nodes horizontally (all trees starting at 0).
  const layoutX = (id: string) => {
    const parentX = xById.get(id);
    if (parentX == null) return;

    const children = primaryChildren.get(id) ?? [];
    if (!children.length) return;

    // Compute the total number of leaf nodes for the children.
    const total = children.reduce((acc, c) => acc + leafCount(c), 0);
    let running = 0;
    for (const c of children) {
      const w = leafCount(c);
      const childCenter = parentX + (running + w / 2 - total / 2) * xUnit;
      running += w;
      xById.set(c, childCenter);
      layoutX(c);
    }
  };

  // Layout from all roots
  for (const root of roots) {
    layoutX(root.id);
  }

  // For merge nodes (multiple incoming edges), average their incoming parents' centers.
  for (const n of result.nodes) {
    const inc = incoming.get(n.id) ?? [];
    if (inc.length <= 1) continue;

    const parents = [...new Set(inc.map((e) => e.source))];
    const parentXs = parents
      .filter((p) => xById.has(p))
      .map((p) => xById.get(p)!);
    if (!parentXs.length) continue;

    const avg = parentXs.reduce((a, b) => a + b, 0) / parentXs.length;
    xById.set(n.id, avg);
  }

  const fallbackX = rootAnchorTopLeft.x;

  // Compute the position of each node.
  const positionById = new Map<string, XY>();
  for (const n of result.nodes) {
    const d = depth.get(n.id) ?? 999;
    const cX = xById.get(n.id) ?? fallbackX;
    positionById.set(n.id, {
      x: cX,
      y: rootAnchorTopLeft.y + d * yStep,
    });
  }

  // Determine which tree (root) each node belongs to FIRST (before overlap resolution)
  const nodeToRoot = new Map<string, string>();
  for (const root of roots) {
    // Mark this root and all its descendants
    const markTree = (nodeId: string) => {
      nodeToRoot.set(nodeId, root.id);
      const children = primaryChildren.get(nodeId) ?? [];
      for (const child of children) {
        markTree(child);
      }
    };
    markTree(root.id);
  }

  // Resolve any accidental overlaps within each vertical tier AND tree by pushing nodes apart on the X axis.
  // This is a lightweight deterministic layout stabilizer for small graphs.
  const nodesByDepthAndTree = new Map<string, string[]>();
  for (const n of result.nodes) {
    const d = depth.get(n.id) ?? 999;
    const tree = nodeToRoot.get(n.id) ?? "unknown";
    const key = `${d}:${tree}`;
    const arr = nodesByDepthAndTree.get(key) ?? [];
    arr.push(n.id);
    nodesByDepthAndTree.set(key, arr);
  }

  for (const [_key, ids] of nodesByDepthAndTree.entries()) {
    const tier = ids
      .map((id) => {
        const pos = positionById.get(id);
        const meta = nodeMeta.get(id)!;
        const widthPx = meta.widthCh * charPx;
        return { id, pos: pos!, widthPx };
      })
      // Sort by current X so we can sweep and push to the right.
      .sort((a, b) => a.pos.x - b.pos.x);

    let prevRight = -Infinity;

    // Push nodes to the right to avoid overlaps (only within the same tree).
    for (const item of tier) {
      const left = item.pos.x;
      const desiredLeft = prevRight + overlapGapPx;
      if (left < desiredLeft) {
        const shift = desiredLeft - left;
        item.pos.x += shift;
      }
      prevRight = item.pos.x + item.widthPx;
    }
  }

  // Calculate actual width each tree occupies
  const treeWidths = new Map<string, { minX: number; maxX: number }>();
  for (const root of roots) {
    let minX = Infinity,
      maxX = -Infinity;
    for (const [nodeId, pos] of positionById.entries()) {
      if (nodeToRoot.get(nodeId) === root.id) {
        const meta = nodeMeta.get(nodeId)!;
        const widthPx = meta.widthCh * charPx;
        minX = Math.min(minX, pos.x);
        maxX = Math.max(maxX, pos.x + widthPx);
      }
    }
    treeWidths.set(root.id, {
      minX: minX === Infinity ? 0 : minX,
      maxX: maxX === -Infinity ? 0 : maxX,
    });
  }

  // Shift trees horizontally to avoid overlap and position them side-by-side
  let currentRootX = rootAnchorTopLeft.x;
  for (const root of roots) {
    const range = treeWidths.get(root.id)!;
    const treeWidth = range.maxX - range.minX;
    const offset = currentRootX - range.minX;

    // Apply offset to all nodes in this tree
    for (const [nodeId, pos] of positionById.entries()) {
      if (nodeToRoot.get(nodeId) === root.id) {
        pos.x += offset;
      }
    }

    currentRootX += treeWidth + xUnit; // adjust gap between trees
  }

  // Offset nodes with incoming recursive edges to avoid vertical alignment with parents
  // Calculates the offset from the parent node and applies a minimum horizontal separation to prevent recursive and regular edges from overlapping
  const minRecursiveOffset = 100; // Minimum horizontal distance between recursive parent and child
  for (const edge of result.edges) {
    if (edge.isRecursive) {
      const childPos = positionById.get(edge.target);
      const parentPos = positionById.get(edge.source);
      if (childPos && parentPos) {
        // Calculate the current x-distance between child and parent
        const currentDistance = Math.abs(childPos.x - parentPos.x);
        // If distance is too small, offset the child to the right to maintain minimum separation
        if (currentDistance < minRecursiveOffset) {
          childPos.x = parentPos.x + minRecursiveOffset;
        }
      }
    }
  }

  const flowNodes = result.nodes.map((n) => {
    const s = stateStyles[n.promiseState];
    const meta = nodeMeta.get(n.id)!;
    const calculatedPos = positionById.get(n.id);
    const isClickable = rejectionParentIds?.has(n.id);
    return {
      id: n.id,
      position: calculatedPos ?? n.position ?? { x: 0, y: 0 },
      data: { label: meta.lines.join("\n") },
      className: isClickable ? "clickable-node" : undefined,
      style: {
        background: s.background,
        border: `1.5px solid ${s.border}`,
        color: s.color,
        padding: "10px 14px",
        borderRadius: 8,
        fontFamily: FONT_MONO,
        fontSize: 11,
        whiteSpace: "pre-wrap" as const,
        width: `${meta.widthCh}ch`,
        maxWidth: `${NODE_LABEL_MAX_WIDTH}ch`,
        lineHeight: 1.5,
        cursor: isClickable ? "pointer" : undefined,
      },
    };
  });

  return flowNodes;
}

function toFlowEdges(result: AnalysisResult, t: typeof tokens.light): Edge[] {
  return result.edges.map((e) => {
    const isRecursive = e.isRecursive || false;
    const edgeColor = isRecursive ? t.edgeRecursiveColor : t.edgeColor;

    return {
      id: e.id,
      source: e.source,
      target: e.target,
      label: undefined,
      labelStyle: undefined,
      labelBgStyle: undefined,
      labelBgPadding: undefined,
      markerEnd: {
        type: "arrowclosed" as const,
        color: edgeColor,
        width: 22,
        height: 20,
      },
      style: {
        stroke: edgeColor,
        strokeWidth: 1.5,
        strokeDasharray: isRecursive ? "5,5" : "none",
      },
    };
  });
}

// ── Inner component (needs ReactFlow context for fitView) ────────────────────

function AppInner() {
  const [code, setCode] = useState("");
  const [result, setResult] = useState<AnalysisResult | null>(null); // stores result of analysis
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [editorOpen, setEditorOpen] = useState(true);
  const [editorWidth, setEditorWidth] = useState(EDITOR_DEFAULT_WIDTH);
  const [dragging, setDragging] = useState(false);
  const [theme, setTheme] = useState<Theme>("light");
  const [selectedFunctionName, setSelectedFunctionName] = useState<
    string | null
  >(null);
  const [unobservedPanelOpen, setUnobservedPanelOpen] = useState(true);
  const [revealedRejections, setRevealedRejections] = useState<Set<string>>(
    () => new Set(),
  );
  const pendingFitRef = useRef(false);
  const { fitView } = useReactFlow();

  const t = tokens[theme];
  const toggleTheme = useCallback(
    () => setTheme((prev) => (prev === "light" ? "dark" : "light")),
    [],
  );

  // Filter nodes and edges based on selected function
  // Filter the existing analysis to show only nodes and edges related to that function, by first finding the root (least number of non-recursive edges)
  const filteredResult = useMemo((): AnalysisResult => {
    if (!result) {
      return { nodes: [], edges: [] };
    }

    // In All Functions mode, filter to show only trees with white (neutral/handled) roots
    if (!selectedFunctionName) {
      // Find roots (nodes with no incoming edges)
      const incomingCount = new Map<string, number>();
      for (const n of result.nodes) {
        incomingCount.set(n.id, 0);
      }
      for (const e of result.edges) {
        if (!e.isRecursive) {
          incomingCount.set(e.target, (incomingCount.get(e.target) ?? 0) + 1);
        }
      }

      // Filter roots to only neutral/handled ones (white)
      const whiteRoots = result.nodes.filter(
        (n) =>
          (incomingCount.get(n.id) ?? 0) === 0 &&
          (n.promiseState === "neutral" || n.promiseState === "handled"),
      );

      // Build reachable nodes from white roots
      const outgoing = new Map<string, string[]>();
      for (const n of result.nodes) {
        outgoing.set(n.id, []);
      }
      for (const e of result.edges) {
        outgoing.get(e.source)!.push(e.target);
      }

      const reachable = new Set<string>();
      for (const root of whiteRoots) {
        const queue = [root.id];
        while (queue.length) {
          const nodeId = queue.shift()!;
          if (reachable.has(nodeId)) continue;
          reachable.add(nodeId);

          for (const childId of outgoing.get(nodeId) ?? []) {
            if (!reachable.has(childId)) {
              queue.push(childId);
            }
          }
        }
      }

      const filteredNodes = result.nodes.filter((n) => reachable.has(n.id));
      const filteredNodeIds = new Set(filteredNodes.map((n) => n.id));
      const filteredEdges = result.edges.filter(
        (e) => filteredNodeIds.has(e.source) && filteredNodeIds.has(e.target),
      );

      return { nodes: filteredNodes, edges: filteredEdges };
    }

    // Find the function definition node (the one with fewest incoming edges is the root, used to distinguish recursive calls)
    let definitionNodeId: string | null = null;
    let minIncoming = Number.POSITIVE_INFINITY;

    // First, build incoming edge counts (excluding recursive edges)
    const incomingCount = new Map<string, number>();
    for (const n of result.nodes) {
      incomingCount.set(n.id, 0);
    }
    for (const e of result.edges) {
      if (!e.isRecursive) {
        incomingCount.set(e.target, (incomingCount.get(e.target) ?? 0) + 1);
      }
    }

    // Find the matching node with fewest incoming edges (closest to root)
    for (const n of result.nodes) {
      // Use baseFunctionName with full signature (e.g., "fetchUser(id)")
      if (n.baseFunctionName === selectedFunctionName) {
        const incomingEdges = incomingCount.get(n.id) ?? 0;
        if (incomingEdges < minIncoming) {
          minIncoming = incomingEdges;
          definitionNodeId = n.id;
        }
      }
    }

    if (!definitionNodeId) {
      return result;
    }

    // Find all nodes reachable from this single definition
    const reachable = new Set<string>();
    reachable.add(definitionNodeId);

    const outgoing = new Map<string, string[]>();
    for (const n of result.nodes) {
      outgoing.set(n.id, []);
    }

    for (const e of result.edges) {
      outgoing.get(e.source)!.push(e.target);
    }

    // BFS to find all reachable nodes from the definition
    const queue = [definitionNodeId];
    while (queue.length) {
      const node = queue.shift()!;
      for (const child of outgoing.get(node) ?? []) {
        if (!reachable.has(child)) {
          reachable.add(child);
          queue.push(child);
        }
      }
    }

    // Include outcome nodes that are connected to reachable nodes
    for (const e of result.edges) {
      if (e.target.startsWith("outcome_") && reachable.has(e.source)) {
        reachable.add(e.target);
      }
    }

    // Get the definition node to find its cleanest display name
    const definitionNode = result.nodes.find((n) => n.id === definitionNodeId);
    const cleanFunctionName =
      definitionNode?.baseFunctionName || selectedFunctionName;
    // Create filtered result with the definition node marked as neutral
    // and use the clean function name for display
    const filteredNodes = result.nodes
      .filter((n) => reachable.has(n.id))
      .map((n) =>
        n.id === definitionNodeId
          ? {
              ...n,
              promiseState: "neutral" as const,
              functionName: cleanFunctionName,
            }
          : n,
      );

    const filteredEdges = result.edges.filter(
      (e) => reachable.has(e.source) && reachable.has(e.target),
    );

    return {
      nodes: filteredNodes,
      edges: filteredEdges,
    };
  }, [result, selectedFunctionName]);

  // Filter out hidden rejection nodes, and track which nodes have rejection children
  const { displayResult, rejectionParentIds, nodesWithHiddenRejections } =
    useMemo(() => {
      // ── Prune branches that are entirely safe (neutral / handled) ───
      const isSafe = (s: string) => s === "neutral" || s === "handled";

      const nodeMap = new Map(filteredResult.nodes.map((n) => [n.id, n]));

      // Build outgoing adjacency (excluding recursive edges)
      const childrenOf = new Map<string, string[]>();
      for (const n of filteredResult.nodes) childrenOf.set(n.id, []);
      for (const e of filteredResult.edges) {
        if (!e.isRecursive) childrenOf.get(e.source)?.push(e.target);
      }

      // Find roots (no incoming non-recursive edges)
      const hasIncoming = new Set<string>();
      for (const e of filteredResult.edges) {
        if (!e.isRecursive) hasIncoming.add(e.target);
      }
      const rootIds = new Set(
        filteredResult.nodes
          .filter((n) => !hasIncoming.has(n.id))
          .map((n) => n.id),
      );

      // For each node, is its entire subtree safe?
      const cache = new Map<string, boolean>();
      const isSubtreeSafe = (id: string): boolean => {
        if (cache.has(id)) return cache.get(id)!;
        const node = nodeMap.get(id);
        if (!node || !isSafe(node.promiseState)) {
          cache.set(id, false);
          return false;
        }
        const safe = (childrenOf.get(id) ?? []).every((c) => isSubtreeSafe(c));
        cache.set(id, safe);
        return safe;
      };
      for (const n of filteredResult.nodes) isSubtreeSafe(n.id);

      // Walk from roots, skipping entirely-safe child subtrees
      const kept = new Set<string>();
      const walk = (id: string) => {
        kept.add(id);
        for (const child of childrenOf.get(id) ?? []) {
          if (!isSubtreeSafe(child)) walk(child);
        }
      };
      for (const rid of rootIds) walk(rid);

      const safePruned = {
        nodes: filteredResult.nodes.filter((n) => kept.has(n.id)),
        edges: filteredResult.edges.filter(
          (e) => kept.has(e.source) && kept.has(e.target),
        ),
      };

      // ── Rejection node hiding ──────────────────────────────────────
      // Find all parent nodes that have rejection children
      const allRejectionParents = new Set<string>();
      for (const e of safePruned.edges) {
        const targetNode = nodeMap.get(e.target);
        if (targetNode?.isRejection) {
          allRejectionParents.add(e.source);
        }
      }

      // Determine which rejection nodes should be hidden
      const hiddenRejectionIds = new Set<string>();
      const parentsWithHidden = new Set<string>();
      for (const e of safePruned.edges) {
        const targetNode = nodeMap.get(e.target);
        if (targetNode?.isRejection && !revealedRejections.has(e.source)) {
          hiddenRejectionIds.add(targetNode.id);
          parentsWithHidden.add(e.source);
        }
      }

      const visibleNodes = safePruned.nodes.filter(
        (n) => !hiddenRejectionIds.has(n.id),
      );
      const visibleNodeIds = new Set(visibleNodes.map((n) => n.id));
      const visibleEdges = safePruned.edges.filter(
        (e) => visibleNodeIds.has(e.source) && visibleNodeIds.has(e.target),
      );

      return {
        displayResult: { nodes: visibleNodes, edges: visibleEdges },
        rejectionParentIds: allRejectionParents,
        nodesWithHiddenRejections: parentsWithHidden,
      };
    }, [filteredResult, revealedRejections]);

  // Toggle rejection visibility for a node
  const onNodeClick = useCallback(
    (_event: React.MouseEvent, node: Node) => {
      if (!rejectionParentIds.has(node.id)) return;
      setRevealedRejections((prev) => {
        const next = new Set(prev);
        if (next.has(node.id)) {
          next.delete(node.id);
        } else {
          next.add(node.id);
        }
        return next;
      });
    },
    [rejectionParentIds],
  );

  // List of unobserved promises for the detail panel
  const unobservedList = useMemo(() => {
    return filteredResult.nodes
      .filter((n) => n.promiseState === "unobserved")
      .map((n) => ({
        functionName: n.functionName,
        line: n.callLine,
      }));
  }, [filteredResult]);

  // Summary stats derived from the filtered result (counts from full result, not display-filtered)
  const stats = useMemo(() => {
    const counts = { handled: 0, unhandled: 0, unobserved: 0, rejected: 0 };
    for (const n of filteredResult.nodes) {
      if (n.promiseState in counts) {
        counts[n.promiseState as keyof typeof counts]++;
      }
    }
    return counts;
  }, [filteredResult]);

  // ── Resize drag handling of the editor ──────────────────────────────────────────────

  const onDragStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      setDragging(true);
      const startX = e.clientX;
      const startW = editorWidth;

      const onMove = (ev: MouseEvent) => {
        const newW = Math.min(
          EDITOR_MAX_WIDTH,
          Math.max(EDITOR_MIN_WIDTH, startW + ev.clientX - startX),
        );
        setEditorWidth(newW);
      };

      const onUp = () => {
        setDragging(false);
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
      };

      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    },
    [editorWidth],
  );

  // ── Fit view after panel transition ends ──────────────────────────────

  useEffect(() => {
    if (!pendingFitRef.current) return;
    const id = setTimeout(() => {
      pendingFitRef.current = false;
      fitView({
        padding: FIT_VIEW_PADDING,
        duration: FIT_VIEW_DURATION,
        maxZoom: FIT_VIEW_MAX_ZOOM,
      });
    }, PANEL_TRANSITION_MS + FIT_VIEW_SETTLE_MS);
    return () => clearTimeout(id);
  }, [editorOpen, fitView]);

  // ── Fit view when function selection changes ─────────────────────────

  useEffect(() => {
    if (!result) return;
    // Delay to allow React to render the filtered nodes
    const id = setTimeout(() => {
      // For single function trees, limit zoom to prevent over-zooming
      // For "All Functions" view (null), allow more zoom out flexibility
      const zoomOptions = selectedFunctionName
        ? {
            padding: FIT_VIEW_PADDING,
            duration: FIT_VIEW_DURATION,
            maxZoom: FIT_VIEW_MAX_ZOOM,
          }
        : {
            padding: FIT_VIEW_PADDING,
            duration: FIT_VIEW_DURATION,
            minZoom: 0.1,
            maxZoom: 2.0,
          };
      fitView(zoomOptions);
    }, FIT_VIEW_SETTLE_MS);
    return () => clearTimeout(id);
  }, [selectedFunctionName, result, fitView]);

  // ── Analyze ───────────────────────────────────────────────────────────

  const analyze = useCallback(async (source: string) => {
    if (!source.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: source,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Analysis failed");

      const layoutedResult = layoutGraph(json);
      setResult(layoutedResult);

      // Find entry point nodes (explicitly called functions)
      const entryPoints = layoutedResult.nodes
        .filter((n) => n.isEntryPoint)
        .sort((a, b) => (a.callLine ?? 0) - (b.callLine ?? 0));

      // Default to the first entry point, or null (All Functions) if there are no entry points (TODO ezhang: test this)
      const defaultFunction = entryPoints[0]?.baseFunctionName || null;
      setSelectedFunctionName(defaultFunction);
      setRevealedRejections(new Set());
      pendingFitRef.current = true;
      setEditorOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  return (
    <div className="app-container" style={{ background: t.bg }}>
      {/* ── Editor panel ─────────────────────────────────────────── */}
      <div
        className={`editor-panel ${dragging ? "dragging" : ""}`}
        style={{
          width: editorOpen ? editorWidth : 0,
          minWidth: editorOpen ? editorWidth : 0,
          background: t.editorBg,
        }}
      >
        <div className="editor-header" style={{ borderColor: t.border }}>
          <span className="editor-title" style={{ color: t.text }}>
            Source
          </span>
          <div className="editor-controls">
            <ThemeToggle theme={theme} onToggle={toggleTheme} t={t} />
            <button
              onClick={() => setCode(EXAMPLE_CODE)}
              className="btn-secondary"
              style={{
                borderColor: t.btnSecBorder,
                color: t.textMuted,
              }}
            >
              Load example
            </button>
            <button
              onClick={() => setEditorOpen(false)}
              className="btn-close"
              style={{ color: t.textMuted }}
            >
              {"\u2715"}
            </button>
          </div>
        </div>

        <div className="editor-content">
          <CodeMirror
            value={code}
            onChange={setCode}
            extensions={tsExtensions}
            theme={theme === "dark" ? "dark" : "light"}
            placeholder="Write or paste TypeScript here..."
            height="100%"
            style={{ height: "100%", fontSize: 13 }}
            basicSetup={{
              lineNumbers: true,
              foldGutter: false,
              highlightActiveLine: true,
              autocompletion: false,
            }}
          />
        </div>

        <div
          className="editor-footer"
          style={{
            borderColor: t.border,
          }}
        >
          <button
            onClick={() => analyze(code)}
            disabled={loading || !code.trim()}
            className="btn-primary"
            style={{
              background: loading ? t.textFaint : t.btnBg,
              color: t.btnText,
            }}
          >
            {loading ? "Analyzing..." : "Analyze"}
          </button>

          {error && (
            <span className="editor-error" title={error}>
              {error}
            </span>
          )}
        </div>

        {/* ── Resize handle ──────────────────────────────────────── */}
        <div
          onMouseDown={onDragStart}
          className="resize-handle"
          style={{
            background: dragging ? t.border : "transparent",
            borderColor: t.border,
          }}
          onMouseEnter={(e) => (e.currentTarget.style.background = t.border)}
          onMouseLeave={(e) =>
            (e.currentTarget.style.background = dragging
              ? t.border
              : "transparent")
          }
        />
      </div>

      {/* ── Graph panel ──────────────────────────────────────────── */}
      <div className="graph-panel">
        <ReactFlow
          nodes={
            result
              ? toFlowNodes(
                  displayResult,
                  t,
                  rootAnchor,
                  nodesWithHiddenRejections,
                  rejectionParentIds,
                )
              : []
          }
          edges={result ? toFlowEdges(displayResult, t) : []}
          onNodeClick={onNodeClick}
          fitView
          minZoom={selectedFunctionName ? 0.5 : 0.1}
          maxZoom={selectedFunctionName ? FIT_VIEW_MAX_ZOOM : 2.0}
          fitViewOptions={
            selectedFunctionName
              ? { padding: FIT_VIEW_PADDING, maxZoom: FIT_VIEW_MAX_ZOOM }
              : { padding: FIT_VIEW_PADDING, minZoom: 0.1, maxZoom: 2.0 }
          }
          proOptions={{ hideAttribution: true }}
          style={{ background: t.bg }}
        >
          <Background color={t.gridColor} gap={GRID_GAP} />
          <Controls />
          <Panel position="top-right">
            <Legend theme={theme} />
          </Panel>
          {!editorOpen && (
            <Panel position="top-left">
              <div className="editor-button-group">
                <button
                  onClick={() => setEditorOpen(true)}
                  className="btn-panel"
                  style={{
                    background: t.panelBg,
                    color: t.textMuted,
                    borderColor: t.border,
                  }}
                >
                  Editor
                </button>
                <ThemeToggle theme={theme} onToggle={toggleTheme} t={t} />
              </div>
            </Panel>
          )}
          {result && (
            <Panel
              position="top-left"
              style={{ marginTop: editorOpen ? "0" : "50px" }}
            >
              <FunctionSelector
                result={result}
                selectedFunctionName={selectedFunctionName}
                onSelectFunction={setSelectedFunctionName}
                theme={theme}
              />
            </Panel>
          )}
          {result &&
            (stats.unhandled > 0 ||
              stats.unobserved > 0 ||
              stats.rejected > 0) && (
              <Panel position="bottom-right">
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "flex-end",
                    gap: 6,
                  }}
                >
                  {unobservedList.length > 0 && (
                    <div
                      style={{
                        background: t.panelBg,
                        border: `1px solid ${t.nodeUnobservedBorder}`,
                        borderRadius: 6,
                        fontFamily: FONT_MONO,
                        fontSize: 11,
                        maxWidth: 320,
                        overflow: "hidden",
                        display: "flex",
                        flexDirection: "column",
                      }}
                    >
                      {unobservedPanelOpen && (
                        <div style={{ padding: "4px 0", order: 0 }}>
                          {unobservedList.map((item, i) => (
                            <div
                              key={i}
                              style={{
                                padding: "3px 10px",
                                color: t.text,
                                borderBottom:
                                  i < unobservedList.length - 1
                                    ? `1px solid ${t.border}`
                                    : "none",
                              }}
                            >
                              <span style={{ color: t.nodeUnobservedText }}>
                                {item.functionName}
                              </span>
                              {item.line && (
                                <span
                                  style={{
                                    color: t.textMuted,
                                    marginLeft: 8,
                                  }}
                                >
                                  :{item.line}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                      <button
                        onClick={() => setUnobservedPanelOpen((prev) => !prev)}
                        style={{
                          width: "100%",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          padding: "6px 10px",
                          background: t.nodeUnobservedBg,
                          border: "none",
                          borderTop: unobservedPanelOpen
                            ? `1px solid ${t.nodeUnobservedBorder}`
                            : "none",
                          color: t.nodeUnobservedText,
                          fontFamily: FONT_MONO,
                          fontSize: 11,
                          cursor: "pointer",
                          fontWeight: 600,
                          order: 1,
                        }}
                      >
                        <span>
                          {unobservedList.length} unobserved promise
                          {unobservedList.length !== 1 ? "s" : ""}
                        </span>
                        <span style={{ marginLeft: 8 }}>
                          {unobservedPanelOpen ? "\u25BC" : "\u25B2"}
                        </span>
                      </button>
                    </div>
                  )}
                  <div
                    style={{
                      display: "flex",
                      gap: 6,
                      padding: "5px 10px",
                      background: t.panelBg,
                      border: `1px solid ${t.border}`,
                      borderRadius: 6,
                      fontFamily: FONT_MONO,
                      fontSize: 11,
                      flexWrap: "wrap",
                    }}
                  >
                    {stats.unhandled > 0 && (
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: 4,
                          background: t.nodeUnhandledBg,
                          border: `1px solid ${t.nodeUnhandledBorder}`,
                          color: t.nodeUnhandledText,
                        }}
                      >
                        {stats.unhandled} unhandled
                      </span>
                    )}
                    {stats.unobserved > 0 && (
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: 4,
                          background: t.nodeUnobservedBg,
                          border: `1px solid ${t.nodeUnobservedBorder}`,
                          color: t.nodeUnobservedText,
                        }}
                      >
                        {stats.unobserved} unobserved
                      </span>
                    )}
                    {stats.rejected > 0 && (
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: 4,
                          background: t.nodeRejectedBg,
                          border: `1px solid ${t.nodeRejectedBorder}`,
                          color: t.nodeRejectedText,
                        }}
                      >
                        {stats.rejected} rejected
                      </span>
                    )}
                  </div>
                </div>
              </Panel>
            )}
        </ReactFlow>

        {!result && (
          <div className="graph-placeholder">
            <span
              className="graph-placeholder-text"
              style={{ color: t.textFaint }}
            >
              Write code and press Analyze to visualize promise flow
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Wrapper (provides ReactFlow context) ─────────────────────────────────────

export default function App() {
  return (
    <ReactFlowProvider>
      <AppInner />
    </ReactFlowProvider>
  );
}
