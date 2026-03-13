# Promise Analyzer

A TypeScript static analysis tool that detects unhandled promise rejections and visualizes the results as an interactive call graph.

## Prerequisites

- [Node.js](https://nodejs.org/) v18+
- [pnpm](https://pnpm.io/) v9+

Install pnpm if you don't have it:

```
npm install -g pnpm
```

## Getting Started

```
pnpm install
```

## Scripts

| Command        | Description                                         |
| -------------- | --------------------------------------------------- |
| `pnpm dev`     | Start the visualization dev server (localhost:5173)  |
| `pnpm analyze` | Run the analysis on the test fixture                |
| `pnpm build`   | Build all packages for production                   |

## Project Structure

```
packages/
  shared/          TypeScript types shared between analysis and visualization
  analysis/        Parses .ts files with ts-morph, detects promise handling, outputs IR
  visualization/   React + React Flow app that renders the IR as an interactive graph
```

**shared** defines the IR schema (`AnalysisResult`, `GraphNode`, `GraphEdge`) — the contract between the other two packages.

**analysis** reads a TypeScript file, walks the AST, checks whether each `await` is inside a `try/catch`, and produces a JSON graph of nodes (functions) and edges (calls) with handled/unhandled labels.

**visualization** renders the graph in the browser with color-coded nodes and animated edges. Currently uses hardcoded mock data — not yet wired to analysis output.
