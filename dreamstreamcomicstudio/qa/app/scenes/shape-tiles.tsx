// QA scene `shape-tiles` (KID-3; the scene contract is in qa/app/index.tsx): the Format panel as the young and simple
// voices first see it (docs/features/simple-creation.md § The right book). Two radiogroups of picture tiles, Length
// ("6 pages", "about 4 minutes", a page stack) and Kind (Picture book · Comic · Manga, each drawn as its page), the
// panel's own draw line under them in ink, and More options, which opens today's full panel in place.
//
//   ?surface=app&scene=shape-tiles                 a grown-up's simple comic: 4 · 6 · 12 pages, a 6-page comic
//                                  &state=young    a young creator's kids book: 4 · 6 · 8, a 4-page picture book
//                                  &dir=rtl        the rows and the arrow keys mirror
//
// Tiles are 88 px at 320, 104 px from 390, 128 px on a tablet (a 3 × 2 grid) and 160 px on a desktop; a phone held
// sideways gets compact art so both rows and More options fit in one view. In the studio the panel opens from
// "Book shape" in + (a bottom sheet on a phone, a popover on a tablet, beside the composer on a desktop); here it sits
// in a card the panel's width. Over the browser-safe QA controller (components/comicstudio/testing/qaController.ts):
// nothing reaches the network and nothing spends; every pick is a recorded patch in window.__qaOps. Synthetic comic.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE, SECTION_CARD } from '../../../components/chat/studioDesign';
import type { ComicDoc } from '../../../shared/comic/doc';
import { FormatPanel } from '../../../components/comicstudio/conversation/panels/FormatPanel';
import { makeQaDoc } from '../../../components/comicstudio/testing/qaFixtures';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import type { QaAppScene } from '../index';

export const SHAPE_TILES_STATES = ['simple', 'young'] as const;
export type ShapeTilesState = (typeof SHAPE_TILES_STATES)[number];

/** The scene's comic: an empty comic in the simple voice, or a young creator's 4-page picture book for kids. */
export const shapeTilesSceneDoc = (state: ShapeTilesState): ComicDoc => {
  const base = makeQaDoc('empty');
  if (state === 'young') {
    return {
      ...base,
      id: 'proj_qa_shape_young',
      brief: { ...base.brief, premise: 'A dragon who is scared of the dark.', audience: 'Kids' },
      format: { ...base.format, kind: 'storybook', pageAspect: '3:4', pageCount: 4 }
    };
  }
  return { ...base, id: 'proj_qa_shape_simple', settings: { ...base.settings, voice: 'simple' }, format: { ...base.format, kind: 'comic', pageCount: 6 } };
};

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

const Panel: React.FC<{ state: ShapeTilesState }> = ({ state }) => {
  const [init] = useState<QaSceneInit>(() => ({
    doc: shapeTilesSceneDoc(state),
    tab: 'story',
    caps: state === 'young' ? { simple: true, youngCreator: true } : { simple: true }
  }));
  const studio = useQaController(init);
  if (!studio.doc) return null;
  return (
    <section aria-label="Book shape" className={cn('mx-auto w-full min-w-0 max-w-[34rem]', SECTION_CARD)}>
      <FormatPanel doc={studio.doc} patch={studio.patch} byok={studio.byok} caps={studio.caps} />
    </section>
  );
};

const LEADS: Record<ShapeTilesState, string> = {
  simple: 'A simple comic: pick a length and a kind from pictures; everything else is under More options.',
  young: 'A young creator’s kids book: 4, 6 or 8 pages, each with its reading minutes.'
};

function ShapeTilesScene() {
  const state = useMemo(() => param<ShapeTilesState>('state', SHAPE_TILES_STATES, 'simple'), []);
  const dir = useMemo(() => param<'ltr' | 'rtl'>('dir', ['ltr', 'rtl'], 'ltr'), []);
  return (
    <main aria-labelledby="shape-tiles-title" dir={dir} className={cn('flex min-h-[100dvh] min-w-0 flex-col gap-4 px-4 pb-8 pt-4 sm:px-6', CANVAS_BG, INK)}>
      <header className="mx-auto flex w-full min-w-0 max-w-[34rem] shrink-0 flex-col gap-2">
        <p className={cn('m-0', OVERLINE)}>Book shape</p>
        <h1 id="shape-tiles-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          Shape tiles
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>{LEADS[state]}</p>
      </header>
      <Panel state={state} />
    </main>
  );
}

const scene: QaAppScene = { id: 'shape-tiles', title: 'Book shape: Shape tiles for young and simple creators', Scene: ShapeTilesScene };
export default scene;
