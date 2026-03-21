export type Theme = 'light' | 'dark';

interface ThemeTokens {
  // surfaces
  bg: string;
  editorBg: string;
  panelBg: string;
  border: string;
  // text
  text: string;
  textMuted: string;
  textFaint: string;
  // buttons
  btnBg: string;
  btnText: string;
  btnSecBg: string;
  btnSecText: string;
  btnSecBorder: string;
  // graph
  gridColor: string;
  edgeColor: string;
  // node states (same in both modes — they need to pop)
  nodeNeutralBg: string;
  nodeNeutralBorder: string;
  nodeNeutralText: string;
  nodeUnhandledBg: string;
  nodeUnhandledBorder: string;
  nodeUnhandledText: string;
  nodeUnobservedBg: string;
  nodeUnobservedBorder: string;
  nodeUnobservedText: string;
  nodeRejectedBg: string;
  nodeRejectedBorder: string;
  nodeRejectedText: string;
}

const light: ThemeTokens = {
  bg: '#f9fafb',
  editorBg: '#ffffff',
  panelBg: '#ffffff',
  border: '#e5e7eb',
  text: '#111827',
  textMuted: '#374151',
  textFaint: '#9ca3af',
  btnBg: '#111827',
  btnText: '#ffffff',
  btnSecBg: '#ffffff',
  btnSecText: '#374151',
  btnSecBorder: '#d1d5db',
  gridColor: '#f0f0f0',
  edgeColor: '#9ca3af',
  nodeNeutralBg: '#f9fafb',
  nodeNeutralBorder: '#9ca3af',
  nodeNeutralText: '#111827',
  nodeUnhandledBg: '#FED1D1',
  nodeUnhandledBorder: '#DC2626',
  nodeUnhandledText: '#7F1D1D',
  nodeUnobservedBg: '#FAEEDA',
  nodeUnobservedBorder: '#BA7517',
  nodeUnobservedText: '#412402',
  nodeRejectedBg: '#FCEBEB',
  nodeRejectedBorder: '#A32D2D',
  nodeRejectedText: '#501313',
};

const dark: ThemeTokens = {
  bg: '#0f1117',
  editorBg: '#161820',
  panelBg: '#1a1c25',
  border: '#2e3039',
  text: '#e5e7eb',
  textMuted: '#9ca3af',
  textFaint: '#4b5563',
  btnBg: '#e5e7eb',
  btnText: '#111827',
  btnSecBg: '#1a1c25',
  btnSecText: '#9ca3af',
  btnSecBorder: '#2e3039',
  gridColor: '#1e2028',
  edgeColor: '#4b5563',
  nodeNeutralBg: '#1e2028',
  nodeNeutralBorder: '#4b5563',
  nodeNeutralText: '#e5e7eb',
  nodeUnhandledBg: '#3b1111',
  nodeUnhandledBorder: '#DC2626',
  nodeUnhandledText: '#FCA5A5',
  nodeUnobservedBg: '#3b2a0a',
  nodeUnobservedBorder: '#BA7517',
  nodeUnobservedText: '#FCD34D',
  nodeRejectedBg: '#2d1010',
  nodeRejectedBorder: '#A32D2D',
  nodeRejectedText: '#FCA5A5',
};

export const tokens: Record<Theme, ThemeTokens> = {light, dark};
