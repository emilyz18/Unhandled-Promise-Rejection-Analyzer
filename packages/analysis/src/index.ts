import { Project, Node } from "ts-morph";
import type { AnalysisResult } from "../../types.ts";
import { getFunctionSignature } from "./ast-helpers.ts";
import { detectRejectionInfo } from "./rejection.ts";
import {
  createGraphBuildContext,
  createRootNode,
  expandFunction,
  propagateHandling,
  pruneNonRejectableNodes,
} from "./graph-builder.ts";
import path from "node:path";
import fs from "node:fs";

export function analyzeSource(
  code: string,
  fileName: string = "input.ts",
): AnalysisResult {
  const project = new Project({ useInMemoryFileSystem: true });
  const sourceFile = project.createSourceFile(fileName, code);

  // Collect all function declarations by name
  const funcMap = new Map<string, Node>();
  for (const func of sourceFile.getFunctions()) {
    const name = func.getName();
    if (name) funcMap.set(name, func);
  }

  // Precompute rejection info for all functions
  const rejectionInfoByFunc = new Map<
    string,
    ReturnType<typeof detectRejectionInfo>
  >();
  for (const [funcName, func] of funcMap) {
    rejectionInfoByFunc.set(funcName, detectRejectionInfo(func));
  }

  const ctx = createGraphBuildContext(funcMap, rejectionInfoByFunc, fileName);

  // Entry point detection: top-level calls to known functions (e.g. `main()`)
  const entryPoints = new Set<string>();

  for (const stmt of sourceFile.getStatements()) {
    if (!Node.isExpressionStatement(stmt)) continue;
    const expr = stmt.getExpression();
    if (!Node.isCallExpression(expr)) continue;

    const calleeName = expr.getExpression().getText();
    const func = funcMap.get(calleeName);
    if (!func) continue;

    entryPoints.add(calleeName);

    const args = expr
      .getArguments()
      .map((a) => a.getText())
      .join(", ");
    const displayName = args ? `${calleeName}(${args})` : `${calleeName}()`;
    const callLine = expr.getStartLineNumber();

    const rootId = createRootNode(
      ctx,
      func,
      calleeName,
      displayName,
      callLine,
      true,
    );
    expandFunction(ctx, rootId, func, new Set([calleeName]), rootId, []);
  }

  // Create root nodes for non-entry-point functions (viewable in "All Functions" mode)
  for (const [name, func] of funcMap) {
    if (entryPoints.has(name)) continue;

    const displayName = getFunctionSignature(func) || name;
    const callLine = func.getStartLineNumber();

    const rootId = createRootNode(
      ctx,
      func,
      name,
      displayName,
      callLine,
      false,
    );
    expandFunction(ctx, rootId, func, new Set([name]), rootId, []);
  }

  // Post-process: reclassify "unhandled" nodes that are caught by an ancestor
  propagateHandling(ctx.nodes, ctx.edges);

  // Post-process: reclassify nodes whose subtree has no rejection paths as neutral
  pruneNonRejectableNodes(ctx.nodes, ctx.edges);

  return { nodes: ctx.nodes, edges: ctx.edges };
}

export function analyzeFile(filePath: string): AnalysisResult {
  const code = fs.readFileSync(filePath, "utf-8");
  return analyzeSource(code, path.basename(filePath));
}

// CLI entry point
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const inputPath = process.argv[2]
    ? path.resolve(
        import.meta.dirname,
        "..",
        "src",
        "fixtures",
        process.argv[2],
      )
    : path.resolve(import.meta.dirname, "..", "src", "fixtures", "example.ts");
  const result = analyzeFile(path.resolve(inputPath));
  console.log(JSON.stringify(result, null, 2));
}
