// The tree of a data file. Every row is as high as the next, so only the ones in view are drawn and the millionth is found
// at once. A holder is folded with its row; a value is marked with it, and read in full in the line beside the tree.
import React, { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { holds, JSON_KIND, nameOf, wordsAt, type JsonTape } from '../../../packages/platform-read/src/json';
import type { ReaderMark } from '../../../services/reader/types';
import { Icon } from '../../icons';
import { Track } from '../sheet/axis';
import type { Bar } from '../sheet/useBar';
import { glanceAt, rowOf, type TreeRows } from './jsonTree';

export const FONT = 13;
const LINK = /^(?:https?:\/\/|mailto:)\S+$/i;
export const linkOf = (tape: JsonTape, node: number): string | null => {
  if (tape.kind[node] !== JSON_KIND.string || tape.end[node] - tape.start[node] > 2100) return null;
  const words = wordsAt(tape, node);
  return LINK.test(words) ? words : null;
};
/** "12 fields", "3 items", "1 item". */
export const sizeWords = (tape: JsonTape, node: number): string => {
  const n = tape.size[node];
  const one = tape.kind[node] === JSON_KIND.object ? 'field' : tape.lines && !node ? 'line' : 'item';
  return n ? `${n.toLocaleString('en-US')} ${n === 1 ? one : `${one}s`}` : 'empty';
};
const WORDS_IN_ROW = 400;

export interface TreeMark {
  id: string;
  as: ReaderMark['as'];
  hue?: number;
  noted?: boolean;
}
export interface TreeHandle {
  reveal(row: number, align: 'near' | 'center' | 'top'): void;
  boxOf(row: number): DOMRect | null;
  top(): { row: number; percent: number };
  press(key: string, shift: boolean): boolean;
  focus(): void;
}
export type TreePressed = 'select' | 'menu' | 'follow' | 'copy';

export interface TreePaneProps {
  ref?: React.Ref<TreeHandle>;
  scroller: React.RefObject<HTMLDivElement | null>;
  tape: JsonTape;
  /** What the first row is called: the file. */
  name: string;
  rows: TreeRows;
  open: ReadonlySet<number>;
  selected: number | null;
  marks: ReadonlyMap<number, readonly TreeMark[]>;
  zoom: number;
  touch: boolean;
  bar: Bar;
  isTable(node: number): boolean;
  onFold(node: number, how: 'one' | 'all'): void;
  onPressed(how: TreePressed, node: number): void;
  onMark(id: string): void;
  onTable(node: number): void;
  onTop(top: { row: number; percent: number }): void;
}

export const TreePane: React.FC<TreePaneProps> = ({ ref, scroller, tape, name, rows, open, selected, marks, zoom, touch, bar, isTable, onFold, onPressed, onMark, onTable, onTop }) => {
  const id = React.useId();
  const [view, setView] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = (): void => setView((was) => (was.width === el.clientWidth && was.height === el.clientHeight ? was : { width: el.clientWidth, height: el.clientHeight }));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [scroller]);
  const high = Math.round((touch ? 44 : 26) * Math.max(1, zoom));
  const [width, height] = [view.width || 1024, view.height || 640];
  const track = useMemo(() => new Track(rows.count * high, height), [rows.count, high, height]);
  const step = (width < 640 ? 14 : 20) * Math.min(1.25, zoom);
  // A value fifty deep would stand outside a phone: past this the lines stop moving in.
  const deepest = Math.max(3, Math.floor((width * 0.42) / step));

  const [seen, setSeen] = useState({ first: 0, last: 60, shift: 0 });
  const seenOf = useCallback((): { first: number; last: number; shift: number } => {
    const top = scroller.current?.scrollTop ?? 0;
    const down = track.toSheet(top);
    const around = Math.ceil((height * 0.7) / high);
    const first = Math.max(0, Math.floor(down / high) - around);
    const last = Math.min(rows.count - 1, Math.ceil((down + height) / high) + around);
    return { first, last, shift: Math.round(top - down) };
  }, [scroller, track, height, high, rows.count]);
  const drawn = useRef({ rows, track, seen });
  const current = drawn.current.rows === rows && drawn.current.track === track ? seen : seenOf();
  drawn.current = { rows, track, seen: current };

  const topNow = useCallback((): { row: number; percent: number } => {
    const el = scroller.current;
    const top = el?.scrollTop ?? 0;
    const far = Math.max(1, (el?.scrollHeight ?? 0) - (el?.clientHeight ?? 0));
    return { row: Math.min(rows.count - 1, Math.max(0, Math.floor((track.toSheet(top) + 2) / high))), percent: (el?.scrollHeight ?? 0) <= (el?.clientHeight ?? 0) + 1 ? 100 : Math.min(100, (top / far) * 100) };
  }, [scroller, track, high, rows.count]);
  const [first, setFirst] = useState(0);
  const tell = useRef(onTop);
  tell.current = onTop;
  const told = useRef<ReturnType<typeof setTimeout> | null>(null);
  const look = useCallback((): void => {
    const next = seenOf();
    const was = drawn.current.seen;
    // A few rows either way change nothing that can be seen.
    if (next.shift !== was.shift || Math.abs(next.first - was.first) > 4 || Math.abs(next.last - was.last) > 4 || next.first === 0 || next.last === rows.count - 1) setSeen((s) => (s.first === next.first && s.last === next.last && s.shift === next.shift ? s : next));
    setFirst(topNow().row);
    told.current ??= setTimeout(() => {
      told.current = null;
      tell.current(topNow());
    }, 160);
  }, [seenOf, topNow, rows.count]);
  useLayoutEffect(look, [look]);
  useEffect(() => {
    const el = scroller.current;
    el?.addEventListener('scroll', look, { passive: true });
    return () => el?.removeEventListener('scroll', look);
  }, [scroller, look]);
  useEffect(() => () => void (told.current && clearTimeout(told.current)), []);

  // ── Going to a row ─────────────────────────────────────────────────────────────────────────────────────────────────
  const reveal = (row: number, align: 'near' | 'center' | 'top'): void => {
    const el = scroller.current;
    if (!el || row < 0) return;
    const room = bar.pad;
    const [top, bottom] = [row * high, (row + 1) * high];
    const down = track.toSheet(el.scrollTop);
    // The line of holders lies over the first row.
    const upper = down + (align === 'near' ? (rows.up[row] > 0 ? high : 0) : 0) - (room - bar.now);
    let to: number | null = null;
    if (align === 'top') to = top;
    else if (align === 'center' && (top < upper + high * 2 || bottom > down + height - room - high * 2)) to = top - (height - room) * 0.38;
    else if (align === 'near' && top < upper) to = top - high;
    else if (align === 'near' && bottom > down + height - room) to = bottom - height + room + high * 0.4;
    if (to !== null) el.scrollTop = track.toScroll(Math.max(0, to));
  };
  const boxOf = (row: number): DOMRect | null => scroller.current?.querySelector(`[data-row="${row}"] .json-body`)?.getBoundingClientRect() ?? null;

  const rowIn = selected === null ? -1 : rowOf(rows, selected);
  const go = (row: number): boolean => {
    const to = Math.min(rows.count - 1, Math.max(0, row));
    onPressed('select', rows.node[to]);
    reveal(to, 'near');
    return true;
  };
  const press = (key: string, shift: boolean): boolean => {
    const at = rowIn;
    if (shift && key !== '*') return false;
    const page = Math.max(1, Math.floor((height - bar.pad) / high) - 2);
    const node = at < 0 ? -1 : rows.node[at];
    const holder = node >= 0 && holds(tape, node) && tape.size[node] > 0;
    switch (key) {
      case 'ArrowDown':
        return go(at < 0 ? topNow().row : at + 1);
      case 'ArrowUp':
        return go(at < 0 ? topNow().row : at - 1);
      case 'PageDown':
        return go((at < 0 ? topNow().row : at) + page);
      case 'PageUp':
        return go((at < 0 ? topNow().row : at) - page);
      case 'Home':
        return go(0);
      case 'End':
        return go(rows.count - 1);
      case 'ArrowRight':
        if (at < 0) return go(topNow().row);
        if (holder && !open.has(node)) onFold(node, 'one');
        else if (holder) go(at + 1);
        return true;
      case 'ArrowLeft':
        if (at < 0) return go(topNow().row);
        if (holder && open.has(node)) onFold(node, 'one');
        else if (rows.up[at] >= 0) go(rows.up[at]);
        return true;
      case '*':
        if (!holder) return false;
        onFold(node, 'all');
        return true;
      default:
        return false;
    }
  };
  useImperativeHandle(ref, () => ({ reveal, boxOf, top: topNow, press, focus: () => scroller.current?.focus({ preventScroll: true }) }));

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.defaultPrevented || e.target !== e.currentTarget) return;
    const mod = e.ctrlKey || e.metaKey;
    let used = false;
    if (mod && !e.altKey && e.key.toLowerCase() === 'c' && selected !== null && !window.getSelection()?.toString()) {
      onPressed('copy', selected);
      used = true;
    } else if (mod || e.altKey) return;
    else if (e.key === ' ' && selected !== null && holds(tape, selected) && !e.shiftKey) {
      onFold(selected, 'one');
      used = true;
    } else if (e.key === 'Enter' && selected !== null) {
      onPressed(linkOf(tape, selected) ? 'follow' : 'menu', selected);
      used = true;
    } else used = press(e.key, e.shiftKey);
    if (!used) return;
    e.preventDefault();
    e.stopPropagation();
  };

  // ── Pressing ───────────────────────────────────────────────────────────────────────────────────────────────────────
  const nodeAtEvent = (e: React.MouseEvent): number | null => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-row]');
    return el ? rows.node[Number(el.dataset.row)] : null;
  };
  const onClick = (e: React.MouseEvent): void => {
    const target = e.target as HTMLElement;
    if (target.closest('button')) return;
    const node = nodeAtEvent(e);
    if (node === null) return;
    const again = node === selected;
    const mark = target.closest<HTMLElement>('[data-mark]')?.dataset.mark;
    const holder = holds(tape, node) && tape.size[node] > 0;
    if (mark && marks.get(node)?.some((m) => m.id === mark && m.as === 'highlight')) {
      e.preventDefault();
      onPressed('select', node);
      onMark(mark);
      return;
    }
    if (target.closest('[data-link]') && (again || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      onPressed('follow', node);
      return;
    }
    // Pressed once more, a value lets the press through: on a phone it brings the reader's bar back.
    if (!again || holder) e.preventDefault();
    if (!again) onPressed('select', node);
    if (holder) onFold(node, e.altKey || e.shiftKey ? 'all' : 'one');
  };
  const onContextMenu = (e: React.MouseEvent): void => {
    const node = nodeAtEvent(e);
    if (node === null || (e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    onPressed('menu', node);
  };

  // What the first row in view lies in, one step after the other.
  const around: number[] = [];
  for (let r = rows.up[Math.min(first, rows.count - 1)]; r > 0; r = rows.up[r]) around.unshift(r);

  const list: React.ReactNode[] = [];
  for (let row = current.first; row <= Math.min(current.last, rows.count - 1); row += 1) {
    const node = rows.node[row];
    const holder = holds(tape, node);
    const on = node === selected;
    const depth = Math.min(rows.depth[row], deepest);
    const title = row === 0 ? name : nameOf(tape, node);
    const isOpen = holder && open.has(node);
    const full = holder && tape.size[node] > 0;
    const link = holder ? null : linkOf(tape, node);
    const own = marks.get(node);
    const mark = own?.find((m) => m.as === 'current-hit') ?? own?.find((m) => m.as === 'shown') ?? own?.[0];
    const table = full && isTable(node);
    const { kind } = tape;
    const glance = full && !isOpen ? glanceAt(tape, node) : '';
    list.push(
      <div
        key={node}
        id={`${id}-${node}`}
        role="treeitem"
        data-row={row}
        data-on={on || undefined}
        aria-level={rows.depth[row] + 1}
        aria-expanded={full ? isOpen : undefined}
        aria-selected={on}
        aria-posinset={rows.index[row] + 1}
        aria-setsize={rows.up[row] < 0 ? 1 : tape.size[rows.node[rows.up[row]]]}
        className="json-row"
        style={{ transform: `translateY(${row * high + current.shift}px)`, height: high, paddingInlineStart: 6 + depth * step }}
      >
        {depth ? <span aria-hidden="true" className="json-guides" style={{ insetInlineStart: 6 + step / 2, width: depth * step, backgroundSize: `${step}px 100%` }} /> : null}
        <span aria-hidden="true" className="json-fold" data-open={isOpen || undefined} style={{ width: step }}>{full ? <Icon name="chevron-down" className="size-3.5" /> : null}</span>
        <span className="json-body" data-mark={mark?.id} data-as={mark?.as} data-hue={mark?.hue}>
          {title === null ? <span className="json-index">{rows.index[row].toLocaleString('en-US', { useGrouping: false })}</span> : <span dir="auto" className="json-name">{title === '' ? '""' : title.length > 200 ? `${title.slice(0, 200)}…` : title}</span>}
          {holder ? null : (
            <span dir="auto" className="json-value" data-kind={kind[node]} data-link={link ? '' : undefined}>
              {kind[node] === JSON_KIND.string ? wordsAt(tape, node, WORDS_IN_ROW).replace(/\s+/g, ' ') || '""' : wordsAt(tape, node, WORDS_IN_ROW)}
            </span>
          )}
          {kind[node] === JSON_KIND.broken ? <span className="json-odd">Not JSON</span> : null}
          {glance ? <span className="json-glance">{glance}</span> : null}
          {holder && (!glance || glance.endsWith('…') || kind[node] === JSON_KIND.array) ? <span className="json-size">{sizeWords(tape, node)}</span> : null}
          {mark?.noted ? <span aria-hidden="true" className="json-sign" /> : null}
        </span>
        {table ? <button type="button" tabIndex={-1} className="json-table" onClick={() => onTable(node)}><Icon name="table" className="size-3.5" />Table</button> : null}
      </div>
    );
  }

  return (
    <div
      ref={scroller}
      data-reader-scroll=""
      data-scale={zoom}
      role="tree"
      tabIndex={0}
      aria-label={name}
      aria-activedescendant={rowIn >= current.first && rowIn <= current.last && selected !== null ? `${id}-${selected}` : undefined}
      className="json-scroll"
      dir="ltr"
      style={{ fontSize: (touch ? 15 : FONT) * zoom }}
      onKeyDown={onKeyDown}
      onClick={onClick}
      onContextMenu={onContextMenu}
    >
      {around.length ? (
        <div className="json-around" style={{ top: bar.now - bar.pad, height: 0 }}>
          <div className="json-around-in" style={{ height: high }}>
            {around.map((r) => {
              const title = nameOf(tape, rows.node[r]);
              return (
                <button key={r} type="button" tabIndex={-1} onClick={() => { onPressed('select', rows.node[r]); reveal(r, 'near'); }}>
                  {title === null ? `[${rows.index[r]}]` : title || '""'}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
      <div role="presentation" className="json-canvas" style={{ height: track.canvas + high }}>{list}</div>
    </div>
  );
};
