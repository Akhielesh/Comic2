// QA scene `book-strip` (the scene contract is in qa/app/index.tsx): the book in a row above its pages
// (docs/features/page-compositions.md § The book strip), on a synthetic twelve-page comic laid out by the real chooser.
//
//   ?surface=app&scene=book-strip                 row layouts, as everyone has them; pages 1 and 2 drawn, page 7
//                                                 theirs, page 5 left like page 4 for Re-pace the book to break up
//                                 &cells=1        pages drawn into cells: slants, bleeds, insets and rounds
//                                 &state=planning five pages in, seven still being planned
//                                 &state=older    a comic planned before page families: Design these pages
//                                 &kids=1         a kids book
//
// Over the browser-safe QA controller: nothing reaches the network and nothing spends. Synthetic comic only.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import { BookLayoutRow, BookRhythm } from '../../../components/comicstudio/board/BookLayoutRow';
import { rhythmDemoDoc, rhythmDemoImages, rhythmDemoWithRepeat } from '../../../components/comicstudio/layout/rhythmDemoDoc';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import type { QaAppScene } from '../index';

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

export type BookStripState = 'ready' | 'planning' | 'older';

/** The scene's comic: the gallery's, under the scene's own id. */
export const bookStripSceneDoc = (state: BookStripState = 'ready', cells = false) => ({
  ...(state === 'older'
    ? rhythmDemoDoc({ older: true, drawn: [1, 2] })
    : state === 'planning'
      ? rhythmDemoDoc({ arrived: 5, cells })
      : rhythmDemoWithRepeat({ drawn: [1, 2], chosen: [7], cells })),
  id: 'proj_qa_book_strip'
});

function BookStripScene() {
  const state = useMemo(() => param<BookStripState>('state', ['ready', 'planning', 'older'], 'ready'), []);
  const cells = useMemo(() => param<'0' | '1'>('cells', ['0', '1'], '0') === '1', []);
  const kids = useMemo(() => param<'0' | '1'>('kids', ['0', '1'], '0') === '1', []);
  const [init] = useState<QaSceneInit>(() => ({
    doc: bookStripSceneDoc(state, cells),
    tab: 'pages',
    caps: { composedLayouts: true, ...(cells ? { composedPages: true } : {}), ...(kids ? { youngCreator: true as const } : {}) }
  }));
  const base = useQaController(init);
  const studio = useMemo(() => {
    const images = rhythmDemoImages(init.doc!);
    return { ...base, urlFor: ((asset, o) => images[(typeof asset === 'string' ? asset : asset?.path) ?? ''] ?? base.urlFor(asset, o)) as typeof base.urlFor };
  }, [base, init]);
  const doc = studio.doc;
  return (
    <main aria-labelledby="book-strip-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <div className="mx-auto flex w-full min-w-0 max-w-5xl flex-col gap-3 px-4 pb-8 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Comic Studio · Pages</p>
        <h1 id="book-strip-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          {doc?.brief.title || 'The Lamp at Gull Point'}
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>Choosing layouts is free and Undo puts them back. Drawn pages keep theirs.</p>
        {doc && <BookLayoutRow studio={studio} doc={doc} />}
        {doc && <BookRhythm studio={studio} doc={doc} byok={false} />}
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'book-strip', title: 'Pages: the book in a row (true thumbs, Shuffle, Re-pace, planning, an older comic)', Scene: BookStripScene };
export default scene;
