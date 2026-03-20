type StateStyle = {background: string; border: string; color: string};

const stateStyles: Record<string, StateStyle> = {
  neutral:             {background: '#f9fafb', border: '#9ca3af', color: '#111827'},
//   handled:             {background: '#9FE1CB', border: '#0F6E56', color: '#04342C'},
//   handled_propagated:  {background: '#E1F5EE', border: '#0F6E56', color: '#085041'},
  unhandled:           {background: '#FED1D1', border: '#DC2626', color: '#7F1D1D'},
  unobserved:          {background: '#FAEEDA', border: '#BA7517', color: '#412402'},
//   resolve:             {background: '#E1F5EE', border: '#0F6E56', color: '#085041'},
  rejected:              {background: '#FCEBEB', border: '#A32D2D', color: '#501313'},
};

export function Legend() {
  const legendItems: {label: string; key: keyof typeof stateStyles; description?: string}[] = [
    {label: 'neutral', key: 'neutral', description: 'No promise issues'},
    {label: 'unhandled', key: 'unhandled', description: 'A promise is created but its result is ignored'},
    {label: 'unobserved', key: 'unobserved', description: 'A promise is created but never awaited or chained'},
    {label: 'rejected', key: 'rejected'},
  ];

  return (
    <div
      style={{
        background: '#ffffff',
        border: '1px solid #e5e7eb',
        borderRadius: 8,
        padding: '12px 16px',
        fontSize: 11,
        fontFamily: 'monospace',
        boxShadow: '0 1px 4px rgba(0,0,0,0.08)',
        minWidth: 160,
      }}>
      <div
        style={{
          fontWeight: 600,
          marginBottom: 8,
          fontSize: 12,
          color: '#374151',
          fontFamily: 'monospace',
        }}>
        Legend
      </div>
      {legendItems.map(({label, key, description}) => {
        const style = stateStyles[key];
        return (
          <div
            key={key}
            style={{
              display: 'flex',
              gap: 8,
              marginBottom: description ? 10 : 6,
            }}>
            <div
              style={{
                width: 14,
                height: 14,
                borderRadius: 3,
                background: style.background,
                border: `1.5px solid ${style.border}`,
                flexShrink: 0,
                marginTop: 1,
              }}
            />
            <div>
              <div style={{color: '#374151', marginBottom: description ? 2 : 0}}>{label}</div>
              {description && (
                <div style={{color: '#6B7280', fontSize: 10, lineHeight: 1.3}}>
                  {description}
                </div>
              )}
            </div>
          </div>
        );
      })}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          marginTop: 8,
          paddingTop: 8,
          borderTop: '1px solid #e5e7eb',
        }}>
        <div
          style={{
            width: 24,
            height: 2,
            background: '#9ca3af',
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
              borderLeft: '6px solid #9ca3af',
            }}
          />
        </div>
        <span style={{color: '#374151'}}>call edge</span>
      </div>
    </div>
  );
}
