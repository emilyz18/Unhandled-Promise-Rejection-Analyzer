import {
  ReactFlow,
  Background,
  Controls,
  type Node,
  type Edge,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type {AnalysisResult} from '../../types.ts';

const mockResult: AnalysisResult = {
  nodes: [
    // ── Tier 1 ──────────────────────────────────────────────
    {
      id: 'main',
      functionName: 'main',
      filePath: 'example.ts',
      lineRange: [44, 58],
      promiseState: 'neutral',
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
      pathConditions: {resolve: ['id > 0'], reject: ['id <= 0']},
      position: {x: 0, y: 360},
    },
    {
      id: 'call_fetchPerms_reqId',
      functionName: 'fetchPermissions(requester.id)',
      filePath: 'example.ts',
      lineRange: [38, 38],
      promiseState: 'unhandled',
      pathConditions: {resolve: ['userId <= 1000'], reject: ['userId > 1000']},
      position: {x: 220, y: 360},
    },
    {
      id: 'call_saveAuditLog_self',
      functionName: 'saveAuditLog("self-action")',
      filePath: 'example.ts',
      lineRange: [35, 37],
      promiseState: 'unobserved',
      ifCondition: 'if requesterId === targetId',
      pathConditions: {resolve: ['!!action'], reject: ['!action']},
      position: {x: 440, y: 360},
    },

// ── Tier 3 col 2 — loadUserProfile(7) children ──────────
    {
      id: 'call_fetchUser_7',
      functionName: 'fetchUser(7)',
      filePath: 'example.ts',
      lineRange: [19, 19],
      promiseState: 'unhandled',  // was 'unobserved'
      pathConditions: {resolve: ['id > 0'], reject: ['id <= 0']},
      position: {x: 660, y: 360},
    },
    {
      id: 'call_fetchPerms_2',
      functionName: 'fetchPermissions(user.id)',
      filePath: 'example.ts',
      lineRange: [20, 20],
      promiseState: 'unhandled',  // was 'unobserved'
      pathConditions: {resolve: ['userId <= 1000'], reject: ['userId > 1000']},
      position: {x: 880, y: 360},
    },

    // ── Tier 3 col 3 — notifyUser children ──────────────────
    {
      id: 'call_fetchUser_B',
      functionName: 'fetchUser(userId) #B',
      filePath: 'example.ts',
      lineRange: [46, 46],
      promiseState: 'unhandled',
      pathConditions: {resolve: ['id > 0'], reject: ['id <= 0']},
      position: {x: 1060, y: 360},
    },
    {
      id: 'call_fetchPerms_3',
      functionName: 'fetchPermissions(userId)',
      filePath: 'example.ts',
      lineRange: [49, 49],
      promiseState: 'unobserved',
      pathConditions: {resolve: ['userId <= 1000'], reject: ['userId > 1000']},
      position: {x: 1280, y: 360},
    },

    // ── Tier 4 — shared outcome nodes (one per unique outcome) ─
    // fetchUser can throw — shared by targetId, #7, #B
    {
      id: 'outcome_fetchUser_throw',
      functionName: 'throw Error',
      filePath: 'example.ts',
      lineRange: [4, 4],
      promiseState: 'reject',
      pathConditions: {resolve: [], reject: ['id <= 0']},
      position: {x: 440, y: 580},
    },

    // fetchPerms can throw — shared by reqId, #2, #3
    {
      id: 'outcome_fetchPerms_throw',
      functionName: 'throw Error',
      filePath: 'example.ts',
      lineRange: [9, 9],
      promiseState: 'reject',
      pathConditions: {resolve: [], reject: ['userId > 1000']},
      position: {x: 770, y: 580},
    },

    // saveAuditLog reject — unique to saveAuditLog
    {
      id: 'outcome_saveAudit_reject',
      functionName: 'reject(err)',
      filePath: 'example.ts',
      lineRange: [15, 15],
      promiseState: 'reject',
      pathConditions: {resolve: [], reject: ['!action']},
      position: {x: 330, y: 580},
    },
  ],

  edges: [
    // ── main → tier 2 ────────────────────────────────────────
    {id: 'e_main_auth',   source: 'main', target: 'call_authorizeAction'},
    {id: 'e_main_lup7',   source: 'main', target: 'call_loadUserProfile_7'},
    {id: 'e_main_notify', source: 'main', target: 'call_notifyUser'},

    // ── authorizeAction → tier 3 ─────────────────────────────
    {id: 'e_auth_fu_tgt', source: 'call_authorizeAction', target: 'call_fetchUser_targetId'},
    {id: 'e_auth_fp_req', source: 'call_authorizeAction', target: 'call_fetchPerms_reqId'},
    {id: 'e_auth_sal',    source: 'call_authorizeAction', target: 'call_saveAuditLog_self'},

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

    // ── saveAuditLog → its own two outcomes ───────────────────
    {id: 'e_sal_rej', source: 'call_saveAuditLog_self', target: 'outcome_saveAudit_reject'},
  ],
};

// ── Styling ──────────────────────────────────────────────────────────────────

type StateStyle = {background: string; border: string; color: string};

const stateStyles: Record<string, StateStyle> = {
  neutral:          {background: '#f9fafb', border: '#9ca3af', color: '#111827'},
  handled:          {background: '#9FE1CB', border: '#0F6E56', color: '#04342C'},
  handled_propagated: {background: '#E1F5EE', border: '#0F6E56', color: '#085041'},
  unhandled:        {background: '#FCEBEB', border: '#A32D2D', color: '#501313'},
  unobserved:       {background: '#FAEEDA', border: '#BA7517', color: '#412402'},
  resolve:          {background: '#E1F5EE', border: '#0F6E56', color: '#085041'},
  reject:           {background: '#FCEBEB', border: '#A32D2D', color: '#501313'},
};

const edgeColors: Record<string, string> = {
  unhandled:  '#A32D2D',
  unobserved: '#BA7517',
  neutral:    '#9ca3af',
  resolve:    '#0F6E56',
  reject:     '#A32D2D',
};

// ── Converters ───────────────────────────────────────────────────────────────

function toFlowNodes(result: AnalysisResult): Node[] {
  return result.nodes.map(n => {
    const s = stateStyles[n.promiseState] ?? stateStyles.neutral;

    // Build label: name + state + optional ifCondition + conditions
    const lines: string[] = [n.functionName, `[${n.promiseState}]`];
    if (n.ifCondition) lines.push(n.ifCondition);
    if (n.pathConditions.resolve.length)
      lines.push(`resolve: ${n.pathConditions.resolve.join(', ')}`);
    if (n.pathConditions.reject.length)
      lines.push(`reject: ${n.pathConditions.reject.join(', ')}`);

    return {
      id: n.id,
      position: n.position,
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
        width: 180,
        lineHeight: 1.5,
      },
    };
  });
}

function toFlowEdges(result: AnalysisResult): Edge[] {
  return result.edges.map(e => {
    // Outcome edges (no label) are thinner and muted
    const isOutcome = e.id.startsWith('e_col') && !e.label;
    // Color call edges by source node's promiseState
    const sourceNode = mockResult.nodes.find(n => n.id === e.source);
    const color = sourceNode
      ? (edgeColors[sourceNode.promiseState] ?? '#9ca3af')
      : '#9ca3af';

    return {
      id: e.id,
      source: e.source,
      target: e.target,
      label: e.label ?? '',
      markerEnd: {type: 'arrowclosed' as const, color},
      style: {
        stroke: isOutcome ? '#d1d5db' : color,
        strokeWidth: isOutcome ? 1 : 1.5,
      },
      labelStyle: {fontSize: 10, fill: '#6b7280'},
      labelBgStyle: {fill: '#ffffff', fillOpacity: 0.85},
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
        <Background color="#f0f0f0" gap={20}/>
        <Controls />
      </ReactFlow>
    </div>
  );
}