export interface GraphNode {
  id: string;
  functionName: string;
  filePath: string;
  lineRange: [number, number];
  promiseState:
    | 'resolved'
    | 'rejected'
    | 'unresolved'
    | 'handled'
    | 'unhandled';
  pathConditions: {
    resolve: string[];
    reject: string[];
  };
}

export interface GraphEdge {
  id: string;
  source: string; // node id
  target: string; // node id
  label?: string;
}

export interface AnalysisResult {
  nodes: GraphNode[];
  edges: GraphEdge[];
}
