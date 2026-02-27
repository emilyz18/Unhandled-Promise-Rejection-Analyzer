# Checkin 1

## Team Discussions & Candidate Ideas

Our team has discussed building a **static analysis tool for TypeScript** with a visualization component. The tool could be delivered as either a VSCode extension or a standalone GUI.

We explored several candidate analysis directions:

- **Type safety analysis** — detecting overuse of `any` and other weak types
  - Visualization: percentage breakdown of weak vs. strong types
  - Implementation: potentially using `ts-morph`
- **Module dependency analysis**
- **Promise handling analysis**

### TA Feedback

- Suggested exploring **arithmetic operations** as an analysis target
- Other ideas included deadlocks, race conditions from asyn code or null pointers
- We don't need to make our own TypeScript AST and instead we can use TS Compiler API etc.
- Noted that the type safety idea may not be sufficiently applicable to TypeScript specifically

## Planned Follow-Up Tasks

- Determine which specific properties we will analyze for TypeScript
- Design how to visually represent those properties
