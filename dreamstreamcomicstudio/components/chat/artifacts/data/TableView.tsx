// The table itself: headers that sort, numbers that line up, a small bar in the column being read, the first column held
// while the rest is swept sideways, and only the rows near the screen drawn when there are many.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '../../../../lib/utils';
import { Icon } from '../../../icons';
import { FOCUS_RING, FOCUS_RING_FLUSH, INK, MUTED, TONE_TEXT, TRANSITION, WIDGET_CAPTION, WIDGET_LABEL_SIZE, WRAP_TEXT, Z } from '../../studioDesign';
import { barSpan } from '../../tableColumns';
import { safeHref, Sparkline } from '../kit';
import { changeBetween } from './figures';
import { totalOf, type Cell, type Col, type Line, type Sort, type TableModel } from './tableModel';
import { useRowWindow } from './useRowWindow';

/** From this many rows on, only the ones near the screen are drawn, all of one height. */
const MANY = 80;
const ROW = 40;
const ROW_SUB = 56;

const LINK = `underline decoration-[var(--ds-hairline)] underline-offset-2 can-hover:hover:decoration-current rounded-[2px] ${FOCUS_RING}`;
// Lines belong to the cells: a held cell with a ground of its own would cover a line that belongs to its row.
const RULE = 'border-b border-solid border-[var(--ds-hairline-soft)] group-last/row:border-b-0';
const FOOT = 'border-t border-solid border-[var(--ds-hairline)]';
const CELL = 'border-0 px-3 py-2.5 align-top text-[length:var(--ds-text-base)] leading-5 first:ps-0 last:pe-0';

const alignOf = (col: Col): string => {
  const side = col.align ?? (col.end ? 'right' : 'left');
  return side === 'right' ? 'text-end' : side === 'center' ? 'text-center' : 'text-start';
};

const Bar: React.FC<{ col: Col; num: number }> = ({ col, num }) => {
  const { left, width } = barSpan(col.reads, num);
  const moved = col.reads.kind === 'change';
  return (
    <span
      aria-hidden="true"
      data-cell-bar=""
      className={cn(
        'pointer-events-none absolute inset-y-1.5 min-w-0.5 rounded-[3px] motion-reduce:transition-none',
        TRANSITION,
        !moved ? 'bg-ds-ink/[0.1]' : num >= 0 ? 'bg-[color:color-mix(in_srgb,var(--ds-success)_18%,transparent)]' : 'bg-[color:color-mix(in_srgb,var(--ds-danger-mark)_18%,transparent)]'
      )}
      style={{ insetInlineStart: `${left * 100}%`, width: `${width * 100}%` }}
    />
  );
};

/** Room for a header to stay within two lines when a narrow table squeezes its columns. */
const headRoom = (label: string): string => `${Math.min(14, Math.ceil(label.length / 2) + 2)}ch`;

const Body: React.FC<{ col: Col; cell: Cell; total: boolean; one: boolean }> = ({ col, cell, total, one }) => {
  if (col.kind === 'spark') {
    if (!cell.spark || cell.spark.length < 2) return <span className={MUTED}>{cell.spark?.length ? cell.spark[0] : 'No figures'}</span>;
    const change = changeBetween(cell.spark[0], cell.spark[cell.spark.length - 1]);
    return (
      <span className="inline-flex min-w-max items-center justify-end gap-2">
        <span aria-hidden="true" className="block w-16"><Sparkline values={cell.spark} color="var(--ds-muted)" height={20} width={64} fill={false} endDot /></span>
        <span className={cn('inline-block min-w-16', WIDGET_CAPTION)}>{change.words}</span>
      </span>
    );
  }
  const href = safeHref(cell.href);
  const words = cell.missing ? <span className={MUTED}>{col.end ? 'No figure' : 'Not given'}</span> : cell.text;
  const moved = col.reads.kind === 'change' && cell.num !== null && cell.num !== 0;
  return (
    <>
      <span className={cn('block', col.end ? 'min-w-max tabular-nums' : one ? 'truncate' : WRAP_TEXT, (total || col.kind === 'badge') && 'font-semibold', moved && (cell.num! > 0 ? TONE_TEXT.success : TONE_TEXT.danger))}>
        {href && !cell.missing ? <a href={href} target="_blank" rel="noopener noreferrer" className={LINK}>{words}</a> : <bdi>{words}</bdi>}
      </span>
      {cell.sub ? <span className={cn('block', WIDGET_CAPTION, one ? 'truncate' : WRAP_TEXT)}>{cell.sub}</span> : null}
    </>
  );
};

interface TableViewProps {
  table: TableModel;
  lines: readonly Line[];
  /** The rows the total at the foot counts; the ones shown when left out. */
  counted?: readonly Line[];
  /** The order the rows are in. With `onSort`, a header changes it. */
  sort: Sort | null;
  onSort?: (column: number) => void;
  /** The column that carries bars. */
  bars: number | null;
  label: string;
  /** Said of a row that is pointed at (a chart beside the table follows it). */
  onPoint?: (line: Line | null) => void;
  pointed?: number | null;
}

export const TableView: React.FC<TableViewProps> = ({ table, lines, counted = lines, sort, onSort, bars, label, onPoint, pointed = null }) => {
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  const [wide, setWide] = useState(false);
  const [swept, setSwept] = useState<'start' | 'middle' | 'end'>('start');
  const many = lines.length > MANY;
  const row = table.cols.some((c) => lines.slice(0, 50).some((l) => l.cells[c.index].sub)) ? ROW_SUB : ROW;
  const seen = useRowWindow(body, lines.length, row, many);

  const look = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const over = ((el.firstElementChild as HTMLElement | null)?.offsetWidth ?? 0) - el.clientWidth;
    setWide(over > 1);
    const at = Math.abs(el.scrollLeft);
    setSwept(at < 2 ? 'start' : at > over - 2 ? 'end' : 'middle');
  }, []);
  useEffect(() => {
    look();
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(look);
    watch.observe(el);
    if (el.firstElementChild) watch.observe(el.firstElementChild);
    return () => watch.disconnect();
  }, [look]);

  const adds = table.cols.map((c) => totalOf(table, counted, c));
  // A table that brings its own total needs no second one.
  const foot = adds.some(Boolean) && !table.lines.some((l) => l.total);
  const held = (extra: string) => cn('sticky start-0 min-w-32 bg-[var(--widget-ground,var(--ds-canvas))] can-hover:group-hover/row:bg-[image:linear-gradient(var(--ds-hover),var(--ds-hover))]', Z.chrome, wide && 'max-w-[9.5rem] pe-3', wide && swept !== 'start' && 'shadow-[1px_0_0_0_var(--ds-hairline)]', extra);

  return (
    // Its own layer: the held column stands over the rest of the table and over nothing else.
    <div className="relative isolate min-w-0">
      <div
        ref={box}
        onScroll={look}
        role={wide ? 'region' : undefined}
        aria-label={wide ? `${label}. Sweep sideways for more columns` : undefined}
        tabIndex={wide ? 0 : undefined}
        className={cn('min-w-0', wide ? 'overflow-x-auto overscroll-x-contain' : 'overflow-x-clip', FOCUS_RING)}
      >
        {/* Words stay whole: the message around it lets text break anywhere, which would squeeze a column to one letter a line. */}
        <table aria-label={label} aria-rowcount={many ? lines.length + 1 : undefined} className={cn('w-full border-separate border-spacing-0 [overflow-wrap:normal] [word-break:normal]', INK)}>
          <thead className={wide ? undefined : cn('sticky top-0 bg-[var(--widget-ground,var(--ds-canvas))]', Z.chrome)}>
            <tr>
              {table.cols.map((col, i) => {
                const active = sort?.column === i;
                const end = alignOf(col) === 'text-end';
                const inside = (
                  <>
                    {col.label || `Column ${i + 1}`}
                    {/* Out of the way of the words: before them over numbers, whose digits line up with the end of the label. */}
                    <Icon name={active && sort!.dir === 'asc' ? 'arrow-up' : 'arrow-down'} size={14} className={cn('absolute bottom-1', end ? 'end-full me-0.5' : 'start-full ms-0.5', TRANSITION, active ? 'opacity-100' : 'opacity-0 can-hover:group-hover/sort:opacity-60')} />
                  </>
                );
                return (
                  <th
                    key={i}
                    scope="col"
                    aria-sort={active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                    className={cn('border-0 border-b border-solid border-[var(--ds-hairline)] px-3 pb-1.5 align-bottom font-normal first:ps-0 last:pe-0', alignOf(col), i === 0 && held(''))}
                  >
                    {onSort && col.sortable ? (
                      <button
                        type="button"
                        onClick={() => onSort(i)}
                        style={{ minWidth: headRoom(col.label) }}
                        className={cn('group/sort relative inline-block rounded-[4px] py-0.5 coarse:min-h-11', end ? 'text-end' : 'text-start', WIDGET_LABEL_SIZE, active ? cn(INK, 'font-medium') : cn(MUTED, 'font-medium can-hover:hover:text-[var(--ds-ink)]'), TRANSITION, FOCUS_RING_FLUSH)}
                      >
                        {inside}
                      </button>
                    ) : (
                      <span style={{ minWidth: headRoom(col.label) }} className={cn('inline-block', WIDGET_LABEL_SIZE, MUTED, 'font-medium')}>{col.label}</span>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody ref={body}>
            {seen.from > 0 ? <tr aria-hidden="true"><td colSpan={table.cols.length} className="border-0 p-0" style={{ height: seen.from * row }} /></tr> : null}
            {lines.slice(seen.from, seen.to).map((line, k) => (
              <tr
                key={line.id}
                data-row={line.id}
                aria-rowindex={many ? seen.from + k + 2 : undefined}
                onPointerEnter={onPoint ? (e) => e.pointerType !== 'touch' && onPoint(line) : undefined}
                onPointerLeave={onPoint ? () => onPoint(null) : undefined}
                style={many ? { height: row } : undefined}
                className={cn('group/row can-hover:hover:bg-[var(--ds-hover)]', pointed === line.id && 'bg-[var(--ds-hover)]', line.total && 'font-semibold')}
              >
                {table.cols.map((col, i) => {
                  const cell = line.cells[i];
                  const drawn = bars === i && col.reads.bars && cell.num !== null && !line.total;
                  const Tag = i === 0 ? 'th' : 'td';
                  return (
                    <Tag
                      key={i}
                      {...(i === 0 ? { scope: 'row' as const } : {})}
                      className={cn(CELL, RULE, alignOf(col), many && 'py-0 align-middle', i === 0 ? held('text-start font-medium') : 'font-normal', !col.end && col.kind !== 'spark' && i > 0 && 'min-w-28 max-w-[22rem]', many && !col.end && 'max-w-[14rem] truncate', drawn && (col.reads.kind === 'change' ? 'min-w-36' : 'min-w-24'))}
                    >
                      <span className={drawn ? 'relative block' : 'contents'}>
                        {drawn ? <span aria-hidden="true" className="absolute -inset-x-1 -inset-y-1.5"><Bar col={col} num={cell.num!} /></span> : null}
                        <span className={drawn ? 'relative block' : 'contents'}><Body col={col} cell={cell} total={line.total} one={many} /></span>
                      </span>
                    </Tag>
                  );
                })}
              </tr>
            ))}
            {seen.to < lines.length ? <tr aria-hidden="true"><td colSpan={table.cols.length} className="border-0 p-0" style={{ height: (lines.length - seen.to) * row }} /></tr> : null}
          </tbody>
          {foot ? (
            <tfoot>
              <tr>
                {table.cols.map((col, i) =>
                  i === 0 ? (
                    <th key={i} scope="row" className={cn(CELL, FOOT, 'font-semibold text-start', held(''))}>{adds[0] ?? (counted.length > lines.length ? `Total of all ${counted.filter((l) => !l.total).length.toLocaleString()}` : 'Total')}</th>
                  ) : (
                    <td key={i} className={cn(CELL, FOOT, 'font-semibold tabular-nums', alignOf(col))}><span className="block min-w-max"><bdi>{adds[i] ?? ''}</bdi></span></td>
                  )
                )}
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
      {wide && swept !== 'end' ? <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 end-0 w-8 bg-gradient-to-l from-[var(--widget-ground,var(--ds-canvas))] to-transparent rtl:bg-gradient-to-r" /> : null}
    </div>
  );
};
