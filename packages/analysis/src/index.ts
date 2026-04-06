import { Project, Node } from "ts-morph";
import type { AnalysisResult } from "../../types.ts";
import { getFunctionSignature } from "./ast-helpers.ts";
import { detectRejectionInfo } from "./rejection.ts";
import {
  createGraphBuildContext,
  createRootNode,
  expandFunction,
  resolveMethodName,
  propagateHandling,
  pruneNonRejectableNodes,
  pruneSafeNodes,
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
  const methodNames = new Set<string>();
  
  // Collect class methods first as ClassName.methodName
  // Skip abstract methods since they have no actual implementation
  for (const classDecl of sourceFile.getClasses()) {
    const className = classDecl.getName();
    for (const method of classDecl.getMethods()) {
      // Skip abstract methods - only collect concrete implementations
      if (method.isAbstract()) continue;
      
      const methodName = method.getName();
      if (methodName && className) {
        const qualifiedName = `${className}.${methodName}`;
        funcMap.set(qualifiedName, method);
        methodNames.add(methodName); // Track which names are methods
      }
    }
  }

  // Collect top-level functions (skip any that are already methods)
  for (const func of sourceFile.getFunctions()) {
    const name = func.getName();
    if (name && !methodNames.has(name)) {
      funcMap.set(name, func);
    }
  }

  // Collect arrow functions from variable declarations (const name = async () => { ... })
  for (const varDecl of sourceFile.getVariableDeclarations()) {
    const name = varDecl.getName();
    const initializer = varDecl.getInitializer();
    
    // Check if the initializer is an arrow function
    if (name && initializer && Node.isArrowFunction(initializer)) {
      funcMap.set(name, initializer);
    }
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
    const resolvedName = resolveMethodName(funcMap, calleeName);
    const func = funcMap.get(resolvedName);
    if (!func) continue;

    entryPoints.add(resolvedName);

    const args = expr
      .getArguments()
      .map(a => a.getText())
      .join(', ');
    const displayName = args ? `${resolvedName}(${args})` : `${resolvedName}()`;
    const callLine = expr.getStartLineNumber();

    const rootId = createRootNode(
      ctx,
      func,
      resolvedName,
      displayName,
      callLine,
      true,
    );
    expandFunction(ctx, rootId, func, new Set([resolvedName]), rootId, []);
  }

  // Create root nodes for non-entry-point functions (viewable in "All Functions" mode)
  for (const [name, func] of funcMap) {
    if (entryPoints.has(name)) continue;

    const signature = getFunctionSignature(func);
    let displayName: string;
    
    // Reconstruct qualified name for methods
    // name is like "BaseService.run", signature is like "run()"
    if (name.includes('.')) {
      // It's a method - preserve the qualified class.method format
      if (signature) {
        const methodName = signature.split('(')[0]; // Extract just the method name from signature
        const params = signature.substring(methodName.length); // Extract the parameters part
        displayName = `${name}${params}`; // Use qualified name with parameters
      } else {
        displayName = `${name}()`; // Fallback with empty params
      }
    } else {
      // It's a top-level function - use signature or name with empty params
      displayName = signature || `${name}()`;
    }
    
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

  // Post-process: remove safe nodes that don't have unsafe descendants, and calls to internally safe functions
  pruneSafeNodes(ctx.nodes, ctx.edges, funcMap);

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
