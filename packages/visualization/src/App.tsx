import {
  ReactFlow,
  Background,
  Controls,
  type Node,
  type Edge,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type {AnalysisResult} from '../../types.ts';

// Hardcoded graph to match example.ts and the provided diagram
const mockResult: AnalysisResult = {
  nodes: [
    {
      id: 'main',
      functionName: 'main',
      filePath: 'example.ts',
      lineRange: [81, 120],
      promiseState: 'entry',
      pathConditions: { resolve: [], reject: [] },
    },
    // Level 1: Direct calls from main
    {
      id: 'loadUserProfile_42',
      functionName: 'loadUserProfile',
      filePath: 'example.ts',
      lineRange: [22, 28],
      promiseState: 'handled',
      pathConditions: { resolve: ['42'], reject: [] },
    },
    {
      id: 'authorizeAction',
      functionName: 'authorizeAction(1,-5,"write")',
      filePath: 'example.ts',
      lineRange: [30, 56],
      promiseState: 'unhandled',
      pathConditions: { resolve: [], reject: ['no try/catch'] },
    },
    {
      id: 'loadUserProfile_7',
      functionName: 'loadUserProfile',
      filePath: 'example.ts',
      lineRange: [22, 28],
      promiseState: 'unobserved',
      pathConditions: { resolve: ['7'], reject: [] },
    },
    {
      id: 'notifyUser',
      functionName: 'notifyUser',
      filePath: 'example.ts',
      lineRange: [58, 77],
      promiseState: 'handled_prop',
      pathConditions: { resolve: ['1, "..."'], reject: [] },
    },
    // Level 2: Called from loadUserProfile(42)
    {
      id: 'fetchUser_42',
      functionName: 'fetchUser(42)',
      filePath: 'example.ts',
      lineRange: [5, 9],
      promiseState: 'handled_prop',
      pathConditions: { resolve: ['id > 0'], reject: ['id <= 0'] },
    },
    {
      id: 'fetchPerms_1',
      functionName: 'fetchPerms #1',
      filePath: 'example.ts',
      lineRange: [11, 15],
      promiseState: 'handled_prop',
      pathConditions: { resolve: ['userId <= 1000'], reject: ['userId > 1000'] },
    },
    // Level 2: Called from authorizeAction
    {
      id: 'fetchUser_req',
      functionName: 'fetchUser',
      filePath: 'example.ts',
      lineRange: [5, 9],
      promiseState: 'handled',
      pathConditions: { resolve: ['(requesterId)'], reject: [] },
    },
    {
      id: 'fetchUser_target',
      functionName: 'fetchUser',
      filePath: 'example.ts',
      lineRange: [5, 9],
      promiseState: 'unhandled',
      pathConditions: { resolve: ['(targetId)'], reject: [] },
    },
    {
      id: 'fetchPerms_auth',
      functionName: 'fetchPerms',
      filePath: 'example.ts',
      lineRange: [11, 15],
      promiseState: 'unhandled',
      pathConditions: { resolve: ['(req.id)'], reject: [] },
    },
    {
      id: 'saveAuditLog',
      functionName: 'saveAuditLog',
      filePath: 'example.ts',
      lineRange: [17, 21],
      promiseState: 'unobserved',
      pathConditions: { resolve: [], reject: ['("self-action")'] },
    },
    // Level 2: Called from loadUserProfile(7)
    {
      id: 'fetchUser_7',
      functionName: 'fetchUser(7)',
      filePath: 'example.ts',
      lineRange: [5, 9],
      promiseState: 'unobserved',
      pathConditions: { resolve: ['id > 0'], reject: ['id <= 0'] },
    },
    {
      id: 'fetchPerms_2',
      functionName: 'fetchPerms #2',
      filePath: 'example.ts',
      lineRange: [11, 15],
      promiseState: 'unobserved',
      pathConditions: { resolve: [], reject: [] },
    },
    // Level 2: Called from notifyUser
    {
      id: 'fetchUser_A',
      functionName: 'fetchUser #A',
      filePath: 'example.ts',
      lineRange: [5, 9],
      promiseState: 'handled',
      pathConditions: { resolve: [], reject: ['.then().catch()'] },
    },
    {
      id: 'fetchUser_B',
      functionName: 'fetchUser #B',
      filePath: 'example.ts',
      lineRange: [5, 9],
      promiseState: 'unhandled',
      pathConditions: { resolve: [], reject: ['.then() only'] },
    },
    {
      id: 'fetchPerms_3',
      functionName: 'fetchPerms #3',
      filePath: 'example.ts',
      lineRange: [11, 15],
      promiseState: 'unobserved',
      pathConditions: { resolve: [], reject: ['return ignored'] },
    },
    // Level 3: Outcome nodes
    {
      id: 'resolve_user',
      functionName: 'resolve(user)',
      filePath: 'example.ts',
      lineRange: [5, 9],
      promiseState: 'handled',
      pathConditions: { resolve: [], reject: [] },
    },
    {
      id: 'throw_error_user',
      functionName: 'throw Error',
      filePath: 'example.ts',
      lineRange: [5, 9],
      promiseState: 'unhandled',
      pathConditions: { resolve: [], reject: [] },
    },
    {
      id: 'resolve_perms',
      functionName: 'resolve(perms)',
      filePath: 'example.ts',
      lineRange: [11, 15],
      promiseState: 'handled',
      pathConditions: { resolve: [], reject: [] },
    },
    {
      id: 'throw_error_perms',
      functionName: 'throw Error',
      filePath: 'example.ts',
      lineRange: [11, 15],
      promiseState: 'unhandled',
      pathConditions: { resolve: [], reject: [] },
    },
    {
      id: 'resolve_audit',
      functionName: 'resolve()',
      filePath: 'example.ts',
      lineRange: [17, 21],
      promiseState: 'handled',
      pathConditions: { resolve: [], reject: [] },
    },
    {
      id: 'reject_audit',
      functionName: 'reject()',
      filePath: 'example.ts',
      lineRange: [17, 21],
      promiseState: 'unhandled',
      pathConditions: { resolve: [], reject: [] },
    },
  ],
  edges: [
    // main -> level 1 calls
    { id: 'main_lup42', source: 'main', target: 'loadUserProfile_42' },
    { id: 'main_auth', source: 'main', target: 'authorizeAction' },
    { id: 'main_lup7', source: 'main', target: 'loadUserProfile_7' },
    { id: 'main_notify', source: 'main', target: 'notifyUser' },
    // loadUserProfile(42) -> level 2 calls
    { id: 'lup42_fu42', source: 'loadUserProfile_42', target: 'fetchUser_42' },
    { id: 'lup42_fp1', source: 'loadUserProfile_42', target: 'fetchPerms_1' },
    // authorizeAction -> level 2 calls
    { id: 'auth_fu_req', source: 'authorizeAction', target: 'fetchUser_req' },
    { id: 'auth_fu_target', source: 'authorizeAction', target: 'fetchUser_target' },
    { id: 'auth_fp', source: 'authorizeAction', target: 'fetchPerms_auth' },
    { id: 'auth_sal', source: 'authorizeAction', target: 'saveAuditLog' },
    // loadUserProfile(7) -> level 2 calls
    { id: 'lup7_fu7', source: 'loadUserProfile_7', target: 'fetchUser_7' },
    { id: 'lup7_fp2', source: 'loadUserProfile_7', target: 'fetchPerms_2' },
    // notifyUser -> level 2 calls
    { id: 'notify_fuA', source: 'notifyUser', target: 'fetchUser_A' },
    { id: 'notify_fuB', source: 'notifyUser', target: 'fetchUser_B' },
    { id: 'notify_fp3', source: 'notifyUser', target: 'fetchPerms_3' },
    // fetchUser outcomes (condition edges)
    { id: 'fu_resolve', source: 'fetchUser_42', target: 'resolve_user', label: 'id > 0' },
    { id: 'fu_throw', source: 'fetchUser_42', target: 'throw_error_user', label: 'id <= 0' },
    // fetchPerms outcomes (condition edges)
    { id: 'fp_resolve', source: 'fetchPerms_1', target: 'resolve_perms', label: '<= 1000' },
    { id: 'fp_throw', source: 'fetchPerms_1', target: 'throw_error_perms', label: '> 1000' },
    // saveAuditLog outcomes
    { id: 'sal_resolve', source: 'saveAuditLog', target: 'resolve_audit', label: '!action' },
    { id: 'sal_reject', source: 'saveAuditLog', target: 'reject_audit', label: 'action' },
  ],
};

const stateColors: Record<string, string> = {
  handled: '#22c55e',
  handled_prop: '#86efac',
  unhandled: '#f87171',
  unobserved: '#fed7aa',
  entry: '#d1d5db',
  resolved: '#22c55e',
  rejected: '#f97316',
  unresolved: '#eab308',
};

function toFlowNodes(result: AnalysisResult): Node[] {
  const positionMap: Record<string, {x: number; y: number}> = {
    // Level 0: main
    main: {x: 1200, y: 0},
    // Level 1: direct calls from main (4 nodes, spaced 300 apart)
    loadUserProfile_42: {x: 150, y: 200},
    authorizeAction: {x: 450, y: 200},
    loadUserProfile_7: {x: 750, y: 200},
    notifyUser: {x: 1050, y: 200},
    // Level 2: all child functions (11 nodes, spaced 240 apart)
    fetchUser_42: {x: 0, y: 450},
    fetchPerms_1: {x: 240, y: 450},
    fetchUser_req: {x: 480, y: 450},
    fetchUser_target: {x: 720, y: 450},
    fetchPerms_auth: {x: 960, y: 450},
    saveAuditLog: {x: 1200, y: 450},
    fetchUser_7: {x: 1440, y: 450},
    fetchPerms_2: {x: 1680, y: 450},
    fetchUser_A: {x: 1920, y: 450},
    fetchUser_B: {x: 2160, y: 450},
    fetchPerms_3: {x: 2400, y: 450},
    // Level 3: Outcomes (6 nodes, spaced 240 apart)
    resolve_user: {x: 0, y: 700},
    throw_error_user: {x: 240, y: 700},
    resolve_perms: {x: 480, y: 700},
    throw_error_perms: {x: 720, y: 700},
    resolve_audit: {x: 960, y: 700},
    reject_audit: {x: 1200, y: 700},
  };

  return result.nodes.map(n => ({
    id: n.id,
    position: positionMap[n.id] || {x: 0, y: 0},
    data: {
      label: `${n.functionName}\n[${n.promiseState}]\n${n.filePath}:${n.lineRange[0]}-${n.lineRange[1]}`,
    },
    style: {
      background: stateColors[n.promiseState] || '#94a3b8',
      color: '#fff',
      padding: 16,
      borderRadius: 8,
      fontFamily: 'monospace',
      fontSize: 12,
      whiteSpace: 'pre-wrap' as const,
      width: 220,
    },
  }));
}

function toFlowEdges(result: AnalysisResult): Edge[] {
  return result.edges.map(e => ({
    id: e.id,
    source: e.source,
    target: e.target,
    label: e.label,
    animated: false,
    markerEnd: { type: 'arrowclosed' },
    style: {
      stroke: '#666',
      strokeDasharray: e.label ? '5,5' : '0',
      strokeWidth: 2,
    },
  }));
}

export default function App() {
  return (
    <div style={{width: '100%', height: '100%'}}>
      <ReactFlow
        nodes={toFlowNodes(mockResult)}
        edges={toFlowEdges(mockResult)}
        fitView>
        <Background />
        <Controls />
      </ReactFlow>
    </div>
  );
}
