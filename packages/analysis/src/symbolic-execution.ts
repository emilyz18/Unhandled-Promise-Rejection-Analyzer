/**
 * Symbolic execution for TypeScript AST.
 *
 * Tracks variable bindings and path conditions (if/else, loops, try/catch)
 * at each statement. Loops use single-pass approximation: the body is analyzed
 * once, which is sound for promise-handling and guarantees termination.
 */

import { SyntaxKind, Node } from "ts-morph";
import type {
  SymbolicValue,
  SymbolicExecutionState,
  SymbolicExecutor,
} from "./types.ts";
import {
  symbolicVariable,
  symbolicLiteral,
  symbolicExpression,
  cloneSymbolicValue,
  cloneState,
} from "./symbolic-values.ts";

/** Returns a formatted string <function name> at line <line number>: <condition> */
export function formatPathCondition(
  func: string,
  line: number,
  condition: string,
): string {
  return `Line ${line} in ${func}: ${condition}`;
}

/** Run symbolic execution on a function declaration. */
export function symbolicExecution(func: Node): SymbolicExecutor {
  const executor: SymbolicExecutor = { states: [] };
  if (!Node.isFunctionDeclaration(func)) return executor;

  const initialState: SymbolicExecutionState = {
    func: func.getName() ?? "anonymous",
    line: func.getStartLineNumber(),
    variables: new Map(),
    pathConditions: [],
  };

  for (const param of func.getParameters()) {
    const name = param.getName();
    initialState.variables.set(name, symbolicVariable(name));
  }

  executor.states.push(initialState);

  const body = func.getBody();
  if (body && Node.isBlock(body)) {
    processStatements(body, cloneState(initialState), executor);
  }

  return executor;
}

/** Walk statements, updating variable bindings and path conditions. */
function processStatements(
  container: Node | undefined,
  state: SymbolicExecutionState,
  executor: SymbolicExecutor,
): void {
  if (!container) return;

  const clonedState = cloneState(state);
  clonedState.line = container.getStartLineNumber();

  if (Node.isBlock(container)) {
    for (const stmt of container.getStatements()) {
      executor.states.push(clonedState);
      processStatements(stmt, clonedState, executor);
    }
    return;
  }

  if (Node.isIfStatement(container)) {
    const condText = container.getExpression().getText();

    // Process then branch with positive condition
    clonedState.pathConditions.push(
      formatPathCondition(clonedState.func, clonedState.line, condText),
    );
    executor.states.push(clonedState);
    processStatements(container.getThenStatement(), clonedState, executor);

    // Process else branch with negated condition (using a separate clone)
    const elseStmt = container.getElseStatement();
    if (elseStmt) {
      // Create a fresh clone for the else branch to avoid mixing conditions
      const elseState = cloneState(state);
      elseState.pathConditions.push(
        formatPathCondition(elseState.func, elseState.line, `!${condText}`),
      );
      executor.states.push(elseState);
      processStatements(elseStmt, elseState, executor);
    }
    return;
  }

  if (Node.isVariableStatement(container)) {
    bindVariableDeclarations(
      container.getDeclarationList().getDeclarations(),
      clonedState,
    );
    executor.states.push(clonedState);
    return;
  }

  if (Node.isExpressionStatement(container)) {
    const expr = container.getExpression();

    if (
      Node.isBinaryExpression(expr) &&
      expr.getOperatorToken().getText() === "="
    ) {
      const left = expr.getLeft();
      if (Node.isIdentifier(left)) {
        clonedState.variables.set(
          left.getText(),
          evaluateExpression(expr.getRight(), clonedState),
        );
        executor.states.push(clonedState);
      }
    } else if (Node.isAwaitExpression(expr)) {
      clonedState.func = expr.getText();
      clonedState.variables.set(
        `${clonedState.func}:${clonedState.line}`,
        evaluateExpression(expr, clonedState),
      );
      executor.states.push(clonedState);
    } else if (Node.isCallExpression(expr)) {
      clonedState.func = expr.getText();
      clonedState.variables.set(
        `${clonedState.func}:${clonedState.line}`,
        evaluateExpression(expr, clonedState),
      );
      executor.states.push(clonedState);
    } else if (Node.isArrowFunction(expr)) {
      clonedState.func = "anonymous";
      clonedState.variables.set(
        `${clonedState.func}:${clonedState.line}`,
        evaluateExpression(expr, clonedState),
      );
      executor.states.push(clonedState);
    }
    return;
  }

  if (Node.isFunctionDeclaration(container)) {
    const funcName = container.getName();
    if (funcName) {
      clonedState.func = funcName;
      clonedState.variables.set(funcName, symbolicVariable(funcName));
      executor.states.push(clonedState);
    }
    return;
  }

  if (Node.isTryStatement(container)) {
    const tryState = cloneState(clonedState);
    processStatements(container.getTryBlock(), tryState, executor);

    const catchClause = container.getCatchClause();
    if (catchClause) {
      const catchState = cloneState(clonedState);
      const variableDecl = catchClause.getVariableDeclaration();
      if (variableDecl) {
        catchState.variables.set(
          variableDecl.getName(),
          symbolicVariable("error"),
        );
      }
      processStatements(catchClause.getBlock(), catchState, executor);
    }

    const finallyBlock = container.getFinallyBlock();
    if (finallyBlock) {
      const finallyState = cloneState(clonedState);
      finallyState.pathConditions.push(
        formatPathCondition(finallyState.func, finallyState.line, "finally"),
      );
      processStatements(finallyBlock, finallyState, executor);
    }
    return;
  }

  // Loops: bind loop variables, then process body once with a path condition
  if (Node.isForStatement(container)) {
    const initializer = container.getInitializer();
    if (initializer && Node.isVariableDeclarationList(initializer)) {
      bindVariableDeclarations(initializer.getDeclarations(), clonedState);
    }
    const condText = container.getCondition()?.getText() ?? "...";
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
    const kind = container.isAwaited() ? "for-await-of" : "for-of";
    processLoopBody(
      clonedState,
      `loop(${kind}: ${exprText})`,
      container.getStatement(),
      executor,
    );
    return;
  }

  if (Node.isThrowStatement(container)) {
    clonedState.pathConditions.push(
      formatPathCondition(
        clonedState.func,
        clonedState.line,
        `throw:${container.getExpression()?.getText() ?? "error"}`,
      ),
    );
    executor.states.push(clonedState);
    return;
  }
}

/**
 * Convert an AST expression into a symbolic value.
 * Node.isX() guards are for TypeScript narrowing — the switch already matched the kind.
 */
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

    case SyntaxKind.Identifier: {
      const name = expr.getText();
      const found = state.variables.get(name);
      return found ? cloneSymbolicValue(found) : symbolicVariable(name);
    }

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
        const args = expr
          .getArguments()
          .map((a) => evaluateExpression(a, state));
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
        return symbolicExpression("anonymous ()", [inner]);
      }
      break;
  }

  return symbolicVariable(expr.getText());
}

// Helpers

function bindVariableDeclarations(
  decls: { getName(): string; getInitializer(): Node | undefined }[],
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

/** Process a loop body once with a path condition, guaranteeing termination. */
function processLoopBody(
  state: SymbolicExecutionState,
  condition: string,
  body: Node,
  executor: SymbolicExecutor,
): void {
  state.pathConditions.push(
    formatPathCondition(state.func, state.line, condition),
  );
  executor.states.push(state);
  processStatements(body, cloneState(state), executor);
}

function evaluateObjectLiteral(
  expr: Node & { getProperties(): Node[] },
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
  return { kind: "object", value: props };
}

function evaluateArrayLiteral(
  expr: Node & { getElements(): Node[] },
  state: SymbolicExecutionState,
): SymbolicValue {
  const items = expr
    .getElements()
    .map((el) =>
      Node.isExpression(el)
        ? evaluateExpression(el, state)
        : symbolicLiteral(undefined),
    );
  return { kind: "array", value: items };
}

function evaluatePropertyAccess(
  expr: Node & { getExpression(): Node; getName(): string },
  state: SymbolicExecutionState,
): SymbolicValue {
  const obj = evaluateExpression(expr.getExpression(), state);
  const prop = expr.getName();
  if (obj.kind === "object" && prop in obj.value) {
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

  if (
    obj.kind === "array" &&
    index.kind === "literal" &&
    typeof index.value === "number"
  ) {
    const item = obj.value[index.value];
    return item ? cloneSymbolicValue(item) : symbolicVariable(expr.getText());
  }

  if (
    obj.kind === "object" &&
    index.kind === "literal" &&
    typeof index.value === "string"
  ) {
    const item = obj.value[index.value];
    return item ? cloneSymbolicValue(item) : symbolicVariable(expr.getText());
  }

  return symbolicVariable(expr.getText());
}
