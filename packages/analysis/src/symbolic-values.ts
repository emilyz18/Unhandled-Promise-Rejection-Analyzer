import type { SymbolicValue, SymbolicExecutionState } from "./types.ts";

export function cloneSymbolicValue(value: SymbolicValue): SymbolicValue {
  if (value.kind === "object") {
    return {
      kind: "object",
      value: Object.fromEntries(
        Object.entries(value.value).map(([k, v]) => [k, cloneSymbolicValue(v)]),
      ),
    };
  }

  if (value.kind === "array") {
    return {
      kind: "array",
      value: value.value.map(cloneSymbolicValue),
    };
  }

  if (value.kind === "expr") {
    return {
      kind: "expr",
      value: {
        operator: value.value.operator,
        operands: value.value.operands.map(cloneSymbolicValue),
      },
    };
  }

  return { ...value };
}

export function symbolicVariable(name: string): SymbolicValue {
  return { kind: "variable", value: name };
}

export function symbolicLiteral(
  value: string | number | boolean | null | undefined,
): SymbolicValue {
  return { kind: "literal", value };
}

export function symbolicExpression(
  operator: string,
  operands: SymbolicValue[],
): SymbolicValue {
  return { kind: "expr", value: { operator, operands } };
}

export function cloneState(
  state: SymbolicExecutionState,
): SymbolicExecutionState {
  const copied = new Map<string, SymbolicValue>();
  for (const [k, v] of state.variables.entries()) {
    copied.set(k, cloneSymbolicValue(v));
  }
  return {
    func: state.func,
    line: state.line,
    variables: copied,
    pathConditions: [...state.pathConditions],
  };
}
