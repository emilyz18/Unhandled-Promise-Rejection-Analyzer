import {Project, SyntaxKind, Node} from 'ts-morph';
import type {AnalysisResult, GraphNode, GraphEdge} from '../../types.ts';
import path from 'node:path';
import fs from 'node:fs';

/**
 * Walk up the .then()/.catch() chain from a call expression.
 * Returns whether the call is chained (observed) and whether
 */
function getPromiseChainInfo(call: Node): {
  isChained: boolean;
  hasErrorHandler: boolean;
} {
  let current: Node = call;
  let isChained = false;
  let hasErrorHandler = false;

  while (true) {
    const parent = current.getParent();
    if (!parent || !Node.isPropertyAccessExpression(parent)) break;

    const propName = parent.getName();
    if (propName !== 'then' && propName !== 'catch' && propName !== 'finally')
      break;

    const chainCall = parent.getParent();
    if (!chainCall || !Node.isCallExpression(chainCall)) break;

    if (propName === 'then') {
      isChained = true;
      // .then(success, error) — two-arg form handles rejections
      if (chainCall.getArguments().length >= 2) {
        hasErrorHandler = true;
      }
    } else if (propName === 'catch') {
      isChained = true;
      hasErrorHandler = true;
    }
    // .finally() continues the chain but doesn't handle rejections

    current = chainCall;
  }

  return {isChained, hasErrorHandler};
}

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

export function analyzeSource(
  code: string,
  fileName: string = 'input.ts',
): AnalysisResult {
  const project = new Project({useInMemoryFileSystem: true});
  const sourceFile = project.createSourceFile(fileName, code);

  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];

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
        const chain = getPromiseChainInfo(call);
        const isObserved = !!isAwaited || chain.isChained;

        const line = call.getStartLineNumber();
        const observation: GraphEdge['observation'] = isObserved
          ? 'observed'
          : 'unobserved';

        let handling: GraphEdge['handling'];
        if (!isObserved) {
          handling = 'n/a';
        } else if (isAwaited) {
          handling = isInsideTryBlock(parent) ? 'handled' : 'unhandled';
        } else {
          handling = chain.hasErrorHandler ? 'handled' : 'unhandled';
        }

        edges.push({
          id: `edge_${callerName}_${calleeName}_${line}`,
          source: `func_${callerName}`,
          target: `func_${calleeName}`,
          label: `L${line}: ${
            observation === 'unobserved' ? 'unobserved' : handling
          }`,
          line,
          observation,
          handling,
        } as GraphEdge);
      }
    }
  }

  return {nodes, edges};
}

export function analyzeFile(filePath: string): AnalysisResult {
  const code = fs.readFileSync(filePath, 'utf-8');
  return analyzeSource(code, path.basename(filePath));
}

// CLI entry point
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const inputPath =
    process.argv[2] ||
    path.resolve(import.meta.dirname, '..', 'src', 'fixtures', 'example.ts');
  const result = analyzeFile(path.resolve(inputPath));
  console.log(JSON.stringify(result, null, 2));
}
