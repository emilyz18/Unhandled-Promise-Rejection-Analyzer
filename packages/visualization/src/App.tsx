import {
  ReactFlow,
  Background,
  Controls,
  Panel,
  type Node,
  type Edge,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type {AnalysisResult} from '../../types.ts';
import {Legend} from './Legend.tsx';

const mockResult: AnalysisResult = {
  nodes: [
    // ── Tier 0 ──────────────────────────────────────────────
    {
      id: 'toplevel',
      functionName: 'top-level scope',
      filePath: 'example.ts',
      lineRange: [60, 60],
      promiseState: 'neutral',
      pathConditions: {resolve: [], reject: []}
    },

    // ── Tier 1 ──────────────────────────────────────────────
    {
      id: 'main',
      functionName: 'main',
      filePath: 'example.ts',
      lineRange: [44, 58],
      promiseState: 'unhandled',           // was 'neutral'
      pathConditions: {resolve: [], reject: []},
    },

    // ── Tier 2 ──────────────────────────────────────────────
    {
      id: 'call_authorizeAction',
      functionName: 'authorizeAction(1,-5,"write")',
      filePath: 'example.ts',
      lineRange: [53, 54],
      promiseState: 'unhandled',
      pathConditions: {resolve: [], reject: []},
    },
    {
      id: 'call_loadUserProfile_7',
      functionName: 'loadUserProfile(7)',
      filePath: 'example.ts',
      lineRange: [57, 57],
      promiseState: 'unobserved',
      pathConditions: {resolve: [], reject: []},
    },
    {
      id: 'call_notifyUser',
      functionName: 'notifyUser(1, "...")',
      filePath: 'example.ts',
      lineRange: [58, 58],
      promiseState: 'neutral',
      pathConditions: {resolve: [], reject: []},
    },

    // ── Tier 3 col 1 — authorizeAction children ─────────────
    {
      id: 'call_fetchUser_targetId',
      functionName: 'fetchUser(targetId)',
      filePath: 'example.ts',
      lineRange: [33, 33],
      promiseState: 'unhandled',
      pathConditions: {resolve: [], reject: []},
    },
    {
      id: 'call_saveAuditLog_self',
      functionName: 'saveAuditLog("self-action")',
      filePath: 'example.ts',
      lineRange: [35, 37],
      promiseState: 'unobserved',
      ifCondition: 'if requesterId === targetId',
      pathConditions: {resolve: [], reject: []},
    },
    {
      id: 'call_fetchPerms_reqId',
      functionName: 'fetchPermissions(requester.id)',
      filePath: 'example.ts',
      lineRange: [38, 38],
      promiseState: 'unhandled',
      pathConditions: {resolve: [], reject: []},
    },

    // ── Tier 3 col 2 — loadUserProfile(7) children ──────────
    {
      id: 'call_fetchUser_7',
      functionName: 'fetchUser(7)',
      filePath: 'example.ts',
      lineRange: [19, 19],
      promiseState: 'unhandled',
      pathConditions: {resolve: [], reject: []},
    },
    {
      id: 'call_fetchPerms_2',
      functionName: 'fetchPermissions(user.id)',
      filePath: 'example.ts',
      lineRange: [20, 20],
      promiseState: 'unhandled',
      pathConditions: {resolve: [], reject: []},
    },

    // ── Tier 3 col 3 — notifyUser children ──────────────────
    {
      id: 'call_fetchUser_B',
      functionName: 'fetchUser(userId) #B',
      filePath: 'example.ts',
      lineRange: [46, 46],
      promiseState: 'unhandled',
      pathConditions: {resolve: [], reject: []},
    },
    {
      id: 'call_fetchPerms_3',
      functionName: 'fetchPermissions(userId)',
      filePath: 'example.ts',
      lineRange: [49, 49],
      promiseState: 'unobserved',
      pathConditions: {resolve: [], reject: []},
    },

    // ── Tier 4 — shared outcome nodes ───────────────────────
    {
      id: 'outcome_fetchUser_throw',
      functionName: 'throw Error',
      filePath: 'example.ts',
      lineRange: [4, 4],
      promiseState: 'rejected',
      pathConditions: {resolve: [], reject: ['id <= 0']},
    },
    {
      id: 'outcome_fetchPerms_throw',
      functionName: 'throw Error',
      filePath: 'example.ts',
      lineRange: [9, 9],
      promiseState: 'rejected',
      pathConditions: {resolve: [], reject: ['userId > 1000']},
    },
    {
      id: 'outcome_saveAudit_reject',
      functionName: 'reject(err)',
      filePath: 'example.ts',
      lineRange: [15, 15],
      promiseState: 'rejected',
      pathConditions: {resolve: [], reject: ['!action']},
    },
  ],

  edges: [
    // ── top-level → main ─────────────────────────────────────
    {id: 'e_toplevel_main', source: 'toplevel', target: 'main'},

    // ── main → tier 2 ────────────────────────────────────────
    {id: 'e_main_auth',   source: 'main', target: 'call_authorizeAction'},
    {id: 'e_main_lup7',   source: 'main', target: 'call_loadUserProfile_7'},
    {id: 'e_main_notify', source: 'main', target: 'call_notifyUser'},

    // ── authorizeAction → tier 3 ─────────────────────────────
    {id: 'e_auth_fu_tgt', source: 'call_authorizeAction', target: 'call_fetchUser_targetId'},
    {id: 'e_auth_sal',    source: 'call_authorizeAction', target: 'call_saveAuditLog_self'},
    {id: 'e_auth_fp_req', source: 'call_authorizeAction', target: 'call_fetchPerms_reqId'},

    // ── loadUserProfile(7) → tier 3 ──────────────────────────
    {id: 'e_lup7_fu7', source: 'call_loadUserProfile_7', target: 'call_fetchUser_7'},
    {id: 'e_lup7_fp2', source: 'call_loadUserProfile_7', target: 'call_fetchPerms_2'},

    // ── notifyUser → tier 3 ──────────────────────────────────
    {id: 'e_notify_fuB', source: 'call_notifyUser', target: 'call_fetchUser_B'},
    {id: 'e_notify_fp3', source: 'call_notifyUser', target: 'call_fetchPerms_3'},

    // ── fetchUser call sites → shared throw ───────────────────
    {id: 'e_fu_tgt_throw', source: 'call_fetchUser_targetId', target: 'outcome_fetchUser_throw'},
    {id: 'e_fu_7_throw',   source: 'call_fetchUser_7',        target: 'outcome_fetchUser_throw'},
    {id: 'e_fuB_throw',    source: 'call_fetchUser_B',        target: 'outcome_fetchUser_throw'},

    // ── fetchPerms call sites → shared throw ──────────────────
    {id: 'e_fp_req_throw', source: 'call_fetchPerms_reqId', target: 'outcome_fetchPerms_throw'},
    {id: 'e_fp_2_throw',   source: 'call_fetchPerms_2',     target: 'outcome_fetchPerms_throw'},
    {id: 'e_fp_3_throw',   source: 'call_fetchPerms_3',     target: 'outcome_fetchPerms_throw'},

    // ── saveAuditLog → reject outcome ─────────────────────────
    {id: 'e_sal_rej', source: 'call_saveAuditLog_self', target: 'outcome_saveAudit_reject'},
  ],
};

// Root node's top-left position
const rootAnchor = {x: 560, y: -160};

// ── Styling ──────────────────────────────────────────────────────────────────

type StateStyle = {background: string; border: string; color: string};

const stateStyles: Record<string, StateStyle> = {
  neutral:             {background: '#f9fafb', border: '#9ca3af', color: '#111827'},
  // handled:             {background: '#9FE1CB', border: '#0F6E56', color: '#04342C'},
  // handled_propagated:  {background: '#E1F5EE', border: '#0F6E56', color: '#085041'},
  unhandled:           {background: '#FED1D1', border: '#DC2626', color: '#7F1D1D'},
  unobserved:          {background: '#FAEEDA', border: '#BA7517', color: '#412402'},
  // resolved:            {background: '#E1F5EE', border: '#0F6E56', color: '#085041'},
  rejected:            {background: '#FCEBEB', border: '#A32D2D', color: '#501313'},
};

// const edgeColors: Record<string, string> = {
//   neutral:             '#9ca3af',
//   handled:             '#0F6E56',
//   handled_propagated:  '#0F6E56',
//   unhandled:           '#DC2626',
//   unobserved:          '#BA7517',
//   resolve:             '#0F6E56',
//   reject:              '#A32D2D',
// };

// ── Converters ───────────────────────────────────────────────────────────────

function toFlowNodes(
  result: AnalysisResult,
  rootAnchorTopLeft: {x: number; y: number},
): Node[] {
  type XY = {x: number; y: number};
  type EdgeT = (typeof result.edges)[number];

  const nodeById = new Map(result.nodes.map(n => [n.id, n]));

  // Collect the incoming and outgoing edges for each node.
  const incoming = new Map<string, EdgeT[]>();
  const outgoing = new Map<string, EdgeT[]>();
  for (const n of result.nodes) {
    incoming.set(n.id, []);
    outgoing.set(n.id, []);
  }
  for (const e of result.edges) {
    incoming.get(e.target)!.push(e);
    outgoing.get(e.source)!.push(e);
  }

  // Root = node with no incoming edges (graph entrypoint).
  const roots = result.nodes.filter(n => (incoming.get(n.id)?.length ?? 0) === 0);
  const rootId =
    roots.sort((a, b) => a.lineRange[0] - b.lineRange[0])[0]?.id ?? result.nodes[0]?.id;

  // Precompute labels and an estimated width for each node so we can lay out centers.
  const nodeMeta = new Map<
    string,
    {lines: string[]; widthCh: number}
  >();

  for (const n of result.nodes) {
    const lines: string[] = [n.functionName];
    if (n.ifCondition) lines.push(n.ifCondition);
    if (n.pathConditions.resolve.length)
      lines.push(`resolve: ${n.pathConditions.resolve.join(', ')}`);
    if (n.pathConditions.reject.length)
      lines.push(`reject: ${n.pathConditions.reject.join(', ')}`);

    const maxLineChars = Math.max(...lines.map(l => l.length));
    const widthCh = Math.max(maxLineChars + 4, 18);
    nodeMeta.set(n.id, {lines, widthCh});
  }

  const yStep = 160;
  const xUnit = 220; // Base horizontal spacing (in React Flow px units).
  const overlapGapPx = 40; // Minimum horizontal gap between neighboring nodes (React Flow px).
  const charPx = 7; // Rough estimate of monospace `ch` width at fontSize=11.

  // Depth by shortest path from root (for consistent vertical tiers).
  const depth = new Map<string, number>();
  if (rootId) {
    depth.set(rootId, 0);
    const q: string[] = [rootId];
    while (q.length) {
      const u = q.shift()!;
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
  }

  // Choose a primary parent per node so the graph behaves like a rooted tree for x layout.
  const primaryParent = new Map<string, string | null>();
  primaryParent.set(rootId ?? '', null);

  const primaryChildren = new Map<string, string[]>();
  for (const n of result.nodes) primaryChildren.set(n.id, []);

  // Choose a primary parent per node so the graph behaves like a rooted tree for x layout.
  for (const n of result.nodes) {
    if (!rootId || n.id === rootId) continue;
    const incEdges = incoming.get(n.id) ?? [];
    if (!incEdges.length) continue;

    const primary = incEdges
      .map(e => e.source)
      .sort((a, b) => {
        const na = nodeById.get(a)!;
        const nb = nodeById.get(b)!;
        return na.lineRange[0] - nb.lineRange[0] || a.localeCompare(b);
      })[0]!;

    primaryParent.set(n.id, primary);
    primaryChildren.get(primary)!.push(n.id);
  }

  // Order primary children deterministically.
  for (const [u, children] of primaryChildren.entries()) {
    children.sort((a, b) => nodeById.get(a)!.lineRange[0] - nodeById.get(b)!.lineRange[0]);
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
    const sum = kids.reduce((acc, k) => acc + leafCount(k), 0);
    leafCountMemo.set(id, sum);
    return sum;
  };

  // Layout in terms of React Flow top-left coordinates.
  const xById = new Map<string, number>();
  if (rootId) {
    xById.set(rootId, rootAnchorTopLeft.x);
  }

  // Layout the nodes horizontally.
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
      const childCenter =
        parentX + (running + w / 2 - total / 2) * xUnit;
      running += w;
      xById.set(c, childCenter);
      layoutX(c);
    }
  };

  if (rootId) layoutX(rootId);

  // For merge nodes (multiple incoming edges), average their incoming parents' centers.
  for (const n of result.nodes) {
    const inc = incoming.get(n.id) ?? [];
    if (inc.length <= 1) continue;

    const parents = [...new Set(inc.map(e => e.source))];
    const parentXs = parents.filter(p => xById.has(p)).map(p => xById.get(p)!);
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

  // Resolve any accidental overlaps within each vertical tier by pushing nodes apart on the X axis.
  // This is a lightweight deterministic layout stabilizer for small graphs.
  const nodesByDepth = new Map<number, string[]>();
  for (const n of result.nodes) {
    const d = depth.get(n.id) ?? 999;
    const arr = nodesByDepth.get(d) ?? [];
    arr.push(n.id);
    nodesByDepth.set(d, arr);
  }

  for (const [_d, ids] of nodesByDepth.entries()) {
    const tier = ids
      .map(id => {
        const pos = positionById.get(id);
        const meta = nodeMeta.get(id)!;
        const widthPx = meta.widthCh * charPx;
        return {id, pos: pos!, widthPx};
      })
      // Sort by current X so we can sweep and push to the right.
      .sort((a, b) => a.pos.x - b.pos.x);

    let prevRight = -Infinity;

    // Push nodes to the right to avoid overlaps.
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

  return result.nodes.map(n => {
    const s = stateStyles[n.promiseState] ?? stateStyles.neutral;
    const meta = nodeMeta.get(n.id)!;
    return {
      id: n.id,
      position: positionById.get(n.id)!,
      data: {label: meta.lines.join('\n')},
      style: {
        background: s.background,
        border: `1.5px solid ${s.border}`,
        color: s.color,
        padding: '10px 14px',
        borderRadius: 8,
        fontFamily: 'monospace',
        fontSize: 11,
        whiteSpace: 'pre-wrap' as const,
        width: `${meta.widthCh}ch`,
        lineHeight: 1.5,
      },
    };
  });
}

function toFlowEdges(result: AnalysisResult): Edge[] {
  return result.edges.map(e => {
    const isOutcomeEdge = e.target.startsWith('outcome_');

    return {
      id: e.id,
      source: e.source,
      target: e.target,
      markerEnd: {type: 'arrowclosed' as const, color: '#9ca3af'},
      style: {
        stroke: '#9ca3af',
        strokeWidth: isOutcomeEdge ? 1 : 1.5,
      },
    };
  });
}

// ── Component ────────────────────────────────────────────────────────────────

export default function App() {
  return (
    <div style={{width: '100%', height: '100%'}}>
      <ReactFlow
        nodes={toFlowNodes(mockResult, rootAnchor)}
        edges={toFlowEdges(mockResult)}
        fitView
        fitViewOptions={{padding: 0.15}}>
        <Background color="#f0f0f0" gap={20} />
        <Controls />
        <Panel position="top-right">
          <Legend />
        </Panel>
      </ReactFlow>
    </div>
  );
}