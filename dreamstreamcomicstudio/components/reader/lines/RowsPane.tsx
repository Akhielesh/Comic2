// The rows of a text or a file of code, and only those near the view: the rest is room of the right height. Where lines are
// broken to the page a stretch may turn out taller than thought; what is being read then stays where it is, and the room
// above it gives (the same rule as a document's page, components/reader/flow/ScrollPages.tsx).
import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { cn } from '../../../lib/utils';
import type { ReaderType } from '../../../services/reader/types';
import { CODE_PARTS } from '../../../services/reader/codeParts';
import { FOCUS_RING_FLUSH } from '../../chat/studioDesign';
import { firstLetter, letterAt, letterBox } from '../flow/domText';
import type { Layout, LineDoc, Rows } from './lineDoc';
import { RowHeights, stretchOf } from './rowHeights';

/** One mark, in letters of the file. */
export interface MarkSpan {
  id: string;
  as: 'highlight' | 'shown' | 'hit' | 'current-hit';
  hue: number;
  from: number;
  to: number;
  sign: boolean;
}

export interface RowsHandle {
  /** `start`: to the top of the view. Else only brought into sight. */
  go(letter: number, how?: { start?: boolean; smooth?: boolean }): void;
  /** The first letter in view. */
  here(): number;
  atEnd(): boolean;
  sees(from: number, to: number): boolean;
  /** The letter a spot of the page is, where it is in a row. */
  letterAt(node: Node, offset: number): number | null;
}

// ── One row ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const LINK = /https?:\/\/[^\s<>"'()[\]{}\u2018-\u201f]+[^\s<>"'()[\]{}\u2018-\u201f.,;:!?*_]/g;

const firstOver = (stretches: Uint32Array, letter: number): number => {
  let [low, high] = [0, stretches.length / 3];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (stretches[middle * 3 + 1] > letter) high = middle;
    else low = middle + 1;
  }
  return low;
};

/** Letters of the file as text in React elements, with their colours. */
const inked = (doc: LineDoc, from: number, to: number, links: readonly { from: number; to: number; url: string }[]): React.ReactNode => {
  const { text, colours } = doc;
  if (links.length) {
    const out: React.ReactNode[] = [];
    let at = from;
    for (const link of links) {
      const [a, b] = [Math.max(from, link.from), Math.min(to, link.to)];
      if (b <= a) continue;
      if (a > at) out.push(text.slice(at, a));
      // Shown before it is followed, and never followed by the page itself.
      out.push(<a key={a} href={link.url} data-link={link.url} title={link.url} rel="noopener noreferrer nofollow" referrerPolicy="no-referrer">{text.slice(a, b)}</a>);
      at = b;
    }
    if (at < to) out.push(text.slice(at, to));
    return out;
  }
  if (!colours) return text.slice(from, to);
  const out: React.ReactNode[] = [];
  let at = from;
  for (let i = firstOver(colours, from); i * 3 < colours.length && colours[i * 3] < to; i += 1) {
    const [a, b] = [Math.max(from, colours[i * 3]), Math.min(to, colours[i * 3 + 1])];
    if (b <= a) continue;
    if (a > at) out.push(text.slice(at, a));
    out.push(<span key={a} className={`code-${CODE_PARTS[colours[i * 3 + 2]]}`}>{text.slice(a, b)}</span>);
    at = b;
  }
  if (at < to) out.push(text.slice(at, to));
  return out;
};

const NO_LINKS: readonly { from: number; to: number; url: string }[] = [];
const linksIn = (doc: LineDoc, from: number, to: number): readonly { from: number; to: number; url: string }[] => {
  if (doc.as === 'code' || to - from < 10) return NO_LINKS;
  const text = doc.text.slice(from, to);
  if (!text.includes('://')) return NO_LINKS;
  return [...text.matchAll(LINK)].map((m) => ({ from: from + m.index, to: from + m.index + m[0].length, url: m[0] }));
};

const rowWords = (doc: LineDoc, from: number, to: number, marks: readonly MarkSpan[]): React.ReactNode => {
  const links = linksIn(doc, from, to);
  const over = marks.filter((m) => m.from < to && m.to > from);
  if (!over.length) return inked(doc, from, to, links);
  const cuts = [...new Set([from, to, ...over.flatMap((m) => [m.from, m.to]).filter((n) => n > from && n < to)])].sort((a, b) => a - b);
  return cuts.slice(0, -1).map((a, i) => {
    const b = cuts[i + 1];
    return over
      .filter((m) => m.from <= a && m.to >= b)
      .reduceRight<React.ReactNode>(
        (inside, m) => (
          <mark key={a} data-mark={m.id} data-as={m.as} {...(m.as === 'highlight' ? { 'data-hue': m.hue } : {})}>
            {inside}
            {m.sign && m.to === b ? <span data-out="" className="line-sign" role="img" aria-label="Has a note or an answer" /> : null}
          </mark>
        ),
        <React.Fragment key={a}>{inked(doc, a, b, links)}</React.Fragment>
      );
  });
};

const inset = (text: string): number => /^[ \t]*/.exec(text)![0].replace(/\t/g, '    ').length;

const Row: React.FC<{ doc: LineDoc; rows: Rows; index: number; layout: Layout; marks: readonly MarkSpan[]; on: boolean; head: boolean }> = ({ doc, rows, index, layout, marks, on, head }) => {
  const [from, to] = [rows.from[index], rows.to[index]];
  const joined = rows.joined[index] === 1;
  const flowing = layout === 'flowing';
  const words = flowing || joined ? doc.text.slice(from, Math.min(to, from + 400)) : '';
  const blank = flowing && !words.trim();
  let style: React.CSSProperties | undefined;
  let pushed = false;
  if (joined) {
    // Set in from the margin all along, as a letter in a novel is; or only at its first line, as a paragraph is.
    const [first, second] = words.split('\n', 2).map(inset);
    if (second >= 2) {
      pushed = true;
      style = { '--inset': Math.min(8, second) } as React.CSSProperties;
    } else if (first >= 2) style = { textIndent: '1.5em' };
  }
  return (
    <div
      className="line"
      data-row={index}
      data-line={rows.line[index] || undefined}
      data-joined={joined ? '' : undefined}
      data-blank={blank ? '' : undefined}
      data-inset={pushed ? '' : undefined}
      data-head={head ? '' : undefined}
      data-on={on ? '' : undefined}
      dir={doc.as === 'text' ? 'auto' : undefined}
      style={style}
    >
      {from === to ? null : rowWords(doc, from, to, marks)}
    </div>
  );
};

const NO_MARKS: readonly MarkSpan[] = [];
const Stretch = memo<{ doc: LineDoc; rows: Rows; layout: Layout; index: number; size: number; marks: readonly MarkSpan[]; on: number; colours: Uint32Array | null }>(({ doc, rows, layout, index, size, marks, on }) => {
  const out: React.ReactNode[] = [];
  for (let r = index * size; r < Math.min(rows.count, (index + 1) * size); r += 1) {
    const head = layout === 'flowing' && doc.outline.length > 0 && Boolean(headAt(doc, rows.from[r], rows.to[r]));
    out.push(<Row key={r} doc={doc} rows={rows} index={r} layout={layout} marks={marks} on={rows.line[r] > 0 && rows.line[r] === on} head={head} />);
  }
  return <div data-stretch={index}>{out}</div>;
});
Stretch.displayName = 'Stretch';

/** The heading a row belongs to: its first line, or the line of its name under it. */
const headAt = (doc: LineDoc, from: number, to: number): boolean => {
  if (from === to) return false;
  let [low, high] = [0, doc.outline.length - 1];
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (doc.outline[middle].at <= from) low = middle;
    else high = middle - 1;
  }
  const h = doc.outline[low];
  return h.at <= from && h.to >= to;
};

const sameMarks = (a: readonly MarkSpan[], b: readonly MarkSpan[]): boolean =>
  a.length === b.length && a.every((m, i) => m.id === b[i].id && m.as === b[i].as && m.hue === b[i].hue && m.from === b[i].from && m.to === b[i].to && m.sign === b[i].sign);

// ── The page ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Drawn above and below the view, in views; more is fetched when less than `LOW` of it is left. */
const ABOVE = 1;
const BELOW = 1.4;
const LOW = 0.5;
/** Marked words stay on the page while one scrolls on, up to this many stretches away. */
const HELD = 60;
const QUIET_MS = 180;
const TOLD_MS = 140;
const TOP = 16;

export interface RowsPaneProps {
  doc: LineDoc;
  layout: Layout;
  /** Lines are broken to the page. */
  wrap: boolean;
  numbers: boolean;
  type: ReaderType;
  label: string;
  marks: readonly MarkSpan[];
  /** The line somebody went to by its number: it is lit for a moment. */
  on: number;
  colours: Uint32Array | null;
  start: number;
  onPane(pane: RowsHandle | null): void;
  onMoved(): void;
  still: boolean;
  foot?: React.ReactNode;
}

type Go = { letter: number; how: 'start' | 'show' | 'line'; line?: number; smooth?: boolean };
interface Window {
  from: number;
  to: number;
}

export const RowsPane: React.FC<RowsPaneProps> = ({ doc, layout, wrap, numbers, type, label, marks, on, colours, start, onPane, onMoved, still, foot }) => {
  const rows = useMemo(() => doc.rows(layout), [doc, layout]);
  const size = stretchOf(layout);
  const count = Math.max(1, Math.ceil(rows.count / size));
  const scroller = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const over = useRef<HTMLDivElement>(null);
  const under = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLSpanElement>(null);
  const around = (letter: number): Window => {
    const at = Math.floor(doc.rowAt(rows, letter) / size);
    return { from: Math.max(0, at - 1), to: Math.min(count, at + 3) };
  };
  const [near, setNear] = useState<Window>(() => around(start));
  const shown = useRef(near);
  shown.current = near;
  const [width, setWidth] = useState(0);
  const [row, setRow] = useState(0);
  const heights = useRef<RowHeights | null>(null);
  const above = useRef(0);
  const going = useRef<Go | null>(start ? { letter: start, how: 'start' } : null);
  const held = useRef<{ stretch: number; y: number } | null>(null);
  const reading = useRef<{ letter: number; line: number } | null>(null);
  const touched = useRef(false);
  const moved = useRef(onMoved);
  moved.current = onMoved;

  const boxes = (): HTMLElement[] => Array.from(page.current?.querySelectorAll<HTMLElement>(':scope > [data-stretch]') ?? []);
  const top = (): number => scroller.current?.getBoundingClientRect().top ?? 0;
  const line = (): number => top() + (parseFloat(scroller.current?.style.paddingTop ?? '') || 0) + TOP;
  const rowOf = (letter: number): HTMLElement | null => page.current?.querySelector<HTMLElement>(`[data-row="${doc.rowAt(rows, letter)}"]`) ?? null;
  const boxAt = (el: HTMLElement, letter: number): DOMRect => {
    const at = letter - rows.from[Number(el.dataset.row)];
    return at > 0 && el.firstChild ? letterBox(el, at) : el.getBoundingClientRect();
  };

  const hold = useCallback(() => {
    const y = top();
    const el = boxes().find((b) => b.getBoundingClientRect().bottom > y) ?? null;
    held.current = el ? { stretch: Number(el.dataset.stretch), y: el.getBoundingClientRect().top - y } : null;
  }, []);

  const here = useCallback((): number => {
    const at = line();
    for (const box of boxes()) {
      if (box.getBoundingClientRect().bottom <= at) continue;
      for (const el of box.querySelectorAll<HTMLElement>('[data-row]')) {
        if (el.getBoundingClientRect().bottom <= at + 2) continue;
        const index = Number(el.dataset.row);
        const long = rows.to[index] - rows.from[index];
        return rows.from[index] + (wrap && long > 1 && el.getBoundingClientRect().top < at - 2 ? firstLetter(el, long, (b) => b.bottom > at + 2) : 0);
      }
    }
    return 0;
  }, [rows, wrap]);

  const room = useCallback(() => {
    const h = heights.current;
    if (!h || !over.current || !under.current) return;
    over.current.style.height = `${Math.max(0, above.current)}px`;
    under.current.style.height = `${Math.max(0, h.above(h.count) - h.above(shown.current.to))}px`;
  }, []);

  /** The stretches the view needs, or null when it has them. */
  const wanted = useCallback((): Window | null => {
    const el = scroller.current;
    const h = heights.current;
    const all = boxes();
    if (!el || !h || !all.length) return null;
    const { from, to } = shown.current;
    const view = Math.max(el.clientHeight, 200);
    const y = top();
    const first = all[0].getBoundingClientRect().top - y;
    const last = all[all.length - 1].getBoundingClientRect().bottom - y;
    if ((from === 0 || first <= -LOW * view) && (to === count || last >= (1 + LOW) * view)) return null;
    // Where a stretch would stand, from the first one drawn.
    const off = first - h.above(from);
    let a = h.at(-ABOVE * view - off);
    let b = Math.min(count, h.at((1 + BELOW) * view - off) + 1);
    b = Math.max(b, a + 1);
    const marked = window.getSelection();
    if (marked && !marked.isCollapsed)
      for (const node of [marked.anchorNode, marked.focusNode]) {
        const stretch = Number((node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('[data-stretch]')?.dataset.stretch ?? NaN);
        if (!page.current?.contains(node) || Number.isNaN(stretch)) continue;
        if (stretch < a && a - stretch < HELD) a = stretch;
        if (stretch >= b && stretch - b < HELD) b = stretch + 1;
      }
    return a === from && b === to ? null : { from: a, to: b };
  }, [count]);

  /** After every drawing: measure, keep the words where they were, or go where somebody wants to be. */
  const settle = useCallback(() => {
    const el = scroller.current;
    const h = heights.current;
    if (!el || !h) return;
    if (wrap) for (const box of boxes()) h.set(Number(box.dataset.stretch), box.getBoundingClientRect().height);
    const { from } = shown.current;
    const go = going.current;
    if (go) {
      above.current = Math.round(h.above(from));
      room();
      const target = rowOf(go.letter);
      if (target) {
        const box = boxAt(target, go.letter);
        const y = top();
        const first = line();
        const to = go.how === 'show' ? y + Math.max(first - y, el.clientHeight * 0.28) : go.how === 'line' ? y + (go.line ?? 0) : first;
        if (go.how !== 'show' || box.top < first - 4 || box.bottom > y + el.clientHeight - 56) {
          if (go.smooth && Math.abs(box.top - to) < el.clientHeight * 3) el.scrollTo({ top: el.scrollTop + box.top - to, behavior: 'smooth' });
          else el.scrollTop += box.top - to;
        }
        if (!wrap && go.how === 'show') {
          // Lines that go on past the edge: the words themselves, not only their line.
          const view = el.getBoundingClientRect();
          const x = box.left - view.left;
          if (x < 64 || x > view.width - 96) el.scrollLeft += x - view.width * 0.3;
        }
        reading.current = { letter: go.letter, line: boxAt(target, go.letter).top - top() };
      }
      going.current = null;
      hold();
    } else {
      const keep = held.current;
      const box = keep && boxes().find((b) => Number(b.dataset.stretch) === keep.stretch);
      if (keep && box) above.current -= box.getBoundingClientRect().top - top() - keep.y;
      const should = Math.round(h.above(from));
      if (from === 0 ? Math.abs(above.current) > 0.1 : above.current < 0) {
        const by = should - above.current;
        above.current = should;
        room();
        el.scrollTop += by;
      } else room();
    }
    const next = wanted();
    if (next) {
      hold();
      setNear(next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, rows, wrap, hold, room, wanted]);

  const go = useCallback(
    (next: Go) => {
      const at = Math.floor(doc.rowAt(rows, next.letter) / size);
      const { from, to } = shown.current;
      going.current = next;
      if (at >= from && at < to) return settle();
      const drawn = around(next.letter);
      going.current = { ...next, smooth: false };
      above.current = Math.round(heights.current?.above(drawn.from) ?? 0);
      setNear(drawn);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, rows, size, settle]
  );

  /** Sizes as the page has them now: one line in whole pixels, and how many letters it holds. */
  const tune = useCallback((): boolean => {
    const box = page.current;
    const letter = ruler.current;
    if (!box || !letter) return false;
    const style = getComputedStyle(box);
    const font = parseFloat(style.fontSize) || 14;
    const leading = parseFloat(style.getPropertyValue('--read-leading')) || 1.65;
    const tall = Math.max(12, Math.round(font * leading));
    box.style.setProperty('--row', `${tall}px`);
    setRow(tall);
    const wide = letter.getBoundingClientRect().width / 40 || font * 0.5;
    const inner = Math.max(80, box.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0) - (numbers ? wide * (String(doc.lines).length + 2.5) : 0));
    const now = { letters: wrap ? Math.max(4, inner / wide) : 0, row: tall };
    if (heights.current && heights.current.count === count && heights.current.size === size) return heights.current.tune(now);
    heights.current = new RowHeights(doc, rows, layout, size, now);
    above.current = heights.current.above(shown.current.from);
    return true;
  }, [doc, rows, layout, size, count, wrap, numbers]);

  const look = `${type.size} ${type.face} ${type.width} ${type.spacing} ${width} ${wrap} ${numbers}`;
  useLayoutEffect(() => {
    if (!tune()) return;
    if ((scroller.current?.scrollTop ?? 0) < 1 && !going.current) held.current = null;
    else if (!going.current && reading.current) going.current = { letter: reading.current.letter, how: 'line', line: reading.current.line };
    settle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [look]);
  useLayoutEffect(settle, [near, settle]);

  // ── Moving ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  const told = useRef<ReturnType<typeof setTimeout> | null>(null);
  const quiet = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tell = useCallback(() => {
    const letter = here();
    const el = rowOf(letter);
    if (el) reading.current = { letter, line: boxAt(el, letter).top - top() };
    moved.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [here]);
  const putRight = useCallback(() => {
    const el = scroller.current;
    const h = heights.current;
    if (!el || !h) return;
    if (touched.current) return void (quiet.current = setTimeout(putRight, QUIET_MS));
    const should = Math.round(h.above(shown.current.from));
    const by = should - above.current;
    if (Math.abs(by) < 0.5) return;
    above.current = should;
    if (by < 0) el.scrollTop += by;
    room();
    if (by > 0) el.scrollTop += by;
    hold();
  }, [hold, room]);
  const onScroll = useCallback(() => {
    const next = wanted();
    if (next) {
      hold();
      // A jump with the scroll bar leaves nothing to hold on to.
      if (!held.current || held.current.stretch < next.from || held.current.stretch >= next.to) {
        above.current += (heights.current?.above(next.from) ?? 0) - (heights.current?.above(shown.current.from) ?? 0);
        held.current = null;
      }
      const el = scroller.current;
      const bottom = Boolean(el && el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 2);
      flushSync(() => setNear(next));
      if (el && bottom && next.to === count) el.scrollTop = el.scrollHeight;
    }
    hold();
    told.current ??= setTimeout(() => {
      told.current = null;
      tell();
    }, TOLD_MS);
    if (quiet.current) clearTimeout(quiet.current);
    quiet.current = setTimeout(putRight, QUIET_MS);
  }, [count, hold, putRight, tell, wanted]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const down = () => (touched.current = true);
    const up = () => (touched.current = false);
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchend', up, { passive: true });
    el.addEventListener('touchcancel', up, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('touchstart', down);
      el.removeEventListener('touchend', up);
      el.removeEventListener('touchcancel', up);
      if (told.current) clearTimeout(told.current);
      if (quiet.current) clearTimeout(quiet.current);
      told.current = quiet.current = null;
    };
  }, [onScroll]);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => setWidth(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // ── What the reader asks for ───────────────────────────────────────────────────────────────────────────────────────
  const pane = useMemo<RowsHandle>(
    () => ({
      go: (letter, how) => go({ letter, how: how?.start ? 'start' : 'show', smooth: how?.smooth && !still }),
      here,
      atEnd: () => {
        const el = scroller.current;
        return Boolean(el && shown.current.to === count && el.scrollTop + el.clientHeight >= el.scrollHeight - 4);
      },
      sees: (from, to) => {
        const el = scroller.current;
        const [a, b] = [rowOf(from), rowOf(Math.max(from, to - 1))];
        if (!el || !a || !b) return false;
        return boxAt(a, from).top >= line() - 8 && boxAt(b, to - 1).bottom <= top() + el.clientHeight - 8;
      },
      letterAt: (node, offset) => {
        const el = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('[data-row]');
        if (!el || !page.current?.contains(el)) return null;
        return rows.from[Number(el.dataset.row)] + letterAt(el, node, offset);
      }
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [count, go, here, rows, still]
  );
  useEffect(() => {
    onPane(pane);
    tell();
    return () => onPane(null);
  }, [pane, onPane, tell]);

  // A stretch is drawn again only when something in it changed.
  const kept = useRef(new Map<number, readonly MarkSpan[]>());
  const list = useMemo(() => {
    const next = new Map<number, readonly MarkSpan[]>();
    const out: { index: number; marks: readonly MarkSpan[] }[] = [];
    for (let i = near.from; i < near.to; i += 1) {
      const [a, b] = [rows.from[i * size] ?? 0, rows.to[Math.min(rows.count, (i + 1) * size) - 1] ?? 0];
      const mine = marks.length ? marks.filter((m) => m.from < b && m.to > a) : NO_MARKS;
      const was = kept.current.get(i);
      const use = was && sameMarks(was, mine) ? was : mine.length ? mine : NO_MARKS;
      next.set(i, use);
      out.push({ index: i, marks: use });
    }
    kept.current = next;
    return out;
  }, [near, marks, rows, size]);
  const lit = (index: number): number => {
    if (!on) return 0;
    const at = Math.floor(doc.rowAt(rows, doc.lineFrom(on)) / size);
    return at === index ? on : 0;
  };

  const digits = String(doc.lines).length;
  const even = doc.as === 'code' || doc.even || layout === 'lines';
  const pad = numbers ? 12 : width >= 560 ? 40 : 20;
  const measure = doc.as === 'code' || !wrap ? undefined : even ? `calc(100ch + ${2 * pad}px)` : `calc(var(--read-measure, 36em) + ${2 * pad}px)`;
  return (
    <div
      ref={scroller}
      data-reader-scroll=""
      tabIndex={0}
      role="document"
      aria-label={label}
      className={cn('absolute inset-0 overflow-y-auto overscroll-contain bg-[var(--ds-canvas)] outline-none [overflow-anchor:none]', wrap ? 'touch-pan-y overflow-x-hidden' : 'overflow-x-auto', FOCUS_RING_FLUSH)}
    >
      <div
        ref={page}
        className={cn('lines', !(doc.as === 'code' || !wrap) && 'mx-auto')}
        data-as={doc.as}
        data-face={even ? undefined : type.face}
        data-even={even ? '' : undefined}
        data-wrap={wrap ? '' : undefined}
        data-flowing={layout === 'flowing' ? '' : undefined}
        data-numbers={numbers ? '' : undefined}
        dir={doc.as === 'code' ? 'ltr' : undefined}
        style={{
          '--digits': digits,
          ...(row ? { '--row': `${row}px` } : {}),
          paddingInline: numbers ? `0 ${pad}px` : `${pad}px`,
          ...(measure ? { maxWidth: measure } : {}),
          // As wide as its longest line from the start, so the page does not grow sideways while one scrolls down it.
          ...(wrap ? {} : { width: 'max-content', minWidth: `max(100%, calc(${rows.widest + (numbers ? digits + 3 : 0)}ch + ${2 * pad}px))` })
        } as React.CSSProperties}
      >
        <div className="h-4" aria-hidden="true" />
        <span ref={ruler} aria-hidden="true" data-out="" className="invisible absolute whitespace-pre">{even ? '0'.repeat(40) : 'the light of the morning on an old wall '}</span>
        <div ref={over} aria-hidden="true" />
        {list.map((s) => <Stretch key={s.index} doc={doc} rows={rows} layout={layout} index={s.index} size={size} marks={s.marks} on={lit(s.index)} colours={colours} />)}
        <div ref={under} aria-hidden="true" />
        {foot}
        <div className="h-16" aria-hidden="true" />
      </div>
    </div>
  );
};
