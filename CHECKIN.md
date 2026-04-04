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
    throw new Error("Invalid ID");
  }
  return "user_" + id;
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
    throw new Error("Invalid ID");
  }
  return "user_" + id;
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
    .then((id) => {
      console.log(id);
    })
    .catch((e) => {
      console.error(e);
    });

  // UNHANDLED: no catch handler
  fetchUser(1).then((id) => {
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
    .then((id) => {
      console.log(id);
    })
    .catch((e) => {
      console.error(e);
    });

  // UNRESOLVED: `.then()` handler is missing
  fetchUser(1);
}
```

![Example 2 Graph](img/example2.jpg)

## Notes about first user study results

- Background: User is from CPSC410 with experience in TypeScript and async programming
- Showed the user two example snippets of the input code, and also showed them the corresponding graph, as shown in the images above. Then the user is asked to compare the inputs with the graphs.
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

# Check-In 5

## Research Questions

- **RQ1:** How easily can users correctly classify types of problematic promises using the tool?
- **RQ2:** How interpretable is the visualization for users looking to fix problematic promises in their code?

## Study Design

We conducted a task-based user study with **2 participants** recruited from CPSC 310 and CPSC 319, ensuring baseline familiarity with TypeScript and Promises. The task domain was UBC course registration to control for domain knowledge.

**Materials:** `registration.ts`, a ~140-line TypeScript file containing 3 seeded bugs (an unhandled `await`, a `.then()` without `.catch()`, and a fire-and-forget call). Participants had **5 minutes per condition**.

**Two-condition structure:**

- **Condition A (Without Tool):** Participants were shown the raw TypeScript file and asked to find all unhandled promise rejections.
- **Condition B (With Tool):** Participants were shown the same file run through the Promise Analyzer and asked to find all unhandled promise rejections using the call graph.

A **think-aloud protocol** was used throughout, where participants narrated their reasoning as they worked.

### Warmup

Before the main task, participants were given a simple code snippet and asked to identify a synchronous, unhandled, and unobserved promise without using the tool. One participant needed clarification on what "handled" meant and was initially unsure whether "unhandled" and "unobserved" were mutually exclusive, but completed the warmup without major incident.

## Results

### Condition A — Without Tool

Participant A found **3/3 bugs in 4:39**. They identified the unhandled `await fetchCourse(courseId)` in `verifyEligibility` and the `.then()` without `.catch()` in `submitRegistration` relatively quickly, but nearly missed the fire-and-forget `submitRegistration` call in `main` until the final minute. They reported scanning specifically for `try/catch` blocks and `.catch()` calls, which made the fire-and-forget hard to notice since it resembled normal sequential code. They noted frustration with scrolling back and forth between function definitions and call sites, and said they likely would have missed bugs entirely in a larger file.

### Condition B — With Tool

Participant B found **3/3 bugs in 2:02**. The red nodes immediately drew attention to problematic functions. The fire-and-forget in `main` — which Participant A said was hard to catch — was visually obvious from the flagged edge to `submitRegistration`. Participant B expressed noticeably less frustration and higher confidence when using the tool.

## Observations

### Visualization Strengths

- The tree-like graph structure was immediately intuitive and felt natural to CS students.
- Color coding (green = safe, red = problem) was understood without explanation.
- The rejected-node markers were useful for tracing error propagation paths.
- The legend served as a helpful reference for promise classification definitions.
- Filters were noted as potentially very useful for longer programs.

### Visualization Issues

- The two shades of red for "unhandled" and "rejected" were hard to distinguish, especially in dark mode where contrast was insufficient.
- Call edges became tangled and hard to trace in denser graphs.
- Edge labels were hard to parse when multiple calls originated from one function; it was unclear whether labels described the call site or the callee.
- Directional arrows on edges were not noticed until late in the study; some edges went upward, which created ambiguity about graph direction.
- Error messages were occasionally hard to read and trace back to their originating nodes.
- No system theme detection — page refresh caused a white flash in dark mode.

### Analysis Limitations Identified

- Promises assigned to a variable and later handled via `.then().catch()` chains were not detected.
- Functions inside inline callback functions were not captured in the graph.
- The "synchronous" label was confusing — participants were unsure whether it referred to regular (non-async) functions or synchronous promise handling.
- Participants suggested renaming labels: "missing `.catch()`" or "not awaited" would more directly indicate the fix than "unhandled" or "unobserved."
- The graph communicated _that_ something was problematic but not always _why_ — participants still returned to source code to confirm causes. A hover tooltip showing the relevant code snippet was suggested.

## Post-Task Feedback

- Color coding was intuitive at a high level but needed better differentiation between red shades.
- Participants would use the tool in a real project, but noted the call graph may become too dense for multi-file codebases.
- For experienced developers, the tool was seen as more useful for checking AI-generated code or integrating into CI pipelines (e.g., GitHub Actions on PRs) than as a daily companion tool.

## Limitations

- Only **2 participants** (one per condition), limiting generalizability.
- A within-subjects crossover design (same participants, reversed conditions on a different task) would have strengthened internal validity.
- The warmup task may have primed participants with classification vocabulary, potentially inflating Condition A performance.

## Summary

|             | Without Tool | With Tool |
| ----------- | ------------ | --------- |
| Bugs found  | 3/3          | 3/3       |
| Time        | 4:39         | 2:02      |
| Frustration | High         | Low       |
| Confidence  | Moderate     | High      |

The Promise Analyzer reduced debugging time by ~56% and substantially improved user confidence. The visualization was immediately interpretable, though refinements to color contrast, edge layout, labeling, and hover context would further close the gap between identifying a problem and understanding its root cause.

RQ1: How easily can users debug problematic promises using our program?

- Overall, our users found our tool helpful. Without the promise analyzer, the user experienced significant difficulty debugging a program with promise issues, manually sifting back and forth through the code to understand what went wrong. On the other hand, using the analysis, our user expressed less frustration with the task because the program highlights likely issues along with their line numbers, allowing them to promptly pinpoint potential problematic promises. The user also raised some concerns regarding complete verification as the analysis is unable to handle certain edge cases, such as inline callback

RQ2: How interpretable is the visualization for users looking to fix problematic promises in their code?

- The visualization was easily digestible by our users. They were able to quickly make sense of the tree-like structure, which is second nature to computer science students and other programmers alike, to understand what and where a potential error was. Using the tool, they were much faster and confident at classifying a promise state. However, they noted that there was still room for improvement. Issues such as “tangled” call edges impeded the user’s ability to make out which function a call came from.

## Plans for Final Video (Possible Draft Version)

- Explain the goal of the project and what the visualization is doing
- Explain the nodes in the graph (e.g., edges are function calls, nodes have line numbers and conditions, etc.)
- Talk about user studies and how we updated our project:
  - Added legend
  - Added directed arrows
  - Clarified terminology, such as "unhandled", "unobserved", etc.
- Show the function switching dropdown
- Show "All Functions" mode

## Planned Timeline for Remaining Days

- **Fix viz issues** (dark mode contrast and filtering) — by next week _(Angelina)_
- **Working on handling loops** — by next week _(Kyaw)_
- **Handle recursive cases** — by next Monday _(Emily)_
  - Support basic visuals for simple recursive calls using self-directed arrows
  - Have unit tests where the code goes into an infinite loop but the analysis execution does not, and returns a working visualization
- **Fix rejection nodes** to be local to each function call — by next Monday _(Emily)_
- **Fix unit tests** — by next week
- **Find and fix bugs** against certain edge cases — by next week _(All)_

## Progress Against Timeline

We have met the goals we originally defined in Check-in 2, including finishing our visualization implementation, analysis implementation, and bug fixes on some basic edge cases.

However, halfway through development we had to change the original IR schema, so we need to rewrite the unit tests accordingly.
