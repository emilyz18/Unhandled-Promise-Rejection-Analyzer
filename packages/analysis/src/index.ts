import {Project, SyntaxKind, Node} from 'ts-morph';
import type {
  AnalysisResult,
  GraphNode,
  GraphEdge,
} from '@promise-analyzer/shared';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

function isInsideTryBlock(node: Node): boolean {
  let current = node.getParent();
  while (current) {
    if (Node.isTryStatement(current)) {
      const tryBlock = current.getTryBlock();
      if (
        node.getStart() >= tryBlock.getStart() &&
        node.getEnd() <= tryBlock.getEnd()
      ) {
        return true;
      }
    }
    current = current.getParent();
  }
  return false;
}

export function analyzeFile(filePath: string): AnalysisResult {
  const project = new Project();
  const sourceFile = project.addSourceFileAtPath(filePath);

  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const fileName = path.basename(filePath);

  // Extract all function declarations as nodes
  for (const func of sourceFile.getFunctions()) {
    const name = func.getName() || 'anonymous';
    const startLine = func.getStartLineNumber();
    const endLine = func.getEndLineNumber();
    const isAsync = func.isAsync();

    let promiseState: GraphNode['promiseState'] = 'resolved';

    if (isAsync) {
      const awaitExprs = func.getDescendantsOfKind(SyntaxKind.AwaitExpression);
      const hasThrow =
        func.getDescendantsOfKind(SyntaxKind.ThrowStatement).length > 0;

      if (awaitExprs.length > 0) {
        // Caller perspective: are all awaits inside try/catch?
        const hasUnhandledAwait = awaitExprs.some(
          expr => !isInsideTryBlock(expr),
        );
        promiseState = hasUnhandledAwait ? 'unhandled' : 'handled';
      } else if (hasThrow) {
        // Async function that can throw but has no awaits — potential rejection source
        promiseState = 'unresolved';
      }
    }

    nodes.push({
      id: `func_${name}`,
      functionName: name,
      filePath: fileName,
      lineRange: [startLine, endLine],
      promiseState,
      pathConditions: {resolve: [], reject: []},
    });
  }

  // Extract call expressions to build edges
  for (const func of sourceFile.getFunctions()) {
    const callerName = func.getName() || 'anonymous';
    for (const call of func.getDescendantsOfKind(SyntaxKind.CallExpression)) {
      const calleeName = call.getExpression().getText();
      if (nodes.some(n => n.id === `func_${calleeName}`)) {
        const parent = call.getParent();
        const isAwaited = parent && Node.isAwaitExpression(parent);
        const handled = isAwaited ? isInsideTryBlock(parent) : false;

        edges.push({
          id: `edge_${callerName}_${calleeName}_${call.getStartLineNumber()}`,
          source: `func_${callerName}`,
          target: `func_${calleeName}`,
          label: `line ${call.getStartLineNumber()} (${
            handled ? 'handled' : 'unhandled'
          })`,
        });
      }
    }
  }

  return {nodes, edges};
}

// CLI entry point
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const inputPath =
    process.argv[2] ||
    path.resolve(__dirname, '..', 'src', 'fixtures', 'simple.ts');
  const result = analyzeFile(path.resolve(inputPath));
  console.log(JSON.stringify(result, null, 2));
}
