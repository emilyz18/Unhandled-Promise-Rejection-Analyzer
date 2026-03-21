import {useState, useCallback, useRef, useEffect} from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  Panel,
  useReactFlow,
  ReactFlowProvider,
  type Node,
  type Edge,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import CodeMirror from '@uiw/react-codemirror';
import {javascript} from '@codemirror/lang-javascript';
import type {AnalysisResult} from '../../types.ts';
import {Legend} from './Legend.tsx';
import {layoutGraph} from './layoutGraph.ts';
import {type Theme, tokens} from './theme.ts';

// ── Default example code ─────────────────────────────────────────────────────

const EXAMPLE_CODE = `\
async function fetchUser(id: number): Promise<{ id: number; name: string }> {
  if (id <= 0) throw new Error("Invalid user ID");
  return { id, name: "user_" + id };
}

async function fetchPermissions(userId: number): Promise<string[]> {
  if (userId > 1000) throw new Error("User not in permissions DB");
  return userId === 1 ? ["read", "write"] : ["read"];
}

function saveAuditLog(action: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!action) reject(new Error("Empty action"));
    else resolve();
  });
}

async function loadUserProfile(id: number): Promise<void> {
  const user = await fetchUser(id);
  const perms = await fetchPermissions(user.id);
  console.log(user, perms);
}

async function authorizeAction(
  requesterId: number,
  targetId: number,
  action: string
): Promise<boolean> {
  const target = await fetchUser(targetId);

  if (requesterId === targetId) {
    saveAuditLog("self-action");
  }

  const perms = await fetchPermissions(target.id);
  return perms.includes(action);
}

function notifyUser(userId: number, message: string): void {
  fetchUser(userId)
    .then((u) => console.log(\`Notifying \${u.name}: \${message}\`))
    .catch((e) => console.error("Notify failed:", e));

  fetchPermissions(userId);
}

async function main() {
  try {
    await loadUserProfile(42);
  } catch (e) {
    console.error(e);
  }

  const ok = await authorizeAction(1, -5, "write");
  console.log(ok);

  loadUserProfile(7);
  notifyUser(1, "Your session is expiring");
}

main();
`;

// ── Constants ────────────────────────────────────────────────────────────────

const EDITOR_DEFAULT_WIDTH = 560;
const EDITOR_MIN_WIDTH = 300;
const EDITOR_MAX_WIDTH = 900;
const PANEL_TRANSITION_MS = 250;
const FIT_VIEW_PADDING = 0.12;
const FIT_VIEW_DURATION = 400;
const FIT_VIEW_SETTLE_MS = 100;
const GRID_GAP = 20;
const RESIZE_HANDLE_WIDTH = 5;
const NODE_LABEL_PADDING = 4;
const NODE_LABEL_MIN_WIDTH = 18;
const FONT_MONO = 'monospace';
const tsExtensions = [javascript({typescript: true, jsx: true})];

// Root node's top-left position (fallback when nodes lack precomputed layout)
const rootAnchor = {x: 560, y: -160};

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
      title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
      style={{
        background: 'none',
        border: `1px solid ${t.btnSecBorder}`,
        borderRadius: 4,
        cursor: 'pointer',
        fontSize: 15,
        fontFamily: FONT_MONO,
        padding: '4px 10px',
        lineHeight: 1.2,
        color: t.textMuted,
      }}>
      {theme === 'light' ? '\u263E' : '\u2600'}
    </button>
  );
}

// ── Converters ───────────────────────────────────────────────────────────────

function toFlowNodes(
  result: AnalysisResult,
  t: typeof tokens.light,
  rootAnchorTopLeft: {x: number; y: number},
): Node[] {
  type XY = {x: number; y: number};
  type EdgeT = (typeof result.edges)[number];

  const stateStyles = {
    neutral: {
      background: t.nodeNeutralBg,
      border: t.nodeNeutralBorder,
      color: t.nodeNeutralText,
    },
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
  } as Record<string, {background: string; border: string; color: string}>;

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
    const widthCh = Math.max(
      maxLineChars + NODE_LABEL_PADDING,
      NODE_LABEL_MIN_WIDTH,
    );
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

    // Sum the number of leaf nodes for the children.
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
      position: n.position ?? positionById.get(n.id)!,
      data: {label: meta.lines.join('\n')},
      style: {
        background: s.background,
        border: `1.5px solid ${s.border}`,
        color: s.color,
        padding: '10px 14px',
        borderRadius: 8,
        fontFamily: FONT_MONO,
        fontSize: 11,
        whiteSpace: 'pre-wrap' as const,
        width: `${meta.widthCh}ch`,
        lineHeight: 1.5,
      },
    };
  });
}

function toFlowEdges(result: AnalysisResult, t: typeof tokens.light): Edge[] {
  return result.edges.map(e => {
    const isOutcomeEdge = e.target.startsWith('outcome_');

    return {
      id: e.id,
      source: e.source,
      target: e.target,
      markerEnd: {type: 'arrowclosed' as const, color: t.edgeColor},
      style: {
        stroke: t.edgeColor,
        strokeWidth: isOutcomeEdge ? 1 : 1.5,
      },
    };
  });
}

// ── Inner component (needs ReactFlow context for fitView) ────────────────────

function AppInner() {
  const [code, setCode] = useState('');
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [editorOpen, setEditorOpen] = useState(true);
  const [editorWidth, setEditorWidth] = useState(EDITOR_DEFAULT_WIDTH);
  const [dragging, setDragging] = useState(false);
  const [theme, setTheme] = useState<Theme>('light');
  const pendingFitRef = useRef(false);
  const {fitView} = useReactFlow();

  const t = tokens[theme];
  const toggleTheme = useCallback(
    () => setTheme(prev => (prev === 'light' ? 'dark' : 'light')),
    [],
  );

  // ── Resize drag handling ──────────────────────────────────────────────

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
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
      };

      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    },
    [editorWidth],
  );

  // ── Fit view after panel transition ends ──────────────────────────────

  useEffect(() => {
    if (!pendingFitRef.current) return;
    const id = setTimeout(() => {
      pendingFitRef.current = false;
      fitView({padding: FIT_VIEW_PADDING, duration: FIT_VIEW_DURATION});
    }, PANEL_TRANSITION_MS + FIT_VIEW_SETTLE_MS);
    return () => clearTimeout(id);
  }, [editorOpen, fitView]);

  // ── Analyze ───────────────────────────────────────────────────────────

  const analyze = useCallback(
    async (source: string) => {
      if (!source.trim()) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/analyze', {
          method: 'POST',
          headers: {'Content-Type': 'text/plain'},
          body: source,
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? 'Analysis failed');
        setResult(layoutGraph(json));
        pendingFitRef.current = true;
        setEditorOpen(false);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [fitView],
  );

  return (
    <div
      style={{
        display: 'flex',
        width: '100%',
        height: '100%',
        background: t.bg,
      }}>
      {/* ── Editor panel ─────────────────────────────────────────── */}
      <div
        style={{
          width: editorOpen ? editorWidth : 0,
          minWidth: editorOpen ? editorWidth : 0,
          overflow: 'hidden',
          transition: dragging
            ? 'none'
            : `width ${PANEL_TRANSITION_MS}ms ease, min-width ${PANEL_TRANSITION_MS}ms ease`,
          display: 'flex',
          flexDirection: 'column',
          background: t.editorBg,
          position: 'relative',
        }}>
        <div
          style={{
            padding: '12px 16px 8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottom: `1px solid ${t.border}`,
          }}>
          <span
            style={{
              fontFamily: FONT_MONO,
              fontSize: 13,
              fontWeight: 600,
              color: t.text,
            }}>
            Source
          </span>
          <div style={{display: 'flex', gap: 8, alignItems: 'center'}}>
            <ThemeToggle theme={theme} onToggle={toggleTheme} t={t} />
            <button
              onClick={() => setCode(EXAMPLE_CODE)}
              style={{
                background: 'none',
                border: `1px solid ${t.btnSecBorder}`,
                borderRadius: 4,
                cursor: 'pointer',
                fontSize: 12,
                fontFamily: FONT_MONO,
                color: t.textMuted,
                padding: '4px 10px',
              }}>
              Load example
            </button>
            <button
              onClick={() => setEditorOpen(false)}
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                fontSize: 16,
                color: t.textMuted,
                lineHeight: 1,
                padding: '0 2px',
              }}>
              {'\u2715'}
            </button>
          </div>
        </div>

        <div style={{flex: 1, overflow: 'auto'}}>
          <CodeMirror
            value={code}
            onChange={setCode}
            extensions={tsExtensions}
            theme={theme === 'dark' ? 'dark' : 'light'}
            placeholder="Write or paste TypeScript here..."
            height="100%"
            style={{height: '100%', fontSize: 13}}
            basicSetup={{
              lineNumbers: true,
              foldGutter: false,
              highlightActiveLine: true,
              autocompletion: false,
            }}
          />
        </div>

        <div
          style={{
            padding: '10px 16px',
            borderTop: `1px solid ${t.border}`,
            display: 'flex',
            gap: 8,
            alignItems: 'center',
          }}>
          <button
            onClick={() => analyze(code)}
            disabled={loading || !code.trim()}
            style={{
              padding: '6px 16px',
              fontFamily: FONT_MONO,
              fontSize: 12,
              background: loading ? t.textFaint : t.btnBg,
              color: t.btnText,
              border: 'none',
              borderRadius: 4,
              cursor: loading ? 'wait' : 'pointer',
            }}>
            {loading ? 'Analyzing...' : 'Analyze'}
          </button>

          {error && (
            <span
              style={{
                color: '#DC2626',
                fontSize: 11,
                fontFamily: FONT_MONO,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={error}>
              {error}
            </span>
          )}
        </div>

        {/* ── Resize handle ──────────────────────────────────────── */}
        <div
          onMouseDown={onDragStart}
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            width: RESIZE_HANDLE_WIDTH,
            height: '100%',
            cursor: 'col-resize',
            background: dragging ? t.border : 'transparent',
            borderRight: `1px solid ${t.border}`,
            zIndex: 10,
          }}
          onMouseEnter={e => (e.currentTarget.style.background = t.border)}
          onMouseLeave={e =>
            (e.currentTarget.style.background = dragging
              ? t.border
              : 'transparent')
          }
        />
      </div>

      {/* ── Graph panel ──────────────────────────────────────────── */}
      <div style={{flex: 1, position: 'relative'}}>
        <ReactFlow
          nodes={result ? toFlowNodes(result, t, rootAnchor) : []}
          edges={result ? toFlowEdges(result, t) : []}
          fitView
          fitViewOptions={{padding: FIT_VIEW_PADDING}}
          proOptions={{hideAttribution: true}}
          style={{background: t.bg}}>
          <Background color={t.gridColor} gap={GRID_GAP} />
          <Controls />
          <Panel position="top-right">
            <Legend theme={theme} />
          </Panel>
          {!editorOpen && (
            <Panel position="top-left">
              <div style={{display: 'flex', gap: 6}}>
                <button
                  onClick={() => setEditorOpen(true)}
                  style={{
                    padding: '6px 12px',
                    fontFamily: FONT_MONO,
                    fontSize: 11,
                    background: t.panelBg,
                    color: t.textMuted,
                    border: `1px solid ${t.border}`,
                    borderRadius: 4,
                    cursor: 'pointer',
                    boxShadow: '0 1px 4px rgba(0,0,0,0.08)',
                  }}>
                  Editor
                </button>
                <ThemeToggle theme={theme} onToggle={toggleTheme} t={t} />
              </div>
            </Panel>
          )}
        </ReactFlow>

        {!result && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
            }}>
            <span
              style={{
                fontFamily: FONT_MONO,
                fontSize: 13,
                color: t.textFaint,
              }}>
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
