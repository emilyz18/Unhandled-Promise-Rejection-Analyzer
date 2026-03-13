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

# Checkin 2

### Brief description of your planned program analysis (and visualisation, if applicable) ideas

- Our static analysis identifies unhandled promise rejects, tracing their control flow to find promises that might reject without being awaited or caught.
- Our visualization will include a call graph with control flow, showing which promises are handled.

### Notes of any important changes/feedback from TA discussion

- Confidence levels are not too helpful for visualization
- Visualization feedback: Display path conditions for resolving/rejecting (potential idea: display code, comment directly on the line)
- resolve/reject/nothing and then.catch chains are somewhat different problems, but overall relate to each other and won't be too hard to do
- Call graphs would work (highlighting path in control flow graph, distinguish 3 cases: reject, resolve, nothing)

### Any planned follow-up tasks or features still to design

- We plan to set up repo scaffolding, with some trivial examples where we will go through the AST of the source code as a first step. Then, we will implement a simple visualization component and iterate from there.

### Planned division of main responsibilities between team members

- Visualization component (call graph, conditions, filter by conditions needed to resolve/reject): Angelina, Emily
- Logic to traverse TypeScript AST (using TypeScript Compiler API/ts-morph) and create nodes for the call graph: Jeffrey, Brian, Kyaw

### Summary of progress so far

- Finalized project idea and main requirements
- Brainstorming visualizations
- Planned out initial steps

### Roadmap for what should be done when, including specific goals for completion by future check-in (propose at least three such goals per future check-in, along with who will work on them; you can revise these later as needed)

- By next week’s check-in, we will have a mockup of how our project is planned to operate. This will include:
  - Rough project scaffold (worked on by everyone)
  - Division of responsibilities
- By week 2, we plan to have some simple visualization implemented (Angelina, Emily), and working on improving the TypeScript AST logic (Jeffrey, Brian, Kyaw), and improving control flow graph node construction (Everyone)
- By week 3, we plan to have more concrete/edge cases implemented (Jeffrey, Brian, Kyaw), and working on refining our visualization (Angelina, Emily), as well as start manually testing for bugs (everyone)
