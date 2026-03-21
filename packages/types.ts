export interface GraphNode {
  id: string;
  functionName: string;
  filePath: string;
  lineRange: [number, number];
  promiseState:
    | 'neutral'
    | 'unobserved'
    | 'resolved'
    | 'rejected'
    | 'unresolved'
    | 'handled'
    | 'unhandled';
  pathConditions: {
    resolve: string[];
    reject: string[];
  };

  // Optional metadata
  ifCondition?: string;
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
