import {Project, SyntaxKind, Node} from 'ts-morph';
import type {AnalysisResult, GraphNode, GraphEdge} from '../../types.ts';
import path from 'node:path';
import fs from 'node:fs';

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Walk up the .then()/.catch() chain from a call expression. */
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
      if (chainCall.getArguments().length >= 2) {
        hasErrorHandler = true;
      }
    } else if (propName === 'catch') {
      isChained = true;
      hasErrorHandler = true;
    }

    current = chainCall;
  }

  return {isChained, hasErrorHandler};
}

/** Check whether a node is inside a try block's body. */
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

/** Check if a function returns a Promise (async or explicit return type). */
function returnsPromise(func: Node): boolean {
  if (Node.isFunctionDeclaration(func) && func.isAsync()) return true;
  if (Node.isFunctionDeclaration(func)) {
    const rt = func.getReturnTypeNode()?.getText();
    if (rt?.includes('Promise')) return true;
  }
  // Check for `return new Promise(...)` in body
  return func
    .getDescendantsOfKind(SyntaxKind.NewExpression)
    .some(n => n.getExpression().getText() === 'Promise');
}

/**
 * Get call expressions directly in a function body.
 * Skips nested function/arrow scopes so calls inside .then() callbacks etc.
 * are not included as siblings.
 */
function getDirectCalls(container: Node): Node[] {
  const calls: Node[] = [];
  container.forEachDescendant((node, traversal) => {
    if (
      Node.isArrowFunction(node) ||
      Node.isFunctionExpression(node) ||
      Node.isFunctionDeclaration(node)
    ) {
      traversal.skip();
      return;
    }
    if (Node.isCallExpression(node)) {
      calls.push(node);
    }
  });
  return calls;
}

/** Extract function signature with parameter names (e.g., "fetchUser(id)") */
function getFunctionSignature(funcNode: Node): string {
  if (Node.isFunctionDeclaration(funcNode)) {
    const name = funcNode.getName();
    const params = funcNode.getParameters();
    const paramNames = params.map(p => p.getName()).join(', ');
    return `${name}(${paramNames})`;
  }
  return '';
}

/** Detect rejection/throw points in a function and return info about them. */
function detectRejectionInfo(func: Node): {
  hasRejection: boolean;
  rejectionType: 'throw' | 'reject' | 'both';
  firstRejectionLine: number;
} {
  let hasThrow = false;
  let hasReject = false;
  let firstRejectionLine = 0;

  // Check for throw statements (only direct throws, not in nested functions)
  const throws = func.getDescendantsOfKind(SyntaxKind.ThrowStatement);
  for (const throwStmt of throws) {
    if (!isInNestedFunction(throwStmt, func)) {
      hasThrow = true;
      if (!firstRejectionLine) {
        firstRejectionLine = throwStmt.getStartLineNumber();
      }
    }
  }

  // Check for reject() calls in Promise constructor
  const newPromises = func.getDescendantsOfKind(SyntaxKind.NewExpression).filter(n => n.getExpression().getText() === 'Promise');
  for (const newPromise of newPromises) {
    const args = newPromise.getArguments();
    if (args.length > 0) {
      const callback = args[0];
      // Look for reject() calls in the callback
      const rejectCalls = callback.getDescendantsOfKind(SyntaxKind.CallExpression).filter(call => {
        const expr = call.getExpression();
        return expr.getText() === 'reject';
      });
      if (rejectCalls.length > 0) {
        hasReject = true;
        if (!firstRejectionLine) {
          firstRejectionLine = rejectCalls[0].getStartLineNumber();
        }
      }
    }
  }

  let rejectionType: 'throw' | 'reject' | 'both' = 'throw';
  if (hasThrow && hasReject) {
    rejectionType = 'both';
  } else if (hasReject) {
    rejectionType = 'reject';
  }

  return {
    hasRejection: hasThrow || hasReject,
    rejectionType,
    firstRejectionLine,
  };
}

/** Check if a node is inside a nested function relative to the given container. */
// TODO ezhang: currently it is checking for  a function's own rejection behaviour, not any nested callbacks. We may need to update this
function isInNestedFunction(node: Node, container: Node): boolean {
  let current = node.getParent();
  while (current && current !== container) {
    if (
      Node.isFunctionDeclaration(current) ||
      Node.isFunctionExpression(current) ||
      Node.isArrowFunction(current)
    ) {
      return true;
    }
    current = current.getParent();
  }
  return false;
}

// ── Core analysis ────────────────────────────────────────────────────────────

export function analyzeSource(
  code: string,
  fileName: string = 'input.ts',
): AnalysisResult {
  const project = new Project({useInMemoryFileSystem: true});
  const sourceFile = project.createSourceFile(fileName, code);

  // Collect all function declarations by name
  const funcMap = new Map<string, Node>();
  for (const func of sourceFile.getFunctions()) {
    const name = func.getName();
    if (name) funcMap.set(name, func);
  }

  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  let counter = 0;
  const nextId = () => `n${counter++}`;

  // ── Track rejection info for all functions upfront ─────────────────────

  const rejectionInfoByFunc = new Map<string, ReturnType<typeof detectRejectionInfo>>();

  for (const [funcName, func] of funcMap) {
    const rejectionInfo = detectRejectionInfo(func);
    rejectionInfoByFunc.set(funcName, rejectionInfo);
  }

  // ── Map to track rejection nodes per tree ──────────────────────────────
  // Key: `${rootId}_${functionName}`, Value: rejection node ID
  const rejectionNodesByTree = new Map<string, string>();

  // ── Entry point detection ──────────────────────────────────────────────

  // Find top-level expression statements that call known functions (e.g. `main()`)
  const entryPoints = new Set<string>();

  for (const stmt of sourceFile.getStatements()) {
    if (!Node.isExpressionStatement(stmt)) continue;
    const expr = stmt.getExpression();
    if (!Node.isCallExpression(expr)) continue;

    const calleeName = expr.getExpression().getText();
    const func = funcMap.get(calleeName);
    if (!func) continue;

    entryPoints.add(calleeName);
    const rootId = nextId();
    const args = expr
      .getArguments()
      .map(a => a.getText())
      .join(', ');

    nodes.push({
      id: rootId,
      functionName: args ? `${calleeName}(${args})` : `${calleeName}()`,
      baseFunctionName: getFunctionSignature(func) || calleeName,
      filePath: fileName,
      callLine: expr.getStartLineNumber(),
      promiseState: 'neutral',
      pathConditions: {resolve: [], reject: []},
      isEntryPoint: true,
    });

    // Create rejection node for the root function itself if it has rejection behavior
    const rootRejectionInfo = rejectionInfoByFunc.get(calleeName);
    if (rootRejectionInfo && rootRejectionInfo.hasRejection) {
      const rejectionNodeId = `outcome_${rootId}_${calleeName}`;

      // Determine label based on rejection type
      let rejectionLabel = '';
      if (rootRejectionInfo.rejectionType === 'throw') {
        rejectionLabel = 'throw Error';
      } else if (rootRejectionInfo.rejectionType === 'reject') {
        rejectionLabel = 'reject(err)';
      } else {
        rejectionLabel = 'throw / reject';
      }

      nodes.push({
        id: rejectionNodeId,
        functionName: rejectionLabel,
        baseFunctionName: `${calleeName}_rejection`,
        filePath: fileName,
        callLine: rootRejectionInfo.firstRejectionLine,
        promiseState: 'rejected',
        pathConditions: {resolve: [], reject: []},
      });

      edges.push({
        id: `e_${rootId}_${rejectionNodeId}`,
        source: rootId,
        target: rejectionNodeId,
      });

      rejectionNodesByTree.set(`${rootId}_${calleeName}`, rejectionNodeId);
    }

    expandFunction(rootId, func, new Set([calleeName]), rootId);
  }
  
  // Always add root nodes for all other functions (not entry points) for "All Functions" view
  for (const [name, func] of funcMap) {
    if (!entryPoints.has(name)) {
      const rootId = nextId();
      nodes.push({
        id: rootId,
        functionName: getFunctionSignature(func) || name,
        baseFunctionName: getFunctionSignature(func) || name,
        filePath: fileName,
        promiseState: 'neutral',
        pathConditions: {resolve: [], reject: []},
      });

      // Create rejection node for the root function itself if it has rejection behavior
      const rootRejectionInfo = rejectionInfoByFunc.get(name);
      if (rootRejectionInfo && rootRejectionInfo.hasRejection) {
        const rejectionNodeId = `outcome_${rootId}_${name}`;

        // Determine label based on rejection type
        let rejectionLabel = '';
        if (rootRejectionInfo.rejectionType === 'throw') {
          rejectionLabel = 'throw Error';
        } else if (rootRejectionInfo.rejectionType === 'reject') {
          rejectionLabel = 'reject(err)';
        } else {
          rejectionLabel = 'throw / reject';
        }

        nodes.push({
          id: rejectionNodeId,
          functionName: rejectionLabel,
          baseFunctionName: `${name}_rejection`,
          filePath: fileName,
          callLine: rootRejectionInfo.firstRejectionLine,
          promiseState: 'rejected',
          pathConditions: {resolve: [], reject: []},
        });

        edges.push({
          id: `e_${rootId}_${rejectionNodeId}`,
          source: rootId,
          target: rejectionNodeId,
        });

        rejectionNodesByTree.set(`${rootId}_${name}`, rejectionNodeId);
      }

      expandFunction(rootId, func, new Set([name]), rootId);
    }
  }

  // ── Recursive tree builder ─────────────────────────────────────────────

  function expandFunction(parentId: string, func: Node, visited: Set<string>, rootId: string) {
    const calls = getDirectCalls(func);

    for (const call of calls) {
      if (!Node.isCallExpression(call)) continue;

      const calleeName = call.getExpression().getText();
      if (!funcMap.has(calleeName)) continue;

      const calleeFunc = funcMap.get(calleeName)!;
      const nodeId = nextId();
      const line = call.getStartLineNumber();
      const args = call
        .getArguments()
        .map(a => a.getText())
        .join(', ');

      // ── Determine promise status for this call site ──
      const callParent = call.getParent();
      const isAwaited = callParent && Node.isAwaitExpression(callParent);
      const chain = getPromiseChainInfo(call);
      const isObserved = !!isAwaited || chain.isChained;
      const isPromise = returnsPromise(calleeFunc);
      
      // TODO ezhang: update promiseState, perhaps seperate neutral and void, and filter for handled function calls in ui
      // TODO ezhang: introduce new field for conditionals??
      let promiseState: GraphNode['promiseState'];
      if (!isPromise) {
        promiseState = 'neutral';
      } else if (!isObserved) {
        promiseState = 'unobserved';
      } else if (isAwaited) {
        promiseState = isInsideTryBlock(callParent) ? 'handled' : 'unhandled';
      } else {
        promiseState = chain.hasErrorHandler ? 'handled' : 'unhandled';
      }

      nodes.push({
        id: nodeId,
        functionName: args ? `${calleeName}(${args})` : `${calleeName}()`,
        baseFunctionName: getFunctionSignature(calleeFunc) || calleeName,
        filePath: fileName,
        callLine: line,
        promiseState,
        pathConditions: {resolve: [], reject: []},
      });

      edges.push({
        id: `e_${parentId}_${nodeId}`,
        source: parentId,
        target: nodeId,
      });

      // Create rejection node for this function in this tree (if not already created)
      const rejectionInfo = rejectionInfoByFunc.get(calleeName);
      if (rejectionInfo && rejectionInfo.hasRejection) {
        const treeKey = `${rootId}_${calleeName}`;
        
        if (!rejectionNodesByTree.has(treeKey)) {
          const rejectionNodeId = `outcome_${rootId}_${calleeName}`;

          // Determine label based on rejection type
          let rejectionLabel = '';
          if (rejectionInfo.rejectionType === 'throw') {
            rejectionLabel = 'throw Error';
          } else if (rejectionInfo.rejectionType === 'reject') {
            rejectionLabel = 'reject(err)';
          } else {
            rejectionLabel = 'throw / reject';
          }

          nodes.push({
            id: rejectionNodeId,
            functionName: rejectionLabel,
            baseFunctionName: `${calleeName}_rejection`,
            filePath: fileName,
            callLine: rejectionInfo.firstRejectionLine,
            promiseState: 'rejected',
            pathConditions: {resolve: [], reject: []},
          });

          rejectionNodesByTree.set(treeKey, rejectionNodeId);
        }

        // Create edge from this call to the rejection node
        const rejectionNodeId = rejectionNodesByTree.get(treeKey)!;
        edges.push({
          id: `e_${nodeId}_${rejectionNodeId}`,
          source: nodeId,
          target: rejectionNodeId,
        });
      }

      // Recurse into callee if not already on this path (cycle prevention)
      if (!visited.has(calleeName)) {
        const pathVisited = new Set(visited);
        pathVisited.add(calleeName);
        expandFunction(nodeId, calleeFunc, pathVisited, rootId);
      }
    }
  }

  return {nodes, edges};
}

// ── File wrapper + CLI ───────────────────────────────────────────────────────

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

  // TODO ezhang: remove this when done
    const storagePath = path.resolve(import.meta.dirname, 'storage.json');
  fs.writeFileSync(storagePath, JSON.stringify({ result }, null, 2), 'utf-8');
}
