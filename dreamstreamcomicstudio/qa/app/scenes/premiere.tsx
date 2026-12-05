// QA scene `premiere` (fn-premiere; the scene contract is in qa/app/index.tsx): the finish line in the owner's Read tab
// (docs/features/comic-reader.md § Premiere). A nine-page comic whose last page has just been drawn: "Your comic is
// ready" comes up over the tab once (the still, the title, one ink "Read it"), the comic is marked premiered (one book
// patch, off the undo stack), and Read it opens the real reader on its cover intro, ending on the owner's next steps.
// Afterwards the Read tab offers "Replay premiere", which writes nothing.
//
//   ?surface=app&scene=premiere               on DreamStream's allowance (a share of the usage, no $), the cover undrawn
//                              &who=key        on an own key (dollars)
//                              &who=young      a young creator: Read it again · Read to me · Make another (no Library, no price)
//                              &cover=drawn    the cover is drawn: the still is the cover, and there is no Make a cover
//                              &played=1       already premiered: no layer; Replay premiere in the Read tab shows it again
//
// Over the browser-safe QA controller (components/comicstudio/testing/qaController.ts): nothing reaches the network and
// nothing spends; the premiere patch and Make a cover are recorded in window.__qaOps. The allowance view reads a
// synthetic usage status published before the first render, so no status is fetched. Synthetic comic only.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import { DEFAULT_BOOK, emptyRender, type ComicDoc } from '../../../shared/comic/doc';
import { PREMIERE_SINCE } from '../../../shared/comic/finish';
import { ReaderTab } from '../../../components/comicstudio/board/ReaderTab';
import { PremiereHost } from '../../../components/comicstudio/premiere/PremiereHost';
import { makeQaDoc } from '../../../components/comicstudio/testing/qaFixtures';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import { publishAllowanceStatus } from '../../../services/usageAllowance';
import type { QaAppScene } from '../index';
import { QA_GOVERNED_ALLOWANCE } from './models-governed';

export type PremiereSceneWho = 'allowance' | 'key' | 'young';

/** When the scene's pages were drawn: a day after the premiere shipped (a comic finished before it never premieres). */
export const PREMIERE_SCENE_DRAWN_AT = PREMIERE_SINCE + 86_400_000;

/** The courier comic, every page just drawn and no approval open; its cover drawn or not; premiered or not. */
export const premiereSceneDoc = (opts: { cover?: boolean; played?: boolean } = {}): ComicDoc => {
  const base = makeQaDoc('chat-14');
  const book = { ...(base.book ?? DEFAULT_BOOK) };
  delete book.premieredAt;
  if (opts.played) book.premieredAt = PREMIERE_SCENE_DRAWN_AT + 60_000;
  return {
    ...base,
    id: 'proj_qa_premiere',
    gate: null,
    cover: opts.cover ? base.cover : { ...base.cover, render: emptyRender() },
    book,
    // Nothing of the finish still on the way (premiereDue waits for a live plan of work), and every page first drawn
    // after the premiere shipped: its earlier versions too (premiereDue counts a page's FIRST drawing).
    workPlan: undefined,
    archive: (base.archive || []).filter((v) => !String(v.targetKey || '').startsWith('page:')),
    pages: base.pages.map((p) =>
      p.render.asset
        ? {
            ...p,
            render: {
              ...p.render,
              status: 'ready' as const,
              asset: { ...p.render.asset, at: PREMIERE_SCENE_DRAWN_AT },
              history: (p.render.history || []).map((h) => ({ ...h, at: PREMIERE_SCENE_DRAWN_AT - 60_000 }))
            }
          }
        : p
    )
  };
};

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

function PremiereScene() {
  const who = useMemo(() => param<PremiereSceneWho>('who', ['allowance', 'key', 'young'], 'allowance'), []);
  // The allowance view reads a synthetic usage status (published before the first render: nothing is fetched).
  useState(() => {
    if (who === 'allowance') publishAllowanceStatus(QA_GOVERNED_ALLOWANCE);
    return null;
  });
  const [init] = useState<QaSceneInit>(() => ({
    doc: premiereSceneDoc({ cover: param('cover', ['drawn', 'none'], 'none') === 'drawn', played: param('played', ['1', '0'], '0') === '1' }),
    tab: 'read',
    caps: who === 'key' ? { byok: true } : who === 'young' ? { youngCreator: true } : {}
  }));
  const studio = useQaController(init);
  const doc = studio.doc;
  return (
    <main aria-labelledby="premiere-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-2 px-4 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Comic Studio · Read</p>
        <h1 id="premiere-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          The finish line
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>
          Every page is drawn. “Your comic is ready” plays once per comic; Read it opens the reader on its cover and ends on the next steps.{' '}
          {who === 'allowance' ? 'On DreamStream’s allowance: a share of the usage, never dollars.' : who === 'key' ? 'On an own key: dollars.' : 'A young creator: no Library, no prices.'}
        </p>
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{doc && <ReaderTab studio={studio} doc={doc} />}</div>
      {doc && <PremiereHost studio={studio} doc={doc} />}
    </main>
  );
}

const scene: QaAppScene = { id: 'premiere', title: 'Read: the premiere, "Your comic is ready" and the next steps at The End', Scene: PremiereScene };
export default scene;
