import { Node } from "ts-morph";
import type { GraphNode, GraphEdge } from "../../types.ts";
import type { RejectionPath } from "./rejection.ts";
import {
  getPromiseChainInfo,
  isInsideTryBlock,
  returnsPromise,
  getDirectCalls,
  getFunctionSignature,
  filterControlFlowConditions,
} from "./ast-helpers.ts";
import { symbolicExecution } from "./symbolic-execution.ts";

/** Shared state for building the call graph. */
export interface GraphBuildContext {
  nodes: GraphNode[];
  edges: GraphEdge[];
  counter: number;
  funcMap: Map<string, Node>;
  rejectionInfoByFunc: Map<string, RejectionPath[]>;
  fileName: string;
}

export function createGraphBuildContext(
  funcMap: Map<string, Node>,
  rejectionInfoByFunc: Map<string, RejectionPath[]>,
  fileName: string,
): GraphBuildContext {
  return {
    nodes: [],
    edges: [],
    counter: 0,
    funcMap,
    rejectionInfoByFunc,
    fileName,
  };
}

/** Create a root node for a function (entry point or standalone). */
export function createRootNode(
  ctx: GraphBuildContext,
  func: Node,
  funcName: string,
  displayName: string,
  callLine: number,
  isEntryPoint: boolean,
): string {
  const rootId = nextId(ctx);

  const executor = symbolicExecution(func);
  const stateAtCall = executor.states.find((s) => s.line === callLine);
  const pathConds = filterControlFlowConditions(
    stateAtCall?.pathConditions ?? [],
  );

  // For baseFunctionName, use the qualified name for methods or the signature for top-level functions
  let baseFunctionName: string;
  if (funcName.includes(".")) {
    // It's a method - extract params from signature and add to qualified name
    const signature = getFunctionSignature(func);
    if (signature) {
      const methodName = signature.split("(")[0];
      const params = signature.substring(methodName.length); // e.g., "()" or "(id)"
      baseFunctionName = `${funcName}${params}`;
    } else {
      baseFunctionName = `${funcName}()`;
    }
  } else {
    // It's a top-level function - use signature or name
    baseFunctionName = getFunctionSignature(func) || funcName;
  }

  const node: GraphNode = {
    id: rootId,
    functionName: displayName,
    baseFunctionName: baseFunctionName,
    filePath: ctx.fileName,
    callLine,
    promiseState: "neutral",
    pathConditions: pathConds,
  };
  if (isEntryPoint) {
    node.isEntryPoint = true;
  }
  ctx.nodes.push(node);

  const rejectionPaths = ctx.rejectionInfoByFunc.get(funcName);
  if (rejectionPaths && rejectionPaths.length > 0) {
    for (const rejectionPath of rejectionPaths) {
      createRejectionNode(ctx, rootId, rootId, funcName, rejectionPath, []);
    }
  }

  return rootId;
}

/** Recursively expand a function's calls into graph nodes and edges. */
export function expandFunction(
  ctx: GraphBuildContext,
  parentId: string,
  func: Node,
  visited: Set<string>,
  rootId: string,
  parentPathConditions: string[],
  callStack: Array<{ functionName: string; nodeId: string }> = [], // tracks the current call stack for recursion detection
): void {
  const calls = getDirectCalls(func);
  const executor = symbolicExecution(func);

  // Initialize call stack with the root function on first call
  if (callStack.length === 0) {
    const parentNode = ctx.nodes.find((n) => n.id === parentId);
    if (parentNode) {
      callStack = [
        { functionName: parentNode.baseFunctionName, nodeId: parentId },
      ];
    }
  }

  for (const call of calls) {
    if (!Node.isCallExpression(call)) continue;

    const calleeName = call.getExpression().getText();
    const resolvedCalleeName = resolveMethodName(ctx.funcMap, calleeName);

    if (!ctx.funcMap.has(resolvedCalleeName)) continue;

    const calleeFunc = ctx.funcMap.get(resolvedCalleeName)!;
    const nodeId = nextId(ctx);
    const line = call.getStartLineNumber();
    const args = call
      .getArguments()
      .map((a) => a.getText())
      .join(", ");

    const stateAtCall = executor.states.find((s) => s.line === line);
    const pathConds = filterControlFlowConditions([
      ...parentPathConditions,
      ...(stateAtCall?.pathConditions ?? []),
    ]);

    // Determine promise status for this call site
    const callParent = call.getParent();
    const isAwaited = callParent && Node.isAwaitExpression(callParent);
    const isVoided = callParent && Node.isVoidExpression(callParent);
    const chain = getPromiseChainInfo(call);
    const isObserved = !!isAwaited || !!isVoided || chain.isChained;
    const isPromise = returnsPromise(calleeFunc);

    let promiseState: GraphNode["promiseState"];
    if (!isPromise) {
      promiseState = "neutral";
    } else if (isVoided) {
      // void somePromise() is intentional fire-and-forget — not a bug
      promiseState = "neutral";
    } else if (!isObserved) {
      promiseState = "unobserved";
    } else if (isAwaited) {
      promiseState = isInsideTryBlock(callParent) ? "handled" : "unhandled";
    } else {
      promiseState = chain.hasErrorHandler ? "handled" : "unhandled";
    }

    const callDisplayName = getDisplayNameWithQualifier(
      resolvedCalleeName,
      args,
    );
    const signature = getFunctionSignature(calleeFunc);

    // For baseFunctionName, use the qualified name with parameters
    let baseFunctionName: string;
    if (signature && resolvedCalleeName.includes(".")) {
      // Method call: use qualified name with parameters from signature
      const params = signature.substring(signature.indexOf("("));
      baseFunctionName = `${resolvedCalleeName}${params}`;
    } else if (signature) {
      // Top-level function: use signature as-is
      baseFunctionName = signature;
    } else {
      // Fallback: use resolved name
      baseFunctionName = resolvedCalleeName;
    }

    ctx.nodes.push({
      id: nodeId,
      functionName: callDisplayName,
      baseFunctionName,
      filePath: ctx.fileName,
      callLine: line,
      promiseState,
      pathConditions: pathConds,
    });

    // Check if this is a recursive call before creating the edge
    const isRecursiveCall = visited.has(resolvedCalleeName);

    // Normal parent -> child edge (solid)
    const edgeMeta = computeEdgeMetadata(
      isPromise,
      isAwaited,
      isVoided,
      isObserved,
      chain,
      promiseState,
    );
    ctx.edges.push({
      id: `e_${parentId}_${nodeId}`,
      source: parentId,
      target: nodeId,
      line,
      isRecursive: false,
      ...edgeMeta,
    });

    // If recursive, add a back-edge from child to the closest parent node in the call stack (blue dotted)
    if (isRecursiveCall) {
      // Build the baseFunctionName that would have been used for this call
      let calleeBaseFunctionName: string;
      if (resolvedCalleeName.includes(".")) {
        // Method call: use qualified name with parameters
        const signature = getFunctionSignature(calleeFunc);
        if (signature) {
          const params = signature.substring(signature.indexOf("("));
          calleeBaseFunctionName = `${resolvedCalleeName}${params}`;
        } else {
          calleeBaseFunctionName = `${resolvedCalleeName}()`;
        }
      } else {
        // Top-level function: use signature as-is
        calleeBaseFunctionName =
          getFunctionSignature(calleeFunc) || resolvedCalleeName;
      }

      // Search backwards from call stack to find the closest ancestor node that matches this function
      let recursiveTargetId: string | null = null;
      for (let i = callStack.length - 1; i >= 0; i--) {
        if (callStack[i].functionName === calleeBaseFunctionName) {
          recursiveTargetId = callStack[i].nodeId;
          break;
        }
      }

      if (recursiveTargetId) {
        ctx.edges.push({
          id: `e_${nodeId}_${recursiveTargetId}_recursive`,
          source: nodeId,
          target: recursiveTargetId,
          label: "recursive",
          isRecursive: true,
        });
      }
    }

    // Attach rejection nodes if this function can reject
    const rejectionPaths = ctx.rejectionInfoByFunc.get(resolvedCalleeName);
    if (rejectionPaths && rejectionPaths.length > 0) {
      for (const rejectionPath of rejectionPaths) {
        createRejectionNode(
          ctx,
          nodeId,
          rootId,
          resolvedCalleeName,
          rejectionPath,
          pathConds,
        );
      }
    }

    // Recurse into callee if not already on this path (cycle prevention)
    if (!isRecursiveCall) {
      const pathVisited = new Set(visited);
      pathVisited.add(resolvedCalleeName);
      const newCallStack = [
        ...callStack,
        { functionName: baseFunctionName, nodeId },
      ];
      expandFunction(
        ctx,
        nodeId,
        calleeFunc,
        pathVisited,
        rootId,
        pathConds,
        newCallStack,
      );
    }
  }
}

/** Derive edge label, observation, and handling from the call-site analysis. */
function computeEdgeMetadata(
  isPromise: boolean,
  isAwaited: boolean | Node | null | undefined,
  isVoided: boolean | Node | null | undefined,
  isObserved: boolean,
  chain: { isChained: boolean; hasErrorHandler: boolean },
  promiseState: GraphNode["promiseState"],
): {
  label?: string;
  observation?: GraphEdge["observation"];
  handling?: GraphEdge["handling"];
} {
  if (!isPromise) {
    return { observation: "observed", handling: "n/a" };
  }
  if (isVoided) {
    return { label: "void", observation: "observed", handling: "n/a" };
  }
  if (!isObserved) {
    return { label: "bare call", observation: "unobserved", handling: "n/a" };
  }
  if (isAwaited) {
    const handling = promiseState === "handled" ? "handled" : "unhandled";
    return { label: "await", observation: "observed", handling };
  }
  if (chain.hasErrorHandler) {
    return {
      label: ".then/.catch",
      observation: "observed",
      handling: "handled",
    };
  }
  return { label: ".then", observation: "observed", handling: "unhandled" };
}

function nextId(ctx: GraphBuildContext): string {
  return `n${ctx.counter++}`;
}

export function resolveMethodName( // get the class name for a method
  funcMap: Map<string, Node>,
  calleeName: string,
): string {
  // If it's already a qualified name (ClassName.methodName), use it directly
  if (funcMap.has(calleeName)) {
    return calleeName;
  }

  // Extract the method name from property access expressions like "service.run" or "obj.method"
  // We want the rightmost part after the last dot
  let methodName = calleeName;
  if (calleeName.includes(".")) {
    const parts = calleeName.split(".");
    methodName = parts[parts.length - 1];
  }

  // Try to find a matching qualified method name (*.methodName)
  for (const [key] of funcMap) {
    if (key.includes(".")) {
      const parts = key.split(".");
      const methodPart = parts[parts.length - 1];
      if (methodPart === methodName) {
        return key;
      }
    }
  }

  // Not found as qualified, return the full calleeName or just the method name
  // If it looks like property access, return just the method name
  // Otherwise return the full calleeName (might be a top-level function)
  return calleeName.includes(".") ? methodName : calleeName;
}

function getDisplayNameWithQualifier(
  qualifiedName: string,
  args: string,
): string {
  if (args) {
    return `${qualifiedName}(${args})`;
  }
  return `${qualifiedName}()`;
}

/**
 * Post-processing pass: walk upward from each "unhandled" node.
 * If any ancestor's incoming edge has handling="handled", the rejection
 * is caught higher in the call chain → reclassify the node as "handled".
 * Only rejections that bubble all the way to a root (entry point) with
 * no handler remain "unhandled" — those are confirmed bugs.
 */
export function propagateHandling(
  nodes: GraphNode[],
  edges: GraphEdge[],
): void {
  // Build incoming-edge map (excluding recursive back-edges)
  const incomingEdges = new Map<string, GraphEdge[]>();
  for (const n of nodes) incomingEdges.set(n.id, []);
  for (const e of edges) {
    if (!e.isRecursive) {
      incomingEdges.get(e.target)?.push(e);
    }
  }

  for (const node of nodes) {
    if (node.promiseState !== "unhandled") continue;
    if (isCaughtByAncestor(node.id, incomingEdges)) {
      node.promiseState = "handled";
    }
  }
}

function isCaughtByAncestor(
  nodeId: string,
  incomingEdges: Map<string, GraphEdge[]>,
): boolean {
  const visited = new Set<string>();
  let current = nodeId;

  while (true) {
    if (visited.has(current)) return false; // cycle
    visited.add(current);

    const incoming = incomingEdges.get(current) ?? [];
    if (incoming.length === 0) return false; // reached root — uncaught

    // Use the first non-recursive incoming edge (primary parent)
    const edge = incoming[0];

    // If this call site is handled (try/catch or .catch), rejection is caught
    if (edge.handling === "handled") return true;
    // If the call is unobserved (bare call), rejection doesn't propagate — it's lost
    if (edge.observation === "unobserved") return false;
    // Observed but unhandled — rejection propagates to parent, keep walking
    current = edge.source;
  }
}

/**
 * Post-processing pass: reclassify "unhandled" or "unobserved" nodes whose
 * subtree contains no rejection nodes as "neutral". If a callee can never
 * reject, there is nothing to handle — flagging it is a false positive.
 */
export function pruneNonRejectableNodes(
  nodes: GraphNode[],
  edges: GraphEdge[],
): void {
  // Build children map (regular edges only)
  const children = new Map<string, string[]>();
  // Build recursive targets map (recursive back-edges only)
  const recursiveTargets = new Map<string, string[]>();
  for (const n of nodes) {
    children.set(n.id, []);
    recursiveTargets.set(n.id, []);
  }
  for (const e of edges) {
    if (e.isRecursive) {
      recursiveTargets.get(e.source)?.push(e.target);
    } else {
      children.get(e.source)?.push(e.target);
    }
  }

  const nodeMap = new Map<string, GraphNode>();
  for (const n of nodes) nodeMap.set(n.id, n);

  // Memoized check: does this node's subtree contain any rejection node?
  // Uses a sentinel (false) before recursing to break cycles.
  const cache = new Map<string, boolean>();
  function hasRejectionDescendant(nodeId: string): boolean {
    if (cache.has(nodeId)) return cache.get(nodeId)!;
    const node = nodeMap.get(nodeId);
    if (!node) {
      cache.set(nodeId, false);
      return false;
    }
    if (node.promiseState === "rejected") {
      cache.set(nodeId, true);
      return true;
    }

    // Set sentinel before recursing to prevent infinite loops on cycles
    cache.set(nodeId, false);

    // Check regular children, then follow recursive back-edges to the
    // target function (whose subtree IS expanded and may contain rejections)
    const result =
      (children.get(nodeId) ?? []).some(hasRejectionDescendant) ||
      (recursiveTargets.get(nodeId) ?? []).some(hasRejectionDescendant);

    cache.set(nodeId, result);
    return result;
  }

  for (const node of nodes) {
    if (node.promiseState !== "unhandled" && node.promiseState !== "unobserved")
      continue;
    if (!hasRejectionDescendant(node.id)) {
      node.promiseState = "neutral";
    }
  }
}

/**
 * Check if a function is internally safe.
 * A function is internally safe if it has awaits AND ALL of its awaited expressions are inside try/catch blocks.
 * Functions with no awaits are NOT considered safe (they may create problematic promises).
 */
function isInternallySafe(func: Node): boolean {
  const awaitExpressions: Node[] = [];
  func.forEachDescendant((node) => {
    if (node.getKindName() === "AwaitExpression") {
      awaitExpressions.push(node);
    }
  });

  // If no awaits, NOT safe (may do other problematic things like creating unobserved promises)
  if (awaitExpressions.length === 0) {
    return false;
  }

  // Check if each await is inside a try/catch block
  for (const awaitExpr of awaitExpressions) {
    let current = awaitExpr.getParent();
    let foundTryBlock = false;
    let depth = 0;

    // Walk up to find try statement
    while (current && depth < 20) {
      // arbitrary choice to prevent infinite loops
      if (Node.isTryStatement(current)) {
        foundTryBlock = true;
        break;
      }
      current = current.getParent();
      depth++;
    }

    // If any await is NOT in a try block, the function is not safe
    if (!foundTryBlock) {
      return false;
    }
  }

  return true;
}

/**
 * Prune safe nodes from the graph, keeping only:
 * - Unsafe nodes (unhandled, rejected, unobserved)
 * - Neutral nodes that have unsafe descendants (showing chains of issues)
 *
 * Removed nodes are:
 * - All handled nodes (protected by try/catch, problem is being managed)
 * - Neutral leaf nodes (no problems, nothing to report)
 * - Calls to internally safe functions (function internally protects all awaits)
 */
export function pruneSafeNodes(
  nodes: GraphNode[],
  edges: GraphEdge[],
  funcMap: Map<string, Node>,
): void {
  // Build children map (regular edges only)
  const children = new Map<string, string[]>();
  const recursiveTargets = new Map<string, string[]>();
  for (const n of nodes) {
    children.set(n.id, []);
    recursiveTargets.set(n.id, []);
  }
  for (const e of edges) {
    if (e.isRecursive) {
      recursiveTargets.get(e.source)?.push(e.target);
    } else {
      children.get(e.source)?.push(e.target);
    }
  }

  // Find all root nodes (no incoming edges) - these should never be pruned
  const rootNodes = new Set<string>();
  const incomingCount = new Map<string, number>();
  for (const n of nodes) {
    incomingCount.set(n.id, 0);
  }
  for (const e of edges) {
    incomingCount.set(e.target, (incomingCount.get(e.target) ?? 0) + 1);
  }
  for (const [nodeId, count] of incomingCount) {
    if (count === 0) {
      rootNodes.add(nodeId);
    }
  }

  const nodeMap = new Map<string, GraphNode>();
  for (const n of nodes) nodeMap.set(n.id, n);

  // Precompute which functions are internally safe
  const internallySafeFunctions = new Set<string>();
  for (const [funcName, func] of funcMap) {
    if (isInternallySafe(func)) {
      internallySafeFunctions.add(funcName);
    }
  }

  // Check if a node or any of its descendants is unsafe
  const cache = new Map<string, boolean>();
  function hasUnsafeDescendant(nodeId: string): boolean {
    if (cache.has(nodeId)) return cache.get(nodeId)!;
    const node = nodeMap.get(nodeId);
    if (!node) {
      cache.set(nodeId, false);
      return false;
    }

    // Node itself is unsafe
    if (
      node.promiseState === "unhandled" ||
      node.promiseState === "rejected" ||
      node.promiseState === "unobserved"
    ) {
      cache.set(nodeId, true);
      return true;
    }

    // Set sentinel before recursing
    cache.set(nodeId, false);

    // Check if any descendant is unsafe
    const result =
      (children.get(nodeId) ?? []).some(hasUnsafeDescendant) ||
      (recursiveTargets.get(nodeId) ?? []).some(hasUnsafeDescendant);

    cache.set(nodeId, result);
    return result;
  }

  // Identify nodes to remove
  const nodesToRemove = new Set<string>();
  for (const node of nodes) {
    // Never prune root nodes (they're entry points or All Functions definitions)
    if (rootNodes.has(node.id)) {
      continue;
    }

    // Remove ALL handled nodes — they're fully protected by try/catch, no issues to report
    if (node.promiseState === "handled") {
      nodesToRemove.add(node.id);
      continue;
    }

    // Remove neutral leaf nodes (no unsafe descendants, nothing to report)
    if (node.promiseState === "neutral" && !hasUnsafeDescendant(node.id)) {
      nodesToRemove.add(node.id);
      continue;
    }

    // Remove calls to internally safe functions, even if they appear unhandled
    // (the function internally protects all its awaits)
    // BUT: Don't prune root nodes - they should always be shown
    const baseFuncName = node.baseFunctionName.split("(")[0];
    if (internallySafeFunctions.has(baseFuncName)) {
      nodesToRemove.add(node.id);
      continue;
    }
  }

  // Remove nodes and their dangling edges
  // Also remove any rejection nodes whose parent was removed (orphaned rejections)
  const remainingNodeIds = new Set(
    nodes.map((n) => n.id).filter((id) => !nodesToRemove.has(id)),
  );
  const orphanedRejectionIds = new Set<string>();

  // Find rejection nodes whose parent (sourceNodeId) is being removed
  for (const rejectionNode of nodes.filter((n) => n.isRejection)) {
    // Rejection node IDs are in format: outcome_${sourceNodeId}_line${line}
    const match = rejectionNode.id.match(/^outcome_(.+)_line\d+$/);
    if (match) {
      const parentNodeId = match[1];
      if (nodesToRemove.has(parentNodeId)) {
        orphanedRejectionIds.add(rejectionNode.id);
      }
    }
  }

  // Combine pruned nodes with orphaned rejections
  const allNodesToRemove = new Set([...nodesToRemove, ...orphanedRejectionIds]);

  nodes.splice(
    0,
    nodes.length,
    ...nodes.filter((n) => !allNodesToRemove.has(n.id)),
  );
  edges.splice(
    0,
    edges.length,
    ...edges.filter(
      (e) => !allNodesToRemove.has(e.source) && !allNodesToRemove.has(e.target),
    ),
  );
}

function getRejectionLabel(rejectionType: "throw" | "reject"): string {
  if (rejectionType === "throw") return "throw Error";
  return "reject(err)";
}

/** Create a rejection outcome node for a function call. Each rejection point gets its own node. */
function createRejectionNode(
  ctx: GraphBuildContext,
  sourceNodeId: string,
  rootId: string,
  funcName: string,
  rejectionPath: RejectionPath,
  parentPathConditions: string[],
): void {
  // Each rejection point gets a unique node ID (based on line number to distinguish multiple rejections)
  const rejectionNodeId = `outcome_${sourceNodeId}_line${rejectionPath.rejectionLine}`;

  // Combine parent path conditions with rejection-specific conditions
  const pathConds = filterControlFlowConditions([
    ...parentPathConditions,
    ...rejectionPath.rejectionPathConditions,
  ]);

  ctx.nodes.push({
    id: rejectionNodeId,
    functionName: getRejectionLabel(rejectionPath.rejectionType),
    baseFunctionName: `${funcName}_rejection`,
    filePath: ctx.fileName,
    callLine: rejectionPath.rejectionLine,
    promiseState: "rejected",
    pathConditions: pathConds,
    isRejection: true,
  });

  ctx.edges.push({
    id: `e_${sourceNodeId}_${rejectionNodeId}`,
    source: sourceNodeId,
    target: rejectionNodeId,
    label: rejectionPath.rejectionType === "throw" ? "may throw" : "may reject",
  });
}
