# Promise Analyzer

A TypeScript static analysis tool that detects unhandled promise rejections and visualizes the results as an interactive call graph.

## Prerequisites

- [Node.js](https://nodejs.org/) v18+
- [pnpm](https://pnpm.io/) v9+

Install pnpm if you don't have it:

```
npm install -g pnpm
```

## Setup

```
pnpm install
pnpm build
```

## Running

Start the visualization dev server:

```
pnpm dev
```

Then open http://localhost:5173 in your browser.

Run the analysis CLI on the test fixture:

```
node packages/analysis/dist/index.js
```

## Project Structure

This is a pnpm monorepo with three packages:

```
packages/
  shared/          Shared TypeScript types (the IR schema used by both packages)
  analysis/        Parses TypeScript source with ts-morph, outputs IR (nodes + edges)
  visualization/   React + React Flow app that renders the IR as an interactive graph
```

- **shared** defines the `AnalysisResult`, `GraphNode`, and `GraphEdge` types — the contract between analysis and visualization.
- **analysis** reads a `.ts` file, walks the AST, and produces IR JSON.
- **visualization** takes IR data and renders colored nodes (by promise state) with animated edges in the browser.
