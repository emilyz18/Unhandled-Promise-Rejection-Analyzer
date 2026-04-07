# Unhandled Promise Rejection Analyzer

Static analysis tool that detects unhandled promise rejections in TypeScript code and visualizes the results as an interactive call graph.

It parses TypeScript files using [ts-morph](https://ts-morph.com) to analyze how promise-returning function calls are handled in your code. The analyzer checks each function call to verify it's properly awaited, wrapped in error handling (`try/catch`, `.catch()`, or `.then()`, etc), or left unobserved. It generates a call graph highlighting functions with promise-handling issues: **unhandled**, **unobserved**, **neutral**, or **rejected** (see [node types](#node-types) for more details on these labels), while filtering out safe code where rejections are properly handled, or the function does not lead to a rejection. The result is rendered interactively in the browser with color-coded nodes. You can select any entry function to explore its complete call graph and identify where promise handling needs attention.

![Promise Analyzer Demo](img/demo.jpg)

## Setup

Requires **Node.js v22.6+** and **pnpm v9+**.

```bash
npm install -g pnpm   # if you don't have pnpm
pnpm install
```

## Usage

```bash
pnpm analyze    # Run analysis on the test fixture and print JSON output
pnpm dev        # Start the visualization dev server at localhost:5173
pnpm build      # Build all packages for production
pnpm test       # Run all 96 tests
```

`pnpm analyze` runs the analyzer against `packages/analysis/src/fixtures/example.ts` and prints a JSON result containing nodes (functions) and edges (calls) with their promise-handling status.

`pnpm dev` opens a React app at `localhost:5173` that renders the call graph using [React Flow](https://reactflow.dev).

**Please see [Demo](#demo) for more information on usage**

## Visualization

The visualization renders the analysis output as an interactive directed graph. Nodes represent function calls with potential promise-handling issues, cases where a rejection may propagate uncaught. Safe function calls are automatically pruned from the graph. This includes calls where rejections are properly handled or where the called function never rejects. This keeps the graph focused on actual problems while avoiding noise from safe code paths. Edges point from caller to callee, and each node displays the function name, line number, and any path conditions leading to the issue.

### Node Types

- **White**: neutral - Promise handling doesn't apply at this call site, go inside this function to fix promise issues. This is for the root node or synchronous functions that may create rejections that are uncaught deeper down the tree, but does not pose a direct problem at the call site.
- **Orange**: unhandled promises - Promises that are awaited but lack error handling, a rejection _may_ propagate uncaught.
- **Red**: unresolved promises - promises that are created, but never awaited or chained. This is the most severe.
- **Purple**: rejection - functions that may throw or reject. These nodes are collapsible to reduce clutter; expand them to see the specific line and path conditions leading to the rejection.

### Demo

Please see the [Demo folder](demo/) for a list of sample input code.

The [default example](demo/main-example.ts) demonstrates various promise-handling patterns, including async functions with rejections, error handling with try/catch, arrow functions, class methods, recursion, loops, and common edge cases like unobserved promises and conditional rejections.

#### How to interpret the loaded example

The graph only displays function calls with actual rejection-handling issues. Safe calls are pruned, even if they appear unsafe at first glance. This happens because the analyzer traverses upward through the call chain. If a called function properly handles all its promises internally, the call site is marked safe and won't appear in the graph.

Some example:

- **line 139**: `await loadUserSafe(42)` - This call appears unsafe (not wrapped in error handling), but since `loadUserSafe` internally handles all its promises with try/catch, the call is marked safe and pruned from the graph.

- **line 142**: `await loadUserUnsafe(-5)` - Even though `loadUserUnsafe` doesn't handle promises internally, this specific call is wrapped in try/catch, so it's marked safe and pruned from the graph.

- **line 147**: `await loadUserUnsafe(-5)` - This call lacks error handling, and since `loadUserUnsafe` contains unhandled promise calls internally, it's marked as **Unhandled** (orange) and displayed in the graph along with its problematic child calls.

- **Line 154**: `fireAndForget(99)` - This is a synchronous function that internally calls promise-returning functions (`fetchUser`, `saveAuditLog`) without error handling. Since it is not directly unhandled or unobserved but may propagate an uncaught rejection, it's marked as **Neutral** (white) in the graph.

- **line 15**: `fetchPermissions` - This function never rejects, it always returns successfully with an array of permissions. Since there's no potential rejection, all calls to this function are marked safe and pruned from the graph.

- **line 55**: `enrichUserData(1)` - An async function that's called but never awaited or chained, and it may reject unhandled. The unobserved promise displays as an **Unobserved** (red) node on the graph.

## Project Structure

This is a pnpm monorepo with two packages and a shared types file:

```
demo/                     Sample TypeScript files for testing analysis
packages/
  types.ts                Shared IR schema (GraphNode, GraphEdge, AnalysisResult)
  analysis/
    src/
      index.ts              Core analysis — AST traversal, promise detection,     IR output
      graph-builder.ts      Builds promise call graph from AST
      rejection.ts          Detects rejection and throw points
      ast-helpers.ts        Utilities for AST traversal and analysis
      symbolic-execution.ts     Path condition tracking
      symbolic-values.ts        Symbolic value handling
      types.ts                  Type definitions for analysis
      fixtures/                 Sample TypeScript files for analysis during development
  visualization/
    index.html            HTML entry point (Vite root)
    src/
      main.tsx            React entry point
      App.tsx             React Flow graph visualization with color-coded nodes
      layoutGraph.ts      Graph layout algorithms
      theme.ts            Theme and styling configuration
      components/
        function-selector/    Function selection dropdown
        legend/               Legend for node types
tests/                  Test suite (96 tests across 10 files)
  graph-construction.test.ts    Tests for graph building
  symbolic-execution.test.ts    Tests for symbolic execution
  loop-analysis.test.ts         Tests for loop analysis
  promise-state.test.ts         Tests for promise state detection
  and 6 more...
```

## Changes Since Proposal

- We added onto our supported features to also include recursion, and basic class methods and arrow functions.
- For our call graph, we decided to only show users nodes about potential functions that lack promise rejection handling, rather than all of resolved, rejected, neither. This was also communicated during Checkin meeting.
