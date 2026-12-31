// A sheet in the reader: the grid, the line with the marked cell in full, the sheets of the file, and what the shell steers
// it with. Everything done here (order, filters, widths, held columns) is for the eye; the file is never changed.
import React, { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { areaName, areaOf, cellName, columnLetters, type Area, type SheetCells } from '../../../packages/platform-read/src/cells';
import { chartsOn } from '../../../packages/platform-read/src/sheetCharts';
import { shapeOf } from '../../../packages/platform-read/src/sheetShape';
import { cellsContext, sheetWords } from '../../../packages/platform-read/src/sheetText';
import type { OutlineItem, ReaderHandle, ReaderMark, ReaderPassage, ReaderPlace, ReaderViewProps, ReaderZoom } from '../../../services/reader/types';
import { toast } from '../../ds/Toast';
import { useReducedMotion } from '../../ds/useReducedMotion';
import { useCoarsePointer } from '../../chat/artifacts/kit/useCoarsePointer';
import { copyWords } from '../marks';
import { ColumnMenu, wayWords } from './ColumnMenu';
import { copySheet } from './copySheet';
import { findCells } from './findCells';
import { Grid, type GridHandle, type GridMark, type GridTop, type PressedHow } from './Grid';
import { NO_CHOICES, SheetPage, type Layout, type SheetChoices, type View } from './layout';
import { measureWith, type Measure } from './measure';
import { isPlain, PLAIN_ORDER, type Ordering } from './order';
import { blockOf, copyOf, describe, figuresOf, fullValue, isOne, rowsIn, type Selection } from './selection';
import { SheetPictures } from './SheetPictures';
import { SheetFoot, SheetNote } from './SheetFoot';
import type { Reading, SheetDoc } from './sheetBook';
import { cellWords, columnName, figureList, findTarget, many, sheetNotes, sheetSize, type Figure, type Named } from './sheetWords';
import { useBar } from './useBar';
import { ValueLine, type Inspected } from './ValueLine';
import './sheet.css';

const SheetCharts = lazy(() => import('./SheetCharts'));

const NARROW = 640;
const SMALLEST = 0.5;
const LARGEST = 3;
/** Marked words that go into a passage. A whole column of a long file is said by its figures. */
const PASSAGE_CELLS = 20_000;
const PASSAGE_CHARS = 200_000;
const WORDS_CHARS = 40_000;

interface Kept {
  choices: SheetChoices;
  selection: Selection | null;
  scroll: { top: number; left: number };
}
const FRESH: Kept = { choices: NO_CHOICES, selection: null, scroll: { top: 0, left: 0 } };
interface Target {
  sheet: number;
  area: Area;
  align: 'top' | 'center';
  mark: boolean;
}

const cellAt = (line: number, column: number): Selection => ({ line, column, toLine: line, toColumn: column });
const inRange = (z: number): number => Math.min(LARGEST, Math.max(SMALLEST, Math.round(z * 100) / 100));

/** The box the sheet scrolls in, measured; a page without a size (a test) gets one. */
const useSize = (ref: React.RefObject<HTMLElement | null>): { width: number; height: number } => {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = (): void => setSize((was) => (was.width === el.clientWidth && was.height === el.clientHeight ? was : { width: el.clientWidth, height: el.clientHeight }));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return size.width && size.height ? size : { width: 1024, height: 640 };
};

/** Words are measured in the letters they are drawn with. Those may still be on their way: then it is done again. */
const useMeasure = (): Measure => {
  const family = useMemo(() => (typeof document === 'undefined' ? '' : getComputedStyle(document.body).fontFamily) || 'sans-serif', []);
  const [here, setHere] = useState(false);
  useEffect(() => {
    const { fonts } = document;
    const wanted = [`400 13px ${family}`, `600 13px ${family}`];
    if (!fonts?.load || wanted.every((f) => fonts.check(f))) return;
    let on = true;
    Promise.all(wanted.map((f) => fonts.load(f))).then(
      () => on && setHere(true),
      () => undefined
    );
    return () => void (on = false);
  }, [family]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => measureWith(family), [family, here]);
};

export interface SheetPaneProps extends Pick<ReaderViewProps<SheetDoc>, 'doc' | 'start' | 'zoom' | 'onReady' | 'onMove' | 'onSelect' | 'onMark' | 'onLink' | 'onZoom'> {
  /** The place was asked for (a source, a highlight), not only where reading stopped. */
  asked: boolean;
  /** Written for a place, when the sheet stands for something else than a file of its own (a list inside JSON). */
  placeOf?(sheet: SheetCells, area: Area): ReaderPlace;
  areaIn?(place: ReaderPlace): { sheet: SheetCells; area: Area } | null;
  /** More for the bar under the sheet. */
  foot?: React.ReactNode;
}

export const SheetPane: React.FC<SheetPaneProps> = ({ doc, start, zoom: given, asked, placeOf, areaIn, foot, onReady, onMove, onSelect, onMark, onLink, onZoom }) => {
  const turn = useSyncExternalStore(doc.subscribe, doc.now, doc.now);
  const { book } = doc;
  const { cells, csv } = book;
  const { sheets } = cells;
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const grid = useRef<GridHandle>(null);
  const size = useSize(scroller);
  const bar = useBar(scroller);
  const touch = useCoarsePointer();
  const still = useReducedMotion();
  const night = useDark(root);
  const phone = size.width < NARROW;

  // ── The sheet in view, and what was done to each ───────────────────────────────────────────────────────────────────
  const [at, setAt] = useState(() => Math.min(cells.head.active, Math.max(0, sheets.length - 1)));
  const sheet = sheets[at] ?? sheets[0];
  const [kept, setKept] = useState<ReadonlyMap<number, Kept>>(new Map());
  const own = kept.get(sheet.index) ?? FRESH;
  const { choices, selection } = own;
  const change = useCallback((index: number, patch: Partial<Kept>) => setKept((was) => new Map(was).set(index, { ...(was.get(index) ?? FRESH), ...patch })), []);
  // Read again in another way: what was marked and ordered belonged to other columns.
  const lastBook = useRef(book);
  if (lastBook.current !== book) {
    lastBook.current = book;
    setKept(new Map());
  }

  const measure = useMeasure();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const pages = useMemo(() => new WeakMap<SheetCells, SheetPage>(), [measure, csv]);
  const pageOf = useCallback(
    (s: SheetCells): SheetPage => {
      let page = pages.get(s);
      if (!page) pages.set(s, (page = new SheetPage(s, csv, measure)));
      return page;
    },
    [csv, measure, pages]
  );
  const [scale, setScale] = useState<ReaderZoom>(given);
  useEffect(() => setScale(given), [given]);
  const natural = useMemo(() => (typeof scale === 'number' ? 0 : pageOf(sheet).wide(choices)), [pageOf, sheet, choices, scale, turn]); // eslint-disable-line react-hooks/exhaustive-deps
  const zoom = typeof scale === 'number' ? inRange(scale) : inRange(Math.min(1.5, (size.width - 60) / Math.max(1, natural)));
  const view = useMemo<View>(() => ({ zoom, width: size.width, height: size.height - bar.pad, touch }), [zoom, size.width, size.height, bar.pad, touch]);
  const layout = useMemo(() => pageOf(sheet).layout(choices, view), [pageOf, sheet, choices, view, turn]); // eslint-disable-line react-hooks/exhaustive-deps
  const draw = useMemo(() => ({ layout, night, measure }), [layout, night, measure]);

  // ── Everything the handle needs, as it is now ──────────────────────────────────────────────────────────────────────
  /** One cell alone opens no menu by itself; asked for, it does. */
  const askedCell = useRef(false);
  /** A press on something beside the cells (a tab, a column's menu, a figure) does not bring the menu of the marked ones back. */
  const beside = useRef(false);
  const now = useRef({ sheet, layout, selection, at, choices, sheets, csv, doc, width: size.width });
  now.current = { sheet, layout, selection, at, choices, sheets, csv, doc, width: size.width };
  // Once it is gone, nothing in it is marked any more.
  useEffect(() => () => void (now.current = { ...now.current, selection: null }), []);
  const target = useRef<Target | null>(null);
  /** The cell somebody was taken to: it stays in view until they look around on their own. */
  const brought = useRef<{ line: number; column: number } | null>(null);

  const place = useCallback((s: SheetCells, area: Area): ReaderPlace => (placeOf ? placeOf(s, area) : { in: 'cells', sheet: s.name, range: areaName(area) }), [placeOf]);
  const where = useCallback(
    (to: ReaderPlace): { sheet: SheetCells; area: Area } | null => {
      if (areaIn) return areaIn(to);
      const { sheets: all, sheet: here, csv: words } = now.current;
      if (to.in !== 'cells') return null;
      const area = areaOf(to.range);
      const s = words ? all[0] : (all.find((x) => x.name === to.sheet) ?? all.find((x) => x.name.toLowerCase() === to.sheet.toLowerCase()) ?? (to.sheet ? undefined : here));
      return s && area ? { sheet: s, area } : null;
    },
    [areaIn]
  );
  const label = useCallback((s: SheetCells, words: string): string => (now.current.csv ? words.replace(/^[a-z]/, (c) => c.toUpperCase()) : `${s.name}, ${words}`), []);

  /** Goes to cells as soon as they are there. */
  const settle = useCallback((): void => {
    const to = target.current;
    const n = now.current;
    const s = to && n.sheets[to.sheet];
    if (!to || !s || n.at !== to.sheet) return;
    // Drawn once before its width is known: a column at the far side would seem to be in view.
    if (scroller.current?.clientWidth && scroller.current.clientWidth !== n.width) return;
    const { area } = to;
    if (area.row >= s.rows && !s.foot && n.doc.book.state.at === 'reading') return;
    const row = Math.min(area.row, Math.max(0, s.rows - 1));
    // Out of order, some rows do not stand together; left out by a filter, or hidden, they are not there at all.
    const line = n.layout.line(row);
    if (n.layout.ordered && (line < 0 || area.rows > 1)) return change(to.sheet, { choices: { ...n.choices, order: PLAIN_ORDER } });
    if (!n.choices.revealed && (!n.layout.rows.size(line) || !n.layout.columns.size(Math.min(area.column, n.layout.columns.count - 1)))) return change(to.sheet, { choices: { ...n.choices, revealed: true } });
    target.current = null;
    const column = Math.min(area.column, Math.max(0, n.layout.columns.count - 1));
    if (to.mark) {
      const [lastLine, lastColumn] = [Math.min(line + area.rows - 1, n.layout.rows.count - 1), Math.min(area.column + area.columns - 1, n.layout.columns.count - 1)];
      const whole = area.rows >= 1_000_000 ? ({ whole: 'columns' } as const) : area.columns >= 16_000 ? ({ whole: 'rows' } as const) : {};
      askedCell.current = false;
      change(to.sheet, { selection: { line, column, toLine: Math.max(line, lastLine), toColumn: Math.max(column, lastColumn), ...whole } });
    }
    grid.current?.reveal(line, column, { align: to.align, smooth: to.mark });
    brought.current = to.mark ? { line, column } : null;
  }, [change]);
  useLayoutEffect(settle);
  // What stands under the sheet (a note, the value of the cell) comes a moment after the cell and takes room away.
  useLayoutEffect(() => {
    if (brought.current) grid.current?.reveal(brought.current.line, brought.current.column);
  }, [size.width, size.height, bar.pad]);

  const show = useCallback((index: number): void => {
    const el = scroller.current;
    const n = now.current;
    if (index === n.at) return;
    brought.current = null;
    if (el) change(n.at, { scroll: { top: el.scrollTop, left: el.scrollLeft } });
    askedCell.current = false;
    setAt(index);
  }, [change]);
  // Each sheet is come back to where it was left.
  const shownSheet = useRef(sheet);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || shownSheet.current === sheet) return;
    const other = shownSheet.current.book === sheet.book;
    shownSheet.current = sheet;
    if (target.current) return;
    const { top, left } = other ? own.scroll : FRESH.scroll;
    el.scrollTop = top;
    el.scrollLeft = left;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet]);

  const go = useCallback(
    (s: SheetCells, area: Area, align: Target['align'], mark: boolean): void => {
      target.current = { sheet: s.index, area, align, mark };
      if (now.current.at !== s.index) show(s.index);
      else settle();
    },
    [settle, show]
  );
  // Whoever starts to look around on their own is no longer taken anywhere.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const own0 = (): void => void (target.current = brought.current = null);
    for (const kind of ['pointerdown', 'wheel', 'touchstart'] as const) el.addEventListener(kind, own0, { passive: true });
    return () => {
      for (const kind of ['pointerdown', 'wheel', 'touchstart'] as const) el.removeEventListener(kind, own0);
    };
  }, []);

  // ── Marking cells ──────────────────────────────────────────────────────────────────────────────────────────────────
  const [settled, setSettled] = useState(true);
  const mark = useCallback(
    (next: Selection, done: boolean): void => {
      askedCell.current = beside.current = false;
      brought.current = null;
      setSettled(done);
      change(now.current.at, { selection: next });
      if (done) queueMicrotask(onSelect);
    },
    [change, onSelect]
  );
  const passage = useRef<{ selection: Selection; layout: Layout; asked: boolean; is: ReaderPassage | null } | null>(null);
  const passageNow = useCallback((): ReaderPassage | null => {
    const { selection: s, layout: l, sheet: here } = now.current;
    if (!s || !here.rows || beside.current) return null;
    const known = passage.current;
    if (known && known.selection === s && known.layout === l && known.asked === askedCell.current) return known.is;
    const block = blockOf(s, l);
    const one = isOne(block, l);
    const make = (): ReaderPassage | null => {
      if (one && !askedCell.current) return null;
      const { words, area, apart } = describe(s, l);
      const text = copyOf(s, l, { html: false, plainDays: true, most: PASSAGE_CELLS }).text.slice(0, PASSAGE_CHARS);
      if (!text.trim()) return null;
      const from = place(here, apart ? { ...area, row: apart[0] ?? area.row, rows: 1 } : area);
      const name = one ? columnName(l, block.from, l.row(block.first)) : '';
      const formula = one ? fullValue(here, l.row(block.first), block.from).formula : undefined;
      // What the file hides, or a filter left out, is not among the marked words, so it is not in their figures either.
      const rows = one ? [] : rowsIn(block, l).filter((r) => r >= 0 && r < here.rows);
      const hidden = one || apart ? 0 : area.rows - rows.length;
      const context = [cellsContext(here, area, l.shape, apart || hidden ? new Set(rows) : undefined), hidden ? `${many(hidden, 'row')} between them ${hidden === 1 ? 'is' : 'are'} hidden in the file and left out here.` : '', formula ? `The cell is worked out with this formula: =${formula}` : ''].filter(Boolean).join('\n');
      return { text, from, label: label(here, words), ...(name ? { before: `${name}: ` } : {}), ...(context ? { context } : {}) };
    };
    const is = make();
    passage.current = { selection: s, layout: l, asked: askedCell.current, is };
    return is;
  }, [label, place]);

  const pressed = (how: PressedHow, line: number, column: number): boolean => {
    const row = layout.row(line);
    const m = layout.merges.at(row, column);
    const cell = sheet.cell(m?.row ?? row, m?.column ?? column);
    const leads = Boolean(cell?.link || cell?.to);
    if (leads && (how === 'again' || how === 'follow' || how === 'key')) {
      if (cell?.link) onLink({ url: cell.link });
      else follow(cell?.to ?? '');
      return true;
    }
    if (how === 'again' || how === 'follow') return false;
    askCell();
    return true;
  };
  const askCell = (): void => {
    if (!now.current.selection) return;
    askedCell.current = true;
    beside.current = false;
    // The press that asked for it is over by then.
    setTimeout(onSelect, 0);
  };
  const follow = (words: string): void => {
    const to = findTarget(words, sheets, sheet);
    if (to) onLink({ place: place(to.sheet, to.area) });
    else toast({ title: 'This link leads nowhere in this file', tone: 'attention' });
  };

  const say = (words: string, said: string): void =>
    void copyWords(words).then((ok) => toast(ok ? { title: said, duration: 2_500 } : { title: 'Not copied', message: 'Your browser did not allow it.', tone: 'attention' }));
  const copy = (): void => {
    if (!selection) return;
    void copySheet(copyOf(selection, layout)).then((out) => {
      if (!out.ok) return toast({ title: 'Not copied', message: 'Your browser did not allow it.', tone: 'attention' });
      toast({ title: `${many(out.cells, 'cell')} copied`, ...(out.cut ? { message: 'The rest was too much for one copy.' } : {}), duration: 2_500 });
    });
  };

  // ── What the shell steers it with ──────────────────────────────────────────────────────────────────────────────────
  const [marks, setMarks] = useState<readonly ReaderMark[]>([]);
  const visible = useMemo(() => sheets.filter((s) => !cells.head.sheets[s.index].hidden), [sheets, cells.head]);
  const stepOf = (s: SheetCells): number | undefined => {
    const n = visible.indexOf(s);
    return visible.length > 1 && n >= 0 ? n : undefined;
  };
  const keep = useRef({ onReady, onZoom });
  keep.current = { onReady, onZoom };
  useEffect(() => {
    const handle: ReaderHandle = {
      capabilities: {
        find: true,
        outline: !csv,
        thumbs: false,
        zoom: true,
        type: false,
        select: true,
        highlight: true,
        print: true,
        night: false,
        listen: false,
        ...(visible.length > 1 ? { steps: { count: visible.length, one: 'sheet', many: 'sheets' } } : {})
      },
      goTo(to) {
        const found = where(to);
        if (found) go(found.sheet, found.area, 'center', true);
      },
      find(words, { signal, matchCase }) {
        const all = [...now.current.sheets].sort((a, b) => Number(Boolean(a.book.head.sheets[a.index].hidden)) - Number(Boolean(b.book.head.sheets[b.index].hidden)) || a.index - b.index);
        const names = new Map<SheetCells, Named>();
        const nameIn = (s: SheetCells): Named => {
          let l = names.get(s);
          if (!l) names.set(s, (l = { sheet: s, shape: shapeOf(s, { csv }), tables: s.foot?.tables ?? [] }));
          return l;
        };
        const hits = findCells(now.current.doc.book.cells, words, { signal, matchCase, sheets: all, label: (s, cell) => label(s, cell), beside: (s, row, column) => columnName(nameIn(s), column, row), more: (s) => now.current.doc.more(s) });
        if (!placeOf) return hits;
        return (async function* () {
          for await (const hit of hits) {
            const found = hit.place.in === 'cells' ? areaOf(hit.place.range) : null;
            yield found ? { ...hit, place: placeOf(now.current.sheets[0], found) } : hit;
          }
        })();
      },
      async outline() {
        const n = now.current;
        const out: OutlineItem[] = [];
        for (const s of n.sheets) {
          const { hidden } = s.book.head.sheets[s.index];
          const step = n.sheets.filter((x) => !x.book.head.sheets[x.index].hidden).indexOf(s);
          out.push({ title: hidden ? `${s.name} (hidden)` : s.name, depth: 0, place: place(s, { row: 0, column: 0, rows: 1, columns: 1 }), ...(step >= 0 ? { step } : {}) });
          (s.foot ? chartsOn(s) : []).forEach((c, i) => out.push({ title: c.title?.trim() || `Chart ${i + 1}`, depth: 1, place: place(s, { row: c.at.row, column: c.at.column, rows: 1, columns: 1 }) }));
          for (const t of s.foot?.tables ?? []) if ((s.foot?.tables.length ?? 0) > 1) out.push({ title: t.name.replace(/_/g, ' '), depth: 1, place: place(s, t.area) });
          for (const name of s.book.head.names) if (name.sheet === s.index && !name.name.startsWith('_')) out.push({ title: name.name.replace(/_/g, ' '), depth: 1, place: place(s, name.area) });
        }
        return out;
      },
      setZoom: (z) => setScale(z),
      selection: passageNow,
      selectionBox() {
        const n = now.current;
        return n.selection ? (grid.current?.boxOf(blockOf(n.selection, n.layout)) ?? null) : null;
      },
      setMarks: (next) => setMarks(next),
      async wordsAt(from) {
        const found = where(from);
        const s = found?.sheet ?? now.current.sheet;
        return sheetWords(s, { csv, from: found?.area.row ?? 0, most: WORDS_CHARS });
      },
      key: (key, shift) => grid.current?.press(key, shift) ?? false,
      print: async () => {
        const { printSheet } = await import('./printSheet');
        await printSheet(now.current.layout, now.current.doc.name);
      }
    };
    keep.current.onReady(handle);
    // The sheets of a file are known from the start, so one handle serves for as long as it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Where to begin: where reading stopped, at the top; what was asked for, in the middle and marked.
  const begun = useRef(false);
  useLayoutEffect(() => {
    if (begun.current) return;
    begun.current = true;
    const found = start && where(start);
    if (found) go(found.sheet, found.area, asked ? 'center' : 'top', asked);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const moved = useCallback(
    (top: GridTop): void => {
      const n = now.current;
      // Not before it has got where it was going.
      if (target.current) return;
      const row = Math.max(0, n.layout.row(top.line));
      const step = stepOf(n.sheet);
      const total = n.sheet.foot ? n.sheet.rows : Math.max(n.sheet.rows, n.sheet.head.rows);
      const percent = step === undefined || visible.length < 2 ? top.percent : ((step + top.percent / 100) / visible.length) * 100;
      onMove({
        place: place(n.sheet, { row, column: top.column, rows: 1, columns: 1 }),
        percent: Math.round(percent * 10) / 10,
        label: label(n.sheet, total ? `row ${(row + 1).toLocaleString('en-US')} of ${total.toLocaleString('en-US')}` : 'empty'),
        ...(step === undefined ? {} : { step })
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [label, onMove, place, visible]
  );
  useEffect(() => {
    if (grid.current) moved(grid.current.top());
  }, [sheet, moved]);

  const drawn = useMemo(() => {
    const out: GridMark[] = [];
    for (const m of marks) {
      const found = where(m.passage.from);
      if (!found || found.sheet !== sheet) continue;
      const { area } = found;
      const add = (first: number, last: number, id = m.id): void =>
        void out.push({ id, as: m.as, ...(m.hue ? { hue: m.hue } : {}), ...(m.noted ? { noted: true } : {}), first, last: Math.min(last, layout.rows.count - 1), from: area.column, to: Math.min(area.column + area.columns - 1, layout.columns.count - 1) });
      if (!layout.ordered) add(area.row, area.row + area.rows - 1);
      else for (let r = area.row; r < Math.min(area.row + area.rows, sheet.rows, area.row + 5000); r += 1) if (layout.line(r) >= 0) add(layout.line(r), layout.line(r));
    }
    return out;
  }, [marks, where, sheet, layout]);

  // ── The columns ────────────────────────────────────────────────────────────────────────────────────────────────────
  const [menu, setMenu] = useState<{ column: number; at: DOMRect } | null>(null);
  const openMenu = (column: number, el: HTMLElement): void => {
    // Under the value line of a phone nothing would be seen of the column; there it is a sheet from below anyway.
    setMenu({ column, at: el.getBoundingClientRect() });
  };
  const reorder = (order: Ordering): void => change(sheet.index, { choices: { ...choices, order }, ...(selection && !selection.whole ? { selection: null } : {}) });
  // In a new order the first rows are what somebody wants to see.
  const lastOrder = useRef(choices.order);
  useLayoutEffect(() => {
    if (lastOrder.current === choices.order) return;
    lastOrder.current = choices.order;
    const top = grid.current?.top();
    const first = layout.shape.body.row;
    if (top && !target.current && top.line > first) grid.current?.reveal(Math.max(first, layout.pinned.rows), top.column, { align: 'top' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choices.order]);
  const pulling = useRef<ReturnType<typeof requestAnimationFrame> | null>(null);
  const setWidth = (column: number, width: number, done: boolean): void => {
    if (pulling.current) cancelAnimationFrame(pulling.current);
    const put = (): void => change(sheet.index, { choices: { ...choices, widths: new Map(choices.widths).set(column, Math.round(width)) } });
    if (done) put();
    else pulling.current = requestAnimationFrame(put);
  };
  const fit = (column: number): void => {
    const first = grid.current?.top().line ?? 0;
    const rows = function* (): Generator<number> {
      if (layout.shape.head !== null) yield layout.shape.head;
      for (let l = 0; l < Math.min(1500, layout.rows.count); l += 1) yield layout.row(l);
      for (let l = first; l < Math.min(first + 1500, layout.rows.count); l += 1) yield layout.row(l);
    };
    setWidth(column, pageOf(sheet).fit(column, rows()), true);
  };
  const zoomed = useRef(zoom);
  zoomed.current = zoom;
  const scaleBy = (by: number, done: boolean): void => {
    const next = inRange(zoomed.current * by);
    zoomed.current = next;
    setScale(next);
    if (done) onZoom(next);
  };

  // ── What is said around it ─────────────────────────────────────────────────────────────────────────────────────────
  const inspected = useMemo((): Inspected | null => {
    if (!selection || !sheet.rows) return null;
    const row = layout.row(selection.line);
    const m = layout.merges.at(row, selection.column);
    const [r, c] = m ? [m.row, m.column] : [row, selection.column];
    const cell = sheet.cell(r, c);
    const { words, range } = describe(selection, layout);
    const wide = selection.whole ? words.replace(/^[a-z]+ /, (w) => (w.startsWith('row') ? 'Row ' : w.startsWith('column') ? '' : w)) : range;
    return {
      at: isOne(blockOf(selection, layout), layout) ? cellName(r, c) : selection.whole === 'columns' && selection.column === selection.toColumn ? columnLetters(selection.column) : layout.ordered && !selection.whole ? cellName(r, c) : wide,
      column: columnName(layout, c, r),
      ...fullValue(sheet, r, c),
      ...(cell?.comment ? { comment: cell.comment } : {}),
      ...(cell?.link ? { link: cell.link } : {}),
      ...(cell?.to ? { to: cell.to } : {})
    };
  }, [selection, sheet, layout]);
  const lastFigures = useRef<{ list: Figure[] | null; cells: number }>({ list: null, cells: 0 });
  const figures = useMemo((): Figure[] | null => {
    if (!selection) return null;
    const block = blockOf(selection, layout);
    if (isOne(block, layout)) return null;
    // While somebody is still pulling, a very large piece is not added up at every step.
    const large = (block.last - block.first + 1) * (block.to - block.from + 1) > 60_000;
    if (!settled && large) return lastFigures.current.list;
    const found = figuresOf(selection, layout);
    lastFigures.current = { list: figureList(found), cells: found.cells };
    return lastFigures.current.list;
  }, [selection, layout, settled]);

  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const { state, facts } = book;
  const notes = sheetNotes(layout, { left: [...new Set([...cells.head.left, ...(facts?.left ?? [])])], broken: state.at === 'broken' ? state.say : null, revealed: choices.revealed, open: placeOf ? [] : facts?.words?.open });
  const note = notes.find((n) => !closed.has(`${n.id}:${n.id === 'left' ? '' : sheet.index}`));
  const { sort, filters } = choices.order;
  const ordered = isPlain(choices.order)
    ? null
    : [
        sort ? `Sorted by ${columnName(layout, sort.column) || `column ${columnLetters(sort.column)}`}, ${wayWords(layout, sort.column, sort.down)}.` : '',
        filters.size && layout.kept ? (layout.kept.shown ? `${layout.kept.shown.toLocaleString('en-US')} of ${many(layout.kept.all, 'row')} shown.` : 'No row has what you asked for.') : '',
        phone ? '' : 'The file stays as it is.'
      ]
        .filter(Boolean)
        .join(' ');

  const [rereading, setRereading] = useState(false);
  const [howOpen, setHowOpen] = useState(false);
  const reread = (how: Reading): void => {
    setRereading(true);
    doc
      .reread(how)
      .catch(() => toast({ title: 'The file could not be read that way', tone: 'attention' }))
      .finally(() => setRereading(false));
  };

  const line = (
    <ValueLine
      cell={inspected}
      figures={figures}
      phone={phone}
      onGo={(words) => {
        const to = findTarget(words, sheets, sheet);
        if (!to || (!to.sheet.rows && to.area.row > 0) || (to.sheet.foot && to.area.row >= to.sheet.rows && to.area.rows < 1000)) return false;
        go(to.sheet, to.area, 'center', true);
        grid.current?.focus();
        return true;
      }}
      onLink={() => (inspected?.link ? onLink({ url: inspected.link }) : follow(inspected?.to ?? ''))}
      onAsk={askCell}
      onColumn={(el) => selection && openMenu(selection.column, el)}
      onCopy={say}
    />
  );
  const empty = Boolean(sheet.foot) && !sheet.rows && !layout.charts.length && !layout.pictures.length;
  const picture = useCallback((part: string) => now.current.doc.picture(part), []);
  const held = layout.pinned;
  return (
    <div
      ref={root}
      className="sheet"
      data-sheet=""
      onPointerDownCapture={(e) => {
        const on = e.target as Element;
        beside.current = !scroller.current?.contains(on) || Boolean(on.closest('button'));
      }}
    >
      {phone ? null : line}
      <div className="sheet-stage">
        <Grid
          ref={grid}
          scroller={scroller}
          draw={draw}
          bar={bar}
          view={size}
          touch={touch}
          still={still}
          name={`${csv ? 'Table' : sheet.name}, ${sheetSize(sheet)}`}
          say={(l, c) => cellWords(layout, l, c)}
          selection={selection}
          onSelection={mark}
          marks={drawn}
          onMark={onMark}
          onPressed={pressed}
          sorted={sort}
          filtered={new Set(filters.keys())}
          menuAt={menu?.column ?? null}
          onMenu={openMenu}
          onWidth={setWidth}
          onFit={fit}
          onCopy={copy}
          onTop={moved}
          onScale={scaleBy}
          pictures={layout.pictures.length ? (above, before, near) => <SheetPictures layout={layout} source={picture} above={above} before={before} near={near} /> : undefined}
        >
          {layout.charts.length ? <Suspense fallback={null}><ChartsNear layout={layout} file={doc.name} grid={grid} scroller={scroller} above={layout.rows.start(held.rows)} before={layout.columns.start(held.columns)} /></Suspense> : null}
        </Grid>
        {empty ? <p className="pointer-events-none absolute inset-x-6 top-1/3 m-0 text-center text-[length:var(--ds-text-sm)] text-[var(--ds-muted)]">{sheets.length > 1 ? 'This sheet is empty. Choose another one below.' : 'This sheet is empty.'}</p> : null}
      </div>
      {ordered ? <SheetNote say={ordered} action={{ label: 'Undo', run: () => reorder(PLAIN_ORDER) }} /> : null}
      {note && !(ordered && phone) ? (
        <SheetNote
          say={note.say}
          strong={note.id === 'broken'}
          {...(note.action === 'reveal' || note.action === 'hide' ? { action: { label: note.action === 'reveal' ? 'Show them' : 'Hide them', run: () => change(sheet.index, { choices: { ...choices, revealed: note.action === 'reveal' } }) } } : note.action === 'numbers' ? { action: { label: 'Choose', run: () => setHowOpen(true) } } : {})}
          onClose={() => setClosed((was) => new Set(was).add(`${note.id}:${note.id === 'left' ? '' : sheet.index}`))}
        />
      ) : null}
      {phone ? line : null}
      <SheetFoot sheets={sheets} at={sheet.index} onSheet={show} figures={figures} onCopy={say} rows={sheet.rows} reading={state.at === 'reading' && !sheet.foot} words={csv && !placeOf ? (facts?.words ?? null) : null} rereading={rereading} onRead={reread} howOpen={howOpen} onHowOpen={setHowOpen} phone={phone} night={night}>{foot}</SheetFoot>
      {menu ? (
        <ColumnMenu
          layout={layout}
          column={menu.column}
          order={choices.order}
          held={choices.held ?? layout.pinned.columns}
          at={menu.at}
          phone={phone}
          onOrder={reorder}
          onHold={(columns) => {
            change(sheet.index, { choices: { ...choices, held: columns } });
            setMenu(null);
          }}
          onFit={() => {
            fit(menu.column);
            setMenu(null);
          }}
          onMark={() => {
            const { column } = menu;
            setMenu(null);
            mark({ ...cellAt(0, column), whole: 'columns' }, true);
          }}
          onClose={() => {
            setMenu(null);
            grid.current?.focus();
          }}
        />
      ) : null}
    </div>
  );
};

/** Draws the charts near what is in view, and looks again as the sheet moves. */
const ChartsNear: React.FC<{ layout: Layout; file: string; grid: React.RefObject<GridHandle | null>; scroller: React.RefObject<HTMLElement | null>; above: number; before: number }> = ({ layout, file, grid, scroller, above, before }) => {
  const [line, setLine] = useState(0);
  useEffect(() => {
    const el = scroller.current;
    let waiting = 0;
    const look = (): void => {
      waiting = 0;
      const top = grid.current?.top().line ?? 0;
      setLine((was) => (Math.abs(top - was) > 10 ? top : was));
    };
    const soon = (): void => void (waiting ||= requestAnimationFrame(look));
    soon();
    el?.addEventListener('scroll', soon, { passive: true });
    return () => {
      el?.removeEventListener('scroll', soon);
      cancelAnimationFrame(waiting);
    };
  }, [grid, scroller, layout.sheet]);
  return <SheetCharts layout={layout} file={file} above={above} before={before} near={{ first: line - 60, last: line + 160 }} />;
};

/** Whether the page the sheet stands on is dark. */
const useDark = (ref: React.RefObject<HTMLElement | null>): boolean => {
  const read = (): boolean => typeof document !== 'undefined' && Boolean((ref.current ?? document.documentElement).closest('.dark'));
  const [dark, setDark] = useState(read);
  useLayoutEffect(() => {
    const look = (): void => setDark(read());
    look();
    if (typeof MutationObserver === 'undefined') return;
    const watch = new MutationObserver(look);
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => watch.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return dark;
};

export const SheetView: React.FC<ReaderViewProps<SheetDoc>> = ({ file, doc, start, zoom, onReady, onMove, onSelect, onMark, onLink, onZoom }) => (
  <SheetPane doc={doc} start={start} zoom={zoom} asked={Boolean(file.request.at || file.request.highlightId || file.request.show)} onReady={onReady} onMove={onMove} onSelect={onSelect} onMark={onMark} onLink={onLink} onZoom={onZoom} />
);
