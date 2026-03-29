import {SyntaxKind, Node} from 'ts-morph';
import {
  filterControlFlowConditions,
  isInNestedFunction,
} from './ast-helpers.ts';
import {symbolicExecution} from './symbolic-execution.ts';

export interface RejectionInfo {
  hasRejection: boolean;
  rejectionType: 'throw' | 'reject' | 'both';
  firstRejectionLine: number;
  rejectionPathConditions: string[];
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

/**
 * Find the path conditions leading to a rejection at the given line,
 * using the if-statement extraction first, falling back to symbolic execution.
 */
function findRejectionPathConditions(
  rejectionNode: Node,
  rejectionLine: number,
  executor: ReturnType<typeof symbolicExecution>,
): string[] {
  const ifCondition = extractIfConditionForRejection(rejectionNode);
  if (ifCondition) {
    return [ifCondition];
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

/** Detect rejection/throw points in a function and return info about them. */
export function detectRejectionInfo(func: Node): RejectionInfo {
  let hasThrow = false;
  let hasReject = false;
  let firstRejectionLine = 0;
  let rejectionPathConditions: string[] = [];

  const executor = symbolicExecution(func);

  // Check for throw statements (only direct throws, not in nested functions)
  const throws = func.getDescendantsOfKind(SyntaxKind.ThrowStatement);
  for (const throwStmt of throws) {
    if (!isInNestedFunction(throwStmt, func)) {
      hasThrow = true;
      const throwLine = throwStmt.getStartLineNumber();

      if (!firstRejectionLine) {
        firstRejectionLine = throwLine;
        rejectionPathConditions = findRejectionPathConditions(
          throwStmt,
          throwLine,
          executor,
        );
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
      const rejectCalls = callback
        .getDescendantsOfKind(SyntaxKind.CallExpression)
        .filter(call => call.getExpression().getText() === 'reject');

      if (rejectCalls.length > 0) {
        hasReject = true;
        const rejectLine = rejectCalls[0].getStartLineNumber();

        if (!firstRejectionLine) {
          firstRejectionLine = rejectLine;
          rejectionPathConditions = findRejectionPathConditions(
            rejectCalls[0],
            rejectLine,
            executor,
          );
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
