import { useState } from "react";
import { type Theme, tokens } from "../../theme.ts";
import "./Legend.css";

export function Legend({ theme }: { theme: Theme }) {
  const t = tokens[theme];
  const [isExpanded, setIsExpanded] = useState(true);

  const legendItems = [
    {
      label: "neutral",
      bg: t.nodeNeutralBg,
      border: t.nodeNeutralBorder,
      description:
        "Promise handling doesn't apply at this call site —  go inside this function to fix promise issues",
    },
    {
      label: "unhandled",
      bg: t.nodeUnhandledBg,
      border: t.nodeUnhandledBorder,
      description:
        "Awaited but not handled, a rejection may propagate uncaught",
    },
    {
      label: "unobserved",
      bg: t.nodeUnobservedBg,
      border: t.nodeUnobservedBorder,
      description: "A promise is created but never awaited or chained",
    },
    {
      label: "rejected",
      bg: t.nodeRejectedBg,
      border: t.nodeRejectedBorder,
      description: "Function may throw or reject",
    },
  ] as const;

  return (
    <div
      className="legend-container"
      style={{
        background: t.panelBg,
        border: `1px solid ${t.border}`,
        padding: isExpanded ? "12px 16px" : "8px 16px",
      }}
    >
      <div className="legend-header" onClick={() => setIsExpanded(!isExpanded)}>
        <div className="legend-title" style={{ color: t.textMuted }}>
          Legend
        </div>
        <div
          className="legend-toggle"
          style={{
            color: t.textMuted,
            transform: isExpanded ? "rotate(0deg)" : "rotate(-90deg)",
          }}
        >
          ▼
        </div>
      </div>
      {isExpanded && (
        <>
          {legendItems.map((item) => (
            <div
              key={item.label}
              className="legend-item"
              style={{
                marginBottom:
                  "description" in item && item.description ? 10 : 6,
              }}
            >
              <div
                className="legend-item-color"
                style={{
                  background: item.bg,
                  border: `1.5px solid ${item.border}`,
                }}
              />
              <div className="legend-item-content">
                <div
                  className="legend-item-label"
                  style={{
                    color: t.textMuted,
                    marginBottom:
                      "description" in item && item.description ? 2 : 0,
                  }}
                >
                  {item.label}
                </div>
                {"description" in item && item.description && (
                  <div
                    className="legend-item-description"
                    style={{ color: t.textFaint }}
                  >
                    {item.description}
                  </div>
                )}
              </div>
            </div>
          ))}
          <div className="legend-edge-row" style={{ borderColor: t.border }}>
            <div
              className="legend-edge-line"
              style={{ background: t.edgeColor }}
            >
              <div
                className="legend-edge-arrow"
                style={{ borderLeftColor: t.edgeColor }}
              />
            </div>
            <span className="legend-edge-label" style={{ color: t.textMuted }}>
              call edge
            </span>
          </div>
          <div className="legend-edge-row" style={{ borderColor: t.border }}>
            <svg width="25" height="12" style={{ flexShrink: 0 }}>
              <line
                x1="0"
                y1="8"
                x2="18"
                y2="8"
                stroke={t.edgeRecursiveColor}
                strokeWidth="2"
                strokeDasharray="3,3"
              />
              <polygon points="17,4 24,8 17,12" fill={t.edgeRecursiveColor} />
            </svg>
            <span className="legend-edge-label" style={{ color: t.textMuted }}>
              recursive call
            </span>
          </div>
        </>
      )}
    </div>
  );
}
