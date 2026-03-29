/**
 * Symbolic execution for TypeScript AST.
 *
 * Walks function bodies to track variable bindings and path conditions
 * (if/else branches, loops, try/catch) at each statement. The graph builder
 * later uses these states to annotate call-graph nodes with the conditions
 * under which each call occurs.
 *
 * Loops use a single-pass approximation: the body is analyzed exactly once.
 * This is sound for promise-handling analysis because the handling status of
 * an await does not change between iterations, and it guarantees termination
 * even for infinite loops like `while (true)`.
 */

import {SyntaxKind, Node} from 'ts-morph';
import type {
  SymbolicValue,
  SymbolicExecutionState,
  SymbolicExecutor,
} from './types.ts';
import {
  symbolicVariable,
  symbolicLiteral,
  symbolicExpression,
  cloneSymbolicValue,
  cloneState,
} from './symbolic-values.ts';

// ═══════════════════════════════════════════════════════════════════════════════
// EXPRESSION EVALUATION
// ═══════════════════════════════════════════════════════════════════════════════
//
// Converts AST expression nodes into symbolic values. Literals map directly;
// compound expressions (objects, arrays, property access, etc.) delegate to
// focused helper functions below.

// ── Helpers for compound expressions ────────────────────────────────────────

function evaluateObjectLiteral(
  expr: Node & {getProperties(): Node[]},
  state: SymbolicExecutionState,
): SymbolicValue {
  const props: Record<string, SymbolicValue> = {};
  for (const p of expr.getProperties()) {
    if (Node.isPropertyAssignment(p)) {
      const key = p.getName();
      const init = p.getInitializer();
      props[key] = init
        ? evaluateExpression(init, state)
        : symbolicVariable(key);
    } else if (Node.isShorthandPropertyAssignment(p)) {
      const key = p.getName();
      props[key] = state.variables.get(key) ?? symbolicVariable(key);
    }
  }
  return {kind: 'object', value: props};
}

function evaluateArrayLiteral(
  expr: Node & {getElements(): Node[]},
  state: SymbolicExecutionState,
): SymbolicValue {
  const items = expr
    .getElements()
    .map(el =>
      Node.isExpression(el)
        ? evaluateExpression(el, state)
        : symbolicLiteral(undefined),
    );
  return {kind: 'array', value: items};
}

function evaluatePropertyAccess(
  expr: Node & {getExpression(): Node; getName(): string},
  state: SymbolicExecutionState,
): SymbolicValue {
  const obj = evaluateExpression(expr.getExpression(), state);
  const prop = expr.getName();
  if (obj.kind === 'object' && prop in obj.value) {
    return cloneSymbolicValue(obj.value[prop]);
  }
  return symbolicVariable(expr.getText());
}

function evaluateElementAccess(
  expr: Node & {
    getExpression(): Node;
    getArgumentExpression(): Node | undefined;
  },
  state: SymbolicExecutionState,
): SymbolicValue {
  const obj = evaluateExpression(expr.getExpression(), state);
  const indexExpr = expr.getArgumentExpression();
  if (!indexExpr) return symbolicVariable(expr.getText());

  const index = evaluateExpression(indexExpr, state);

  // arr[0]
  if (
    obj.kind === 'array' &&
    index.kind === 'literal' &&
    typeof index.value === 'number'
  ) {
    const item = obj.value[index.value];
    return item ? cloneSymbolicValue(item) : symbolicVariable(expr.getText());
  }

  // obj["key"]
  if (
    obj.kind === 'object' &&
    index.kind === 'literal' &&
    typeof index.value === 'string'
  ) {
    const item = obj.value[index.value];
    return item ? cloneSymbolicValue(item) : symbolicVariable(expr.getText());
  }

  return symbolicVariable(expr.getText());
}

// ── Main dispatch ───────────────────────────────────────────────────────────
//
// NOTE: Compound cases use Node.isX() type guards for TypeScript narrowing.
// The switch already matched the SyntaxKind, so these guards always pass at
// runtime — they exist solely so TypeScript allows calling node-specific
// methods like getExpression().

function evaluateExpression(
  expr: Node,
  state: SymbolicExecutionState,
): SymbolicValue {
  switch (expr.getKind()) {
    // Literals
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

    // Identifiers — look up in variable bindings
    case SyntaxKind.Identifier: {
      const name = expr.getText();
      const found = state.variables.get(name);
      return found ? cloneSymbolicValue(found) : symbolicVariable(name);
    }

    // Data structures — delegate to helpers
    case SyntaxKind.ObjectLiteralExpression:
      if (Node.isObjectLiteralExpression(expr))
        return evaluateObjectLiteral(expr, state);
      break;
    case SyntaxKind.ArrayLiteralExpression:
      if (Node.isArrayLiteralExpression(expr))
        return evaluateArrayLiteral(expr, state);
      break;
    case SyntaxKind.PropertyAccessExpression:
      if (Node.isPropertyAccessExpression(expr))
        return evaluatePropertyAccess(expr, state);
      break;
    case SyntaxKind.ElementAccessExpression:
      if (Node.isElementAccessExpression(expr))
        return evaluateElementAccess(expr, state);
      break;

    // Operators and calls
    case SyntaxKind.BinaryExpression:
      if (Node.isBinaryExpression(expr)) {
        const left = evaluateExpression(expr.getLeft(), state);
        const right = evaluateExpression(expr.getRight(), state);
        return symbolicExpression(expr.getOperatorToken().getText(), [
          left,
          right,
        ]);
      }
      break;
    case SyntaxKind.CallExpression:
      if (Node.isCallExpression(expr)) {
        const args = expr.getArguments().map(a => evaluateExpression(a, state));
        return symbolicExpression(expr.getExpression().getText(), args);
      }
      break;
    case SyntaxKind.AwaitExpression:
      if (Node.isAwaitExpression(expr)) {
        const inner = evaluateExpression(expr.getExpression(), state);
        return symbolicExpression(`await ${expr.getExpression().getText()}`, [
          inner,
        ]);
      }
      break;
    case SyntaxKind.ArrowFunction:
      if (Node.isArrowFunction(expr)) {
        const inner = evaluateExpression(expr.getBody(), state);
        return symbolicExpression('anonymous ()', [inner]);
      }
      break;
  }

  // Fallback: represent as an opaque symbolic variable
  return symbolicVariable(expr.getText());
}

// ═══════════════════════════════════════════════════════════════════════════════
// STATEMENT PROCESSING
// ═══════════════════════════════════════════════════════════════════════════════
//
// Recursively walks each statement in a function body, updating:
//   - variable bindings  (e.g., `let x = 1` adds x → literal(1))
//   - path conditions     (e.g., entering an if-then branch adds "(cond)")
//
// The executor collects a snapshot of the state at each statement so the graph
// builder can look up "what were the path conditions at line N?"

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Bind variable declarations (from let/const/var or loop initializers) into state. */
function bindVariableDeclarations(
  decls: {getName(): string; getInitializer(): Node | undefined}[],
  state: SymbolicExecutionState,
): void {
  for (const decl of decls) {
    const name = decl.getName();
    const init = decl.getInitializer();
    state.variables.set(
      name,
      init ? evaluateExpression(init, state) : symbolicVariable(name),
    );
  }
}

/**
 * Process a loop body with a single-pass approximation.
 *
 * Pushes the given path condition (e.g. "loop(while: x > 0)") onto the state,
 * then recurses into the body exactly once. This captures all promise-handling
 * patterns inside the loop while guaranteeing termination.
 */
function processLoopBody(
  state: SymbolicExecutionState,
  condition: string,
  body: Node,
  executor: SymbolicExecutor,
): void {
  state.pathConditions.push(condition);
  executor.states.push(state);
  processStatements(body, cloneState(state), executor);
}

// ── Main dispatch ───────────────────────────────────────────────────────────

function processStatements(
  container: Node | undefined,
  state: SymbolicExecutionState,
  executor: SymbolicExecutor,
): void {
  if (!container) return;

  const clonedState = cloneState(state);
  clonedState.line = container.getStartLineNumber();

  // ── Block: iterate child statements ───────────────────────────────────

  if (Node.isBlock(container)) {
    for (const stmt of container.getStatements()) {
      executor.states.push(clonedState);
      processStatements(stmt, cloneState(clonedState), executor);
    }
    return;
  }

  // ── If/else: fork into two branches, each with its own path condition ─

  if (Node.isIfStatement(container)) {
    const condText = container.getExpression().getText();

    const thenState = cloneState(clonedState);
    thenState.pathConditions.push(`(${condText})`);
    executor.states.push(thenState);
    processStatements(
      container.getThenStatement(),
      cloneState(thenState),
      executor,
    );

    const elseStmt = container.getElseStatement();
    if (elseStmt) {
      const elseState = cloneState(clonedState);
      elseState.pathConditions.push(`!(${condText})`);
      executor.states.push(elseState);
      processStatements(elseStmt, cloneState(elseState), executor);
    }
    return;
  }

  // ── Variable declarations: bind names to symbolic values ──────────────

  if (Node.isVariableStatement(container)) {
    bindVariableDeclarations(
      container.getDeclarationList().getDeclarations(),
      clonedState,
    );
    executor.states.push(clonedState);
    return;
  }

  // ── Expression statements: assignments, awaits, calls ─────────────────

  if (Node.isExpressionStatement(container)) {
    const expr = container.getExpression();

    // Assignment: x = <value>
    if (
      Node.isBinaryExpression(expr) &&
      expr.getOperatorToken().getText() === '='
    ) {
      const left = expr.getLeft();
      if (Node.isIdentifier(left)) {
        clonedState.variables.set(
          left.getText(),
          evaluateExpression(expr.getRight(), clonedState),
        );
        executor.states.push(clonedState);
      }
    }
    // Standalone await
    else if (Node.isAwaitExpression(expr)) {
      clonedState.variables.set(
        `__await_${clonedState.line}`,
        evaluateExpression(expr, clonedState),
      );
      executor.states.push(clonedState);
    }
    // Function call
    else if (Node.isCallExpression(expr)) {
      clonedState.variables.set(
        `__call_${clonedState.line}`,
        evaluateExpression(expr, clonedState),
      );
      executor.states.push(clonedState);
    }
    // Arrow function expression
    else if (Node.isArrowFunction(expr)) {
      clonedState.variables.set(
        `__anonymous_${clonedState.line}`,
        evaluateExpression(expr, clonedState),
      );
      executor.states.push(clonedState);
    }
    return;
  }

  // ── Function declarations: register the name ─────────────────────────

  if (Node.isFunctionDeclaration(container)) {
    const funcName = container.getName();
    if (funcName) {
      clonedState.variables.set(funcName, symbolicVariable(funcName));
      executor.states.push(clonedState);
    }
    return;
  }

  // ── Try/catch/finally: each block gets its own state with a marker ────

  if (Node.isTryStatement(container)) {
    const tryState = cloneState(clonedState);
    tryState.pathConditions.push('try');
    processStatements(container.getTryBlock(), tryState, executor);

    const catchClause = container.getCatchClause();
    if (catchClause) {
      const catchState = cloneState(clonedState);
      catchState.pathConditions.push('catch');
      const variableDecl = catchClause.getVariableDeclaration();
      if (variableDecl) {
        catchState.variables.set(
          variableDecl.getName(),
          symbolicVariable('error'),
        );
      }
      processStatements(catchClause.getBlock(), catchState, executor);
    }

    const finallyBlock = container.getFinallyBlock();
    if (finallyBlock) {
      const finallyState = cloneState(clonedState);
      finallyState.pathConditions.push('finally');
      processStatements(finallyBlock, finallyState, executor);
    }
    return;
  }

  // ── Loops (single-pass approximation) ─────────────────────────────────
  //
  // Each loop: optionally bind loop variables, then process the body once
  // with a descriptive path condition like "loop(for-of: items)".

  if (Node.isForStatement(container)) {
    const initializer = container.getInitializer();
    if (initializer && Node.isVariableDeclarationList(initializer)) {
      bindVariableDeclarations(initializer.getDeclarations(), clonedState);
    }
    const condText = container.getCondition()?.getText() ?? '...';
    processLoopBody(
      clonedState,
      `loop(for: ${condText})`,
      container.getStatement(),
      executor,
    );
    return;
  }

  if (Node.isWhileStatement(container)) {
    const condText = container.getExpression().getText();
    processLoopBody(
      clonedState,
      `loop(while: ${condText})`,
      container.getStatement(),
      executor,
    );
    return;
  }

  if (Node.isDoStatement(container)) {
    const condText = container.getExpression().getText();
    processLoopBody(
      clonedState,
      `loop(do-while: ${condText})`,
      container.getStatement(),
      executor,
    );
    return;
  }

  if (Node.isForInStatement(container)) {
    const initializer = container.getInitializer();
    if (Node.isVariableDeclarationList(initializer)) {
      bindVariableDeclarations(initializer.getDeclarations(), clonedState);
    }
    const exprText = container.getExpression().getText();
    processLoopBody(
      clonedState,
      `loop(for-in: ${exprText})`,
      container.getStatement(),
      executor,
    );
    return;
  }

  if (Node.isForOfStatement(container)) {
    const initializer = container.getInitializer();
    if (Node.isVariableDeclarationList(initializer)) {
      bindVariableDeclarations(initializer.getDeclarations(), clonedState);
    }
    const exprText = container.getExpression().getText();
    const kind = container.isAwaited() ? 'for-await-of' : 'for-of';
    processLoopBody(
      clonedState,
      `loop(${kind}: ${exprText})`,
      container.getStatement(),
      executor,
    );
    return;
  }

  // ── Throw: record in path conditions ──────────────────────────────────

  if (Node.isThrowStatement(container)) {
    clonedState.pathConditions.push(
      `throw:${container.getExpression()?.getText() ?? 'error'}`,
    );
    executor.states.push(clonedState);
    return;
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// PUBLIC ENTRY POINT
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Run symbolic execution on a function declaration.
 *
 * Returns an executor whose `states` array contains a snapshot of variable
 * bindings and path conditions at each statement in the function body.
 * The graph builder uses these to determine what conditions led to each call.
 */
export function symbolicExecution(func: Node): SymbolicExecutor {
  const executor: SymbolicExecutor = {states: []};
  if (!Node.isFunctionDeclaration(func)) return executor;

  const initialState: SymbolicExecutionState = {
    line: func.getStartLineNumber(),
    variables: new Map(),
    pathConditions: [],
  };

  // Initialize function parameters as symbolic variables
  for (const param of func.getParameters()) {
    const name = param.getName();
    initialState.variables.set(name, symbolicVariable(name));
  }

  executor.states.push(cloneState(initialState));

  const body = func.getBody();
  if (body && Node.isBlock(body)) {
    processStatements(body, initialState, executor);
  }

  return executor;
}
