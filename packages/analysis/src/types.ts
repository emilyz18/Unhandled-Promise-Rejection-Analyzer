export type SymbolicLiteral = {
  kind: "literal";
  value: string | number | boolean | null | undefined;
};

export type SymbolicVariable = {
  kind: "variable";
  value: string; // symbol name
};

export type SymbolicExpression = {
  kind: "expr";
  value: {
    operator: string; // e.g., '+', '-', '*', '/', '&&', '||', '<function name>', etc.
    operands: SymbolicValue[];
  };
};

export type SymbolicObject = {
  kind: "object";
  value: Record<string, SymbolicValue>; // object properties
};

export type SymbolicArray = {
  kind: "array";
  value: SymbolicValue[]; // array items
};

export type SymbolicValue =
  | SymbolicLiteral
  | SymbolicVariable
  | SymbolicExpression
  | SymbolicObject
  | SymbolicArray;

export type PathCondition = string;

export interface SymbolicExecutionState {
  func: string; // function name
  line: number;
  variables: Map<string, SymbolicValue>; // variable name → symbolic value
  pathConditions: PathCondition[];
}

export interface SymbolicExecutor {
  states: SymbolicExecutionState[];
}
