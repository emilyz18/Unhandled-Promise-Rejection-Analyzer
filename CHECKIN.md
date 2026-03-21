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

---

# Checkin 3

## Mockup of how your project is planned to operate (as used for your first user study)

**Example one:**

```typescript
// This is the source code that will be analyzed.
// It contains one handled and one unhandled promise.

async function fetchUser(id: number): Promise<string> {
  if (id <= 0) {
    throw new Error('Invalid ID');
  }
  return 'user_' + id;
}

async function main() {
  // HANDLED: wrapped in try/catch
  try {
    const user = await fetchUser(1);
    console.log(user);
  } catch (e) {
    console.error(e);
  }

  // UNHANDLED: no try/catch
  const user2 = await fetchUser(-1);
  console.log(user2);
}
```

![Example 1 Graph](img/example1.jpg)

**Example two (more complex):**

```typescript
// Simple async function with resolve/reject
export async function fetchUser(id: number): Promise<string> {
  if (id <= 0) {
    throw new Error('Invalid ID');
  }
  return 'user_' + id;
}

// --- Async/await: handled and unhandled ---
async function mainHandledUnhandled() {
  // HANDLED: wrapped in try/catch
  try {
    const user = await fetchUser(1);
    console.log(user);
  } catch (e) {
    console.error(e);
  }

  // UNHANDLED: no try/catch
  const user2 = await fetchUser(-1);
  console.log(user2);
}

// --- Promise syntax: handled and unhandled ---
function mainPromiseSyntax() {
  // HANDLED: has catch handler
  fetchUser(1)
    .then(id => {
      console.log(id);
    })
    .catch(e => {
      console.error(e);
    });

  // UNHANDLED: no catch handler
  fetchUser(1).then(id => {
    console.log(id);
  });
}

// --- Unresolved promises: missing await ---
async function mainUnresolvedAwait() {
  // RESOLVED: async function is awaited
  const user = await fetchUser(1);

  // UNRESOLVED: `await` is missing
  const user2 = fetchUser(1);
}

// --- Unresolved promises: missing .then() ---
function mainUnresolvedThen() {
  // RESOLVED: promise has `.then()` handler
  fetchUser(1)
    .then(id => {
      console.log(id);
    })
    .catch(e => {
      console.error(e);
    });

  // UNRESOLVED: `.then()` handler is missing
  fetchUser(1);
}
```

![Example 2 Graph](img/example2.jpg)

## Notes about first user study results

- Showed the user two example snippets of the input code, and also showed them the corresponding graph
- In our current call graph, we only have a single node for a function, regardless of how many times the function is called. The user suggested that each function call should be a separate node, and the graph should be a directed graph with the caller pointing to the callee.
- The user also suggested that the wording we are using in our graph is a bit unclear, for example they found it confusing to differentiate between “unhandled” and “unresolved”, especially for “unresolved” since the corresponding function isn’t actually unresolved. They also mentioned that we could have a legend in our graph to better represent what colour represents what, and to differentiate between function call edges and conditional edges
- The user suggested an idea that we could include what exactly is problematic in the call graph, and suggested that users could be able to click/hover on a node, and then more information will be shown. We plan to consider this idea if we have additional time, but have not made any plans around it.

## Any changes to original design

- Decided to not implement vscode extension, and instead implement visualization as a web GUI
- Decided that checking for unresolved/resolved promises are out-of-scope for now, we will focus for checking for handled/unhandled promises for now

## Progress against the timeline planned for your team, including the specific goals you defined (as part of Check-in 2) for Check-in 3; any revisions to future Check-in goals

- Currently have a simple example input. Work on coming up with 1 or 2 good examples of the input, and also generate the visualization for those examples
- We currently have a hardcoded implementation checking for handled/unhandled promises for the async/await syntax, we need to ensure that this works for arbitrary files with basic control flow (ignoring loops for now) and do the same for the promise syntax
- Currently the visualization is hard-coded. We plan to add the implementation to bridge between the analysis and the visualization

---

# Checkin 4

## Status of Implementation So Far

We have finalized what the visualization component will look like, and decided on the components we will analyze.

![Example 3 Graph](img/example3.jpg)

We are currently working on a basic working version of our project that will work from end to end (from the input file to the call graph). This is currently in progress, planning to be done on March 21 (Sunday).

## Plans for Final User Study

User studies will be conducted next week - Kyaw and Brian

Before the user study, we plan to have a command line version of the project working.

## Planned Timeline for the Remaining Days

- Working end to end flow in browser (by March 21)
- Come up with ~2 other examples of the input (Roughly by March 21)
- Work on more detailed analysis (By next week's check-in):
  - Observation detection
  - Handling detection
- Work on call graph to populate the node with more detail (By next week's check-in)
- Allowing users to choose functions to generate the graph (By next week's check-in)

## Progress Against the Timeline

### Goals that we have finished/are in progress from Check-in 2

- Created mockup of how our project is planned to operate, including the visualization (done)
- Rough scaffolding (in progress)

### Goals that need to be done

- Items in the planned timeline (Done by Check-in 5)

### Revisions to Check-in 5 Goals

No major changes to Check-in 5 goals

## TA Feedback

- Want line numbers in either nodes/edges
  - E.g. if we call same function twice in main, those presumably should be different edges in the call graph, so we want to differentiate the first and second
- It would be fine to leave out the things we considered out of scope, specifically 3,4,5. 2 would be good to have from a user perspective but not required. 1 isn't really useful without having 2.
- Having end-to-end tests could be useful for TAs to prove that our data structure is verified
