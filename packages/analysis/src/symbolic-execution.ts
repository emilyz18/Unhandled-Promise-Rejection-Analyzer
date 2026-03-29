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

/**
 * Evaluate an AST expression to a symbolic value.
 *
 * Each compound case (ObjectLiteral, CallExpression, etc.) uses a Node.isX()
 * type guard even though the switch already matched the SyntaxKind. This is
 * required for TypeScript type narrowing — without it, ts-morph's specific
 * methods (e.g. getExpression()) are not available on the base Node type.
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
          props[key] = state.variables.get(key) ?? symbolicVariable(key);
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
      const objectValue = evaluateExpression(expr.getExpression(), state);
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
      const found = state.variables.get(name);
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

/** Walk an AST node and update symbolic state + path conditions for each statement type. */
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
      processStatements(stmt, cloneState(clonedState), executor);
    }
    return;
  }

  if (Node.isIfStatement(container)) {
    const condText = container.getExpression().getText();

    // Then branch: clone from clonedState (before any condition is pushed)
    const thenState = cloneState(clonedState);
    thenState.pathConditions.push(`(${condText})`);
    executor.states.push(thenState);
    processStatements(
      container.getThenStatement(),
      cloneState(thenState),
      executor,
    );

    // Else branch: separate clone so it only gets !(cond), not both
    const elseStmt = container.getElseStatement();
    if (elseStmt) {
      const elseState = cloneState(clonedState);
      elseState.pathConditions.push(`!(${condText})`);
      executor.states.push(elseState);
      processStatements(elseStmt, cloneState(elseState), executor);
    }
    return;
  }

  if (Node.isVariableStatement(container)) {
    for (const decl of container.getDeclarationList().getDeclarations()) {
      const name = decl.getName();
      const init = decl.getInitializer();
      clonedState.variables.set(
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
        clonedState.variables.set(name, rightValue);
        executor.states.push(clonedState);
      }
    } else if (Node.isAwaitExpression(expr)) {
      const awaited = evaluateExpression(expr, clonedState);
      clonedState.variables.set(`__await_${clonedState.line}`, awaited);
      executor.states.push(clonedState);
    } else if (Node.isCallExpression(expr)) {
      const callValue = evaluateExpression(expr, clonedState);
      clonedState.variables.set(`__call_${clonedState.line}`, callValue);
      executor.states.push(clonedState);
    } else if (Node.isArrowFunction(expr)) {
      const callValue = evaluateExpression(expr, clonedState);
      clonedState.variables.set(`__anonymous_${clonedState.line}`, callValue);
      executor.states.push(clonedState);
    }
    return;
  }

  if (Node.isFunctionDeclaration(container)) {
    const funcName = container.getName();
    if (funcName) {
      clonedState.variables.set(funcName, symbolicVariable(funcName));
      executor.states.push(clonedState);
    }
    return;
  }

  if (Node.isTryStatement(container)) {
    clonedState.pathConditions.push('try');
    processStatements(
      container.getTryBlock(),
      cloneState(clonedState),
      executor,
    );

    const catchClause = container.getCatchClause();
    if (catchClause) {
      clonedState.pathConditions.push('catch');
      const variableDecl = catchClause.getVariableDeclaration();
      if (variableDecl) {
        const varName = variableDecl.getName();
        clonedState.variables.set(varName, symbolicVariable('error'));
      }
      processStatements(
        catchClause.getBlock(),
        cloneState(clonedState),
        executor,
      );
    }

    const finallyBlock = container.getFinallyBlock();
    if (finallyBlock) {
      clonedState.pathConditions.push('finally');
      processStatements(finallyBlock, cloneState(clonedState), executor);
    }
    return;
  }

  // ── Loop handlers (single-pass approximation) ──────────────────────────

  if (Node.isForStatement(container)) {
    // Process initializer for variable bindings
    const initializer = container.getInitializer();
    if (initializer) {
      if (Node.isVariableDeclarationList(initializer)) {
        for (const decl of initializer.getDeclarations()) {
          const name = decl.getName();
          const init = decl.getInitializer();
          clonedState.variables.set(
            name,
            init
              ? evaluateExpression(init, clonedState)
              : symbolicVariable(name),
          );
        }
      }
    }
    const condText = container.getCondition()?.getText() ?? '...';
    clonedState.pathConditions.push(`loop(for: ${condText})`);
    executor.states.push(clonedState);
    processStatements(
      container.getStatement(),
      cloneState(clonedState),
      executor,
    );
    return;
  }

  if (Node.isWhileStatement(container)) {
    const condText = container.getExpression().getText();
    clonedState.pathConditions.push(`loop(while: ${condText})`);
    executor.states.push(clonedState);
    processStatements(
      container.getStatement(),
      cloneState(clonedState),
      executor,
    );
    return;
  }

  if (Node.isDoStatement(container)) {
    const condText = container.getExpression().getText();
    clonedState.pathConditions.push(`loop(do-while: ${condText})`);
    executor.states.push(clonedState);
    processStatements(
      container.getStatement(),
      cloneState(clonedState),
      executor,
    );
    return;
  }

  if (Node.isForInStatement(container)) {
    const initializer = container.getInitializer();
    if (Node.isVariableDeclarationList(initializer)) {
      const decl = initializer.getDeclarations()[0];
      if (decl) {
        clonedState.variables.set(
          decl.getName(),
          symbolicVariable(decl.getName()),
        );
      }
    }
    const exprText = container.getExpression().getText();
    clonedState.pathConditions.push(`loop(for-in: ${exprText})`);
    executor.states.push(clonedState);
    processStatements(
      container.getStatement(),
      cloneState(clonedState),
      executor,
    );
    return;
  }

  if (Node.isForOfStatement(container)) {
    const initializer = container.getInitializer();
    if (Node.isVariableDeclarationList(initializer)) {
      const decl = initializer.getDeclarations()[0];
      if (decl) {
        clonedState.variables.set(
          decl.getName(),
          symbolicVariable(decl.getName()),
        );
      }
    }
    const exprText = container.getExpression().getText();
    if (container.isAwaited()) {
      clonedState.pathConditions.push(`loop(for-await-of: ${exprText})`);
    } else {
      clonedState.pathConditions.push(`loop(for-of: ${exprText})`);
    }
    executor.states.push(clonedState);
    processStatements(
      container.getStatement(),
      cloneState(clonedState),
      executor,
    );
    return;
  }

  if (Node.isThrowStatement(container)) {
    clonedState.pathConditions.push(
      `throw:${container.getExpression()?.getText() ?? 'error'}`,
    );
    executor.states.push(clonedState);
    return;
  }
}

export function symbolicExecution(func: Node): SymbolicExecutor {
  const executor: SymbolicExecutor = {states: []};
  if (!Node.isFunctionDeclaration(func)) return executor;

  const state: SymbolicExecutionState = {
    line: func.getStartLineNumber(),
    variables: new Map(),
    pathConditions: [],
  };

  for (const param of func.getParameters()) {
    const name = param.getName();
    state.variables.set(name, symbolicVariable(name));
  }

  executor.states.push(cloneState(state));

  const body = func.getBody();
  if (body && Node.isBlock(body)) {
    processStatements(body, state, executor);
  }

  return executor;
}
