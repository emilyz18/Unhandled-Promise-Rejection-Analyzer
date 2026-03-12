import { Project, SyntaxKind } from "ts-morph";
import { AnalysisResult, GraphNode, GraphEdge } from "@promise-analyzer/shared";
import * as path from "path";

export function analyzeFile(filePath: string): AnalysisResult {
  const project = new Project();
  const sourceFile = project.addSourceFileAtPath(filePath);

  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const fileName = path.basename(filePath);

  // Extract all function declarations as nodes
  for (const func of sourceFile.getFunctions()) {
    const name = func.getName() || "anonymous";
    const startLine = func.getStartLineNumber();
    const endLine = func.getEndLineNumber();

    nodes.push({
      id: `func_${name}`,
      functionName: name,
      filePath: fileName,
      lineRange: [startLine, endLine],
      promiseState: "unresolved", // placeholder — real analysis comes later
      pathConditions: { resolve: [], reject: [] },
    });
  }

  // Extract call expressions to build edges
  for (const func of sourceFile.getFunctions()) {
    const callerName = func.getName() || "anonymous";
    for (const call of func.getDescendantsOfKind(SyntaxKind.CallExpression)) {
      const calleeName = call.getExpression().getText();
      if (nodes.some((n) => n.id === `func_${calleeName}`)) {
        edges.push({
          id: `edge_${callerName}_${calleeName}_${call.getStartLineNumber()}`,
          source: `func_${callerName}`,
          target: `func_${calleeName}`,
          label: `line ${call.getStartLineNumber()}`,
        });
      }
    }
  }

  return { nodes, edges };
}

// CLI entry point for testing
if (require.main === module) {
  const fixturePath = path.resolve(__dirname, "..", "src", "fixtures", "simple.ts");
  const result = analyzeFile(fixturePath);
  console.log(JSON.stringify(result, null, 2));
}
