import type { BarRow } from '../BarRows';
import { textWidth } from './axis';

const NS = 'http://www.w3.org/2000/svg';

/** Rows of bars as a drawing, for the picture people take away: on screen they are ordinary words and boxes. */
export const rowsSvg = (rows: readonly BarRow[], low: number, high: number, width: number): SVGSVGElement => {
  const svg = document.createElementNS(NS, 'svg');
  const el = (name: string, attrs: Record<string, string | number>, fill: string, text?: string) => {
    const node = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    node.style.fill = fill;
    if (text !== undefined) node.textContent = text;
    svg.append(node);
  };
  const partsOf = (row: BarRow) => row.parts ?? [{ value: row.value ?? null, text: row.text ?? '', color: row.color }];
  const names = Math.min(width * 0.4, Math.max(...rows.map((r) => textWidth(r.name) * 1.08)) + 12);
  const values = Math.max(...rows.flatMap((r) => (r.piled ? [r.text ?? ''] : partsOf(r).map((p) => p.text))).map((t) => textWidth(t) * 1.08)) + 10;
  const room = width - names - values;
  const X = (v: number) => names + ((v - low) / (high - low || 1)) * room;
  let y = 0;
  for (const row of rows) {
    const parts = partsOf(row);
    const lines = row.piled ? 1 : parts.length;
    const tall = lines * 16;
    el('text', { x: 0, y: y + tall / 2 + 5, 'font-size': 13 }, 'var(--ds-ink)', row.name);
    let run = 0;
    parts.forEach((part, k) => {
      if (part.value === null) return;
      const [a, b] = row.piled ? [X(run), X(run + part.value)] : [X(Math.min(0, part.value)), X(Math.max(0, part.value))];
      run += part.value;
      el('rect', { x: a, y: y + (row.piled ? 0 : k * 16) + 3, width: Math.max(1, b - a - (row.piled ? 1 : 0)), height: 11, rx: 2 }, part.color ?? (row.tone === 'moved' ? (part.value >= 0 ? 'var(--ds-success)' : 'var(--ds-danger-mark)') : 'var(--ds-chart-2)'));
      if (!row.piled) el('text', { x: width, y: y + k * 16 + 13, 'font-size': 12, 'text-anchor': 'end' }, 'var(--ds-ink)', part.text);
    });
    if (row.piled) el('text', { x: width, y: y + 13, 'font-size': 12, 'text-anchor': 'end' }, 'var(--ds-ink)', row.text);
    y += tall + 8;
  }
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(y));
  svg.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;left:0;top:0';
  return svg;
};
