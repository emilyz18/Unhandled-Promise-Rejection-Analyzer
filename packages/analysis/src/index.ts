import {Project, SyntaxKind, Node} from 'ts-morph';
import type {
  SymbolicValue,
  SymbolicExecutionState,
  SymbolicExecutor,
} from './types.ts';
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

/** Filter out control flow markers (try, catch, finally, throw:) from path conditions */
function filterControlFlowConditions(conditions: string[]): string[] {
  return conditions.filter(
    pc =>
      !pc.startsWith('try') &&
      !pc.startsWith('catch') &&
      !pc.startsWith('finally') &&
      !pc.startsWith('throw:'),
  );
}
function cloneSymbolicValue(value: SymbolicValue): SymbolicValue {
  if (value.kind === 'object') {
    return {
      kind: 'object',
      value: Object.fromEntries(
        Object.entries(value.value).map(([k, v]) => [k, cloneSymbolicValue(v)]),
      ),
    };
  }

  if (value.kind === 'array') {
    return {
      kind: 'array',
      value: value.value.map(cloneSymbolicValue),
    };
  }

  if (value.kind === 'expr') {
    return {
      kind: 'expr',
      value: {
        operator: value.value.operator,
        operands: value.value.operands.map(cloneSymbolicValue),
      },
    };
  }

  // literal and variable clone directly
  return {...value};
}

function symbolicVariable(name: string): SymbolicValue {
  return {kind: 'variable', value: name};
}

function symbolicLiteral(
  value: string | number | boolean | null | undefined,
): SymbolicValue {
  return {kind: 'literal', value};
}

function symbolicExpression(
  operator: string,
  operands: SymbolicValue[],
): SymbolicValue {
  return {kind: 'expr', value: {operator, operands}};
}

function evaluateExpression(
  expr: Node,
  state: SymbolicExecutionState,
): SymbolicValue {
  switch (expr.getKind()) {
    case SyntaxKind.StringLiteral:
      return symbolicLiteral(expr.getText().slice(1, -1));
    case SyntaxKind.NumericLiteral:
      return symbolicLiteral(Number(expr.getText()));
    case SyntaxKind.TrueKeyword:
      return symbolicLiteral(true);
    case SyntaxKind.FalseKeyword:
      return symbolicLiteral(false);
    case SyntaxKind.NullKeyword:
      return symbolicLiteral(null);
    case SyntaxKind.UndefinedKeyword:
      return symbolicLiteral(undefined);
    case SyntaxKind.ObjectLiteralExpression: {
      if (!Node.isObjectLiteralExpression(expr)) {
        return {kind: 'object', value: {}};
      }
      const props: Record<string, SymbolicValue> = {};
      for (const p of expr.getProperties()) {
        if (Node.isPropertyAssignment(p)) {
          const key = p.getName();
          const valueNode = p.getInitializer();
          props[key] = valueNode
            ? evaluateExpression(valueNode, state)
            : symbolicVariable(key);
        } else if (Node.isShorthandPropertyAssignment(p)) {
          const key = p.getName();
          props[key] = state.state.get(key) ?? symbolicVariable(key);
        }
      }
      return {kind: 'object', value: props};
    }
    case SyntaxKind.ArrayLiteralExpression: {
      if (!Node.isArrayLiteralExpression(expr)) {
        return {kind: 'array', value: []};
      }
      const items = expr.getElements().map(el => {
        if (Node.isExpression(el)) {
          return evaluateExpression(el, state);
        }
        return symbolicLiteral(undefined);
      });
      return {kind: 'array', value: items};
    }
    case SyntaxKind.PropertyAccessExpression: {
      if (!Node.isPropertyAccessExpression(expr)) {
        return symbolicVariable(expr.getText());
      }
      const objectValue = evaluateExpression(
        (expr as any).getExpression(),
        state,
      );
      const propName = expr.getName();
      if (objectValue.kind === 'object' && propName in objectValue.value) {
        return cloneSymbolicValue(objectValue.value[propName]);
      }
      return symbolicVariable(expr.getText());
    }
    case SyntaxKind.ElementAccessExpression: {
      if (!Node.isElementAccessExpression(expr)) {
        return symbolicVariable(expr.getText());
      }
      const objectValue = evaluateExpression(expr.getExpression(), state);
      const indexExpr = expr.getArgumentExpression();
      if (!indexExpr) {
        return symbolicVariable(expr.getText());
      }
      const indexValue = evaluateExpression(indexExpr, state);
      if (
        objectValue.kind === 'array' &&
        indexValue.kind === 'literal' &&
        typeof indexValue.value === 'number'
      ) {
        const index = indexValue.value;
        return objectValue.value[index]
          ? cloneSymbolicValue(objectValue.value[index])
          : symbolicVariable(expr.getText());
      }
      if (
        objectValue.kind === 'object' &&
        indexValue.kind === 'literal' &&
        typeof indexValue.value === 'string'
      ) {
        const key = String(indexValue.value);
        return objectValue.value[key]
          ? cloneSymbolicValue(objectValue.value[key])
          : symbolicVariable(expr.getText());
      }
      return symbolicVariable(expr.getText());
    }
    case SyntaxKind.Identifier: {
      const name = expr.getText();
      const found = state.state.get(name);
      return found ? cloneSymbolicValue(found) : symbolicVariable(name);
    }
    case SyntaxKind.AwaitExpression: {
      if (!Node.isAwaitExpression(expr)) {
        return symbolicVariable(expr.getText());
      }
      const funcName = expr.getExpression().getText();
      const inner = evaluateExpression(expr.getExpression(), state);
      return symbolicExpression(`await ${funcName}`, [inner]);
    }
    case SyntaxKind.ArrowFunction: {
      if (!Node.isArrowFunction(expr)) {
        return symbolicVariable(expr.getText());
      }
      const inner = evaluateExpression(expr.getBody(), state);
      return symbolicExpression(`anonymous ()`, [inner]);
    }
    case SyntaxKind.CallExpression: {
      if (!Node.isCallExpression(expr)) {
        return symbolicVariable(expr.getText());
      }
      const funcName = expr.getExpression().getText();
      const args = expr
        .getArguments()
        .map(arg => evaluateExpression(arg, state));
      return symbolicExpression(funcName, args);
    }
    case SyntaxKind.BinaryExpression: {
      if (!Node.isBinaryExpression(expr)) {
        return symbolicVariable(expr.getText());
      }
      const left = evaluateExpression(expr.getLeft(), state);
      const right = evaluateExpression(expr.getRight(), state);
      const operator = expr.getOperatorToken().getText();
      return symbolicExpression(operator, [left, right]);
    }
    default:
      return symbolicVariable(expr.getText());
  }
}

function cloneState(state: SymbolicExecutionState): SymbolicExecutionState {
  const copied = new Map<string, SymbolicValue>();
  for (const [k, v] of state.state.entries()) {
    copied.set(k, cloneSymbolicValue(v));
  }
  return {
    line: state.line,
    state: copied,
    pathConditions: [...state.pathConditions],
  };
}

function processStatements(
  container: Node | undefined,
  state: SymbolicExecutionState,
  executor: SymbolicExecutor,
): void {
  // Empty lines
  if (!container) return;

  // Create copy of state for this statement to avoid mutating parent paths when branching
  const clonedState = cloneState(state);

  // Update line number for current statement
  clonedState.line = container.getStartLineNumber();

  if (Node.isBlock(container)) {
    for (const stmt of container.getStatements()) {
      executor.states.push(clonedState);
      processStatements(stmt, cloneState(clonedState), executor);
    }
    return;
  }

  if (Node.isIfStatement(container)) {
    const condText = container.getExpression().getText();
    clonedState.pathConditions.push(`(${condText})`);
    executor.states.push(clonedState);
    processStatements(
      container.getThenStatement(),
      cloneState(clonedState),
      executor,
    );

    const elseStmt = container.getElseStatement();
    if (elseStmt) {
      clonedState.pathConditions.push(`!(${condText})`);
      executor.states.push(clonedState);
      processStatements(elseStmt, cloneState(clonedState), executor);
    }
    return;
  }

  if (Node.isVariableStatement(container)) {
    for (const decl of container.getDeclarationList().getDeclarations()) {
      const name = decl.getName();
      const init = decl.getInitializer();
      clonedState.state.set(
        name,
        init ? evaluateExpression(init, clonedState) : symbolicVariable(name),
      );
    }
    executor.states.push(clonedState);
    return;
  }

  if (Node.isExpressionStatement(container)) {
    const expr = container.getExpression();
    if (
      Node.isBinaryExpression(expr) &&
      expr.getOperatorToken().getText() === '='
    ) {
      const left = expr.getLeft();
      if (Node.isIdentifier(left)) {
        const name = left.getText();
        const rightValue = evaluateExpression(expr.getRight(), clonedState);
        clonedState.state.set(name, rightValue);
        executor.states.push(clonedState);
      }
    } else if (Node.isAwaitExpression(expr)) {
      const awaited = evaluateExpression(expr, clonedState);
      clonedState.state.set(`__await_${clonedState.line}`, awaited);
      executor.states.push(clonedState);
    } else if (Node.isCallExpression(expr)) {
      // Handle function calls in expressions
      const callValue = evaluateExpression(expr, clonedState);
      clonedState.state.set(`__call_${clonedState.line}`, callValue);
      // Function calls might have side effects, so we track the state
      executor.states.push(clonedState);
    } else if (Node.isArrowFunction(expr)) {
      const callValue = evaluateExpression(expr, clonedState);
      clonedState.state.set(`__anonymous_${clonedState.line}`, callValue);
      // Function calls might have side effects, so we track the state
      executor.states.push(clonedState);
    }
    return;
  }

  if (Node.isFunctionDeclaration(container)) {
    const funcName = container.getName();
    if (funcName) {
      // Add function to symbolic state as a variable (could be enhanced to store function signature)
      clonedState.state.set(funcName, symbolicVariable(funcName));
      executor.states.push(clonedState);
    }
    return;
  }

  if (Node.isTryStatement(container)) {
    // Process try block
    clonedState.pathConditions.push('try');
    processStatements(
      container.getTryBlock(),
      cloneState(clonedState),
      executor,
    );

    // Process catch clause if present
    const catchClause = container.getCatchClause();
    if (catchClause) {
      clonedState.pathConditions.push('catch');
      // Add caught exception variable if present
      const variableDecl = catchClause.getVariableDeclaration();
      if (variableDecl) {
        const varName = variableDecl.getName();
        clonedState.state.set(varName, symbolicVariable('error'));
      }
      processStatements(
        catchClause.getBlock(),
        cloneState(clonedState),
        executor,
      );
    }

    // Process finally block if present
    const finallyBlock = container.getFinallyBlock();
    if (finallyBlock) {
      clonedState.pathConditions.push('finally');
      processStatements(finallyBlock, cloneState(clonedState), executor);
    }
    return;
  }

  if (Node.isThrowStatement(container)) {
    // Track throw statements in path conditions
    clonedState.pathConditions.push(
      `throw:${container.getExpression()?.getText() ?? 'error'}`,
    );
    executor.states.push(clonedState);
    return;
  }
}

/** Extract the condition from an if statement that contains a rejection statement */
function extractIfConditionForRejection(rejectionNode: Node): string | null {
  let current: Node | undefined = rejectionNode;

  // Walk up the tree to find the parent IfStatement
  while (current) {
    const parent = current.getParent();
    if (!parent) break;

    // Check if parent is an IfStatement
    if (Node.isIfStatement(parent)) {
      const condition = parent.getExpression();
      if (condition) {
        return condition.getText();
      }
      // Found the if statement, stop searching
      return null;
    }

    // Check if the parent is a Block and its parent is an IfStatement (for nested blocks)
    if (Node.isBlock(parent)) {
      const blockParent = parent.getParent();
      if (blockParent && Node.isIfStatement(blockParent)) {
        const condition = blockParent.getExpression();
        if (condition) {
          return condition.getText();
        }
        return null;
      }
    }

    current = parent;
  }

  return null;
}

/** Detect rejection/throw points in a function and return info about them. */
function detectRejectionInfo(func: Node): {
  hasRejection: boolean;
  rejectionType: 'throw' | 'reject' | 'both';
  firstRejectionLine: number;
  rejectionPathConditions: string[];
} {
  let hasThrow = false;
  let hasReject = false;
  let firstRejectionLine = 0;
  let rejectionPathConditions: string[] = [];

  // Run symbolic execution to capture path conditions leading to rejection
  const executor = symbolicExecution(func);

  // Check for throw statements (only direct throws, not in nested functions)
  const throws = func.getDescendantsOfKind(SyntaxKind.ThrowStatement);
  for (const throwStmt of throws) {
    if (!isInNestedFunction(throwStmt, func)) {
      hasThrow = true;
      const throwLine = throwStmt.getStartLineNumber();
      if (!firstRejectionLine) {
        firstRejectionLine = throwLine;
        // Try to extract condition from parent if statement
        const ifCondition = extractIfConditionForRejection(throwStmt);
        if (ifCondition) {
          rejectionPathConditions = [ifCondition];
        } else {
          // Fall back to symbolic execution
          let bestState = executor.states[0];
          let bestLineDiff = Math.abs((bestState?.line ?? 0) - throwLine);
          for (const state of executor.states) {
            const lineDiff = Math.abs((state.line ?? 0) - throwLine);
            if (lineDiff < bestLineDiff) {
              bestState = state;
              bestLineDiff = lineDiff;
            }
          }
          if (bestState) {
            rejectionPathConditions = filterControlFlowConditions(
              bestState.pathConditions,
            );
          }
        }
      }
    }
  }

  // Check for reject() calls in Promise constructor
  const newPromises = func
    .getDescendantsOfKind(SyntaxKind.NewExpression)
    .filter(n => n.getExpression().getText() === 'Promise');
  for (const newPromise of newPromises) {
    const args = newPromise.getArguments();
    if (args.length > 0) {
      const callback = args[0];
      // Look for reject() calls in the callback
      const rejectCalls = callback
        .getDescendantsOfKind(SyntaxKind.CallExpression)
        .filter(call => {
          const expr = call.getExpression();
          return expr.getText() === 'reject';
        });
      if (rejectCalls.length > 0) {
        hasReject = true;
        const rejectCall = rejectCalls[0];
        const rejectLine = rejectCall.getStartLineNumber();
        if (!firstRejectionLine) {
          firstRejectionLine = rejectLine;
          // Try to extract condition from parent if statement
          const ifCondition = extractIfConditionForRejection(rejectCall);
          if (ifCondition) {
            rejectionPathConditions = [ifCondition];
          } else {
            // Fall back to symbolic execution
            let bestState = executor.states[0];
            let bestLineDiff = Math.abs((bestState?.line ?? 0) - rejectLine);
            for (const state of executor.states) {
              const lineDiff = Math.abs((state.line ?? 0) - rejectLine);
              if (lineDiff < bestLineDiff) {
                bestState = state;
                bestLineDiff = lineDiff;
              }
            }
            if (bestState) {
              rejectionPathConditions = filterControlFlowConditions(
                bestState.pathConditions,
              );
            }
          }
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
    rejectionPathConditions,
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

function symbolicExecution(func: Node): SymbolicExecutor {
  const executor: SymbolicExecutor = {states: []};
  if (!Node.isFunctionDeclaration(func)) return executor;

  const state: SymbolicExecutionState = {
    line: func.getStartLineNumber(),
    state: new Map(),
    pathConditions: [],
  };

  for (const param of func.getParameters()) {
    const name = param.getName();
    state.state.set(name, symbolicVariable(name));
  }

  executor.states.push(cloneState(state));

  const body = func.getBody();
  if (body && Node.isBlock(body)) {
    processStatements(body, state, executor);
  }

  return executor;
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

  const rejectionInfoByFunc = new Map<
    string,
    ReturnType<typeof detectRejectionInfo>
  >();

  for (const [funcName, func] of funcMap) {
    const rejectionInfo = detectRejectionInfo(func);
    rejectionInfoByFunc.set(funcName, rejectionInfo);
  }

  // ── Map to track rejection nodes per tree ──────────────────────────────
  // Key: `${rootId}_${functionName}`, Value: rejection node ID
  const rejectionNodesByTree = new Map<string, string>();

  // Helper to get rejection label from rejection type
  function getRejectionLabel(
    rejectionType: 'throw' | 'reject' | 'both',
  ): string {
    if (rejectionType === 'throw') return 'throw Error';
    if (rejectionType === 'reject') return 'reject(err)';
    return 'throw / reject';
  }

  // Helper to create rejection node for a function in a specific tree
  function createRejectionNodeForRoot(
    rootId: string,
    funcName: string,
    rejectionInfo: ReturnType<typeof detectRejectionInfo>,
  ) {
    const rejectionNodeId = `outcome_${rootId}_${funcName}`;
    const treeKey = `${rootId}_${funcName}`;

    nodes.push({
      id: rejectionNodeId,
      functionName: getRejectionLabel(rejectionInfo.rejectionType),
      baseFunctionName: `${funcName}_rejection`,
      filePath: fileName,
      callLine: rejectionInfo.firstRejectionLine,
      promiseState: 'rejected',
      pathConditions: rejectionInfo.rejectionPathConditions,
    });

    edges.push({
      id: `e_${rootId}_${rejectionNodeId}`,
      source: rootId,
      target: rejectionNodeId,
    });

    rejectionNodesByTree.set(treeKey, rejectionNodeId);
  }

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
    const executor = symbolicExecution(func);
    const line = func.getStartLineNumber();

    const rootId = nextId();
    const args = expr
      .getArguments()
      .map(a => a.getText())
      .join(', ');

    // Find state at this call line
    const stateAtCall = executor.states.find(s => s.line === line);
    const pathConds = filterControlFlowConditions(
      stateAtCall?.pathConditions ?? [],
    );

    nodes.push({
      id: rootId,
      functionName: args ? `${calleeName}(${args})` : `${calleeName}()`,
      baseFunctionName: getFunctionSignature(func) || calleeName,
      filePath: fileName,
      callLine: expr.getStartLineNumber(),
      promiseState: 'synchronous',
      pathConditions: {resolve: [], reject: []},
      isEntryPoint: true,
    });

    const rootRejectionInfo = rejectionInfoByFunc.get(calleeName);
    if (rootRejectionInfo && rootRejectionInfo.hasRejection) {
      createRejectionNodeForRoot(rootId, calleeName, rootRejectionInfo);
    }

    expandFunction(rootId, func, new Set([calleeName]), rootId, pathConds);
  }

  // Create root nodes for functions that are not entry points.
  // This allows viewing each function independently in "All Functions" mode.
  for (const [name, func] of funcMap) {
    if (entryPoints.has(name)) continue; // Skip entry points, already added above

    const rootId = nextId();

    const executor = symbolicExecution(func);
    const line = func.getStartLineNumber();

    const stateAtCall = executor.states.find(s => s.line === line);
    const pathConds = filterControlFlowConditions(
      stateAtCall?.pathConditions ?? [],
    );

    nodes.push({
      id: rootId,
      functionName: getFunctionSignature(func) || name,
      baseFunctionName: getFunctionSignature(func) || name,
      filePath: fileName,
      callLine: line,
      promiseState: 'synchronous',
      pathConditions: pathConds,
    });

    const rootRejectionInfo = rejectionInfoByFunc.get(name);
    if (rootRejectionInfo && rootRejectionInfo.hasRejection) {
      createRejectionNodeForRoot(rootId, name, rootRejectionInfo);
    }

    expandFunction(rootId, func, new Set([name]), rootId, pathConds);
  }

  // ── Recursive tree builder ─────────────────────────────────────────────

  function expandFunction(
    parentId: string,
    func: Node,
    visited: Set<string>,
    rootId: string,
    parentPathConditions: string[],
  ) {
    const calls = getDirectCalls(func);
    // TODO jjpzhang: ideally symbolic execution should be done once but it doesn't seem to work rn, need to think more on this
    const executor = symbolicExecution(func);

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

      // Find state at this call line
      const stateAtCall = executor.states.find(s => s.line === line);
      const pathConds = filterControlFlowConditions([
        ...parentPathConditions,
        ...(stateAtCall?.pathConditions ?? []),
      ]);

      // ── Determine promise status for this call site ──
      const callParent = call.getParent();
      const isAwaited = callParent && Node.isAwaitExpression(callParent);
      const chain = getPromiseChainInfo(call);
      const isObserved = !!isAwaited || chain.isChained;
      const isPromise = returnsPromise(calleeFunc);

      // TODO ezhang: introduce new field for conditionals??
      let promiseState: GraphNode['promiseState'];
      if (!isPromise) {
        promiseState = 'synchronous';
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
        pathConditions: pathConds,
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

          nodes.push({
            id: rejectionNodeId,
            functionName: getRejectionLabel(rejectionInfo.rejectionType),
            baseFunctionName: `${calleeName}_rejection`,
            filePath: fileName,
            callLine: rejectionInfo.firstRejectionLine,
            promiseState: 'rejected',
            pathConditions: rejectionInfo.rejectionPathConditions,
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
      // Pass merged path conditions to child
      if (!visited.has(calleeName)) {
        const pathVisited = new Set(visited);
        pathVisited.add(calleeName);
        expandFunction(nodeId, calleeFunc, pathVisited, rootId, pathConds);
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
  const inputPath = process.argv[2]
    ? path.resolve(
        import.meta.dirname,
        '..',
        'src',
        'fixtures',
        process.argv[2],
      )
    : path.resolve(import.meta.dirname, '..', 'src', 'fixtures', 'example.ts');
  const result = analyzeFile(path.resolve(inputPath));
  console.log(JSON.stringify(result, null, 2));

  // TODO ezhang: remove this when done
  const storagePath = path.resolve(import.meta.dirname, 'storage.json');
  fs.writeFileSync(storagePath, JSON.stringify({result}, null, 2), 'utf-8');
}
