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

function toFlowNodes(result: AnalysisResult, t: typeof tokens.light): Node[] {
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

  return result.nodes.map(n => {
    const s = stateStyles[n.promiseState] ?? stateStyles.neutral;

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

    return {
      id: n.id,
      position: n.position ?? {x: 0, y: 0},
      data: {label: lines.join('\n')},
      style: {
        background: s.background,
        border: `1.5px solid ${s.border}`,
        color: s.color,
        padding: '10px 14px',
        borderRadius: 8,
        fontFamily: FONT_MONO,
        fontSize: 11,
        whiteSpace: 'pre-wrap' as const,
        width: `${widthCh}ch`,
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
          nodes={result ? toFlowNodes(result, t) : []}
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
