import {Node} from 'ts-morph';
import type {GraphNode, GraphEdge} from '../../types.ts';
import type {RejectionInfo} from './rejection.ts';
import {
  getPromiseChainInfo,
  isInsideTryBlock,
  returnsPromise,
  getDirectCalls,
  getFunctionSignature,
  filterControlFlowConditions,
} from './ast-helpers.ts';
import {symbolicExecution} from './symbolic-execution.ts';

/** Shared state for building the call graph. */
export interface GraphBuildContext {
  nodes: GraphNode[];
  edges: GraphEdge[];
  counter: number;
  funcMap: Map<string, Node>;
  rejectionInfoByFunc: Map<string, RejectionInfo>;
  rejectionNodesByTree: Map<string, string>;
  fileName: string;
}

export function createGraphBuildContext(
  funcMap: Map<string, Node>,
  rejectionInfoByFunc: Map<string, RejectionInfo>,
  fileName: string,
): GraphBuildContext {
  return {
    nodes: [],
    edges: [],
    counter: 0,
    funcMap,
    rejectionInfoByFunc,
    rejectionNodesByTree: new Map(),
    fileName,
  };
}

function nextId(ctx: GraphBuildContext): string {
  return `n${ctx.counter++}`;
}

function getRejectionLabel(rejectionType: 'throw' | 'reject' | 'both'): string {
  if (rejectionType === 'throw') return 'throw Error';
  if (rejectionType === 'reject') return 'reject(err)';
  return 'throw / reject';
}

/** Create a rejection outcome node for a function within a specific call tree. */
function createRejectionNode(
  ctx: GraphBuildContext,
  sourceNodeId: string,
  rootId: string,
  funcName: string,
  rejectionInfo: RejectionInfo,
): void {
  const treeKey = `${rootId}_${funcName}`;

  if (!ctx.rejectionNodesByTree.has(treeKey)) {
    const rejectionNodeId = `outcome_${rootId}_${funcName}`;

    ctx.nodes.push({
      id: rejectionNodeId,
      functionName: getRejectionLabel(rejectionInfo.rejectionType),
      baseFunctionName: `${funcName}_rejection`,
      filePath: ctx.fileName,
      callLine: rejectionInfo.firstRejectionLine,
      promiseState: 'rejected',
      pathConditions: rejectionInfo.rejectionPathConditions,
    });

    ctx.rejectionNodesByTree.set(treeKey, rejectionNodeId);
  }

  const rejectionNodeId = ctx.rejectionNodesByTree.get(treeKey)!;
  ctx.edges.push({
    id: `e_${sourceNodeId}_${rejectionNodeId}`,
    source: sourceNodeId,
    target: rejectionNodeId,
  });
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
  const stateAtCall = executor.states.find(s => s.line === callLine);
  const pathConds = filterControlFlowConditions(
    stateAtCall?.pathConditions ?? [],
  );

  const node: GraphNode = {
    id: rootId,
    functionName: displayName,
    baseFunctionName: getFunctionSignature(func) || funcName,
    filePath: ctx.fileName,
    callLine,
    promiseState: 'synchronous',
    pathConditions: pathConds,
  };
  if (isEntryPoint) {
    node.isEntryPoint = true;
  }
  ctx.nodes.push(node);

  const rejectionInfo = ctx.rejectionInfoByFunc.get(funcName);
  if (rejectionInfo?.hasRejection) {
    createRejectionNode(ctx, rootId, rootId, funcName, rejectionInfo);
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
): void {
  const calls = getDirectCalls(func);
  const executor = symbolicExecution(func);

  for (const call of calls) {
    if (!Node.isCallExpression(call)) continue;

    const calleeName = call.getExpression().getText();
    if (!ctx.funcMap.has(calleeName)) continue;

    const calleeFunc = ctx.funcMap.get(calleeName)!;
    const nodeId = nextId(ctx);
    const line = call.getStartLineNumber();
    const args = call
      .getArguments()
      .map(a => a.getText())
      .join(', ');

    const stateAtCall = executor.states.find(s => s.line === line);
    const pathConds = filterControlFlowConditions([
      ...parentPathConditions,
      ...(stateAtCall?.pathConditions ?? []),
    ]);

    // Determine promise status for this call site
    const callParent = call.getParent();
    const isAwaited = callParent && Node.isAwaitExpression(callParent);
    const chain = getPromiseChainInfo(call);
    const isObserved = !!isAwaited || chain.isChained;
    const isPromise = returnsPromise(calleeFunc);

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

    ctx.nodes.push({
      id: nodeId,
      functionName: args ? `${calleeName}(${args})` : `${calleeName}()`,
      baseFunctionName: getFunctionSignature(calleeFunc) || calleeName,
      filePath: ctx.fileName,
      callLine: line,
      promiseState,
      pathConditions: pathConds,
    });

    ctx.edges.push({
      id: `e_${parentId}_${nodeId}`,
      source: parentId,
      target: nodeId,
    });

    // Attach rejection node if this function can reject
    const rejectionInfo = ctx.rejectionInfoByFunc.get(calleeName);
    if (rejectionInfo?.hasRejection) {
      createRejectionNode(ctx, nodeId, rootId, calleeName, rejectionInfo);
    }

    // Recurse into callee if not already on this path (cycle prevention)
    if (!visited.has(calleeName)) {
      const pathVisited = new Set(visited);
      pathVisited.add(calleeName);
      expandFunction(ctx, nodeId, calleeFunc, pathVisited, rootId, pathConds);
    }
  }
}
