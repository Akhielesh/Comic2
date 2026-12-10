// QA scene `page-design` (LAY-4; the scene contract is in qa/app/index.tsx): page designs
// (docs/features/page-compositions.md § Page designs). A synthetic two-page comic lettered over the art, page 1 drawn,
// wearing "Story text under", with the Page design sheet open from its row (a popover on a desktop, a side sheet on a
// touch tablet, a bottom sheet on a phone): every card a mini-page of page 1 in that design, then the Fine-tune rows.
// Page 1 is shown below as the reader draws it, so a tap or a tweak shows on the page at once.
//
//   ?surface=app&scene=page-design                Story text under, the sheet open
//                                  &design=<id>   another design on the pages (classic: none, the pages as drawn)
//                                  &kids=1        a young voice: four big cards, Picture book first, no Fine-tune
//                                  &inart=1       words lettered into the pictures: no Words row, no band under the art
//                                  &open=0        nothing open: the row only
//
// Over the browser-safe QA controller (components/comicstudio/testing/qaController.ts): nothing reaches the network
// and nothing spends; every tap and tweak is recorded in window.__qaOps (page_design, and letter_style when the Type
// changes). Synthetic comic only.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import { PAGE_DESIGN_IDS, type ComicDoc, type Page, type PageDesignId } from '../../../shared/comic/doc';
import { ComicPageView } from '../../../components/comicstudio/board/ComicPageView';
import { PageDesignRow } from '../../../components/comicstudio/board/PageDesignEntry';
import { designGalleryDoc, DESIGN_DEMO_ART } from '../../../components/comicstudio/layout/designGalleryDoc';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import { qaAsset } from '../../../components/comicstudio/testing/qaFixtures';
import type { QaAppScene } from '../index';

/** The scene's comic: the gallery's, its drawing served by the harness, in `design` (classic: none). */
export const designSceneDoc = (opts: { design?: PageDesignId; inArt?: boolean } = {}): ComicDoc => {
  const id = opts.design ?? 'story_under';
  const doc = designGalleryDoc({ design: id === 'classic' ? null : { id }, inArt: opts.inArt });
  const pages = doc.pages.map((p) => (p.render.asset?.path === DESIGN_DEMO_ART ? { ...p, render: { ...p.render, asset: qaAsset('design-page-1', 1000, 1500) } } : p)) as Page[];
  return { ...doc, id: 'proj_qa_page_design', pages };
};

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

function PageDesignScene() {
  const design = useMemo(() => param<PageDesignId>('design', PAGE_DESIGN_IDS, 'story_under'), []);
  const kids = useMemo(() => param<'0' | '1'>('kids', ['0', '1'], '0') === '1', []);
  const inArt = useMemo(() => param<'0' | '1'>('inart', ['0', '1'], '0') === '1', []);
  const openFirst = useMemo(() => param<'1' | '0'>('open', ['1', '0'], '1') === '1', []);
  const [init] = useState<QaSceneInit>(() => ({
    doc: designSceneDoc({ design, inArt }),
    tab: 'style',
    caps: { composedPages: true, ...(kids ? { youngCreator: true as const } : {}) }
  }));
  const studio = useQaController(init);
  const doc = studio.doc;
  const page = doc?.pages.find((p) => p.n === 1);
  return (
    <main aria-labelledby="page-design-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-3 px-4 pb-8 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Comic Studio · Style</p>
        <h1 id="page-design-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          How every page looks
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>A page design is free and Undo puts it back. Nothing redraws.</p>
        {doc && <PageDesignRow studio={studio} doc={doc} defaultOpen={openFirst} />}
        {doc && page && (
          <div className="w-full max-w-[18rem]" data-testid="page-design-page">
            <ComicPageView doc={doc} page={page} imageUrl={studio.urlFor(page.render.asset, { width: 720 })} urlForPath={(path, w) => studio.urlFor(path, w ? { width: w } : undefined)} alt={`Page ${page.n}`} develop={false} />
          </div>
        )}
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'page-design', title: 'Style: page designs (the Page design sheet, its mini-pages and Fine-tune)', Scene: PageDesignScene };
export default scene;
