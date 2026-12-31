// The sheet itself. One box scrolls; the held rows and columns stick to its edges. Only what is in view, and a little
// around it, is drawn: a row is drawn when it comes near and thrown away when it is far.
//
// The rows are placed by our own arithmetic (axis.ts) and not by a list that measures itself: every height is known
// before anything is drawn, four panes have to agree to the pixel, and a sheet may be longer than a browser's page.
import React, { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { columnLetters } from '../../../packages/platform-read/src/cells';
import type { ReaderMark } from '../../../services/reader/types';
import { Icon } from '../../icons';
import type { RowDraw } from './cellBoxes';
import { Geometry, type Frame, type Hit, type Rect } from './geometry';
import { moveBy, selectAll } from './keys';
import type { Heading } from './layout';
import { HeldEdge, Lines, Merged, Row } from './Rows';
import { blockOf, isOne, type Block, type Selection } from './selection';
import type { Bar } from './useBar';

export interface GridMark extends Block {
  id: string;
  as: ReaderMark['as'];
  hue?: number;
  noted?: boolean;
}
export interface GridTop {
  line: number;
  column: number;
  /** 0 to 100, down the sheet. */
  percent: number;
}
export type PressedHow = 'again' | 'double' | 'menu' | 'key' | 'follow';

export interface GridHandle {
  reveal(line: number, column: number, how?: { align?: 'near' | 'center' | 'top'; smooth?: boolean }): void;
  boxOf(block: Block): DOMRect | null;
  top(): GridTop;
  /** A key that was pressed outside of it. True when it was one of its own. */
  press(key: string, shift: boolean): boolean;
  focus(): void;
}

export interface GridProps {
  ref?: React.Ref<GridHandle>;
  /** The box that scrolls; its size is measured by whoever lays the sheet out. */
  scroller: React.RefObject<HTMLDivElement | null>;
  draw: RowDraw;
  bar: Bar;
  view: { width: number; height: number };
  touch: boolean;
  still: boolean;
  /** "Fees, 120 rows and 6 columns". */
  name: string;
  /** What a person hears of the cell they stand on. */
  say(line: number, column: number): string;
  selection: Selection | null;
  onSelection(next: Selection, done: boolean): void;
  marks: readonly GridMark[];
  onMark(id: string): void;
  /** A cell was pressed once more, twice quickly, with the other button, with Enter, or with Ctrl. True when it led somewhere. */
  onPressed(how: PressedHow, line: number, column: number): boolean;
  sorted: { column: number; down: boolean } | null;
  filtered: ReadonlySet<number>;
  menuAt: number | null;
  onMenu(column: number, at: HTMLElement): void;
  /** A width is being pulled; `done` with the last one. */
  onWidth(column: number, width: number, done: boolean): void;
  onFit(column: number): void;
  onCopy(): void;
  onTop(top: GridTop): void;
  /** The wheel with Ctrl, or two fingers: how much larger. */
  onScale(by: number, done: boolean): void;
  /** The pictures of the sheet, for one of its four parts: where it begins, and its rows. */
  pictures?(above: number, before: number, near: { first: number; last: number }): React.ReactNode;
  /** Charts that lie on the sheet. */
  children?: React.ReactNode;
}

type Range = Block;
const SAME = (a: Range, b: Range): boolean => a.first === b.first && a.last === b.last && a.from === b.from && a.to === b.to;
/** Rows are placed from the nearest of these, so scrolling on does not place all of them anew. */
const BASE = 512;
const HOLD_MS = 420;
const EDGE = 28;

export const Grid: React.FC<GridProps> = ({ ref, scroller, draw, bar, view, touch, still, name, say, selection, onSelection, marks, onMark, onPressed, sorted, filtered, menuAt, onMenu, onWidth, onFit, onCopy, onTop, onScale, pictures, children }) => {
  const { layout } = draw;
  const { rows, columns, pinned, sheet } = layout;
  const rtl = sheet.head.direction === 'rtl';
  const id = React.useId();

  const digits = String(Math.max(1, sheet.rows, sheet.head.rows)).length;
  const frame = useMemo<Frame>(
    () => ({ width: view.width, height: view.height, head: { width: Math.max(touch ? 36 : 38, digits * 7 + 16), height: touch ? 30 : 24 }, bar }),
    [view.width, view.height, touch, digits, bar]
  );
  const geo = useMemo(() => new Geometry(layout, frame), [layout, frame]);
  const geoNow = useRef(geo);

  const place = useCallback((): { top: number; left: number } => {
    const el = scroller.current;
    return el ? { top: el.scrollTop, left: Math.abs(el.scrollLeft) } : { top: 0, left: 0 };
  }, [scroller]);

  // ── Which rows and columns are drawn ───────────────────────────────────────────────────────────────────────────────
  const windowOf = useCallback((g: Geometry): Range => {
    const { top, left } = place();
    const seen = g.inView(top, left);
    const { layout: l, frame: f } = g;
    // Half a screen more on each side, so a quick finger does not see the page being made.
    const [upper, lower] = [l.rows.start(seen.first) - f.height * 0.6, l.rows.start(seen.last) + f.height * 0.8];
    const [before, after] = [l.columns.start(seen.from) - f.width * 0.5, l.columns.start(seen.to) + f.width * 0.6];
    return { first: Math.max(l.pinned.rows, l.rows.at(upper)), last: Math.min(l.rows.count - 1, l.rows.at(lower)), from: Math.max(l.pinned.columns, l.columns.at(before)), to: Math.min(l.columns.count - 1, l.columns.at(after)) };
  }, [place]);
  const [win, setWin] = useState<Range>(() => windowOf(geo));
  // More rows arrived, or a width changed: what is drawn is worked out before it is seen.
  const drawn = useRef<{ geo: Geometry; win: Range }>({ geo, win });
  const current = drawn.current.geo === geo ? win : windowOf(geo);
  drawn.current = { geo, win: current };

  const [floating, setFloating] = useState<Heading | null>(null);
  const floatingNow = useRef(floating);
  const layers = useRef<(HTMLElement | null)[]>([]);
  const base = Math.floor(current.first / BASE) * BASE;
  const baseNow = useRef(base);
  baseNow.current = base;

  const shiftLayers = useCallback((g: Geometry, top: number) => {
    const by = g.layout.rows.start(baseNow.current) - g.pinned.height + g.shift(top);
    for (const el of layers.current) if (el) el.style.transform = `translateY(${by}px)`;
  }, []);
  const topOf = useCallback((g: Geometry): GridTop => {
    const { top, left } = place();
    const seen = g.inView(top, left);
    const far = Math.max(1, g.size.height - g.frame.height);
    return { line: seen.first, column: seen.from, percent: g.size.height <= g.frame.height ? 100 : Math.min(100, Math.max(0, (top / far) * 100)) };
  }, [place]);

  const told = useRef(0);
  const later = useRef<ReturnType<typeof setTimeout> | null>(null);
  const anchor = useRef<{ zoom: number; line: number; part: number; column: number; across: number } | null>(null);
  const tell = useRef(onTop);
  tell.current = onTop;

  const look = useCallback(() => {
    const g = geoNow.current;
    const { top, left } = place();
    scroller.current?.toggleAttribute('data-aside', left > 0.5);
    shiftLayers(g, top);
    const next = windowOf(g);
    setWin((was) => {
      // Only when what is in view comes near the edge of what is drawn.
      const seen = g.inView(top, left);
      const near = (at: number, edge: number, end: number, room: number): boolean => edge !== end && Math.abs(at - edge) <= room;
      const [r, c] = [Math.max(3, Math.floor((seen.last - seen.first) * 0.2)), 1];
      const late = seen.first < was.first || seen.last > was.last || seen.from < was.from || seen.to > was.to || near(seen.first, was.first, g.layout.pinned.rows, r) || near(seen.last, was.last, g.layout.rows.count - 1, r) || near(seen.from, was.from, g.layout.pinned.columns, c) || near(seen.to, was.to, g.layout.columns.count - 1, c);
      return late && !SAME(was, next) ? next : was;
    });
    const seen = g.inView(top, left);
    const l = g.layout;
    // The row that names the columns has gone out of sight, and its rows have not.
    const down = g.down(top) + g.headTop(top) + g.pinned.height;
    const over = l.headings.filter((h) => l.rows.start(h.line) < down - 1 && l.rows.start(h.lastLine) > down + l.rows.size(h.line)).pop() ?? null;
    if (over !== floatingNow.current) setFloating((floatingNow.current = over));
    anchor.current = { zoom: l.zoom, line: seen.first, part: (down - l.rows.start(seen.first)) / Math.max(1, l.rows.size(seen.first)), column: seen.from, across: (left + g.pinned.width - l.columns.start(seen.from)) / Math.max(1, l.columns.size(seen.from)) };
    const due = 200 - (performance.now() - told.current);
    if (later.current) clearTimeout(later.current);
    const say0 = (): void => {
      told.current = performance.now();
      tell.current(topOf(geoNow.current));
    };
    if (due <= 0) say0();
    else later.current = setTimeout(say0, due);
  }, [place, shiftLayers, topOf, windowOf]);
  useEffect(() => () => void (later.current && clearTimeout(later.current)), []);

  useLayoutEffect(() => {
    const was = geoNow.current;
    geoNow.current = geo;
    const el = scroller.current;
    const at = anchor.current;
    // Larger or smaller: the cell at the top stays at the top.
    if (el && at && was.layout.sheet === sheet && at.zoom !== layout.zoom) {
      const g = geo;
      const down = rows.start(at.line) + at.part * rows.size(at.line) - g.pinned.height - g.headTop(el.scrollTop);
      if (el.scrollTop > frame.bar.pad) el.scrollTop = frame.bar.pad + g.track.toScroll(Math.max(0, down));
      const left = Math.max(0, columns.start(at.column) + at.across * columns.size(at.column) - g.pinned.width);
      el.scrollLeft = rtl ? -left : left;
    }
    look();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo]);
  useLayoutEffect(() => shiftLayers(geoNow.current, place().top));

  // ── For whoever steers it ──────────────────────────────────────────────────────────────────────────────────────────
  const floatRoom = useCallback((l: typeof layout, line: number): number => {
    const h = l.headings.find((x) => x.line < line && x.lastLine >= line);
    return h ? l.rows.size(h.line) : 0;
  }, []);
  const reveal = useCallback<GridHandle['reveal']>(
    (line, column, how = {}) => {
      const { align = 'near', smooth = false } = how;
      const el = scroller.current;
      const g = geoNow.current;
      if (!el) return;
      const to = g.reveal(line, column, place(), align, floatRoom(g.layout, line));
      const left = g.layout.sheet.head.direction === 'rtl' ? -to.left : to.left;
      // A long way is not worth watching.
      const near = Math.abs(to.top - el.scrollTop) < g.frame.height * 3;
      if (smooth && near && !still && el.scrollTo) el.scrollTo({ top: to.top, left, behavior: 'smooth' });
      else {
        el.scrollTop = to.top;
        el.scrollLeft = left;
        look();
      }
    },
    [floatRoom, look, place, scroller, still]
  );
  const boxOf = useCallback(
    (block: Block): DOMRect | null => {
      const el = scroller.current;
      if (!el) return null;
      const { top, left } = place();
      const rect = geoNow.current.rect(block, top, left);
      if (!rect) return null;
      const box = el.getBoundingClientRect();
      const isRtl = geoNow.current.layout.sheet.head.direction === 'rtl';
      return new DOMRect(isRtl ? box.right - rect.left - rect.width : box.left + rect.left, box.top + rect.top, rect.width, rect.height);
    },
    [place, scroller]
  );

  const selectNow = useRef(selection);
  selectNow.current = selection;
  /** What is marked now is known at once, not when it has been drawn. */
  const choose = useCallback(
    (next: Selection, done: boolean): void => {
      selectNow.current = next;
      onSelection(next, done);
    },
    [onSelection]
  );
  const keyed = (key: string, shift: boolean, mod: boolean): boolean => {
    const { from, first, last } = geo.inView(place().top, place().left);
    const now = selectNow.current;
    if (key === 'Escape') {
      if (!now || isOne(blockOf(now, layout), layout)) return false;
      choose({ line: now.line, column: now.column, toLine: now.line, toColumn: now.column }, true);
      return true;
    }
    if (!now) {
      if (!/^(Arrow|Page|Home|End)/.test(key)) return false;
      const start = moveBy({ key: 'x', shift, mod }, { line: first, column: from, toLine: first, toColumn: from }, layout, 1, rtl) ?? { line: first, column: from, toLine: first, toColumn: from };
      choose(start, true);
      reveal(start.line, start.column);
      return true;
    }
    const next = moveBy({ key, shift, mod }, now, layout, last - first, rtl);
    if (!next) return false;
    choose(next, true);
    reveal(shift ? next.toLine : next.line, shift ? next.toColumn : next.column);
    return true;
  };
  useImperativeHandle(ref, (): GridHandle => ({
    reveal,
    boxOf,
    top: () => topOf(geoNow.current),
    press: (key, shift) => keyed(key, shift, false),
    focus: () => scroller.current?.focus({ preventScroll: true })
  }));

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.defaultPrevented || e.target !== e.currentTarget) return;
    const mod = e.ctrlKey || e.metaKey;
    const now = selection;
    const act = (): boolean => {
      if (mod && !e.altKey && e.key.toLowerCase() === 'a' && now) return choose(selectAll(now, layout), true), true;
      if (mod && !e.altKey && e.key.toLowerCase() === 'c' && now) return onCopy(), true;
      if (e.altKey) {
        if (e.key !== 'ArrowDown' || !now) return false;
        const at = scroller.current?.querySelector<HTMLElement>(`[data-menu="${now.column}"]`);
        if (at) onMenu(now.column, at);
        return Boolean(at);
      }
      if (e.key === ' ' && now && (mod || e.shiftKey)) return choose({ ...now, toLine: now.line, toColumn: now.column, whole: mod ? 'columns' : 'rows' }, true), true;
      if ((e.key === 'Enter' || e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) && now) return onPressed(e.key === 'Enter' ? 'key' : 'menu', now.line, now.column), true;
      return keyed(e.key, e.shiftKey, mod);
    };
    if (act()) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  // ── Pressing and pulling ───────────────────────────────────────────────────────────────────────────────────────────
  const hitAt = useCallback(
    (x: number, y: number): Hit | null => {
      const el = scroller.current;
      if (!el) return null;
      const box = el.getBoundingClientRect();
      const { top, left } = place();
      const h = floatingNow.current;
      return geoNow.current.hit(rtl ? box.right - x : x - box.left, y - box.top, top, left, h ? { line: h.line, height: geoNow.current.layout.rows.size(h.line) } : null);
    },
    [place, rtl, scroller]
  );
  type Pull = { as: 'cells' | 'columns' | 'rows'; from: Selection; x: number; y: number; moved: boolean; was: boolean };
  const pull = useRef<Pull | null>(null);
  const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> | null; gone: boolean; when: number } | null>(null);
  const width = useRef<{ column: number; x: number; from: number } | null>(null);
  const edge = useRef(0);
  const last = useRef<{ line: number; column: number; when: number } | null>(null);
  /** A press on the cell that is marked already means nothing to the sheet: the reader may use it, for its bar. */
  const through = useRef(false);

  const pullTo = useCallback((): void => {
    const p = pull.current;
    if (!p) return;
    const el = scroller.current;
    const hit = el && hitAt(p.x, p.y);
    if (!hit) return;
    const { from } = p;
    const now = selectNow.current;
    const next: Selection = p.as === 'cells' ? { line: from.line, column: from.column, toLine: hit.line, toColumn: hit.column } : p.as === 'columns' ? { ...from, toColumn: hit.column } : { ...from, toLine: hit.line };
    if (now && now.toLine === next.toLine && now.toColumn === next.toColumn && now.line === next.line && now.column === next.column && now.whole === next.whole) return;
    choose(next, false);
  }, [choose, hitAt, scroller]);
  /** Pulled over the edge, the sheet moves along. */
  const follow = useCallback((): void => {
    const p = pull.current;
    const el = scroller.current;
    if (!p || !el) return void (edge.current = 0);
    const box = el.getBoundingClientRect();
    const g = geoNow.current;
    const { top } = place();
    const upper = box.top + g.headTop(top) + g.frame.head.height + g.pinned.height;
    const start = g.frame.head.width + g.pinned.width;
    const speed = (over: number): number => (over > 0 ? Math.min(40, 4 + over * 0.5) : 0);
    const down = p.as === 'columns' ? 0 : speed(p.y - (box.top + g.frame.height - EDGE)) - speed(upper + EDGE * 0.5 - p.y);
    const [left, right] = rtl ? [box.right - g.frame.width, box.right - start] : [box.left + start, box.left + g.frame.width];
    const side = p.as === 'rows' ? 0 : speed(p.x - (right - EDGE)) - speed(left + EDGE * 0.5 - p.x);
    if (p.moved && (down || side)) {
      el.scrollBy(side, down);
      pullTo();
    }
    edge.current = requestAnimationFrame(follow);
  }, [place, pullTo, rtl, scroller]);
  const begin = (as: Pull['as'], from: Selection, e: { clientX: number; clientY: number }, was = false): void => {
    pull.current = { as, from, x: e.clientX, y: e.clientY, moved: false, was };
    if (!edge.current) edge.current = requestAnimationFrame(follow);
  };
  const stop = useCallback((): void => {
    pull.current = null;
    if (edge.current) cancelAnimationFrame(edge.current);
    edge.current = 0;
  }, []);
  useEffect(() => stop, [stop]);

  /** The words that lie on a cell and can be pressed: a highlight. */
  const markAt = (hit: Hit): GridMark | undefined => marks.filter((m) => m.as === 'highlight' && hit.line >= m.first && hit.line <= m.last && hit.column >= m.from && hit.column <= m.to).sort((a, b) => (a.last - a.first) * (a.to - a.from) - (b.last - b.first) * (b.to - b.from))[0];

  const isOwn = (target: EventTarget): boolean => !(target as HTMLElement).closest('button,a,input,[data-sheet-over]');
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    const target = e.target as HTMLElement;
    const grip = target.closest<HTMLElement>('[data-grip]');
    if (grip && e.button === 0) {
      e.preventDefault();
      const column = Number(grip.dataset.grip);
      width.current = { column, x: e.clientX, from: columns.size(column) };
      grip.dataset.pulling = '';
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }
    const handle = target.closest<HTMLElement>('[data-handle]');
    if (handle && selection) {
      e.preventDefault();
      const b = blockOf(selection, layout);
      const from = handle.dataset.handle === 'end' ? { line: b.first, column: b.from, toLine: b.last, toColumn: b.to } : { line: b.last, column: b.to, toLine: b.first, toColumn: b.from };
      begin(selection.whole === 'columns' ? 'columns' : selection.whole === 'rows' ? 'rows' : 'cells', { ...from, ...(selection.whole ? { whole: selection.whole } : {}) }, e);
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }
    if (!isOwn(target)) return;
    const el = e.currentTarget;
    const box = el.getBoundingClientRect();
    // On a scrollbar.
    if (e.clientX - box.left > el.clientLeft + el.clientWidth || e.clientY - box.top > el.clientTop + el.clientHeight) return;
    const hit = hitAt(e.clientX, e.clientY);
    if (!hit) return;
    if (e.pointerType === 'touch') {
      const { clientX, clientY, pointerId } = e;
      if (press.current?.timer) clearTimeout(press.current.timer);
      const timer = setTimeout(() => {
        if (!press.current || press.current.gone) return;
        press.current.timer = null;
        // Held down: from here on the finger marks cells instead of scrolling.
        select(hit, false);
        begin(hit.zone === 'column' ? 'columns' : hit.zone === 'row' ? 'rows' : 'cells', startOf(hit), { clientX, clientY });
        el.setPointerCapture?.(pointerId);
        navigator.vibrate?.(8);
      }, HOLD_MS);
      press.current = { x: clientX, y: clientY, timer, gone: false, when: performance.now() };
      return;
    }
    if (e.button !== 0) {
      // The other button on what is marked keeps it marked.
      const b = selection && blockOf(selection, layout);
      if (!b || hit.line < b.first || hit.line > b.last || hit.column < b.from || hit.column > b.to) select(hit, false);
      return;
    }
    const was = Boolean(selection && isOne(blockOf(selection, layout), layout) && inBlock(blockOf(selection, layout), hit));
    el.setPointerCapture?.(e.pointerId);
    if (e.shiftKey && selection) {
      const from: Selection = { ...selection, ...(hit.zone === 'cell' ? { toLine: hit.line, toColumn: hit.column, whole: undefined } : {}) };
      begin('cells', from, e);
      return choose(hit.zone === 'column' ? { ...selection, toColumn: hit.column, whole: 'columns' } : hit.zone === 'row' ? { ...selection, toLine: hit.line, whole: 'rows' } : from, false);
    }
    select(hit, false);
    if (hit.zone !== 'corner') begin(hit.zone === 'column' ? 'columns' : hit.zone === 'row' ? 'rows' : 'cells', startOf(hit), e, was);
    last.current = last.current && last.current.line === hit.line && last.current.column === hit.column && e.timeStamp - last.current.when < 400 ? { ...last.current, when: -1 } : { line: hit.line, column: hit.column, when: e.timeStamp };
  };
  const inBlock = (b: Block, h: Hit): boolean => h.zone === 'cell' && h.line >= b.first && h.line <= b.last && h.column >= b.from && h.column <= b.to;
  const startOf = (hit: Hit): Selection => ({ line: hit.line, column: hit.column, toLine: hit.line, toColumn: hit.column, ...(hit.zone === 'column' ? { whole: 'columns' as const } : hit.zone === 'row' ? { whole: 'rows' as const } : {}) });
  const select = (hit: Hit, done: boolean): void => choose(hit.zone === 'corner' ? { line: 0, column: 0, toLine: Math.max(0, rows.count - 1), toColumn: Math.max(0, columns.count - 1), whole: 'all' } : startOf(hit), done);

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (width.current) {
      const w = width.current;
      const next = Math.max(24, w.from + (rtl ? w.x - e.clientX : e.clientX - w.x));
      return onWidth(w.column, next / layout.zoom, false);
    }
    const p = pull.current;
    if (p) {
      if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 4) return;
      p.x = e.clientX;
      p.y = e.clientY;
      p.moved = true;
      return pullTo();
    }
    const t = press.current;
    if (t && !t.gone && Math.hypot(e.clientX - t.x, e.clientY - t.y) > 10) {
      t.gone = true;
      if (t.timer) clearTimeout(t.timer);
    }
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (width.current) {
      const w = width.current;
      width.current = null;
      scroller.current?.querySelector('[data-pulling]')?.removeAttribute('data-pulling');
      return onWidth(w.column, Math.max(24, w.from + (rtl ? w.x - e.clientX : e.clientX - w.x)) / layout.zoom, true);
    }
    const p = pull.current;
    const t = press.current;
    press.current = null;
    if (t?.timer) clearTimeout(t.timer);
    if (p) {
      stop();
      if (selectNow.current) choose(selectNow.current, true);
      if (p.moved || t || !e.isPrimary || p.as !== 'cells') return;
      const hit = hitAt(e.clientX, e.clientY);
      if (!hit || hit.zone !== 'cell') return;
      if (last.current?.when === -1) {
        last.current = null;
        return void onPressed('double', hit.line, hit.column);
      }
      if (e.ctrlKey || e.metaKey) return void onPressed('follow', hit.line, hit.column);
      const mark = markAt(hit);
      if (mark) return onMark(mark.id);
      through.current = p.was && !onPressed('again', hit.line, hit.column);
      return;
    }
    if (!t || t.gone) return;
    // A tap.
    const hit = hitAt(e.clientX, e.clientY);
    if (!hit) return;
    const again = Boolean(selection && isOne(blockOf(selection, layout), layout) && inBlock(blockOf(selection, layout), hit));
    select(hit, true);
    if (hit.zone !== 'cell') return;
    const mark = markAt(hit);
    if (mark) onMark(mark.id);
    else through.current = again && !onPressed('again', hit.line, hit.column);
  };
  const onPointerCancel = (): void => {
    if (press.current?.timer) clearTimeout(press.current.timer);
    press.current = null;
    width.current = null;
    if (pull.current) {
      stop();
      if (selectNow.current) choose(selectNow.current, true);
    }
  };
  const onClick = (e: React.MouseEvent): void => {
    if (isOwn(e.target) && !through.current) e.preventDefault();
    through.current = false;
  };
  const onDoubleClick = (e: React.MouseEvent): void => {
    const grip = (e.target as HTMLElement).closest<HTMLElement>('[data-grip]');
    if (grip) onFit(Number(grip.dataset.grip));
  };
  const onContextMenu = (e: React.MouseEvent): void => {
    if (!isOwn(e.target)) return;
    e.preventDefault();
    if (press.current || pull.current) return;
    const hit = hitAt(e.clientX, e.clientY);
    if (hit?.zone === 'column') {
      const at = scroller.current?.querySelector<HTMLElement>(`[data-menu="${hit.column}"]`);
      if (at) onMenu(hit.column, at);
    } else if (hit?.zone === 'cell') onPressed('menu', hit.line, hit.column);
  };

  // Two fingers, and the wheel with Ctrl, make it larger. Listeners of our own: these have to be able to stop the browser.
  const scale = useRef(onScale);
  scale.current = onScale;
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let settle: ReturnType<typeof setTimeout> | null = null;
    const wheel = (e: WheelEvent): void => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      scale.current(Math.exp(-Math.max(-40, Math.min(40, e.deltaY * (e.deltaMode ? 16 : 1))) * 0.006), false);
      if (settle) clearTimeout(settle);
      settle = setTimeout(() => scale.current(1, true), 160);
    };
    let apart = 0;
    const between = (e: TouchEvent): number => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    const touchStart = (e: TouchEvent): void => {
      if (e.touches.length !== 2) return;
      apart = between(e);
      if (press.current?.timer) clearTimeout(press.current.timer);
      if (press.current) press.current.gone = true;
    };
    const touchMove = (e: TouchEvent): void => {
      if (e.touches.length === 2 && apart) {
        if (e.cancelable) e.preventDefault();
        const now = between(e);
        if (Math.abs(now / apart - 1) < 0.02) return;
        scale.current(now / apart, false);
        apart = now;
      } else if (pull.current && e.cancelable) e.preventDefault();
    };
    const touchEnd = (): void => {
      if (!apart) return;
      apart = 0;
      scale.current(1, true);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('touchstart', touchStart, { passive: true });
    el.addEventListener('touchmove', touchMove, { passive: false });
    el.addEventListener('touchend', touchEnd);
    el.addEventListener('touchcancel', touchEnd);
    return () => {
      if (settle) clearTimeout(settle);
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('touchstart', touchStart);
      el.removeEventListener('touchmove', touchMove);
      el.removeEventListener('touchend', touchEnd);
      el.removeEventListener('touchcancel', touchEnd);
    };
  }, [scroller]);

  // ── Drawing ────────────────────────────────────────────────────────────────────────────────────────────────────────
  const block = selection && blockOf(selection, layout);
  const one = block && isOne(block, layout);
  const held = { width: geo.pinned.width, height: geo.pinned.height };
  const { width: headWidth, height: headHeight } = frame.head;
  const lines = (from: number, to: number): number[] => {
    const out: number[] = [];
    for (let l = from; l <= to; l += 1) if (rows.size(l)) out.push(l);
    return out;
  };
  const heldLines = lines(0, pinned.rows - 1);
  const seenLines = lines(current.first, current.last);
  const across = (from: number, to: number): number[] => {
    const out: number[] = [];
    for (let c = from; c <= to; c += 1) if (columns.size(c)) out.push(c);
    return out;
  };
  const [heldColumns, seenColumns] = [across(0, pinned.columns - 1), across(current.from, current.to)];

  /** Boxes drawn over the cells of one of the four panes. `above`, `before`: where the pane's own corner stands in the sheet. */
  const over = (pane: Range, above: number, before: number): React.ReactNode => {
    const piece = (b: Block): Rect | null => {
      const cut = { first: Math.max(b.first, pane.first), last: Math.min(b.last, pane.last), from: Math.max(b.from, pane.from), to: Math.min(b.to, pane.to) };
      if (cut.first > cut.last || cut.from > cut.to) return null;
      const rect = { left: columns.start(cut.from) - before, top: rows.start(cut.first) - above, width: columns.length(cut.from, cut.to), height: rows.length(cut.first, cut.last) };
      return rect.width && rect.height ? rect : null;
    };
    const style = (r: Rect, more = 0): React.CSSProperties => ({ insetInlineStart: r.left - more, top: r.top - more, width: r.width + more, height: r.height + more });
    const range = block && !one ? piece(block) : null;
    const m = selection ? layout.merges.at(layout.row(selection.line), selection.column) : null;
    const line = m ? layout.line(m.row) : (selection?.line ?? 0);
    const active = selection && selection.whole !== 'all' ? piece(m ? { first: line, last: line + m.rows - 1, from: m.column, to: m.column + m.columns - 1 } : { first: selection.line, last: selection.line, from: selection.column, to: selection.column }) : null;
    return (
      <div className="sheet-marks">
        {marks.map((mark) => {
          const rect = piece(mark);
          return rect ? (
            <div key={mark.id} data-mark={mark.id} data-as={mark.as} data-hue={mark.hue} className="sheet-mark" style={style(rect)}>
              {mark.noted && mark.first >= pane.first ? <span className="sheet-sign" /> : null}
            </div>
          ) : null;
        })}
        {range ? <div className="sheet-range" style={style(range, 1)} /> : null}
        {active && selection ? <div id={`${id}-${selection.line}-${selection.column}`} role="gridcell" aria-selected="true" aria-label={say(selection.line, selection.column)} className="sheet-active" style={style(active, 1)} /> : null}
        {touch && block && selection
          ? (['start', 'end'] as const).map((end) => {
              const at = end === 'end' ? { line: block.last, column: block.to } : { line: block.first, column: block.from };
              const whole = selection.whole === 'columns' ? { line: end === 'end' ? current.first : block.first } : {};
              const p = piece({ first: whole.line ?? at.line, last: whole.line ?? at.line, from: at.column, to: at.column });
              return p && (end === 'end' || !one) ? <span key={end} data-handle={end} className="sheet-handle" style={{ insetInlineStart: end === 'end' ? p.left + p.width : p.left, top: end === 'end' ? p.top + p.height : p.top }} /> : null;
            })
          : null}
      </div>
    );
  };
  const everyRow = selection?.whole === 'columns' || selection?.whole === 'all';
  const everyColumn = selection?.whole === 'rows' || selection?.whole === 'all';
  const head = (c: number, before: number): React.ReactNode => {
    const on = Boolean(block && c >= block.from && c <= block.to);
    const used = sorted?.column === c || filtered.has(c);
    const letters = columnLetters(c);
    return (
      <div key={c} role="columnheader" aria-colindex={c + 1} aria-sort={sorted?.column === c ? (sorted.down ? 'descending' : 'ascending') : undefined} className="sheet-head" data-on={on || undefined} data-alone={(on && block?.from === block?.to) || undefined} data-narrow={columns.size(c) < 52 || undefined} style={{ insetInlineStart: columns.start(c) - before, width: columns.size(c) }}>
        {letters}
        <button type="button" tabIndex={-1} data-menu={c} data-used={used || undefined} aria-expanded={menuAt === c} aria-haspopup="dialog" aria-label={`Sort and filter column ${letters}`} className="sheet-head-button" onClick={(e) => onMenu(c, e.currentTarget)}>
          <Icon name={filtered.has(c) ? 'filter' : sorted?.column === c ? (sorted.down ? 'arrow-down' : 'arrow-up') : 'chevron-down'} className="size-3" />
        </button>
        <span data-grip={c} data-sheet-over="" className="sheet-grip" />
      </div>
    );
  };
  const number = (l: number, above: number): React.ReactNode => (
    <div key={l} className="sheet-number" data-on={(block && l >= block.first && l <= block.last) || undefined} style={{ top: rows.start(l) - above, height: rows.size(l) }}>
      {rows.size(l) >= 11 ? layout.row(l) + 1 : ''}
    </div>
  );
  const near = { first: current.first, last: current.last };
  const row = (l: number, from: number, to: number, origin: number, above: number): React.ReactNode => <Row key={l} draw={draw} line={l} from={from} to={to} origin={origin} top={rows.start(l) - above} height={rows.size(l)} />;

  const top = rows.start(base);
  const layerHeight = rows.start(current.last + 1) - top;
  const bodyLayer = rows.start(base) - held.height;
  const paneHeld: Range = { first: 0, last: pinned.rows - 1, from: 0, to: pinned.columns - 1 };
  const floatHeight = floating ? rows.size(floating.line) : 0;
  const floatRow = (from: number, to: number, origin: number): React.ReactNode =>
    floating ? <Row draw={draw} line={floating.line} from={Math.max(from, floating.from)} to={Math.min(to, floating.to)} origin={origin} top={0} height={floatHeight} /> : null;
  const label = selection ? `${id}-${selection.line}-${selection.column}` : undefined;

  return (
    <div
      ref={scroller}
      data-reader-scroll=""
      data-scale={layout.zoom}
      dir={rtl ? 'rtl' : 'ltr'}
      role="grid"
      tabIndex={0}
      aria-label={name}
      aria-rowcount={sheet.foot ? sheet.rows : -1}
      aria-colcount={sheet.columns}
      aria-multiselectable="true"
      aria-activedescendant={label}
      className="sheet-scroll"
      style={{ '--sheet-top': `${bar.now}px` } as React.CSSProperties}
      onScroll={look}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
    >
      <div className="sheet-canvas" style={{ width: Math.max(geo.size.width, frame.width), height: Math.max(geo.size.height, frame.height), paddingTop: bar.pad }}>
        <div className="sheet-body" style={{ marginTop: headHeight + held.height, marginInlineStart: headWidth + held.width, width: columns.total - held.width, height: rows.total - held.height > geo.track.canvas ? geo.track.canvas : rows.total - held.height }}>
          <div ref={(el) => void (layers.current[0] = el)} className="sheet-layer" style={{ transform: `translateY(${bodyLayer}px)`, height: layerHeight }}>
            <Lines layout={layout} from={current.from} to={current.to} origin={held.width} />
            {seenLines.map((l) => row(l, current.from, current.to, held.width, top))}
            <Merged draw={draw} first={current.first} last={current.last} from={current.from} to={current.to} origin={held.width} above={top} />
            {pictures?.(top, held.width, near)}
            {over({ first: current.first, last: current.last, from: pinned.columns, to: columns.count - 1 }, top, held.width)}
          </div>
          {children}
        </div>
        <div className="sheet-left" data-held={pinned.columns || undefined} style={{ marginTop: headHeight + held.height, width: headWidth + held.width, height: Math.min(geo.track.canvas, rows.total - held.height) }}>
          <div ref={(el) => void (layers.current[1] = el)} className="sheet-layer" style={{ transform: `translateY(${bodyLayer}px)`, height: layerHeight }}>
            {pinned.columns ? (
              <div className="sheet-pane" style={{ insetInlineStart: headWidth, width: held.width, top: 0, height: layerHeight }}>
                <Lines layout={layout} from={0} to={pinned.columns - 1} origin={0} />
                {seenLines.map((l) => row(l, 0, pinned.columns - 1, 0, top))}
                <Merged draw={draw} first={current.first} last={current.last} from={0} to={pinned.columns - 1} origin={0} above={top} />
                <HeldEdge draw={draw} lines={seenLines} columns={pinned.columns} above={top} />
                {pictures?.(top, 0, near)}
                {over({ first: current.first, last: current.last, from: 0, to: pinned.columns - 1 }, top, 0)}
              </div>
            ) : null}
            <div aria-hidden="true" className="sheet-numbers" style={{ width: headWidth, height: layerHeight }}>{seenLines.map((l) => number(l, top))}</div>
          </div>
        </div>
        <div className="sheet-top" data-held-rows={pinned.rows || undefined} style={{ marginInlineStart: headWidth + held.width, width: columns.total - held.width, height: headHeight + held.height + (floating ? floatHeight : 0) }}>
          {pinned.rows ? (
            <div className="sheet-pane" style={{ insetInlineStart: 0, top: headHeight, width: columns.total - held.width, height: held.height }}>
              <Lines layout={layout} from={current.from} to={current.to} origin={held.width} />
              {heldLines.map((l) => row(l, current.from, current.to, held.width, 0))}
              <Merged draw={draw} first={0} last={pinned.rows - 1} from={current.from} to={current.to} origin={held.width} above={0} />
              {pictures?.(0, held.width, { first: 0, last: pinned.rows - 1 })}
              {over({ first: 0, last: pinned.rows - 1, from: pinned.columns, to: columns.count - 1 }, 0, held.width)}
            </div>
          ) : null}
          {floating ? <div className="sheet-names" aria-hidden="true" style={{ top: headHeight + held.height, height: floatHeight }}>{floatRow(current.from, current.to, held.width)}</div> : null}
          <div role="row" className="sheet-heads" style={{ height: headHeight }}>{seenColumns.map((c) => head(c, held.width))}</div>
        </div>
        <div className="sheet-corner" data-held={pinned.columns || undefined} data-held-rows={pinned.rows || undefined} style={{ width: headWidth + held.width, height: headHeight + held.height + (floating ? floatHeight : 0) }}>
          {pinned.rows && pinned.columns ? (
            <div className="sheet-pane" style={{ insetInlineStart: headWidth, top: headHeight, width: held.width, height: held.height }}>
              <Lines layout={layout} from={0} to={pinned.columns - 1} origin={0} />
              {heldLines.map((l) => row(l, 0, pinned.columns - 1, 0, 0))}
              <Merged draw={draw} first={0} last={pinned.rows - 1} from={0} to={pinned.columns - 1} origin={0} above={0} />
              <HeldEdge draw={draw} lines={heldLines} columns={pinned.columns} above={0} />
              {pictures?.(0, 0, { first: 0, last: pinned.rows - 1 })}
              {over(paneHeld, 0, 0)}
            </div>
          ) : null}
          {floating ? (
            <div className="sheet-names" aria-hidden="true" style={{ top: headHeight + held.height, height: floatHeight }}>
              <div className="sheet-pane" style={{ insetInlineStart: headWidth, top: 0, width: held.width, height: floatHeight }}>{floatRow(0, pinned.columns - 1, 0)}{pinned.columns ? <span className="sheet-hold inset-y-0" /> : null}</div>
            </div>
          ) : null}
          <div aria-hidden="true" className="sheet-numbers" style={{ width: headWidth, top: headHeight, height: held.height + (floating ? floatHeight : 0) }}>
            {heldLines.map((l) => number(l, 0))}
            {floating ? <div className="sheet-number" style={{ top: held.height, height: floatHeight }}>{layout.row(floating.line) + 1}</div> : null}
          </div>
          <div role="row" className="sheet-heads" style={{ height: headHeight }}>
            <div className="sheet-head" data-on={(everyRow && everyColumn) || undefined} style={{ insetInlineStart: 0, width: headWidth }} aria-hidden="true" />
            {pinned.columns ? <div className="sheet-pane" style={{ insetInlineStart: headWidth, top: 0, width: held.width, height: headHeight }}>{heldColumns.map((c) => head(c, 0))}<span aria-hidden="true" className="sheet-hold inset-y-0" /></div> : null}
          </div>
        </div>
      </div>
    </div>
  );
};
