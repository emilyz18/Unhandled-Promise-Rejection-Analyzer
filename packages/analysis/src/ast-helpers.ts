import { Node } from "ts-morph";

/** Walk up the .then()/.catch() chain from a call expression. */
export function getPromiseChainInfo(call: Node): {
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
    if (propName !== "then" && propName !== "catch" && propName !== "finally")
      break;

    const chainCall = parent.getParent();
    if (!chainCall || !Node.isCallExpression(chainCall)) break;

    if (propName === "then") {
      isChained = true;
      if (chainCall.getArguments().length >= 2) {
        hasErrorHandler = true;
      }
    } else if (propName === "catch") {
      isChained = true;
      hasErrorHandler = true;
    }

    current = chainCall;
  }

  return { isChained, hasErrorHandler };
}

/** Check whether a node is inside a try block's body. */
export function isInsideTryBlock(node: Node): boolean {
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
export function returnsPromise(func: Node): boolean {
  // Check if it's an async function, method, arrow function, or function expression
  if (
    Node.isFunctionDeclaration(func) ||
    Node.isMethodDeclaration(func) ||
    Node.isArrowFunction(func) ||
    Node.isFunctionExpression(func)
  ) {
    if (func.isAsync()) return true;
    const rt = func.getReturnTypeNode()?.getText();
    if (rt?.includes("Promise")) return true;
  }
  // Check for `new Promise(...)` in the body, skipping nested functions
  let found = false;
  func.forEachDescendant((node, traversal) => {
    if (found) {
      traversal.stop();
      return;
    }
    if (
      node !== func &&
      (Node.isArrowFunction(node) ||
        Node.isFunctionExpression(node) ||
        Node.isFunctionDeclaration(node))
    ) {
      traversal.skip();
      return;
    }
    if (
      Node.isNewExpression(node) &&
      node.getExpression().getText() === "Promise"
    ) {
      found = true;
      traversal.stop();
    }
  });
  return found;
}

/** Get call expressions directly in a function body, skipping nested scopes. */
export function getDirectCalls(container: Node): Node[] {
  const calls: Node[] = [];
  container.forEachDescendant((node, traversal) => {
    // Skip nested function DECLARATIONS (avoid expanding into called functions)
    // But DO traverse into arrow/function expressions used as callbacks (e.g., .then((x) => ...))
    if (Node.isFunctionDeclaration(node)) {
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
export function getFunctionSignature(funcNode: Node): string {
  let name: string | undefined;
  let params: any[] = [];

  if (Node.isFunctionDeclaration(funcNode)) {
    name = funcNode.getName();
    params = funcNode.getParameters();
  } else if (Node.isMethodDeclaration(funcNode)) {
    name = funcNode.getName();
    params = funcNode.getParameters();
  } else if (Node.isArrowFunction(funcNode)) {
    // For arrow functions, try to get the name from the variable declaration
    // const name = () => { ... }
    const parent = funcNode.getParent();
    if (parent && Node.isVariableDeclaration(parent)) {
      name = parent.getName();
    }
    params = funcNode.getParameters();
  } else if (Node.isFunctionExpression(funcNode)) {
    // Function expressions might be named or unnamed
    name = funcNode.getName();
    params = funcNode.getParameters();
  }

  if (name) {
    const paramNames = params.map((p) => p.getName()).join(", ");
    return `${name}(${paramNames})`;
  }
  return "";
}

/** Filter out control flow markers (try, catch, finally, throw:) from path conditions */
export function filterControlFlowConditions(conditions: string[]): string[] {
  return conditions.filter(
    (pc) =>
      !pc.startsWith("try") &&
      !pc.startsWith("catch") &&
      !pc.startsWith("finally") &&
      !pc.startsWith("throw:"),
  );
}

/** Check if a node is inside a nested function relative to the given container. */
export function isInNestedFunction(node: Node, container: Node): boolean {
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
