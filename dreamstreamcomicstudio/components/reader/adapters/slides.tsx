// The slides reader's adapter (services/reader/types.ts). The file's words and what it is made of come from the worker
// (packages/platform-read), washed; the drawing is done by @aiden0z/pptx-renderer, which comes with this file and so only
// when somebody opens slides. slidesStage.ts lays them under each other, SlidesShow.tsx presents them.
import React, { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import { isSmallDevice } from '../../../services/reader/device';
import { readerClient } from '../../../services/reader/readerClient';
import { ReaderError, type OpenFile, type ReaderAdapter, type ReaderHandle, type ReaderLoad, type ReaderViewProps } from '../../../services/reader/types';
import { FADE_IN, FOCUS_RING_FLUSH, OVERLAY, WIDGET_LABEL } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { ErrorBoundary } from '../../ds/ErrorBoundary';
import { Progress } from '../../ds/Progress';
import { SlideBook, type Engine } from './slidesBook';
import type { Follow } from './slidesDraw';
import { SlideGestures } from './slidesGestures';
import { slidePicture } from './slidesPicture';
import { printSlides } from './slidesPrint';
import { SlideStage } from './slidesStage';

const SlidesShow = lazy(() => import('./SlidesShow').then((m) => ({ default: m.SlidesShow })));

const load = async (file: OpenFile, io: ReaderLoad): Promise<SlideBook> => {
  const client = readerClient(file.blob);
  // Without the renderer (an old browser, a lost connection) the slides are still told in their words and pictures.
  const engine = import('@aiden0z/pptx-renderer').then((m): Engine => m, () => null);
  try {
    const { deck, shared, fonts, left } = await client.run('slides', {}, { signal: io.signal, progress: io.progress });
    if (!deck.slides.length) throw new ReaderError('empty');
    const book = new SlideBook(file, deck, left, await engine, client, shared, fonts, isSmallDevice());
    io.signal.throwIfAborted();
    return book;
  } catch (error) {
    client.end();
    throw error;
  }
};

const View: React.FC<ReaderViewProps<SlideBook>> = (props) => {
  const { doc: book, file, zoom } = props;
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<SlideStage | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const [printing, setPrinting] = useState<number | null>(null);
  const [showing, setShowing] = useState<number | null>(null);
  const print = useRef<AbortController | null>(null);

  const startPrint = useCallback(async () => {
    print.current?.abort();
    const own = new AbortController();
    print.current = own;
    try {
      await printSlides(book, { signal: own.signal, progress: setPrinting });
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
    const link = (to: Follow): void => calls.current.onLink('url' in to ? to : { place: { in: 'slide', slide: to.slide } });
    const s = new SlideStage(
      el,
      book,
      { move: (p) => calls.current.onMove(p), zoom: (z) => calls.current.onZoom(z), link, mark: (id) => calls.current.onMark(id), select: () => calls.current.onSelect() },
      { zoom: calls.current.zoom, place: calls.current.start }
    );
    const gestures = new SlideGestures(s);
    stage.current = s;
    s.begin();
    let small: Promise<void> = Promise.resolve();
    const words = book.deck.slides.some((d) => d.pieces.length || d.notes.length);
    const many = book.count > 1;
    const handle: ReaderHandle = {
      capabilities: {
        find: words,
        outline: many && words,
        thumbs: many,
        zoom: true,
        type: false,
        select: words,
        highlight: words,
        print: true,
        night: false,
        listen: words,
        present: true,
        steps: { count: book.count, one: 'slide', many: 'slides' }
      },
      goTo: (place, how) => {
        if (place.in === 'slide') s.goTo(place.slide, how);
      },
      find: (query, how) => book.find(query, how),
      outline: async () => book.outline(),
      thumb: (index, into, signal) => {
        const number = index + 1;
        // A large one is waited for and goes to the assistant; the small ones are drawn one by one between other things.
        if (into.width > 400) return slidePicture(book, number, s.drawnAt(number), into, signal, true);
        const turn = small.then(async () => {
          while (s.working && !signal.aborted) await new Promise((r) => setTimeout(r, 40));
          signal.throwIfAborted();
          await slidePicture(book, number, s.drawnAt(number), into, signal, false);
        });
        small = turn.catch(() => undefined);
        return turn;
      },
      setZoom: (next) => s.setZoom(next),
      selection: () => s.selection(),
      selectionBox: () => s.selectionBox(),
      setMarks: (marks) => s.setMarks(marks),
      wordsAt: async (place) => book.wordsAt(place),
      print: startPrint,
      present: () => setShowing(s.current().number)
    };
    calls.current.onReady(handle);
    return () => {
      print.current?.abort();
      gestures.end();
      s.end();
      stage.current = null;
    };
  }, [book, startPrint]);

  useEffect(() => stage.current?.setZoom(zoom), [zoom]);

  return (
    <div
      className="absolute inset-0 overflow-hidden bg-[var(--ds-canvas)] text-[var(--ds-ink)]"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || printing === null) return;
        e.preventDefault();
        e.stopPropagation();
        print.current?.abort();
      }}
    >
      <div
        ref={host}
        data-reader-scroll=""
        dir="ltr"
        tabIndex={0}
        role="document"
        aria-label={file.name}
        className={`absolute inset-0 touch-pan-x touch-pan-y overflow-auto bg-[var(--ds-well-strong)] overscroll-contain outline-none [overflow-anchor:none] ${FOCUS_RING_FLUSH}`}
      />
      {printing !== null ? (
        <div role="group" aria-label="Getting ready to print" className={cn('absolute inset-x-4 bottom-4 mx-auto flex max-w-80 items-center gap-3 p-3', OVERLAY, FADE_IN)}>
          <div className="min-w-0 flex-1 space-y-1.5">
            <p role="status" className={cn('m-0 tabular-nums', WIDGET_LABEL)}>{`Getting slide ${printing} of ${book.count} ready to print`}</p>
            <Progress value={(printing / book.count) * 100} label="Getting ready to print" size="sm" />
          </div>
          <Button size="sm" variant="outline" onClick={() => print.current?.abort()}>Stop</Button>
        </div>
      ) : null}
      {showing !== null ? (
        <ErrorBoundary resetKeys={[showing]} onError={() => setShowing(null)} fallback={null}>
          <Suspense fallback={null}>
            <SlidesShow
              book={book}
              start={showing}
              onAddress={(url) => props.onLink({ url })}
              onClose={(at) => {
                setShowing(null);
                stage.current?.goTo(at);
              }}
            />
          </Suspense>
        </ErrorBoundary>
      ) : null}
    </div>
  );
};

export const slidesAdapter: ReaderAdapter<SlideBook> = {
  kind: 'slides',
  load,
  View,
  dispose: (book) => book.close()
};
export default slidesAdapter;
