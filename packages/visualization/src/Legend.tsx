import {useState} from 'react';
import {type Theme, tokens} from './theme.ts';

const FONT_MONO = 'monospace';

export function Legend({theme}: {theme: Theme}) {
  const t = tokens[theme];
  const [isExpanded, setIsExpanded] = useState(true);

  const legendItems = [
    {
      label: 'neutral',
      bg: t.nodeNeutralBg,
      border: t.nodeNeutralBorder,
      description: 'No promise issues',
    },
    {
      label: 'unhandled',
      bg: t.nodeUnhandledBg,
      border: t.nodeUnhandledBorder,
      description: 'A promise is created but its result is ignored',
    },
    {
      label: 'unobserved',
      bg: t.nodeUnobservedBg,
      border: t.nodeUnobservedBorder,
      description: 'A promise is created but never awaited or chained',
    },
    {label: 'rejected', bg: t.nodeRejectedBg, border: t.nodeRejectedBorder},
  ] as const;

  return (
    <div
      style={{
        background: t.panelBg,
        border: `1px solid ${t.border}`,
        borderRadius: 8,
        padding: isExpanded ? '12px 16px' : '8px 16px',
        fontSize: 11,
        fontFamily: FONT_MONO,
        boxShadow: '0 1px 4px rgba(0,0,0,0.08)',
        minWidth: 160,
      }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 8,
        }}>
        <div
          style={{
            fontWeight: 600,
            fontSize: 12,
            color: t.textMuted,
            fontFamily: FONT_MONO,
          }}>
          Legend
        </div>
        <button
          onClick={() => setIsExpanded(!isExpanded)}
          style={{
            background: 'transparent',
            border: 'none',
            color: t.textMuted,
            cursor: 'pointer',
            padding: '4px 8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 12,
            transition: 'transform 0.2s',
            transform: isExpanded ? 'rotate(0deg)' : 'rotate(-90deg)',
          }}>
          ▼
        </button>
      </div>
      {isExpanded && (
        <>
          {legendItems.map(item => (
        <div
          key={item.label}
          style={{
            display: 'flex',
            gap: 8,
            marginBottom: 'description' in item && item.description ? 10 : 6,
          }}>
          <div
            style={{
              width: 14,
              height: 14,
              borderRadius: 3,
              background: item.bg,
              border: `1.5px solid ${item.border}`,
              flexShrink: 0,
              marginTop: 1,
            }}
          />
          <div>
            <div
              style={{
                color: t.textMuted,
                marginBottom: 'description' in item && item.description ? 2 : 0,
              }}>
              {item.label}
            </div>
            {'description' in item && item.description && (
              <div style={{color: t.textFaint, fontSize: 10, lineHeight: 1.3}}>
                {item.description}
              </div>
            )}
          </div>
        </div>
      ))}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              marginTop: 8,
              paddingTop: 8,
              borderTop: `1px solid ${t.border}`,
            }}>
            <div
              style={{
                width: 24,
                height: 2,
                background: t.edgeColor,
                flexShrink: 0,
                position: 'relative',
              }}>
              <div
                style={{
                  position: 'absolute',
                  right: -1,
                  top: -3,
                  width: 0,
                  height: 0,
                  borderTop: '4px solid transparent',
                  borderBottom: '4px solid transparent',
                  borderLeft: `6px solid ${t.edgeColor}`,
                }}
              />
            </div>
            <span style={{color: t.textMuted}}>call edge</span>
          </div>
        </>
      )}
    </div>
  );
}
