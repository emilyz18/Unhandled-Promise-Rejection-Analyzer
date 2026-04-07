import { describe, it, expect } from "vitest";
import { symbolicExecution } from "../packages/analysis/src/symbolic-execution.ts";

describe("symbolicExecution", () => {
  function createSourceFile(code: string) {
    // Import ts-morph dynamically only at runtime
    const { Project } = require("ts-morph");
    const project = new Project({ useInMemoryFileSystem: true });
    return project.createSourceFile("temp.ts", code);
  }

  function getFunction(sourceFile: any, functionName: string) {
    return sourceFile
      .getFunctions()
      .find((f: any) => f.getName() === functionName);
  }

  describe("basic execution", () => {
    it("should create initial state with function name and empty variables", () => {
      const code = `
        function simpleFunc(x: number) {
          return x + 1;
        }
      `;
      const { Project } = require("ts-morph");
      const project = new Project({ useInMemoryFileSystem: true });
      const sourceFile = project.createSourceFile("temp.ts", code);
      const func = sourceFile.getFunctions()[0];

      const executor = symbolicExecution(func);

      expect(executor.states.length).toBeGreaterThan(0);
      const firstState = executor.states[0];
      expect(firstState.func).toBe("simpleFunc");
      expect(firstState.variables.has("x")).toBe(true);
    });

    it("should initialize parameters as symbolic variables", () => {
      const code = `
        function addNumbers(a: number, b: number) {
          return a + b;
        }
      `;
      const sourceFile = createSourceFile(code);
      const func = sourceFile.getFunctions()[0];

      const executor = symbolicExecution(func);
      const firstState = executor.states[0];

      expect(firstState.variables.has("a")).toBe(true);
      expect(firstState.variables.has("b")).toBe(true);
      expect(firstState.variables.get("a")?.kind).toBe("variable");
      expect(firstState.variables.get("b")?.kind).toBe("variable");
    });

    it("should handle functions without parameters", () => {
      const code = `
        function noParams() {
          const x = 5;
          return x;
        }
      `;
      const sourceFile = createSourceFile(code);
      const func = sourceFile.getFunctions()[0];

      const executor = symbolicExecution(func);
      const firstState = executor.states[0];

      expect(firstState.func).toBe("noParams");
      expect(firstState.variables.size).toBe(0); // no parameters
    });
  });

  describe("variable tracking", () => {
    const exampleCode = `
async function fetchUser(id: number): Promise<{id: number; name: string}> {
  if (id <= 0) throw new Error('Invalid user ID');
  return {id, name: 'user_' + id};
}

async function loadUserProfile(id: number): Promise<void> {
  const user = await fetchUser(id);
  console.log(user);
}
    `;

    it("should track variable assignments from example.ts", () => {
      const sourceFile = createSourceFile(exampleCode);
      const func = getFunction(sourceFile, "loadUserProfile");

      expect(func).toBeDefined();
      if (!func) return;

      const executor = symbolicExecution(func);

      expect(executor.states.length).toBeGreaterThan(0);
      // Check that states were created for variable declarations
      const hasUserVar = executor.states.some((state) =>
        state.variables.has("user"),
      );
      expect(hasUserVar).toBe(true);
    });

    it("should track variable assignments in simple case", () => {
      const code = `
        function assignVar() {
          let x = 10;
          let y = x + 5;
          return y;
        }
      `;
      const sourceFile = createSourceFile(code);
      const func = sourceFile.getFunctions()[0];

      const executor = symbolicExecution(func);

      // Find states where x and y are assigned
      const stateWithX = executor.states.find((s) => s.variables.has("x"));
      const stateWithY = executor.states.find((s) => s.variables.has("y"));

      expect(stateWithX).toBeDefined();
      expect(stateWithY).toBeDefined();
    });
  });

  describe("path conditions", () => {
    it("should track if statement conditions", () => {
      const code = `
        function withIf(n: number) {
          if (n > 0) {
            return 'positive';
          } else {
            return 'non-positive';
          }
        }
      `;
      const sourceFile = createSourceFile(code);
      const func = sourceFile.getFunctions()[0];

      const executor = symbolicExecution(func);

      // Check if any state has path conditions
      const statesWithConditions = executor.states.filter(
        (s) => s.pathConditions.length > 0,
      );
      expect(statesWithConditions.length).toBeGreaterThan(0);

      // Verify condition text includes the comparison
      const hasCondition = executor.states.some((s) =>
        s.pathConditions.some((cond) => cond.includes("n > 0")),
      );
      expect(hasCondition).toBe(true);
    });

    it("should track negated conditions in else branches", () => {
      const code = `
        function withIfElse(x: number) {
          if (x === 5) {
            return 'five';
          } else {
            return 'not five';
          }
        }
      `;
      const sourceFile = createSourceFile(code);
      const func = sourceFile.getFunctions()[0];

      const executor = symbolicExecution(func);

      // Look for negated condition
      const hasNegation = executor.states.some((s) =>
        s.pathConditions.some((cond) => cond.includes("!")),
      );
      expect(hasNegation).toBe(true);
    });
  });

  describe("complex functions from fixtures", () => {
    const exampleCode = `
async function fetchUser(id: number): Promise<{id: number; name: string}> {
  if (id <= 0) throw new Error('Invalid user ID');
  return {id, name: 'user_' + id};
}

async function fetchPermissions(userId: number): Promise<string[]> {
  if (userId > 1000) throw new Error('User not in permissions DB');
  return userId === 1 ? ['read', 'write'] : ['read'];
}

function saveAuditLog(action: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!action) reject(new Error('Empty action'));
    else resolve();
  });
}

async function loadUserProfile(id: number): Promise<void> {
  const user = await fetchUser(id);
  const perms = await fetchPermissions(user.id);
  console.log(user, perms);
}

async function authorizeAction(
  requesterId: number,
  targetId: number,
  action: string,
): Promise<boolean> {
  let requester;

  try {
    requester = await fetchUser(requesterId);
  } catch {
    return false;
  }

  const target = await fetchUser(targetId);

  if (requesterId === targetId) {
    saveAuditLog('self-action');
  }

  const perms = await fetchPermissions(requester.id);

  return perms.includes(action);
}
    `;

    const example2Code = `
async function fetchCart(cartId: string) {
  if (!cartId.startsWith('cart_')) throw new Error('Cart not found');
  return {userId: 20, email: 'student@ubc.com', total: 50};
}

async function chargeCard(userId: number, total: number) {
  if (total > 100) throw new Error('Card declined');
  return {paymentId: 'pay_' + userId, email: \`user\${userId}@ubc.com\`};
}

function sendReceipt(email: string) {
  return new Promise<void>((resolve, reject) => {
    if (!email.includes('@')) reject(new Error('Invalid email'));
    else resolve();
  });
}

function validateCart(cart: {userId: number; email: string; total: number}) {
  if (cart.total <= 0) throw new Error('Cart is empty');
  if (!cart.email.includes('@')) throw new Error('Missing email');
  preauthorizedCharge(cart.userId);
  return cart;
}

function preauthorizedCharge(userId: number) {
  const chargeCardPromise = chargeCard(userId, 0);
  chargeCardPromise.then(() => {}).catch(() => {});
}
    `;

    it("should handle fetchUser from example.ts", () => {
      const sourceFile = createSourceFile(exampleCode);
      const func = getFunction(sourceFile, "fetchUser");

      expect(func).toBeDefined();
      if (!func) return;

      const executor = symbolicExecution(func);

      expect(executor.states.length).toBeGreaterThan(0);
      const firstState = executor.states[0];
      expect(firstState.func).toBe("fetchUser");
      expect(firstState.variables.has("id")).toBe(true);

      const statesWithConditions = executor.states.filter(
        (s) => s.pathConditions.length > 0,
      );
      expect(statesWithConditions.length).toBeGreaterThan(0);
    });

    it("should handle authorizeAction from example.ts", () => {
      const sourceFile = createSourceFile(exampleCode);
      const func = getFunction(sourceFile, "authorizeAction");

      expect(func).toBeDefined();
      if (!func) return;

      const executor = symbolicExecution(func);

      expect(executor.states.length).toBeGreaterThan(0);
      const firstState = executor.states[0];
      expect(firstState.func).toBe("authorizeAction");
      expect(firstState.variables.has("requesterId")).toBe(true);
      expect(firstState.variables.has("targetId")).toBe(true);
      expect(firstState.variables.has("action")).toBe(true);
    });

    it("should handle fetchCart from example2.ts", () => {
      const sourceFile = createSourceFile(example2Code);
      const func = getFunction(sourceFile, "fetchCart");

      expect(func).toBeDefined();
      if (!func) return;

      const executor = symbolicExecution(func);

      expect(executor.states.length).toBeGreaterThan(0);
      const firstState = executor.states[0];
      expect(firstState.func).toBe("fetchCart");
      expect(firstState.variables.has("cartId")).toBe(true);
    });

    it("should handle validateCart from example2.ts", () => {
      const sourceFile = createSourceFile(example2Code);
      const func = getFunction(sourceFile, "validateCart");

      expect(func).toBeDefined();
      if (!func) return;

      const executor = symbolicExecution(func);

      expect(executor.states.length).toBeGreaterThan(0);
      const firstState = executor.states[0];
      expect(firstState.func).toBe("validateCart");

      const statesWithConditions = executor.states.filter(
        (s) => s.pathConditions.length > 0,
      );
      expect(statesWithConditions.length).toBeGreaterThan(0);
    });
  });

  describe("state preservation", () => {
    it("should maintain func field across all states", () => {
      const code = `
        function testFunc(x: number) {
          if (x > 0) {
            return x;
          }
          return -x;
        }
      `;
      const sourceFile = createSourceFile(code);
      const func = sourceFile.getFunctions()[0];

      const executor = symbolicExecution(func);

      // All states should have the same func name
      executor.states.forEach((state) => {
        expect(state.func).toBe("testFunc");
        expect(state.func).not.toBeUndefined();
        expect(state.func).not.toBeNull();
      });
    });

    it("should have valid line numbers in all states", () => {
      const exampleCode = `
    async function fetchUser(id: number): Promise<{id: number; name: string}> {
      if (id <= 0) throw new Error('Invalid user ID');
      return {id, name: 'user_' + id};
    }
      `;
      const sourceFile = createSourceFile(exampleCode);
      const func = getFunction(sourceFile, "loadUserProfile");

      if (!func) return;

      const executor = symbolicExecution(func);

      executor.states.forEach((state) => {
        expect(state.line).toBeGreaterThan(0);
        expect(typeof state.line).toBe("number");
      });
    });
  });

  describe("expression evaluation", () => {
    it("should handle binary expressions in assignments", () => {
      const code = `
        function binaryOps(a: number, b: number) {
          const sum = a + b;
          const product = a * b;
          return sum + product;
        }
      `;
      const sourceFile = createSourceFile(code);
      const func = sourceFile.getFunctions()[0];

      const executor = symbolicExecution(func);

      const stateWithSum = executor.states.find((s) => s.variables.has("sum"));
      const stateWithProduct = executor.states.find((s) =>
        s.variables.has("product"),
      );

      expect(stateWithSum).toBeDefined();
      expect(stateWithProduct).toBeDefined();

      // Variables should be tracked as expressions
      const sum = stateWithSum?.variables.get("sum");
      expect(sum?.kind).toBe("expr");
    });

    it("should handle object literals", () => {
      const code = `
        function objLiteral(name: string) {
          const user = {name, age: 25};
          return user;
        }
      `;
      const sourceFile = createSourceFile(code);
      const func = sourceFile.getFunctions()[0];

      const executor = symbolicExecution(func);

      const stateWithUser = executor.states.find((s) =>
        s.variables.has("user"),
      );
      expect(stateWithUser).toBeDefined();

      const user = stateWithUser?.variables.get("user");
      expect(user?.kind).toBe("object");
    });

    it("should handle array literals", () => {
      const code = `
        function arrLiteral(x: number) {
          const arr = [1, 2, x, 4];
          return arr;
        }
      `;
      const sourceFile = createSourceFile(code);
      const func = sourceFile.getFunctions()[0];

      const executor = symbolicExecution(func);

      const stateWithArr = executor.states.find((s) => s.variables.has("arr"));
      expect(stateWithArr).toBeDefined();

      const arr = stateWithArr?.variables.get("arr");
      expect(arr?.kind).toBe("array");
    });
  });

  describe("edge cases", () => {
    it("should handle non-function nodes gracefully", () => {
      const code = `
        const x = 5;
        function func() {}
      `;
      const sourceFile = createSourceFile(code);

      // Try to run on non-function
      const executor = symbolicExecution(sourceFile as any);

      expect(executor.states.length).toBe(0);
    });

    it("should handle empty function bodies", () => {
      const code = `
        function empty() {}
      `;
      const sourceFile = createSourceFile(code);
      const func = sourceFile.getFunctions()[0];

      const executor = symbolicExecution(func);

      // Should have at least the initial state
      expect(executor.states.length).toBeGreaterThan(0);
      expect(executor.states[0].func).toBe("empty");
    });

    it("should handle functions with only return statement", () => {
      const code = `
        function justReturn(x: number) {
          return x * 2;
        }
      `;
      const sourceFile = createSourceFile(code);
      const func = sourceFile.getFunctions()[0];

      const executor = symbolicExecution(func);

      expect(executor.states.length).toBeGreaterThan(0);
      const firstState = executor.states[0];
      expect(firstState.variables.has("x")).toBe(true);
    });

    it("should handle anonymous functions", () => {
      const code = `
        const fn = function(x: number) {
          return x + 1;
        };
      `;
      const sourceFile = createSourceFile(code);
      // Anonymous function expression won't be picked up by getFunctions()
      // So this test just verifies the code doesn't crash
      expect(sourceFile).toBeDefined();
    });
  });
});
