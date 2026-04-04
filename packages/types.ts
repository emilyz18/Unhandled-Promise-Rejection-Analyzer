export interface GraphNode {
  id: string;
  functionName: string;
  baseFunctionName: string; // Original function name without arguments
  filePath: string;
  callLine?: number; // Line number where the function is called
  promiseState: "neutral" | "unobserved" | "rejected" | "handled" | "unhandled";
  pathConditions: string[];

  // Optional metadata
  position?: { x: number; y: number };
  ifCondition?: string;
  isEntryPoint?: boolean; // Whether this is an explicitly called entry point function
  isRejection?: boolean; // Whether this is a rejection outcome node (hidden by default, revealed on click)
}

export interface GraphEdge {
  id: string;
  source: string; // node id
  target: string; // node id
  label?: string;
  line?: number;
  observation?: "observed" | "unobserved";
  handling?: "handled" | "unhandled" | "n/a";
  isRecursive?: boolean; // Whether this edge represents a recursive call
}

export interface AnalysisResult {
  nodes: GraphNode[];
  edges: GraphEdge[];
}
