// The drawing of a sheet's cells. Each row is drawn once and again only when something about it changed: scrolling down
// draws the rows that come into view and no others.
import React, { memo } from 'react';
import type { TextRun } from '../../../packages/platform-read/src/contract';
import { mergedBoxes, rowBoxes, type Box, type RowDraw } from './cellBoxes';
import { paint } from './inks';
import type { Layout } from './layout';
import { PAD } from './measure';

const px = (n: number): number => Math.round(n * 100) / 100;

const Runs: React.FC<{ runs: readonly TextRun[]; night: boolean; zoom: number }> = ({ runs, night, zoom }) => (
  <>
    {runs.map((r, i) => {
      const { color } = r.color ? paint(undefined, r.color, night) : { color: undefined };
      const style: React.CSSProperties = {
        ...(r.bold ? { fontWeight: 600 } : {}),
        ...(r.italic ? { fontStyle: 'italic' } : {}),
        ...(r.underline || r.strike ? { textDecoration: [r.underline && 'underline', r.strike && 'line-through'].filter(Boolean).join(' ') } : {}),
        ...(color ? { color } : {}),
        ...(r.shift ? { verticalAlign: r.shift === 'up' ? 'super' : 'sub', fontSize: 9 * zoom } : {})
      };
      return <span key={i} style={style}>{r.text}</span>;
    })}
  </>
);

/** More letters than a cell can show at any size, on one line and on many. The line above the sheet has all of them. */
const ON_A_LINE = 4_000;
const ON_LINES = 20_000;
const LOOKS = 200;
/** The words of a cell as far as they can be seen: a browser sets all of them, in every cell that is in view. */
const seen = (box: Box): Pick<Box, 'text' | 'runs'> => {
  const most = box.wrap ? ON_LINES : ON_A_LINE;
  if (box.text.length <= most) return { text: box.text, ...(box.runs && box.runs.length <= LOOKS ? { runs: box.runs } : {}) };
  return { text: box.align === 'end' && !box.wrap ? box.text.slice(-most) : box.text.slice(0, most) };
};

const Cell: React.FC<{ box: Box; from: number; zoom: number; night: boolean; middle: boolean; height: number; top?: number }> = ({ box, from, zoom, night, middle, height, top }) => {
  const at = box.spill ?? box;
  const pad = PAD * zoom;
  const indent = (box.indent ?? 0) * 9 * zoom;
  const style: React.CSSProperties = {
    insetInlineStart: px(at.start - from),
    width: px(at.width),
    ...(top === undefined ? {} : { top }),
    ...(box.height === undefined && top === undefined ? {} : { height }),
    paddingInline: pad,
    ...(indent ? (box.align === 'end' ? { paddingInlineEnd: pad + indent } : { paddingInlineStart: pad + indent }) : {}),
    ...(box.background ? { background: box.background } : {}),
    ...(box.color ? { color: box.color } : {}),
    ...(box.bold ? { fontWeight: 600 } : {}),
    ...(box.italic ? { fontStyle: 'italic' } : {}),
    ...(box.size ? { fontSize: box.size * zoom, lineHeight: 1.25 } : {}),
    ...(box.underline || box.strike ? { textDecoration: [box.underline && 'underline', box.strike && 'line-through'].filter(Boolean).join(' ') } : {})
  };
  const { text, runs } = seen(box);
  const words = runs ? <Runs runs={runs} night={night} zoom={zoom} /> : box.gap !== undefined ? <><span className="sheet-words">{box.text.slice(0, box.gap).trim()}</span><span className="sheet-words">{box.text.slice(box.gap).trim()}</span></> : text;
  return (
    <>
      {box.spill && box.background ? <div aria-hidden="true" className="sheet-ground" style={{ insetInlineStart: px(box.start - from), width: px(box.width), background: box.background, ...(top === undefined ? {} : { top, height }) }} /> : null}
      <div
        role="gridcell"
        aria-colindex={box.column + 1}
        className="sheet-cell"
        data-to={box.gap === undefined ? box.align : 'apart'}
        data-up={box.up ?? (middle && !box.wrap ? 'middle' : undefined)}
        data-wrap={box.wrap ? '' : undefined}
        data-spill={box.spill ? '' : undefined}
        data-link={box.link ? '' : undefined}
        data-fault={box.error && !box.color ? '' : undefined}
        data-quiet={box.unworked ? '' : undefined}
        style={box.spill ? { ...style, background: box.background ? undefined : 'var(--ds-surface)' } : style}
      >
        {box.bar ? <span aria-hidden="true" className="sheet-bar" style={{ insetInlineStart: `${box.bar.from * 100}%`, width: `${Math.max(0, box.bar.to - box.bar.from) * 100}%`, background: box.bar.background }} /> : null}
        {box.text ? (box.gap === undefined ? <span dir={/[\u0590-\u08ff\ufb1d-\ufefc]/.test(text) ? 'auto' : undefined} className="sheet-words">{words}</span> : words) : null}
        {box.line?.top ? <span aria-hidden="true" className="sheet-edge" data-at="top" /> : null}
        {box.line?.bottom ? <span aria-hidden="true" className="sheet-edge" data-at="bottom" /> : null}
        {box.note ? <span aria-hidden="true" className="sheet-note" /> : null}
      </div>
    </>
  );
};

export interface RowProps {
  draw: RowDraw;
  line: number;
  /** Columns to draw, both included, and where the box around the row begins. */
  from: number;
  to: number;
  origin: number;
  top: number;
  height: number;
}
export const Row = memo<RowProps>(({ draw, line, from, to, origin, top, height }) => {
  const { layout, night } = draw;
  const row = layout.row(line);
  const middle = height < 40 * layout.zoom;
  return (
    <div role="row" aria-rowindex={row + 1} className="sheet-row" data-bare={layout.sheet.head.bare ? '' : undefined} style={{ transform: `translateY(${top}px)`, height }}>
      {rowBoxes(draw, row, from, to).map((box) => <Cell key={box.column} box={box} from={origin} zoom={layout.zoom} night={night} middle={middle} height={height} />)}
    </div>
  );
});
Row.displayName = 'Row';

export const Merged = memo<{ draw: RowDraw; first: number; last: number; from: number; to: number; origin: number; above: number }>(({ draw, first, last, from, to, origin, above }) => {
  const boxes = mergedBoxes(draw, first, last, from, to);
  if (!boxes.length) return null;
  return (
    <div role="presentation" className="sheet-merged">
      {boxes.map((box) => <Cell key={`${box.top}:${box.column}`} box={box} from={origin} zoom={draw.layout.zoom} night={draw.night} middle={(box.height ?? 0) < 40 * draw.layout.zoom} height={(box.height ?? 1)} top={(box.top ?? 0) - above} />)}
    </div>
  );
});
Merged.displayName = 'Merged';

/**
 * The line where the held columns end. Words that run on over it are not cut by it, for as long as the columns beside
 * them are the ones that follow; scrolled sideways the line is whole again (`data-aside` in sheet.css).
 */
export const HeldEdge: React.FC<{ draw: RowDraw; lines: readonly number[]; columns: number; above: number }> = ({ draw, lines, columns, above }) => {
  if (!lines.length) return null;
  const { layout } = draw;
  const edge = layout.columns.start(columns) + 0.5;
  const joined = mergedBoxes(draw, lines[0], lines[lines.length - 1], 0, columns - 1).filter((b) => b.start + b.width > edge);
  const out: { top: number; height: number; over: boolean }[] = [];
  for (const line of lines) {
    const [top, height] = [layout.rows.start(line), layout.rows.size(line)];
    if (!height) continue;
    const over = joined.some((b) => top >= (b.top ?? 0) && top < (b.top ?? 0) + (b.height ?? 0)) || rowBoxes(draw, layout.row(line), 0, columns - 1).some((b) => b.spill && b.spill.start + b.spill.width > edge);
    const last = out[out.length - 1];
    if (last && last.over === over && Math.abs(last.top + last.height - top) < 0.5) last.height = top + height - last.top;
    else out.push({ top, height, over });
  }
  return out.map((s) => <span key={s.top} aria-hidden="true" className="sheet-hold" data-over={s.over ? '' : undefined} style={{ top: s.top - above, height: s.height }} />);
};

/** The lines between columns, drawn once for all rows; a coloured cell covers them. */
export const Lines = memo<{ layout: Layout; from: number; to: number; origin: number }>(({ layout, from, to, origin }) => {
  if (layout.sheet.head.bare) return null;
  const out: React.ReactNode[] = [];
  for (let c = from; c <= to; c += 1) if (layout.columns.size(c)) out.push(<span key={c} className="sheet-line" style={{ insetInlineStart: layout.columns.start(c + 1) - origin - 1 }} />);
  return <div aria-hidden="true" className="sheet-lines">{out}</div>;
});
Lines.displayName = 'Lines';
