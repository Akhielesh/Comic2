// QA scene `layout-sheet` (LAY-1; the scene contract is in qa/app/index.tsx): page layouts
// (docs/features/page-compositions.md). A synthetic four-page Classic comic the Director laid out, with page 2's Layout
// sheet open from its Layout button (a popover on a tablet or a desktop, a bottom sheet on a phone): the Director's pick
// first, each layout's reason and fit, and a card that would repeat page 1 marked "Same as page 1".
//
//   ?surface=app&scene=layout-sheet               page 2 undrawn, on DreamStream's allowance: a tap lays it out (free, Undo)
//                                 &page=drawn     page 2 drawn: a tapped layout previews, Redraw says its share of the usage
//                                 &who=key        on an own key (Redraw in dollars)
//                                 &kids=1         the kids sheet: three big cards and Try another
//                                 &view=family    the page family sheet (from "Pages: Classic, varied · Change")
//                                 &view=card      the layout card in chat after a family change, with Undo
//                                 &open=0         nothing open: the buttons only
//
// Over the browser-safe QA controller (components/comicstudio/testing/qaController.ts): nothing reaches the network
// and nothing spends; a tapped layout, a Redraw and Undo are recorded in window.__qaOps. The allowance view reads a
// synthetic usage status published before the first render, so no status is fetched. Synthetic comic only.

import React, { useMemo, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import type { ComicDoc, Page } from '../../../shared/comic/doc';
import { applyOps } from '../../../shared/comic/ops';
import { familyChangeOps, layoutChangeCardFor } from '../../../shared/comic/composition/change';
import { GhostButton } from '../../../components/comicstudio/board/ui';
import { BookLayoutRow } from '../../../components/comicstudio/board/BookLayoutRow';
import LayoutSheet from '../../../components/comicstudio/layout/LayoutSheet';
import LayoutChangeChatCard from '../../../components/comicstudio/layout/LayoutChangeCard';
import { layoutGalleryDoc } from '../../../components/comicstudio/layout/LayoutGallery';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import { publishAllowanceStatus, type AllowanceStatus } from '../../../services/usageAllowance';
import type { QaAppScene } from '../index';

export type LayoutSceneView = 'sheet' | 'family' | 'card';

/** A synthetic governed usage status: 62% left, one Standard page about 1.2% of the usage. */
const QA_ALLOWANCE: AllowanceStatus = {
  enabled: true, governed: true, pctUsed: 38, pctLeft: 62, exhausted: false, crossed: [30], resetsAt: null,
  friendlyUnits: { standardPages: 50, draftPages: 120, pctPerStandardPage: 1.2, label: 'about 50 standard comic pages left' },
  usePlatformAllowance: true, byokFallbackMode: 'ask', byokAvailable: false
};

/** The gallery's composed comic; `drawn` draws page 2; `card` is after a change to Cinematic. */
export const layoutSceneDoc = (opts: { drawn?: boolean; view?: LayoutSceneView } = {}): ComicDoc => {
  let doc = layoutGalleryDoc();
  if (opts.drawn) {
    doc = {
      ...doc,
      pages: doc.pages.map((p) => (p.id === 'pg_2' ? { ...p, render: { ...p.render, status: 'ready', asset: { path: 'qa/layout-page-2.png', w: 1000, h: 1500 } } } : p)) as Page[]
    };
  }
  if (opts.view === 'card') doc = applyOps(doc, familyChangeOps(doc, 'cinematic', 'varied').ops);
  return { ...doc, id: 'proj_qa_layout_sheet', gate: null };
};

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

function LayoutSheetScene() {
  const who = useMemo(() => param<'allowance' | 'key'>('who', ['allowance', 'key'], 'allowance'), []);
  const drawn = useMemo(() => param<'undrawn' | 'drawn'>('page', ['undrawn', 'drawn'], 'undrawn') === 'drawn', []);
  const kids = useMemo(() => param<'0' | '1'>('kids', ['0', '1'], '0') === '1', []);
  const view = useMemo(() => param<LayoutSceneView>('view', ['sheet', 'family', 'card'], 'sheet'), []);
  const openFirst = useMemo(() => param<'1' | '0'>('open', ['1', '0'], '1') === '1', []);
  const byok = who === 'key';
  const [init] = useState<QaSceneInit>(() => {
    if (!byok) publishAllowanceStatus(QA_ALLOWANCE);
    // Composed pages on, as for everyone who can reach the Layout button and the family row (they hide with it off).
    return { doc: layoutSceneDoc({ drawn, view }), tab: 'pages', caps: { composedPages: true, ...(byok ? { byok: true } : {}), ...(kids ? { youngCreator: true as const } : {}) } };
  });
  const studio = useQaController(init);
  const card = useMemo(() => {
    if (view !== 'card') return null;
    const before = layoutSceneDoc({ drawn });
    const after = layoutSceneDoc({ drawn, view: 'card' });
    return layoutChangeCardFor('lc_qa', before, after, before.pages.map((p) => p.id), { before: 'classic', after: 'cinematic', variety: 'varied', beforeVariety: 'varied' });
  }, [view, drawn]);
  const anchor = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(view === 'sheet' && openFirst);
  const doc = studio.doc;
  const page = doc?.pages.find((p) => p.id === 'pg_2');
  return (
    <main aria-labelledby="layout-sheet-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-3 px-4 pb-8 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Comic Studio · Pages</p>
        <h1 id="layout-sheet-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          Every page laid out for its moment
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>
          Choosing a layout is free and Undo puts it back; only a drawn page’s Redraw spends.{' '}
          {byok ? 'On an own key: dollars.' : 'On DreamStream’s allowance: a share of the usage, never dollars.'}
        </p>
        {doc && <BookLayoutRow studio={studio} doc={doc} />}
        {doc && page && view !== 'card' && (
          <div className="flex min-w-0 items-center justify-between gap-2">
            <span className={cn('text-[12px]', MUTED)}>
              Page {page.n}
              {drawn ? ' · drawn' : ''}
            </span>
            <span ref={anchor} className="inline-flex">
              <GhostButton size="xs" aria-expanded={open} aria-label={`Layout for page ${page.n}`} data-testid="page-layout" onClick={() => setOpen((o) => !o)}>
                Layout
              </GhostButton>
            </span>
          </div>
        )}
        {doc && page && open && <LayoutSheet open onClose={() => setOpen(false)} anchorRef={anchor} studio={studio} pageId={page.id} byok={byok} />}
        {card && (
          <div className="max-w-[30rem]">
            <LayoutChangeChatCard card={card} studio={studio} />
          </div>
        )}
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'layout-sheet', title: 'Pages: page layouts (the Layout sheet, the page family, the layout card and its Undo)', Scene: LayoutSheetScene };
export default scene;
