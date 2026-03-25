import {Project, SyntaxKind, Node} from 'ts-morph';
import type {
  SymbolicValue,
  SymbolicExecutionState,
  SymbolicExecutor,
} from './types.ts';
import type {AnalysisResult, GraphNode, GraphEdge } from '../../types.ts';
import path from 'node:path';
import fs, { stat } from 'node:fs';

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
  return { ...value };
}

function symbolicVariable(name: string): SymbolicValue {
  return { kind: 'variable', value: name };
}

function symbolicLiteral(value: string | number | boolean | null | undefined): SymbolicValue {
  return { kind: 'literal', value };
}

function symbolicExpression(operator: string, operands: SymbolicValue[]): SymbolicValue {
  return { kind: 'expr', value: { operator, operands } };
}

function evaluateExpression(expr: Node, state: SymbolicExecutionState): SymbolicValue {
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
        return { kind: 'object', value: {} };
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
      return { kind: 'object', value: props };
    }
    case SyntaxKind.ArrayLiteralExpression: {
      if (!Node.isArrayLiteralExpression(expr)) {
        return { kind: 'array', value: [] };
      }
      const items = expr.getElements().map((el) => {
        if (Node.isExpression(el)) {
          return evaluateExpression(el, state);
        }
        return symbolicLiteral(undefined);
      });
      return { kind: 'array', value: items };
    }
    case SyntaxKind.PropertyAccessExpression: {
      if (!Node.isPropertyAccessExpression(expr)) {
        return symbolicVariable(expr.getText());
      }
      const objectValue = evaluateExpression((expr as any).getExpression(), state);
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
      if (objectValue.kind === 'array' && indexValue.kind === 'literal' && typeof indexValue.value === 'number') {
        const index = indexValue.value;
        return objectValue.value[index]
          ? cloneSymbolicValue(objectValue.value[index])
          : symbolicVariable(expr.getText());
      }
      if (objectValue.kind === 'object' && indexValue.kind === 'literal' && typeof indexValue.value === 'string') {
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
      const args = expr.getArguments().map(arg => evaluateExpression(arg, state));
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
  const clonedState = cloneState(state)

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
    processStatements(container.getThenStatement(), cloneState(clonedState), executor);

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
    if (Node.isBinaryExpression(expr) && expr.getOperatorToken().getText() === '=') {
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
    processStatements(container.getTryBlock(), cloneState(clonedState), executor);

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
      processStatements(catchClause.getBlock(), cloneState(clonedState), executor);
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
    clonedState.pathConditions.push(`throw:${container.getExpression()?.getText() ?? 'error'}`);
    executor.states.push(clonedState);
    return;
  }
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

  // ── Entry point detection ──────────────────────────────────────────────

  // Find top-level expression statements that call known functions (e.g. `main()`)
  let hasEntryPoint = false;
  for (const stmt of sourceFile.getStatements()) {
    if (!Node.isExpressionStatement(stmt)) continue;
    const expr = stmt.getExpression();
    if (!Node.isCallExpression(expr)) continue;

    const calleeName = expr.getExpression().getText();
    const func = funcMap.get(calleeName);
    if (!func) continue;

    const executor = symbolicExecution(func);
    const line = func.getStartLineNumber();

    hasEntryPoint = true;
    const rootId = nextId();
    const args = expr
      .getArguments()
      .map(a => a.getText())
      .join(', ');

    // Find state at this call line
    const stateAtCall = executor.states.find(s => s.line === line);
    const pathConds = stateAtCall?.pathConditions ?? [];

    nodes.push({
      id: rootId,
      functionName: args ? `${calleeName}(${args})` : `${calleeName}()`,
      baseFunctionName: getFunctionSignature(func) || calleeName,
      filePath: fileName,
      lineRange: [func.getStartLineNumber(), func.getEndLineNumber()],
      promiseState: 'neutral',
      pathConditions: pathConds,
    });

    expandFunction(rootId, func, new Set([calleeName]), pathConds);
  }

  // Fallback: if no top-level calls, use all functions as roots
  if (!hasEntryPoint) { // TODO ezhang: fix case for when entry point is caught
    for (const [name, func] of funcMap) {
      const rootId = nextId();

      const executor = symbolicExecution(func);
      const line = func.getStartLineNumber();

      // Find state at this call line
      const stateAtCall = executor.states.find(s => s.line === line);
      const pathConds = stateAtCall?.pathConditions ?? [];

      nodes.push({
        id: rootId,
        functionName: getFunctionSignature(func) || name,
        baseFunctionName: name,
        filePath: fileName,
        lineRange: [func.getStartLineNumber(), func.getEndLineNumber()],
        promiseState: 'neutral',
        pathConditions: pathConds,
      });
      expandFunction(rootId, func, new Set([name]), pathConds);
    }
  }

function symbolicExecution(func: Node): SymbolicExecutor {
  const executor: SymbolicExecutor = { states: [] };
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

  // ── Recursive tree builder ─────────────────────────────────────────────

  function expandFunction(
    parentId: string,
    func: Node,
    visited: Set<string>,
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
      const pathConds = [...parentPathConditions, ...stateAtCall?.pathConditions ?? []];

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
        lineRange: [line, line],
        promiseState,
        pathConditions: pathConds,
      });

      edges.push({
        id: `e_${parentId}_${nodeId}`,
        source: parentId,
        target: nodeId,
      });

      // Recurse into callee if not already on this path (cycle prevention)
      // Pass merged path conditions to child
      if (!visited.has(calleeName)) {
        const pathVisited = new Set(visited);
        pathVisited.add(calleeName);
        expandFunction(nodeId, calleeFunc, pathVisited, pathConds);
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
}
