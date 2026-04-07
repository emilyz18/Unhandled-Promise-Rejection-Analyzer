# Promise Analyzer

Static analysis tool that detects unhandled promise rejections in TypeScript code and visualizes the results as an interactive call graph.

It parses TypeScript files using [ts-morph](https://ts-morph.com) to analyze how promise-returning function calls are handled in your code. The analyzer checks each function call to verify it's properly awaited, wrapped in error handling (`try/catch`, `.catch()`, or `.then()`, etc), or left unobserved. It generates a call graph highlighting functions with promise-handling issues: **unhandled**, **unobserved**, **neutral**, or **rejected** (see Visualization section for more details on these labels), while filtering out safe, properly-handled code. The result is rendered interactively in the browser with color-coded nodes. You can select any entry function to explore its complete call graph and identify where promise handling needs attention.

![Promise Analyzer Demo](img/demo.jpg)

## Setup

Requires **Node.js v18+** and **pnpm v9+**.

```bash
npm install -g pnpm   # if you don't have pnpm
pnpm install
```

## Usage

```bash
pnpm analyze    # Run analysis on the test fixture and print JSON output
pnpm dev        # Start the visualization dev server at localhost:5173
pnpm build      # Build all packages for production
```

`pnpm analyze` runs the analyzer against `packages/analysis/src/fixtures/example.ts` and prints a JSON result containing nodes (functions) and edges (calls) with their promise-handling status.

`pnpm dev` opens a React app at `localhost:5173` that renders the call graph using [React Flow](https://reactflow.dev) with pan, zoom, and animated edges.


// todo: information about how to interpret the call graph. using the "load example", explain how safe nodes are prunned, talk about the 4 labels, conditionals, line numbers, and expansion of rejection nodes


## Project Structure

This is a pnpm monorepo with two packages and a shared types file:

```
packages/
  types.ts            Shared IR schema (GraphNode, GraphEdge, AnalysisResult)
  analysis/src/
    index.ts           Core analysis — AST traversal, promise detection, IR output
    fixtures/example.ts Sample TypeScript file used as analysis input
  visualization/src/
    App.tsx            React Flow graph with color-coded nodes and animated edges
    main.tsx           React entry point
```

### Analysis

Reads a `.ts` file, finds all async functions and await expressions, and determines each function's promise state:

- **handled** — all awaits are inside a try/catch
- **unhandled** — at least one await is not inside a try/catch
- **unresolved** — async function with throws but no awaits

It also builds edges between functions based on call expressions, noting whether each call is awaited and/or wrapped in error handling. The output is a JSON object matching the `AnalysisResult` type in `packages/types.ts`.

### Visualization

Renders the analysis output as an interactive graph:

- **Green** nodes — handled promises
- **Red** nodes — unhandled promises
- **Yellow** nodes — unresolved promises

Edges are animated and labeled with call details (line number, handling status).
