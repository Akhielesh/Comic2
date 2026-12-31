// A small adapter for the reader's own tests: pages of plain paragraphs, with everything the contract asks of an adapter
// (services/reader/types.ts) done the short way. `handle` and `marks` let a test look at what the shell asked for.
//
// Every wait of a test that loads this file (`findBy…`, `waitFor`) ends one turn after the page shows what it waited for.
// React draws first and runs the effects of that drawing in a turn of its own: they put the focus in a box, give the
// marks to the page and begin to listen. On a busy machine a test could look between the two.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { act, configure, getConfig } from '@testing-library/react';
import { placeLabel } from '../../services/reader/place';
import type { FindHit, OpenFile, OpenRequest, ReaderAdapter, ReaderCapabilities, ReaderHandle, ReaderKind, ReaderMark, ReaderPassage, ReaderPlace, ReaderPosition, ReaderViewProps } from '../../services/reader/types';
import { HUE_SOFT_BG } from '../chat/studioDesign';

const { asyncWrapper } = getConfig();
configure({
  asyncWrapper: async (wait) => {
    const found = await asyncWrapper(wait);
    await act(async () => undefined);
    return found;
  }
});

export interface FakeDoc {
  /** Pages of paragraphs. */
  pages: string[][];
}
export interface FakeSeen {
  handle: ReaderHandle | null;
  marks: readonly ReaderMark[];
  /** Every goTo, in order. */
  went: ReaderPlace[];
  props: ReaderViewProps<FakeDoc> | null;
  disposed: number;
  passwords: (string | undefined)[];
  /** The pages side by side, and how often they were turned. */
  across: 'one' | 'two';
  turned: number;
  /** What handle.selection() gives, when a test sets it instead of marking words in the DOM. */
  picked: ReaderPassage | null;
}

export const ALL: ReaderCapabilities = { find: true, outline: true, thumbs: false, zoom: false, type: true, select: true, highlight: true, print: false, night: false, listen: true };

const pageOf = (place: ReaderPlace): number => (place.in === 'page' ? place.page : place.in === 'block' ? Number(place.block.split('-')[0]) : 1);

export const fakeAdapter = (kind: ReaderKind, doc: FakeDoc | (() => Promise<FakeDoc>), can: Partial<ReaderCapabilities> = {}, seen: FakeSeen = newSeen()): { adapter: ReaderAdapter<FakeDoc>; seen: FakeSeen } => {
  const capabilities = (pages: number): ReaderCapabilities => ({ ...ALL, steps: { count: pages, one: 'page', many: 'pages' }, ...can });

  const View: React.FC<ReaderViewProps<FakeDoc>> = (props) => {
    const { doc: d, start, onReady, onMove, onSelect, onMark, onLink } = props;
    const scroller = useRef<HTMLDivElement>(null);
    const [marks, setMarks] = useState<readonly ReaderMark[]>([]);
    seen.props = props;
    const latest = useRef(props);
    latest.current = props;

    const move = (page: number): void => {
      const n = d.pages.length;
      const position: ReaderPosition = { place: { in: 'page', page }, percent: n > 1 ? ((page - 1) / (n - 1)) * 100 : 0, label: `Page ${page} of ${n}`, step: page - 1 };
      latest.current.onMove(position);
    };

    const handle = useMemo<ReaderHandle>(
      () => ({
        capabilities: capabilities(d.pages.length),
        goTo: (place) => {
          seen.went.push(place);
          const page = pageOf(place);
          scroller.current?.querySelector(`[data-page="${page}"]`)?.scrollIntoView?.({ block: 'start' });
          move(page);
        },
        async *find(words, { signal, matchCase }) {
          const flat = (t: string) => (matchCase ? t : t.toLowerCase());
          for (const [p, paragraphs] of d.pages.entries()) {
            for (const [b, text] of paragraphs.entries()) {
              for (let i = flat(text).indexOf(flat(words)); i >= 0; i = flat(text).indexOf(flat(words), i + words.length)) {
                if (signal.aborted) return;
                const hit: FindHit = { id: `${p}-${b}-${i}`, place: { in: 'page', page: p + 1 }, before: text.slice(Math.max(0, i - 30), i), match: text.slice(i, i + words.length), after: text.slice(i + words.length, i + words.length + 30), label: `Page ${p + 1}` };
                yield hit;
              }
            }
          }
        },
        outline: async () => (can.outline === false ? [] : d.pages.map((_, i) => ({ title: `Part ${i + 1}`, depth: 0, place: { in: 'page', page: i + 1 } as const }))),
        selection: () => {
          if (seen.picked) return seen.picked;
          const s = window.getSelection();
          const text = s && !s.isCollapsed && scroller.current?.contains(s.anchorNode) ? s.toString().trim() : '';
          const page = Number((s?.anchorNode?.parentElement?.closest('[data-page]') as HTMLElement | null)?.dataset.page ?? 1);
          return text ? { text, from: { in: 'page', page }, label: `Page ${page}` } : null;
        },
        selectionBox: () => {
          const s = window.getSelection();
          return s?.rangeCount && !s.isCollapsed ? (s.getRangeAt(0).getBoundingClientRect?.() ?? null) : null;
        },
        setMarks: (next) => {
          seen.marks = next;
          setMarks(next);
        },
        wordsAt: async (place) => (d.pages[pageOf(place) - 1] ?? []).join('\n\n'),
        ...(can.print ? { print: async () => undefined } : {}),
        ...(can.across ? { across: () => seen.across, setAcross: (to: 'auto' | 'one' | 'two') => void (seen.across = to === 'two' ? 'two' : 'one') } : {}),
        ...(can.turn ? { turn: (by: 1 | -1) => void (seen.turned += by) } : {})
      }),
      [d]
    );
    useEffect(() => {
      seen.handle = handle;
      onReady(handle);
      const first = start ? pageOf(start) : 1;
      scroller.current?.querySelector(`[data-page="${first}"]`)?.scrollIntoView?.({ block: 'start' });
      move(first);
      const picked = () => onSelect();
      document.addEventListener('selectionchange', picked);
      // Words a test marked are marked until the reader lets go of them, as in a browser. The browser tells of it a moment
      // later (a caret in a box that had the focus is let go of as well), and by then there is nothing left to pick up.
      const held = window.getSelection();
      const letGo = held?.removeAllRanges;
      if (held && letGo) {
        held.removeAllRanges = () => {
          seen.picked = null;
          letGo.call(held);
        };
      }
      return () => {
        document.removeEventListener('selectionchange', picked);
        if (held && letGo) held.removeAllRanges = letGo;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [handle]);

    const draw = (page: number, text: string): React.ReactNode => {
      const cuts = marks
        .filter((m) => pageOf(m.passage.from) === page && m.passage.text)
        .map((m) => ({ m, at: text.indexOf(m.passage.text) }))
        .filter((c) => c.at >= 0)
        .sort((a, b) => a.at - b.at);
      const out: React.ReactNode[] = [];
      let from = 0;
      cuts.forEach(({ m, at }, i) => {
        if (at < from) return;
        out.push(text.slice(from, at));
        out.push(
          <mark key={i} data-mark={m.id} data-as={m.as} onClick={() => onMark(m.id)} className={`rounded-[2px] text-inherit ${m.as === 'highlight' ? HUE_SOFT_BG[(m.hue ?? 1) - 1] : 'bg-[var(--ds-well-strong)]'}`}>
            {m.passage.text}
          </mark>
        );
        from = at + m.passage.text.length;
      });
      out.push(text.slice(from));
      return out;
    };

    return (
      <div
        ref={scroller}
        data-reader-scroll=""
        tabIndex={0}
        className="min-h-0 flex-1 overflow-y-auto outline-none"
        onScroll={() => {
          const top = scroller.current!.getBoundingClientRect().top + 80;
          const pages = [...scroller.current!.querySelectorAll<HTMLElement>('[data-page]')];
          const now = pages.filter((p) => p.getBoundingClientRect().top <= top).pop() ?? pages[0];
          move(Number(now.dataset.page));
        }}
      >
        <div className="mx-auto max-w-[var(--read-measure)] px-6 py-10 font-serif text-[length:var(--read-size)] leading-[var(--read-leading)]">
          {d.pages.map((paragraphs, p) => (
            <section key={p} data-page={p + 1} className="mb-10">
              <h3 className="m-0 mb-3 font-sans text-lg font-semibold">Part {p + 1}</h3>
              {paragraphs.map((text, b) => (
                <p key={b} dir="auto" className="m-0 mb-4">{draw(p + 1, text)}</p>
              ))}
              {p === 0 ? <button type="button" className="font-sans text-sm underline" onClick={() => onLink({ url: 'https://example.org/more' })}>A link in the file</button> : null}
            </section>
          ))}
        </div>
      </div>
    );
  };

  return {
    seen,
    adapter: {
      kind,
      load: async (_file, io) => {
        seen.passwords.push(io.password);
        return typeof doc === 'function' ? doc() : doc;
      },
      View,
      dispose: () => void (seen.disposed += 1)
    }
  };
};

export const newSeen = (): FakeSeen => ({ handle: null, marks: [], went: [], props: null, disposed: 0, passwords: [], across: 'one', turned: 0, picked: null });

export const fakeFile = (patch: Partial<OpenFile> = {}, request: Partial<OpenRequest> = {}): OpenFile => {
  const name = patch.name ?? 'Tides.pdf';
  const blob = patch.blob ?? new Blob(['a file']);
  const source = patch.source ?? request.source ?? { from: 'link', url: 'https://example.org/tides.pdf' };
  return { key: 'k'.repeat(64), name, mime: 'application/pdf', size: 1234, blob, kind: 'pdf', format: 'pdf', source, ...patch, request: { name, source, ...request } };
};

export const passage = (text: string, page = 1): ReaderPassage => ({ text, from: { in: 'page', page }, label: placeLabel({ in: 'page', page }) });
