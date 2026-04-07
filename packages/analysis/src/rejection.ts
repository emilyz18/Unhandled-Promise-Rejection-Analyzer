import { SyntaxKind, Node } from "ts-morph";
import {
  filterControlFlowConditions,
  isInNestedFunction,
} from './ast-helpers.ts';
import {formatPathCondition, symbolicExecution} from './symbolic-execution.ts';

export interface RejectionPath {
  rejectionType: "throw" | "reject";
  rejectionLine: number;
  rejectionPathConditions: string[];
}

/** Detect rejection/throw points in a function, returning separate paths grouped by rejection type. */
export function detectRejectionInfo(func: Node): RejectionPath[] {
  const rejectionPaths: RejectionPath[] = [];
  const executor = symbolicExecution(func);

  // Collect all throw conditions
  const throwConditions: string[] = [];
  let firstThrowLine = 0;
  const throws = func.getDescendantsOfKind(SyntaxKind.ThrowStatement);
  for (const throwStmt of throws) {
    if (!isInNestedFunction(throwStmt, func)) {
      const throwLine = throwStmt.getStartLineNumber();
      if (!firstThrowLine) firstThrowLine = throwLine;
      const conditions = findRejectionPathConditions(
        func,
        throwStmt,
        throwLine,
        executor,
      );
      throwConditions.push(...conditions);
    }
  }

  // Collect all reject and throw conditions from Promise callbacks
  const rejectConditions: string[] = [];
  let firstRejectLine = 0;
  const newPromises = func
    .getDescendantsOfKind(SyntaxKind.NewExpression)
    .filter((n) => n.getExpression().getText() === "Promise");

  for (const newPromise of newPromises) {
    const args = newPromise.getArguments();

    if (args.length > 0) {
      const callback = args[0];

      // Collect reject() calls
      const rejectCalls = callback
        .getDescendantsOfKind(SyntaxKind.CallExpression)
        .filter((call) => call.getExpression().getText() === "reject");

      for (const rejectCall of rejectCalls) {
        const rejectLine = rejectCall.getStartLineNumber();
        if (!firstRejectLine) firstRejectLine = rejectLine;
        const conditions = findRejectionPathConditions(
          func,
          rejectCall,
          rejectLine,
          executor,
        );
        rejectConditions.push(...conditions);
      }

      // Also collect throw statements inside the Promise callback
      const throwsInCallback = callback.getDescendantsOfKind(
        SyntaxKind.ThrowStatement,
      );

      for (const throwStmt of throwsInCallback) {
        const throwLine = throwStmt.getStartLineNumber();
        if (!firstThrowLine) firstThrowLine = throwLine;
        const conditions = findRejectionPathConditions(
          func,
          throwStmt,
          throwLine,
          executor,
        );
        throwConditions.push(...conditions);
      }
    }
  }

  // Collect Promise.reject() direct calls (e.g., "return Promise.reject(...)")
  const promiseRejectCalls = func
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .filter((call) => call.getExpression().getText() === "Promise.reject");

  for (const rejectCall of promiseRejectCalls) {
    if (!isInNestedFunction(rejectCall, func)) {
      const rejectLine = rejectCall.getStartLineNumber();
      if (!firstRejectLine) firstRejectLine = rejectLine;
      const conditions = findRejectionPathConditions(
        func,
        rejectCall,
        rejectLine,
        executor,
      );
      // Add conditions if any, or add a marker if unconditional
      if (conditions.length > 0) {
        rejectConditions.push(...conditions);
      } else {
        rejectConditions.push("unconditional");
      }
    }
  }

  // Push rejection nodes (both throw error and reject) after all conditions have been collected

  // Push single rejection node for all throws
  if (throwConditions.length > 0) {
    rejectionPaths.push({
      rejectionType: "throw",
      rejectionLine: firstThrowLine,
      rejectionPathConditions: throwConditions,
    });
  }

  // Push single rejection node for all rejects
  if (rejectConditions.length > 0) {
    rejectionPaths.push({
      rejectionType: "reject",
      rejectionLine: firstRejectLine,
      rejectionPathConditions: rejectConditions,
    });
  }

  return rejectionPaths;
}

/** Find path conditions leading to a rejection, trying if-statement extraction first. */
function findRejectionPathConditions(
  functionNode: Node,
  rejectionNode: Node,
  rejectionLine: number,
  executor: ReturnType<typeof symbolicExecution>,
): string[] {
  const ifCondition = extractIfConditionForRejection(rejectionNode);
  if (ifCondition) {
    return [formatPathCondition(getFunctionName(functionNode), rejectionNode.getStartLineNumber(), ifCondition)];
  }

  let bestState = executor.states[0];
  let bestLineDiff = Math.abs((bestState?.line ?? 0) - rejectionLine);

  for (const state of executor.states) {
    const lineDiff = Math.abs((state.line ?? 0) - rejectionLine);
    if (lineDiff < bestLineDiff) {
      bestState = state;
      bestLineDiff = lineDiff;
    }
  }

  if (bestState) {
    return filterControlFlowConditions(bestState.pathConditions);
  }

  return [];
}

/** Get a function name from a Node. */
function getFunctionName(node: Node): string {
  const func = node.getFirstChildByKind(SyntaxKind.Identifier);
  return func?.getText() ?? 'anonymous';
}

/** Extract the condition from an if statement that contains a rejection statement. */
function extractIfConditionForRejection(rejectionNode: Node): string | null {
  let current: Node | undefined = rejectionNode;

  while (current) {
    const parent = current.getParent();
    if (!parent) break;

    if (Node.isIfStatement(parent)) {
      const condition = parent.getExpression();
      if (condition) {
        return condition.getText();
      }
      return null;
    }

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
