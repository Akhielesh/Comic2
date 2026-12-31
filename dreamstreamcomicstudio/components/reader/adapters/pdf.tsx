// The PDF reader's adapter (services/reader/types.ts). The file is opened by services/reader/pdfEngine.ts and drawn page by
// page by pdfStage.ts; this puts the two together, answers what the reader asks, and shows the few things of its own that
// stand over the page: a comment, a word about a form, and how far printing has come.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import { isSmallDevice } from '../../../services/reader/device';
import { DS_SKIN_ATTR } from '../../../services/productHost';
import { openPdf } from '../../../services/reader/pdfEngine';
import { hasWords } from '../../../services/reader/pdfLayout';
import { labelsOf, readPage } from '../../../services/reader/pdfText';
import { ReaderError, type OpenFile, type ReaderAdapter, type ReaderHandle, type ReaderLoad, type ReaderViewProps } from '../../../services/reader/types';
import { FADE_IN, FOCUS_RING_FLUSH, MUTED, OVERLAY, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LABEL_SIZE } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { Progress } from '../../ds/Progress';
import { Icon } from '../../icons';
import { Floating } from '../Floating';
import { PdfBook, type PageNote, type PdfFacts } from './pdfBook';
import { PdfGestures } from './pdfGestures';
import { empty } from './pdfPage';
import { printPdf } from './pdfPrint';
import { PdfSelect } from './pdfSelect';
import { PdfStage } from './pdfStage';

/* ------------------------------------------------------------------------------------------------ opening */

const within = <T,>(ms: number, what: Promise<T>, otherwise: T): Promise<T> => Promise.race([what.catch(() => otherwise), new Promise<T>((r) => setTimeout(() => r(otherwise), ms))]);

const load = async (file: OpenFile, io: ReaderLoad): Promise<PdfBook> => {
  const small = isSmallDevice();
  const open = await openPdf(file.blob, { signal: io.signal, progress: io.progress, small, ...(io.password === undefined ? {} : { password: io.password }) });
  const { pdf } = open;
  const count = pdf.numPages;
  try {
    // The first page that opens gives the size of the others until they are measured. None of them: nothing to show.
    let size: PdfFacts['size'] | null = null;
    for (let number = 1; number <= Math.min(count, 24) && !size; number += 1) {
      const page = await pdf.getPage(number).catch(() => null);
      const view = page?.getViewport({ scale: 1 });
      if (view && view.width > 0 && view.height > 0) size = { width: view.width, height: view.height };
      io.signal.throwIfAborted();
    }
    if (!size) throw new ReaderError('damaged');
    // Whether there are words at all, from a few pages: a scan has nothing to find or to mark.
    const looked = [...new Set([1, 2, 3, Math.ceil(count / 2), count])].filter((n) => n >= 1 && n <= count);
    const wordless = Promise.all(looked.map((n) => readPage(pdf, n).then(({ words }) => !hasWords(words), () => true))).then((all) => all.every(Boolean));
    const [labels, layout, wishes, outline, scan] = await Promise.all([
      within(1500, labelsOf(pdf), null),
      within(500, pdf.getPageLayout(), ''),
      within(500, pdf.getViewerPreferences(), null),
      within(1500, pdf.getOutline(), null),
      within(1500, wordless, false)
    ]);
    io.signal.throwIfAborted();
    const direction = wishes instanceof Map ? wishes.get('Direction') : (wishes as { Direction?: string } | null)?.Direction;
    return new PdfBook(open, { labels, size, listed: Boolean(outline?.length), scan, cover: /Right$/.test(layout) || (!/Left$/.test(layout) && count >= 24), leftwards: direction === 'R2L' }, small);
  } catch (error) {
    void open.close();
    throw error;
  }
};

/* ------------------------------------------------------------------------------------------------ the view */

const FORM = 'This form can be read here. To fill it in, download the file.';
type Card = { box: () => DOMRect | null; note?: PageNote; say?: string };

const View: React.FC<ReaderViewProps<PdfBook>> = (props) => {
  const { doc: book, file, zoom, night } = props;
  const area = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<PdfStage | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const [card, setCard] = useState<Card | null>(null);
  const [printing, setPrinting] = useState<{ page: number; of: number } | null>(null);
  const [stopped, setStopped] = useState(false);
  const print = useRef<AbortController | null>(null);

  const startPrint = useCallback(async () => {
    print.current?.abort();
    const own = new AbortController();
    print.current = own;
    let told = 0;
    try {
      await printPdf(book, {
        signal: own.signal,
        progress: (page, of) => {
          if (performance.now() - told < 120 && page > 1) return;
          told = performance.now();
          setPrinting({ page, of });
        }
      });
    } catch (error) {
      if (!own.signal.aborted) throw error;
    } finally {
      if (print.current === own) {
        print.current = null;
        setPrinting(null);
      }
    }
  }, [book]);

  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const calls = latest;
    const s: PdfStage = new PdfStage(
      el,
      book,
      {
        move: (position) => calls.current.onMove(position),
        zoom: (next) => calls.current.onZoom(next),
        link: (page, link) =>
          void book.follow(link, page).then((to) => {
            if (to && stage.current === s) calls.current.onLink(to);
          }),
        note: ({ note, at }) => setCard({ note, box: () => (at.isConnected ? at.getBoundingClientRect() : null) }),
        changed: () => select.repaint(),
        failed: () => setStopped(true)
      },
      { zoom: calls.current.zoom, night: calls.current.night, start: calls.current.start }
    );
    const select = new PdfSelect(s, () => calls.current.onSelect(), {
      mark: (id) => calls.current.onMark(id),
      field: (rect) => setCard({ say: FORM, box: rect })
    });
    const gestures = new PdfGestures(s, select);
    stage.current = s;
    s.begin();
    let small: Promise<void> = Promise.resolve();
    const words = !book.facts.scan;
    const handle: ReaderHandle = {
      capabilities: {
        find: words,
        outline: book.facts.listed || (words && book.count > 1),
        thumbs: book.count > 1,
        zoom: true,
        type: false,
        select: words,
        highlight: words,
        print: true,
        night: true,
        listen: words,
        turn: true,
        across: book.count > 1,
        steps: { count: book.count, one: 'page', many: 'pages' }
      },
      goTo: (place, how) => s.goTo(place, { ...how, show: s.isMarked(place) || book.isHit(place) }),
      find: (query, how) => book.find(query, how),
      outline: () => book.outline(),
      thumb: (index, into, signal) => {
        // A larger picture is asked for by somebody who waits for it; the rail's are drawn one by one when nothing else is.
        const draw = (): Promise<void> => drawSmall(book, s, index + 1, into, signal);
        if (into.width > 400) return draw();
        const turn = small.then(draw);
        small = turn.catch(() => undefined);
        return turn;
      },
      setZoom: (next) => s.setZoom(next),
      selection: () => select.selection(),
      selectionBox: () => select.box(),
      setMarks: (marks) => s.setMarks(marks),
      wordsAt: (place) => book.wordsAt(place),
      print: startPrint,
      turn: (by) => s.turn(by),
      setAcross: (across) => s.setAcross(across),
      across: () => s.acrossNow
    };
    calls.current.onReady(handle);
    return () => {
      print.current?.abort();
      gestures.end();
      select.end();
      s.end();
      stage.current = null;
    };
  }, [book, startPrint]);

  useEffect(() => stage.current?.setZoom(zoom), [zoom]);
  useEffect(() => stage.current?.setNight(night), [night]);
  useEffect(() => {
    if (!card) return;
    const el = host.current;
    const close = () => setCard(null);
    el?.addEventListener('pointerdown', close);
    return () => el?.removeEventListener('pointerdown', close);
  }, [card]);

  return (
    <div
      ref={area}
      className={cn('absolute inset-0 overflow-hidden bg-[var(--ds-canvas)] text-[var(--ds-ink)]', night && 'dark')}
      // A dark part of a light page takes the skin's dark colours only where it says the skin itself (index.css).
      {...(night ? { [DS_SKIN_ATTR]: 'atlas' } : {})}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || (!card && !printing)) return;
        // It closes what was opened last, not the reader.
        e.preventDefault();
        e.stopPropagation();
        if (card) setCard(null);
        else print.current?.abort();
      }}
    >
      <div
        ref={host}
        data-reader-scroll=""
        dir="ltr"
        tabIndex={0}
        role="document"
        aria-label={file.name}
        className={`absolute inset-0 touch-pan-x touch-pan-y overflow-auto bg-[var(--ds-well-strong)] dark:bg-transparent overscroll-contain outline-none [overflow-anchor:none] ${FOCUS_RING_FLUSH}`}
      />
      {card ? (
        <Floating box={card.box} prefer="below" within={area} label={card.note ? 'Comment' : 'About this form'} className="w-72 p-3">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              {card.note?.by || card.note?.when ? (
                <p className="m-0 mb-1 flex flex-wrap items-baseline gap-x-2">
                  {card.note.by ? <span dir="auto" className={cn(WIDGET_LABEL_SIZE, 'font-semibold')}>{card.note.by}</span> : null}
                  {card.note.when ? <span className={WIDGET_CAPTION}>{card.note.when}</span> : null}
                </p>
              ) : null}
              <p dir="auto" className={cn('m-0 max-h-60 overflow-y-auto whitespace-pre-wrap', WIDGET_BODY)}>{card.note?.words ?? card.say}</p>
            </div>
            <IconButton label="Close" size="sm" className="-me-1 -mt-1 shrink-0" onClick={() => setCard(null)}><Icon name="close" className="size-4" /></IconButton>
          </div>
        </Floating>
      ) : null}
      {printing ? (
        <div role="group" aria-label="Getting ready to print" className={cn('absolute inset-x-4 bottom-4 mx-auto flex max-w-80 items-center gap-3 p-3', OVERLAY, FADE_IN)}>
          <div className="min-w-0 flex-1 space-y-1.5">
            <p role="status" className={cn('m-0 tabular-nums', WIDGET_LABEL)}>{`Getting page ${printing.page.toLocaleString()} of ${printing.of.toLocaleString()} ready to print`}</p>
            <Progress value={(printing.page / printing.of) * 100} label="Getting ready to print" size="sm" />
          </div>
          <Button size="sm" variant="outline" onClick={() => print.current?.abort()}>Stop</Button>
        </div>
      ) : null}
      {stopped ? (
        <div className={cn('absolute inset-0 grid place-items-center bg-[var(--ds-canvas)] px-6', FADE_IN)}>
          <div role="alert" className="max-w-sm text-center">
            <p className="m-0 text-[length:var(--ds-text-md)] font-semibold leading-6">Reading this file stopped</p>
            <p className={cn('m-0 mt-1 text-[length:var(--ds-text-base)] leading-5', MUTED)}>Open it again to go on where you were.</p>
            <Button className="mt-4" onClick={() => props.onOpen(file.request)}>Open it again</Button>
          </div>
        </div>
      ) : null}
    </div>
  );
};

/** A page's small picture, always as on paper: it is also what is sent when somebody asks about a page without words. */
const drawSmall = async (book: PdfBook, stage: PdfStage, number: number, into: HTMLCanvasElement, signal: AbortSignal): Promise<void> => {
  const { width } = into;
  while (width <= 400 && book.busy() && !signal.aborted) await new Promise((r) => setTimeout(r, 60));
  signal.throwIfAborted();
  const page = await book.page(number);
  const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.min(8000, Math.max(1, Math.round(viewport.height)));
  const task = page.render({ canvas, viewport, annotationMode: book.open.pdfjs.AnnotationMode.ENABLE });
  const stop = (): void => task.cancel();
  signal.addEventListener('abort', stop, { once: true });
  try {
    await task.promise;
    signal.throwIfAborted();
    into.height = canvas.height;
    into.getContext('2d')?.drawImage(canvas, 0, 0);
  } finally {
    signal.removeEventListener('abort', stop);
    empty(canvas);
    if (!stage.pages.has(number)) page.cleanup();
  }
};

export const pdfAdapter: ReaderAdapter<PdfBook> = {
  kind: 'pdf',
  load,
  View,
  dispose: (book) => void book.close()
};
export default pdfAdapter;
