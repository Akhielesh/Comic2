// A document or a book on the screen: the words (ScrollPages, TurnedPages), what stands over them (a note, a picture made
// large) and the answers to what the reader asks (ReaderHandle). The file itself is a FlowDoc.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import type { FlowDoc, Spot } from './flowDoc';
import type { ReaderHandle, ReaderMark, ReaderPassage, ReaderPlace, ReaderViewProps } from '../../../services/reader/types';
import { MUTED, WIDGET_CAPTION, WIDGET_LABEL, Z } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { LightboxDialog, type LightboxItem } from '../../ds/Lightbox';
import { useReducedMotion } from '../../ds/useReducedMotion';
import { Icon } from '../../icons';
import { eachBlock, runsText } from '../../../packages/platform-read/src/blocks';
import type { Block } from '../../../packages/platform-read/src/contract';
import { Floating } from '../Floating';
import { BlockList, FlowContext, type FlowDraw } from './Blocks';
import { BLOCK, letterAt } from './domText';
import { FlowMarks } from './flowMarks';
import type { FlowPane } from './pane';
import { ScrollPages } from './ScrollPages';
import { TurnedPages } from './TurnedPages';
import './flow.css';

/** The mark of the sentence being read aloud (components/reader/useReadAloud.ts): the page turns to it. */
const SPEAKING = 'speaking';

const MANY_PICTURES = 60;
type PictureBlock = Extract<Block, { as: 'picture' }>;
const picturesOf = (doc: FlowDoc): PictureBlock[] => {
  const out: PictureBlock[] = [];
  for (const chapter of doc.pages.chapters) eachBlock(chapter.blocks, (b) => b.as === 'picture' && doc.pages.pictures[b.picture] && out.push(b));
  return out;
};

const timeLeft = (minutes: number): string => {
  const n = Math.round(minutes);
  if (n < 1) return 'Less than a minute left in this chapter';
  if (n < 100) return `${n} ${n === 1 ? 'minute' : 'minutes'} left in this chapter`;
  const hours = Math.round(n / 30) / 2;
  return `About ${hours.toLocaleString()} hours left in this chapter`;
};

const list = (items: readonly string[]): string => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);
/** What the file holds and this page does not show, said once at its end. */
const Left: React.FC<{ left: readonly string[] }> = ({ left }) => {
  // "2 tracked changes, shown as accepted" is shown, only not as a change.
  const [changed, gone] = [left.filter((s) => s.includes(', shown ')), left.filter((s) => !s.includes(', shown '))];
  const says = [gone.length ? `Not shown here: ${list(gone)}.` : '', ...changed.map((s) => `${s}.`)].filter(Boolean).join(' ');
  return says ? <p data-out="" className={cn('mt-14 border-t border-[var(--ds-hairline)] pt-3 font-sans hyphens-none', WIDGET_LABEL)}>{says}</p> : null;
};

export const FlowView: React.FC<ReaderViewProps<FlowDoc>> = (props) => {
  const { doc, file, type } = props;
  const still = useReducedMotion();
  const area = useRef<HTMLDivElement>(null);
  const calls = useRef(props);
  calls.current = props;
  const pane = useRef<FlowPane | null>(null);
  const paged = doc.kind === 'book' && type.flow === 'pages';
  const marks = useMemo(() => new FlowMarks(doc), [doc]);
  const [note, setNote] = useState<{ id: string; sign: string; at: HTMLElement } | null>(null);
  const [large, setLarge] = useState<number | null>(null);
  const [printing, setPrinting] = useState(false);
  const [foot, setFoot] = useState<{ words: string; percent: number } | null>(null);
  const pictures = useMemo(() => picturesOf(doc), [doc]);
  const [start] = useState<Spot | null>(() => (props.start ? doc.spot(props.start) : null));
  /** Where reading goes on when scrolling becomes turning, and back. */
  const last = useRef<Spot | null>(start);
  /** Places given to the reader as "you are here": going back to one puts it where it was, at the top. */
  const given = useRef(new WeakSet<ReaderPlace>());

  const onMoved = useCallback(() => {
    const p = pane.current;
    if (!p) return;
    const spot = p.here();
    if (spot) last.current = spot;
    const at = spot ?? last.current;
    if (!at) return;
    const place: ReaderPlace = { in: 'block', block: at.block, ...(at.offset ? { offset: at.offset } : {}) };
    given.current.add(place);
    const letters = doc.lettersBefore(place);
    const percent = p.atEnd() ? 100 : Math.min(99.9, doc.percent(letters));
    const span = doc.span(letters);
    calls.current.onMove({ place, percent, label: doc.label(place) || (percent >= 1 ? `${Math.floor(percent)}%` : ''), ...(span ? { step: span.index } : {}) });
    if (doc.kind === 'book') setFoot({ percent, words: p.atEnd() ? '' : span ? timeLeft(doc.minutes(span.left)) : '' });
  }, [doc]);

  // ── What is marked by hand ─────────────────────────────────────────────────────────────────────────────────────────
  const selected = useCallback((): { range: Range; from: { el: HTMLElement; at: number }; to: { el: HTMLElement; at: number } } | null => {
    const marked = window.getSelection();
    const root = area.current?.querySelector('.flow');
    if (!marked || marked.isCollapsed || !marked.rangeCount || !root) return null;
    const range = marked.getRangeAt(0);
    if (!range.intersectsNode(root) || (!root.contains(range.startContainer) && !root.contains(range.endContainer))) return null;
    const els = Array.from(root.querySelectorAll<HTMLElement>(BLOCK)).filter((el) => range.intersectsNode(el));
    if (!els.length) return null;
    const [first, end] = [els[0], els[els.length - 1]];
    const from = { el: first, at: first.contains(range.startContainer) ? letterAt(first, range.startContainer, range.startOffset) : 0 };
    const to = { el: end, at: end.contains(range.endContainer) ? letterAt(end, range.endContainer, range.endOffset) : (doc.leaf(end.dataset.b ?? '')?.text.length ?? 0) };
    // A press three times over a paragraph ends at the start of the next one.
    if (!to.at && els.length > 1) {
      const before = els[els.length - 2];
      return { range, from, to: { el: before, at: doc.leaf(before.dataset.b ?? '')?.text.length ?? 0 } };
    }
    return { range, from, to };
  }, [doc]);
  const selection = useCallback((): ReaderPassage | null => {
    const now = selected();
    const [a, b] = [now && doc.leaf(now.from.el.dataset.b ?? ''), now && doc.leaf(now.to.el.dataset.b ?? '')];
    return now && a && b ? doc.passage({ leaf: a, offset: now.from.at }, { leaf: b, offset: now.to.at }) : null;
  }, [doc, selected]);
  useEffect(() => {
    let had = false;
    const onChange = (): void => {
      const now = window.getSelection();
      const inside = Boolean(now && !now.isCollapsed && now.anchorNode && area.current?.contains(now.anchorNode));
      if (inside || had) calls.current.onSelect();
      had = inside;
    };
    const onCopy = (e: ClipboardEvent): void => {
      const passage = selection();
      if (!passage || !e.clipboardData || (e.target as HTMLElement | null)?.closest?.('input,textarea')) return;
      e.preventDefault();
      e.clipboardData.setData('text/plain', passage.text.replace(/\u00ad/g, ''));
    };
    document.addEventListener('selectionchange', onChange);
    document.addEventListener('copy', onCopy);
    return () => {
      document.removeEventListener('selectionchange', onChange);
      document.removeEventListener('copy', onCopy);
    };
  }, [selection]);

  // ── What is pressed ────────────────────────────────────────────────────────────────────────────────────────────────
  const press = useCallback((el: HTMLElement): boolean => {
    const link = el.closest<HTMLElement>('[data-link]')?.dataset.link;
    if (link) {
      calls.current.onLink({ url: link });
      return true;
    }
    const to = el.closest<HTMLElement>('[data-to]');
    if (to?.dataset.to) {
      setNote(null);
      calls.current.onLink({ place: { in: 'block', block: to.dataset.to, ...(Number(to.dataset.letter) ? { offset: Number(to.dataset.letter) } : {}) } });
      return true;
    }
    const sign = el.closest<HTMLElement>('[data-note]');
    if (sign?.dataset.note) {
      const id = sign.dataset.note;
      setNote((was) => (was?.at === sign ? null : { id, sign: sign.textContent?.trim() ?? '', at: sign }));
      return true;
    }
    const picture = el.closest<HTMLElement>('[data-picture]')?.dataset.picture;
    if (picture) {
      const index = pictures.findIndex((p) => p.id === picture);
      if (index >= 0) setLarge(index);
      return true;
    }
    return false;
  }, [pictures]);
  const onClick = (e: React.MouseEvent) => {
    const el = e.target as HTMLElement;
    if (e.defaultPrevented) return;
    // A drag that ended on a link marked words and did not press it.
    if ((window.getSelection()?.toString() ?? '') && !el.closest('button')) {
      if (el.closest('a')) e.preventDefault();
      return;
    }
    if (press(el)) return e.preventDefault();
    const mark = el.closest<HTMLElement>('mark[data-as="highlight"]')?.dataset.mark;
    if (mark) calls.current.onMark(mark);
  };
  const onAux = (e: React.MouseEvent) => {
    const link = (e.target as HTMLElement).closest<HTMLElement>('a[data-link]')?.dataset.link;
    if (!link || e.button !== 1) return;
    e.preventDefault();
    calls.current.onLink({ url: link });
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (e.key === 'Escape' && note) {
      // It closes what was opened last, not the reader.
      e.preventDefault();
      e.stopPropagation();
      note.at.focus({ preventScroll: true });
      return setNote(null);
    }
    if ((e.key === 'Enter' || e.key === ' ') && el.matches('a[role="link"],a[role="button"],a[data-link]') && press(el)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  useEffect(() => {
    if (!note) return;
    const close = (e: Event) => {
      const el = e.target as HTMLElement;
      if (!el.closest?.('[data-reader-floating]') && !note.at.contains(el)) setNote(null);
    };
    document.addEventListener('pointerdown', close, true);
    return () => document.removeEventListener('pointerdown', close, true);
  }, [note]);

  // ── The reader's hold on it ────────────────────────────────────────────────────────────────────────────────────────
  const handle = useMemo<ReaderHandle>(() => {
    const words = doc.leaves.length > 0;
    let current: readonly ReaderMark[] = [];
    let spoken = '';
    return {
      capabilities: {
        find: words,
        outline: doc.outline.length > 0,
        thumbs: false,
        zoom: false,
        type: true,
        select: words,
        highlight: words,
        print: true,
        night: false,
        listen: words,
        ...(doc.kind === 'book' ? { paged: true } : {}),
        ...(doc.spans.length > 1 ? { steps: { count: doc.spans.length, one: 'chapter', many: 'chapters' } } : {})
      },
      goTo(place, how) {
        const spot = doc.spot(place);
        if (!spot) return;
        const marked = current.some((m) => m.passage.from === place || (m.passage.from.in === 'block' && m.passage.from.block === spot.block && (m.passage.from.offset ?? 0) === spot.offset));
        pane.current?.go(spot, { start: given.current.has(place) || (!spot.offset && !marked), ...(how?.smooth ? { smooth: true } : {}) });
      },
      find: (query, how) => doc.find(query, how),
      outline: async () => doc.outline,
      selection,
      selectionBox: () => {
        const range = selected()?.range;
        const boxes = range ? Array.from(range.getClientRects()).filter((b) => b.width > 0 && b.height > 0) : [];
        if (!boxes.length) return null;
        const [left, right] = [Math.min(...boxes.map((b) => b.left)), Math.max(...boxes.map((b) => b.right))];
        const [top, bottom] = [Math.min(...boxes.map((b) => b.top)), Math.max(...boxes.map((b) => b.bottom))];
        return new DOMRect(left, top, right - left, bottom - top);
      },
      setMarks(next) {
        current = next;
        marks.set(next);
        // What is read aloud and is not on the page is gone to; what is there, the reader keeps in sight itself.
        const [said] = marks.stretches(SPEAKING);
        const key = said ? `${said.leaf.id}:${said.from}` : '';
        if (said && key !== spoken && !pane.current?.sees(said) && (paged || !area.current?.querySelector(`[data-mark="${SPEAKING}"]`))) pane.current?.go(doc.spotOf(said.leaf, said.from));
        spoken = key;
      },
      wordsAt: async (place) => doc.wordsFrom(place).text,
      wordsAfter: (place) => doc.wordsFrom(place).next,
      key(key, shift) {
        if (paged && (key === 'Home' || key === 'End')) {
          // Through the reader, so that there is a way back.
          const place = doc.edge(key === 'End');
          if (place) calls.current.onLink({ place });
          return true;
        }
        return pane.current?.key(key, shift) ?? false;
      },
      async print() {
        setPrinting(true);
        try {
          const { printFlow } = await import('./print');
          await printFlow(doc, calls.current.file.name);
        } finally {
          setPrinting(false);
        }
      }
    };
  }, [doc, marks, paged, selected, selection]);
  useEffect(() => {
    calls.current.onReady(handle);
  }, [handle]);

  const onPane = useCallback((next: FlowPane | null) => {
    pane.current = next;
    if (next) onMoved();
  }, [onMoved]);
  const [sideways] = useState(() => new Map<string, number>());
  const draw = useMemo<FlowDraw>(() => ({ doc, marks, sheet: !paged, sideways }), [doc, marks, paged, sideways]);
  const plain = useMemo<FlowDraw>(() => ({ doc, marks: null, sheet: false, sideways: new Map() }), [doc]);
  const footLine = useRef<HTMLDivElement>(null);
  const room = useRef(0);
  const onRoom = useCallback((width: number) => {
    room.current = width;
    footLine.current?.style.setProperty('max-width', `${width}px`);
  }, []);
  const shared = { doc, type, label: file.name, onPane, onMoved, onRoom, still };

  const noted = note ? doc.pages.notes[note.id] : undefined;
  const home = noted?.find((b) => doc.has(b.id));
  const items = useMemo<LightboxItem[]>(
    () =>
      large === null
        ? []
        : pictures.map((p, i): LightboxItem => {
            // A book may have hundreds: then only those around the one that is looked at are made ready.
            const drawing = pictures.length <= MANY_PICTURES || Math.abs(i - large) <= MANY_PICTURES / 4 ? doc.drawing(p.picture) : null;
            return {
              key: p.id,
              src: drawing?.url ?? null,
              alt: p.alt ?? 'Picture',
              ...(drawing?.width && drawing.height ? { width: drawing.width, height: drawing.height } : {}),
              ...(p.caption?.length ? { caption: runsText(p.caption) } : {})
            };
          }),
    [doc, large, pictures]
  );

  return (
    <div className="absolute inset-0 flex flex-col bg-[var(--ds-canvas)] text-[var(--ds-ink)]" onClick={onClick} onAuxClick={onAux} onKeyDown={onKeyDown}>
      <div ref={area} className="relative min-h-0 flex-1 overflow-hidden">
        <FlowContext.Provider value={draw}>
          {paged ? <TurnedPages key="pages" {...shared} start={last.current} /> : <ScrollPages key="scroll" {...shared} start={last.current} foot={<Left left={doc.left} />} />}
        </FlowContext.Provider>
        {note && noted ? (
          <Floating key={note.id} box={() => (note.at.isConnected ? note.at.getBoundingClientRect() : null)} prefer="below" within={area} label={`Note ${note.sign}`} className={cn(Z.chrome, 'w-[22rem] max-w-[calc(100%-1rem)] p-0')}>
            <div className="flex items-center gap-2 ps-4 pe-1.5 pt-1.5">
              <span className={cn('flex-1', WIDGET_LABEL)}>{`Note ${note.sign}`}</span>
              <IconButton label="Close" title={null} size="sm" onClick={() => setNote(null)}><Icon name="close" className="size-4" /></IconButton>
            </div>
            <div className="max-h-64 overflow-y-auto overscroll-contain px-4 pb-4 pt-1">
              <div className="flow [--read-size:0.9375rem] [--read-leading:1.55]" data-face={type.face} lang={doc.pages.language} dir={doc.direction}>
                <FlowContext.Provider value={plain}><BlockList blocks={noted} /></FlowContext.Provider>
              </div>
              {home ? <Button size="sm" variant="ghost" className="-ms-2 mt-2" onClick={() => { setNote(null); calls.current.onLink({ place: { in: 'block', block: home.id } }); }}>Show it in the book</Button> : null}
            </div>
          </Floating>
        ) : null}
        {printing ? <p role="status" className={cn('pointer-events-none absolute inset-x-0 bottom-4 m-0 text-center', WIDGET_CAPTION)}>Getting it ready to print</p> : null}
      </div>
      {foot ? (
        <div data-reader-foot="" className={cn('shrink-0 px-5 pb-[calc(0.5rem+var(--sa-bottom,0px))] pt-1.5', WIDGET_CAPTION, MUTED)}>
          <div ref={footLine} style={{ maxWidth: room.current || undefined }} className="mx-auto flex items-center justify-between gap-3">
            <span className="min-w-0 truncate">{foot.words || (foot.percent >= 100 ? 'The end' : '')}</span>
            <span className="shrink-0">{Math.floor(foot.percent)}%</span>
          </div>
        </div>
      ) : null}
      {large !== null && items.length ? <LightboxDialog referrerPolicy="no-referrer" open onOpenChange={(open: boolean) => !open && setLarge(null)} items={items} index={large} onIndexChange={setLarge} label="Pictures in this file" /> : null}
    </div>
  );
};
