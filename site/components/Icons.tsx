// Small inline marks. Each is paired with a text label wherever it carries meaning.
const base = { width: 14, height: 14, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, focusable: false } as const;

export const CheckIcon = () => (
  <svg {...base}><path d="M3 8.5l3.2 3.2L13 4.8" /></svg>
);
export const CrossIcon = () => (
  <svg {...base}><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg>
);
export const WarnIcon = () => (
  <svg {...base}><path d="M8 2.5l6 10.5H2z" /><path d="M8 7v2.6M8 11.4v.1" /></svg>
);
export const PartialIcon = () => (
  <svg {...base}><path d="M3 8h10" /></svg>
);
