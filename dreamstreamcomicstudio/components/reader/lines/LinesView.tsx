// Plain text and code on the screen: the rows (RowsPane), a line under them that says where one is and holds the few
// switches such a file has, and the answers to what the reader asks (ReaderHandle). The file itself is a LineDoc.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import type { ReaderHandle, ReaderMark, ReaderPassage, ReaderPlace, ReaderViewProps } from '../../../services/reader/types';
import { ENCODINGS } from '../../../packages/platform-read/src/decode';
import { FIELD, HAIRLINE, INK, MUTED, WIDGET_CAPTION, WIDGET_LABEL } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { announce } from '../../ds/announce';
import { storedBoolean, useStoredState } from '../../ds/storage';
import { useReducedMotion } from '../../ds/useReducedMotion';
import { Icon } from '../../icons';
import { copyWords } from '../marks';
import type { LineDoc } from './lineDoc';
import { RowsPane, type MarkSpan, type RowsHandle } from './RowsPane';
import './lines.css';

/** What the two adapters give their view: the words, and a way to read them in another alphabet. */
export interface LineFile {
  doc: LineDoc;
  /** What a person calls the language of a file of code. */
  language?: string;
  /** Read the same bytes as another alphabet. */
  again(encoding: string): Promise<LineDoc>;
  /** The colours of the code, when they are known. */
  colours?: Promise<Uint32Array | null>;
  end(): void;
}

const SPEAKING = 'speaking';
/** A line gone to by its number is lit this long. */
const LIT_MS = 2_200;
/** Below this width a long line of code is broken to the page unless somebody says otherwise. */
const SMALL = 640;
/** More rows than this are more pages than anybody prints by mistake. */
const MOST_PRINTED = 40_000;
const ALL = 200_000;

const wordsIn = (text: string): number => {
  let n = 0;
  for (const _ of text.matchAll(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'\u2019-]*/gu)) n += 1;
  return n;
};
const many = (n: number, one: string): string => `${n.toLocaleString()} ${n === 1 ? one : `${one}s`}`;

export const LinesView: React.FC<ReaderViewProps<LineFile>> = (props) => {
  const { doc: file, type } = props;
  const [doc, setDoc] = useState(file.doc);
  useEffect(() => setDoc(file.doc), [file]);
  const code = doc.as === 'code';
  const still = useReducedMotion();
  const calls = useRef(props);
  calls.current = props;
  const area = useRef<HTMLDivElement>(null);
  const pane = useRef<RowsHandle | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => setWidth(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const shape = code ? 'code' : doc.even ? 'even' : 'text';
  const [chosen, setChosen] = useStoredState<boolean | null>(`ds.reader.wrap.${shape}.v1`, null, { parse: storedBoolean });
  const small = width > 0 && width < SMALL;
  const wrap = chosen ?? (shape === 'text' || (shape === 'code' && small));
  const layout = !code && wrap && !doc.even ? 'flowing' : 'lines';
  const [start] = useState(() => (props.start ? (doc.letterOf(props.start) ?? 0) : 0));
  /** Where reading is, across a change of the layout. */
  const last = useRef(start);

  // The colours come a moment after the words.
  const [colours, setColours] = useState<Uint32Array | null>(doc.colours);
  useEffect(() => {
    let off = false;
    void file.colours?.then((found) => {
      if (off || !found?.length || file.doc !== doc) return;
      doc.colours = found;
      setColours(found);
    });
    return () => {
      off = true;
    };
  }, [file, doc]);

  // ── Marks ──────────────────────────────────────────────────────────────────────────────────────────────────────────
  const [marks, setMarks] = useState<readonly MarkSpan[]>([]);
  const spanOf = useCallback(
    (mark: ReaderMark): MarkSpan | null => {
      const at = doc.locate(mark.passage);
      return at && { id: mark.id, as: mark.as, hue: Math.min(7, Math.max(1, mark.hue ?? 3)), from: at[0], to: at[1], sign: Boolean(mark.noted) };
    },
    [doc]
  );

  // ── What is marked by hand ─────────────────────────────────────────────────────────────────────────────────────────
  /** Everything was marked with the keys: more than is on the page. */
  const all = useRef(false);
  const selected = useCallback((): { from: number; to: number; range: Range } | null => {
    const marked = window.getSelection();
    const root = area.current?.querySelector('.lines');
    if (!marked || marked.isCollapsed || !marked.rangeCount || !root || !pane.current) return null;
    const range = marked.getRangeAt(0);
    if (!range.intersectsNode(root)) return null;
    let from = pane.current.letterAt(range.startContainer, range.startOffset);
    let to = pane.current.letterAt(range.endContainer, range.endOffset);
    if (from === null || to === null) {
      const rows = Array.from(root.querySelectorAll<HTMLElement>('[data-row]')).filter((el) => range.intersectsNode(el));
      if (!rows.length) return null;
      from ??= pane.current.letterAt(rows[0], 0);
      const end = rows[rows.length - 1];
      to ??= pane.current.letterAt(end, end.childNodes.length);
    }
    return from === null || to === null || to <= from ? null : { from, to, range };
  }, []);
  const selection = useCallback((): ReaderPassage | null => {
    if (all.current) return doc.passage(0, Math.min(doc.text.length, ALL));
    const now = selected();
    return now && doc.passage(now.from, now.to);
  }, [doc, selected]);
  useEffect(() => {
    let had = false;
    const onChange = (): void => {
      const now = window.getSelection();
      const inside = Boolean(now && !now.isCollapsed && now.anchorNode && area.current?.contains(now.anchorNode));
      if (!inside) all.current = false;
      if (inside || had) calls.current.onSelect();
      had = inside;
    };
    const onCopy = (e: ClipboardEvent): void => {
      if (!e.clipboardData || (e.target as HTMLElement | null)?.closest?.('input,textarea')) return;
      const now = all.current ? { from: 0, to: doc.text.length } : selected();
      if (!now) return;
      e.preventDefault();
      e.clipboardData.setData('text/plain', doc.copied(now.from, now.to, layout));
    };
    document.addEventListener('selectionchange', onChange);
    document.addEventListener('copy', onCopy);
    return () => {
      document.removeEventListener('selectionchange', onChange);
      document.removeEventListener('copy', onCopy);
    };
  }, [doc, layout, selected]);

  // ── The line under the page ────────────────────────────────────────────────────────────────────────────────────────
  const [place, setPlace] = useState({ line: 1, percent: 0 });
  const [going, setGoing] = useState(false);
  const [on, setOn] = useState(0);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setOn(0), LIT_MS);
    return () => clearTimeout(timer);
  }, [on]);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1_600);
    return () => clearTimeout(timer);
  }, [copied]);
  const toLine = useCallback(
    (line: number) => {
      const to = Math.min(doc.lines, Math.max(1, line));
      const letter = doc.lineFrom(to);
      calls.current.onLink({ place: doc.placeOf(letter) });
      setOn(to);
      announce(`Line ${to.toLocaleString()}`);
    },
    [doc]
  );
  const toggleWrap = useCallback(() => setChosen(!wrap), [setChosen, wrap]);

  /** Places given to the reader as "you are here": going back to one puts it where it was, at the top. */
  const given = useRef(new WeakSet<ReaderPlace>());
  const onMoved = useCallback(() => {
    const p = pane.current;
    if (!p) return;
    const letter = p.here();
    last.current = letter;
    const percent = p.atEnd() ? 100 : Math.min(99.9, doc.percent(letter));
    const line = doc.lineAt(letter);
    setPlace((was) => (was.line === line && Math.floor(was.percent) === Math.floor(percent) ? was : { line, percent }));
    const at = doc.placeOf(letter);
    given.current.add(at);
    calls.current.onMove({ place: at, percent, label: code ? `Line ${line.toLocaleString()} of ${doc.lines.toLocaleString()}` : doc.headingAt(letter) || (percent >= 1 ? `${Math.floor(percent)}%` : '') });
  }, [doc, code]);

  // ── The reader's hold on it ────────────────────────────────────────────────────────────────────────────────────────
  const act = useRef({ toggleWrap, wrap });
  act.current = { toggleWrap, wrap };
  const handle = useMemo<ReaderHandle>(() => {
    const words = Boolean(doc.text.trim());
    const numbered = code || doc.even;
    let spoken = '';
    return {
      capabilities: { find: words, outline: doc.outline.length > 1, thumbs: false, zoom: false, type: true, select: words, highlight: words, print: words, night: false, listen: words && !code },
      goTo(to, how) {
        const letter = doc.letterOf(to);
        if (letter !== null) pane.current?.go(letter, { start: letter === 0 || given.current.has(to) || doc.outline.some((h) => h.at === letter), ...(how?.smooth ? { smooth: true } : {}) });
      },
      find: (query, how) => doc.find(query, how),
      outline: async () => [...doc.outline],
      selection,
      selectionBox: () => {
        const range = selected()?.range;
        const boxes = range ? Array.from(range.getClientRects()).filter((b) => b.width > 0 && b.height > 0) : [];
        if (!boxes.length) return null;
        const view = area.current?.getBoundingClientRect();
        const [left, right] = [Math.max(view?.left ?? 0, Math.min(...boxes.map((b) => b.left))), Math.min(view?.right ?? 1e9, Math.max(...boxes.map((b) => b.right)))];
        const [top, bottom] = [Math.min(...boxes.map((b) => b.top)), Math.max(...boxes.map((b) => b.bottom))];
        return new DOMRect(left, top, Math.max(0, right - left), bottom - top);
      },
      setMarks(next) {
        const spans = next.flatMap((m) => spanOf(m) ?? []);
        setMarks((was) => (!was.length && !spans.length ? was : spans));
        // The hit find stands on may be further on in a line than its line: the words themselves are brought into sight.
        const current = spans.find((m) => m.as === 'current-hit');
        if (current && !pane.current?.sees(current.from, current.to)) pane.current?.go(current.from);
        const said = spans.find((m) => m.id === SPEAKING);
        const key = said ? String(said.from) : '';
        if (said && key !== spoken && !pane.current?.sees(said.from, said.to) && !area.current?.querySelector(`[data-mark="${SPEAKING}"]`)) pane.current?.go(said.from);
        spoken = key;
      },
      wordsAt: async (from) => doc.wordsFrom(from).text,
      wordsAfter: (from) => doc.wordsFrom(from).next,
      key(key, shift) {
        if (shift) return false;
        if (key === 'w' || key === 'W') {
          act.current.toggleWrap();
          announce(act.current.wrap ? 'Long lines go on past the edge' : 'Long lines are wrapped');
          return true;
        }
        if ((key === 'l' || key === 'L') && numbered) {
          setGoing(true);
          return true;
        }
        return false;
      },
      async print() {
        if (doc.rows(act.current.wrap && !code && !doc.even ? 'flowing' : 'lines').count > MOST_PRINTED) throw new Error('too long to print');
        const { printLines } = await import('./print');
        await printLines(doc, calls.current.file.name);
      }
    };
  }, [doc, code, selected, selection, spanOf]);
  useEffect(() => {
    calls.current.onReady(handle);
  }, [handle]);

  const onPane = useCallback((next: RowsHandle | null) => {
    pane.current = next;
    if (next) onMoved();
  }, [onMoved]);

  // ── What is pressed ────────────────────────────────────────────────────────────────────────────────────────────────
  const onClick = (e: React.MouseEvent) => {
    const el = e.target as HTMLElement;
    if (e.defaultPrevented) return;
    const link = el.closest<HTMLElement>('[data-link]')?.dataset.link;
    if (link) e.preventDefault();
    if (window.getSelection()?.toString()) return;
    if (link) return calls.current.onLink({ url: link });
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
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a') {
      const root = area.current?.querySelector('.lines');
      const marked = window.getSelection();
      const rows = root?.querySelectorAll('[data-row]');
      if (!marked || !rows?.length) return;
      e.preventDefault();
      const range = document.createRange();
      range.setStart(rows[0], 0);
      range.setEnd(rows[rows.length - 1], rows[rows.length - 1].childNodes.length);
      marked.removeAllRanges();
      marked.addRange(range);
      all.current = true;
      calls.current.onSelect();
    }
  };

  const total = useMemo(() => (code || doc.even || doc.text.length > 4_000_000 ? many(doc.lines, 'line') : many(wordsIn(doc.text), 'word')), [doc, code]);
  const [reading, setReading] = useState(false);
  const readAs = async (encoding: string) => {
    setReading(true);
    try {
      const next = await file.again(encoding);
      last.current = 0;
      setDoc(next);
    } catch {
      // The words stay as they were.
    } finally {
      setReading(false);
    }
  };
  const alphabets = useMemo(() => {
    const known = ENCODINGS.map((e) => ({ value: e.encoding, label: e.label }));
    return known.some((e) => e.value === doc.encoding) ? known : [{ value: doc.encoding, label: doc.encoding }, ...known];
  }, [doc]);
  const asks = !code && (file.doc.guessed || doc !== file.doc);

  return (
    <div className="absolute inset-0 flex flex-col bg-[var(--ds-canvas)] text-[var(--ds-ink)]" onClick={onClick} onAuxClick={onAux} onKeyDown={onKeyDown}>
      <div ref={area} className="relative min-h-0 flex-1 overflow-hidden">
        <RowsPane
          key={`${layout}:${doc.encoding}`}
          doc={doc}
          layout={layout}
          wrap={wrap}
          numbers={code}
          type={type}
          label={props.file.name}
          marks={marks}
          on={on}
          colours={doc === file.doc ? colours : null}
          start={last.current}
          onPane={onPane}
          onMoved={onMoved}
          still={still}
          foot={doc.left ? <p data-out="" className={cn('mx-0 mb-0 mt-10 whitespace-normal border-t border-[var(--ds-hairline)] pt-3 font-sans', WIDGET_LABEL)}>This file is longer than can be shown here. Download it to read the rest.</p> : null}
        />
      </div>
      <div data-reader-foot="" className={cn('flex shrink-0 items-center gap-1 border-t border-[var(--ds-hairline)] pb-[calc(0.125rem+var(--sa-bottom,0px))] pe-1.5 ps-4 pt-0.5', WIDGET_CAPTION)}>
        {going ? (
          <GoToLine lines={doc.lines} now={place.line} onGo={toLine} onClose={() => { setGoing(false); area.current?.querySelector<HTMLElement>('[data-reader-scroll]')?.focus({ preventScroll: true }); }} />
        ) : (
          <>
            <span className="min-w-0 truncate py-1.5">
              {code && file.language && !small ? `${file.language} · ` : ''}
              {/* On a phone the choice of letters needs the room. */}
              {asks && small ? null : total}
              {!code && !small && place.percent >= 1 ? ` · ${Math.floor(place.percent)}%` : ''}
            </span>
            <span className="flex-1" />
            {asks ? (
              <label className="flex min-w-0 items-center gap-1.5">
                <span className={cn('shrink-0', small && 'sr-only')}>Letters look wrong?</span>
                <select
                  aria-label="Read the letters as"
                  value={doc.encoding}
                  disabled={reading}
                  onChange={(e) => void readAs(e.target.value)}
                  className={cn('h-7 min-w-0 max-w-40 cursor-pointer appearance-auto truncate rounded-[var(--ds-radius-control)] bg-[var(--ds-canvas)] px-1.5 text-base coarse:h-11 sm:text-xs', HAIRLINE, INK)}
                >
                  {alphabets.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
                </select>
              </label>
            ) : null}
            {code || doc.even ? (
              small ? (
                <IconButton label="Go to a line" size="sm" onClick={() => setGoing(true)}><Icon name="numbered-list" className="size-4" /></IconButton>
              ) : (
                <Button variant="ghost" size="sm" title="Go to a line (L)" onClick={() => setGoing(true)} className="tabular-nums">Line {place.line.toLocaleString()}</Button>
              )
            ) : null}
            <Button variant="ghost" size="sm" aria-pressed={wrap} title={wrap ? 'Let long lines go on past the edge (W)' : 'Break long lines to the page (W)'} onClick={toggleWrap} className={cn(!wrap && MUTED)}>
              <Icon name="check" className={cn('size-4', !wrap && 'opacity-0')} />
              Wrap
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void copyWords(doc.text).then((ok) => { setCopied(ok); announce(ok ? 'Copied all of it' : 'It could not be copied'); })}>
              <Icon name={copied ? 'check' : 'copy'} className="size-4" />
              {copied ? 'Copied' : small ? 'Copy' : 'Copy all'}
            </Button>
          </>
        )}
      </div>
    </div>
  );
};

const GoToLine: React.FC<{ lines: number; now: number; onGo: (line: number) => void; onClose: () => void }> = ({ lines, now, onGo, onClose }) => {
  const [value, setValue] = useState('');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus({ preventScroll: true }), []);
  const line = Number(value.replace(/[^\d]/g, ''));
  const wrong = Boolean(value) && (!line || line > lines);
  return (
    <form
      className="flex min-w-0 flex-1 items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!line) return;
        onGo(line);
        onClose();
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <label htmlFor="reader-line" className="shrink-0">Go to line</label>
      <input ref={field} id="reader-line" inputMode="numeric" autoComplete="off" placeholder={String(now)} value={value} aria-invalid={wrong} aria-describedby="reader-lines" onChange={(e) => setValue(e.target.value)} className={cn(FIELD, 'h-7 w-20 min-w-0 px-2 text-base tabular-nums focus-visible:ring-offset-0 coarse:h-11 sm:text-xs')} />
      <span id="reader-lines" className="min-w-0 truncate">of {lines.toLocaleString()}</span>
      <span className="flex-1" />
      <Button type="submit" variant="ghost" size="sm" disabled={!line}>Go</Button>
      <IconButton label="Close" title={null} size="sm" onClick={onClose}><Icon name="close" className="size-4" /></IconButton>
    </form>
  );
};
