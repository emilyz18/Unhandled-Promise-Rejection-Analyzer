import { useMemo } from "react";
import type { AnalysisResult } from "../../../../types.ts";
import { type Theme, tokens } from "../../theme.ts";
import "./FunctionSelector.css";

interface FunctionSelectorProps {
  result: AnalysisResult | null;
  selectedFunctionName: string | null;
  onSelectFunction: (functionName: string | null) => void;
  theme: Theme;
}

export function FunctionSelector({
  result,
  selectedFunctionName,
  onSelectFunction,
  theme,
}: FunctionSelectorProps) {
  const t = tokens[theme];

  // Get all unique function names sorted by first appearance
  const functions = useMemo(() => {
    if (!result) return [];

    // Track unique function names and their first line number
    const functionMap = new Map<string, number>();

    for (const n of result.nodes) {
      // Skip outcome nodes
      if (n.id.startsWith("outcome_")) continue;

      // Use baseFunctionName with full signature (e.g., "fetchUser(id)")
      if (n.baseFunctionName && !functionMap.has(n.baseFunctionName)) {
        functionMap.set(n.baseFunctionName, n.callLine ?? 0);
      }
    }

    // Convert to array and sort by first appearance
    return Array.from(functionMap.entries())
      .map(([name, lineNum]) => ({ name, lineNum }))
      .sort((a, b) => a.lineNum - b.lineNum);
  }, [result]);

  if (!result || functions.length === 0) {
    return null;
  }

  return (
    <div
      className="function-selector"
      style={{ background: t.panelBg, borderColor: t.border }}
    >
      <label
        htmlFor="function-dropdown"
        className="function-selector-label"
        style={{ color: t.textMuted }}
      >
        Function:
      </label>
      <select
        id="function-dropdown"
        className="function-selector-dropdown"
        value={selectedFunctionName ?? ""}
        onChange={(e) => onSelectFunction(e.target.value || null)}
        style={{
          background: t.editorBg,
          color: t.text,
          borderColor: t.border,
        }}
      >
        <option value="">All Functions</option>
        {functions.map((fn) => (
          <option key={fn.name} value={fn.name}>
            {fn.name}
          </option>
        ))}
      </select>
    </div>
  );
}
