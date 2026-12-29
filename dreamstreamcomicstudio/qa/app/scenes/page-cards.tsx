// QA scene `page-cards`: the Pages board as it shows a comic half way through. Page 1 is drawn, page 2 is drawing and
// page 3 waits (both as their real panels, with the time so far), page 4 didn't draw, page 5 is out of date and the rest
// are planned: each card with the one thing to do next, its price on the button that spends, and a menu for the rest.
//
// The real Pages tab over the browser-safe QA controller: nothing reaches the network and nothing spends.

import React, { useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import type { ComicDoc, Page, RenderState } from '../../../shared/comic/doc';
import { PagesTab } from '../../../components/comicstudio/board/PagesTab';
import { QA_NOW, makeQaDoc, qaAsset, qaPageSize } from '../../../components/comicstudio/testing/qaFixtures';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import type { QaAppScene } from '../index';

export const pageCardsDoc = (now: number): ComicDoc => {
  const base = makeQaDoc('heist-12p');
  const { w, h } = qaPageSize(base.format.pageAspect);
  const drawn = (n: number): RenderState => ({ status: 'ready', history: [], asset: qaAsset(`card-p${n}`, w, h), updatedAt: QA_NOW });
  const states: RenderState[] = [
    drawn(1),
    { status: 'rendering', history: [], updatedAt: now - 24_000 },
    { status: 'queued', history: [], updatedAt: now - 24_000 },
    { status: 'failed', history: [], error: 'The image service is busy right now.', updatedAt: now - 40_000 },
    { ...drawn(5), status: 'stale' }
  ];
  const pages: Page[] = base.pages.slice(0, 7).map((p, i) => ({ ...p, render: states[i] ?? { status: 'none', history: [] } }));
  // No open approval: each card shows its own price.
  return { ...base, pages, gate: undefined };
};

function PageCardsScene() {
  const [init] = useState<QaSceneInit>(() => ({ doc: pageCardsDoc(Date.now()), tab: 'pages', img: 'svg' }));
  const studio = useQaController(init);
  return (
    <main aria-labelledby="page-cards-title" className={cn('min-h-[100dvh] min-w-0', CANVAS_BG, INK)}>
      <div className="mx-auto flex w-full min-w-0 max-w-6xl flex-col gap-4 px-4 py-6 sm:px-6">
        <header className="flex min-w-0 flex-col gap-1">
          <p className={cn('m-0', OVERLINE)}>Comic Studio</p>
          <h1 id="page-cards-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
            Page cards
          </h1>
          <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>Drawn, drawing, waiting, not drawn, out of date and planned. One action each; the rest is in the menu.</p>
        </header>
        {studio.doc && <PagesTab studio={studio} doc={studio.doc} />}
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'page-cards', title: 'Comic Studio: page cards in every state', Scene: PageCardsScene };
export default scene;
