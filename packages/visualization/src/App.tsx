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
      pathConditions: {resolve: [], reject: []},
      position: {x: 560, y: -160},
    },

    // ── Tier 1 ──────────────────────────────────────────────
    {
      id: 'main',
      functionName: 'main',
      filePath: 'example.ts',
      lineRange: [44, 58],
      promiseState: 'unhandled',           // was 'neutral'
      pathConditions: {resolve: [], reject: []},
      position: {x: 560, y: 0},
    },

    // ── Tier 2 ──────────────────────────────────────────────
    {
      id: 'call_authorizeAction',
      functionName: 'authorizeAction(1,-5,"write")',
      filePath: 'example.ts',
      lineRange: [53, 54],
      promiseState: 'unhandled',
      pathConditions: {resolve: [], reject: []},
      position: {x: 100, y: 160},
    },
    {
      id: 'call_loadUserProfile_7',
      functionName: 'loadUserProfile(7)',
      filePath: 'example.ts',
      lineRange: [57, 57],
      promiseState: 'unobserved',
      pathConditions: {resolve: [], reject: []},
      position: {x: 700, y: 160},
    },
    {
      id: 'call_notifyUser',
      functionName: 'notifyUser(1, "...")',
      filePath: 'example.ts',
      lineRange: [58, 58],
      promiseState: 'neutral',
      pathConditions: {resolve: [], reject: []},
      position: {x: 1100, y: 160},
    },

    // ── Tier 3 col 1 — authorizeAction children ─────────────
    {
      id: 'call_fetchUser_targetId',
      functionName: 'fetchUser(targetId)',
      filePath: 'example.ts',
      lineRange: [33, 33],
      promiseState: 'unhandled',
      pathConditions: {resolve: [], reject: []},
      position: {x: 0, y: 360},
    },
    {
      id: 'call_saveAuditLog_self',
      functionName: 'saveAuditLog("self-action")',
      filePath: 'example.ts',
      lineRange: [35, 37],
      promiseState: 'unobserved',
      ifCondition: 'if requesterId === targetId',
      pathConditions: {resolve: [], reject: []},
      position: {x: 220, y: 360},
    },
    {
      id: 'call_fetchPerms_reqId',
      functionName: 'fetchPermissions(requester.id)',
      filePath: 'example.ts',
      lineRange: [38, 38],
      promiseState: 'unhandled',
      pathConditions: {resolve: [], reject: []},
      position: {x: 440, y: 360},
    },

    // ── Tier 3 col 2 — loadUserProfile(7) children ──────────
    {
      id: 'call_fetchUser_7',
      functionName: 'fetchUser(7)',
      filePath: 'example.ts',
      lineRange: [19, 19],
      promiseState: 'unhandled',
      pathConditions: {resolve: [], reject: []},
      position: {x: 670, y: 360},
    },
    {
      id: 'call_fetchPerms_2',
      functionName: 'fetchPermissions(user.id)',
      filePath: 'example.ts',
      lineRange: [20, 20],
      promiseState: 'unhandled',
      pathConditions: {resolve: [], reject: []},
      position: {x: 880, y: 360},
    },

    // ── Tier 3 col 3 — notifyUser children ──────────────────
    {
      id: 'call_fetchUser_B',
      functionName: 'fetchUser(userId) #B',
      filePath: 'example.ts',
      lineRange: [46, 46],
      promiseState: 'unhandled',
      pathConditions: {resolve: [], reject: []},
      position: {x: 1080, y: 360},
    },
    {
      id: 'call_fetchPerms_3',
      functionName: 'fetchPermissions(userId)',
      filePath: 'example.ts',
      lineRange: [49, 49],
      promiseState: 'unobserved',
      pathConditions: {resolve: [], reject: []},
      position: {x: 1280, y: 360},
    },

    // ── Tier 4 — shared outcome nodes ───────────────────────
    {
      id: 'outcome_fetchUser_throw',
      functionName: 'throw Error',
      filePath: 'example.ts',
      lineRange: [4, 4],
      promiseState: 'rejected',
      pathConditions: {resolve: [], reject: ['id <= 0']},
      position: {x: 440, y: 580},
    },
    {
      id: 'outcome_fetchPerms_throw',
      functionName: 'throw Error',
      filePath: 'example.ts',
      lineRange: [9, 9],
      promiseState: 'rejected',
      pathConditions: {resolve: [], reject: ['userId > 1000']},
      position: {x: 770, y: 580},
    },
    {
      id: 'outcome_saveAudit_reject',
      functionName: 'reject(err)',
      filePath: 'example.ts',
      lineRange: [15, 15],
      promiseState: 'rejected',
      pathConditions: {resolve: [], reject: ['!action']},
      position: {x: 220, y: 580},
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

function toFlowNodes(result: AnalysisResult): Node[] {
  return result.nodes.map(n => {
    const s = stateStyles[n.promiseState] ?? stateStyles.neutral;

    const lines: string[] = [n.functionName];
    if (n.ifCondition) lines.push(n.ifCondition);
    if (n.pathConditions.resolve.length)
      lines.push(`resolve: ${n.pathConditions.resolve.join(', ')}`);
    if (n.pathConditions.reject.length)
      lines.push(`reject: ${n.pathConditions.reject.join(', ')}`);

    const maxLineChars = Math.max(...lines.map(l => l.length));
    const widthCh = Math.max(maxLineChars + 4, 18);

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
        fontFamily: 'monospace',
        fontSize: 11,
        whiteSpace: 'pre-wrap' as const,
        width: `${widthCh}ch`,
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
        nodes={toFlowNodes(mockResult)}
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