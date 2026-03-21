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
    | 'unhandled'
    | 'unobserved'
    | 'neutral';
  pathConditions: {
    resolve: string[];
    reject: string[];
  };
  position?: {x: number; y: number};
  ifCondition?: string;
}

export interface GraphEdge {
  id: string;
  source: string; // node id
  target: string; // node id
  label?: string;
  line?: number;
  observation?: 'observed' | 'unobserved';
  handling?: 'handled' | 'unhandled' | 'n/a';
}

export interface AnalysisResult {
  nodes: GraphNode[];
  edges: GraphEdge[];
}
