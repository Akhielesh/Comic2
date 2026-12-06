// QA scene `storyboard` (dr-storyboard; the scene contract is in qa/app/index.tsx): "Read the plan", the owner's
// Storyboard mode in the real reader (docs/features/comic-reader.md § Storyboard). A twelve-page comic with two pages
// drawn: the reader opens on it, the drawn pages as their art and the other ten as their plan (the pencil wireframe,
// each panel's beat as a caption, the lines lettered), "Storyboard: not drawn yet" in the header, a tapped caption's
// panel sheet, and the last page's one estimate with the normal Approve in ink. Swipe on a phone, a spread on a tablet
// in landscape and on a desktop.
//
//   ?surface=app&scene=storyboard              open, on DreamStream's allowance (a share of the usage, no $)
//                               &who=key       on an own key (dollars)
//                               &open=0        closed: the page behind it, with its "Read the plan" button
//
// Over the browser-safe QA controller (components/comicstudio/testing/qaController.ts): nothing reaches the network
// and nothing spends; Approve is recorded in window.__qaOps. The allowance view reads a synthetic usage status
// published before the first render, so no status is fetched. Synthetic comic only.

import React, { useMemo, useState } from 'react';
import { LayoutTemplate } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import { emptyRender, type ComicDoc } from '../../../shared/comic/doc';
import { GhostButton } from '../../../components/comicstudio/board/ui';
import { StoryboardReader } from '../../../components/comicstudio/confidence/StoryboardReader';
import { storyboardCounts } from '../../../components/comicstudio/confidence/storyboardModel';
import { makeQaDoc } from '../../../components/comicstudio/testing/qaFixtures';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import { publishAllowanceStatus, type AllowanceStatus } from '../../../services/usageAllowance';
import type { QaAppScene } from '../index';

export type StoryboardSceneWho = 'allowance' | 'key';

/** A synthetic governed usage status: 62% left, one Standard page about 1.2% of the usage. */
const QA_ALLOWANCE: AllowanceStatus = {
  enabled: true, governed: true, pctUsed: 38, pctLeft: 62, exhausted: false, crossed: [30], resetsAt: null,
  friendlyUnits: { standardPages: 50, draftPages: 120, pctPerStandardPage: 1.2, label: 'about 50 standard comic pages left' },
  usePlatformAllowance: true, byokFallbackMode: 'ask', byokAvailable: false
};

/** How many pages are drawn (the rest are planned only). */
export const STORYBOARD_SCENE_DRAWN = 2;

/** The heist fixture planned, its first two pages drawn and the rest not: no approval open, nothing drawing. */
export const storyboardSceneDoc = (): ComicDoc => {
  const base = makeQaDoc('heist-12p');
  return {
    ...base,
    id: 'proj_qa_storyboard',
    planStatus: 'draft',
    gate: null,
    pages: base.pages.map((p, i) => (i < STORYBOARD_SCENE_DRAWN && p.render.status === 'ready' ? p : { ...p, render: emptyRender(), balloons: [] }))
  };
};

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

function StoryboardScene() {
  const who = useMemo(() => param<StoryboardSceneWho>('who', ['allowance', 'key'], 'allowance'), []);
  // The allowance view reads a synthetic usage status (published before the first render: nothing is fetched).
  useState(() => {
    if (who === 'allowance') publishAllowanceStatus(QA_ALLOWANCE);
    return null;
  });
  const [init] = useState<QaSceneInit>(() => ({ doc: storyboardSceneDoc(), tab: 'read', caps: who === 'key' ? { byok: true } : {} }));
  const studio = useQaController(init);
  const [open, setOpen] = useState(() => param<'1' | '0'>('open', ['1', '0'], '1') === '1');
  const doc = studio.doc;
  const counts = doc ? storyboardCounts(doc) : { pages: 0, drawn: 0, undrawn: 0 };
  return (
    <main aria-labelledby="storyboard-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-3 px-4 pb-8 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Comic Studio · Read</p>
        <h1 id="storyboard-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          Read the plan
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>
          {counts.drawn} of {counts.pages} pages drawn. Read the rest from the plan in the reader: free, nothing is drawn.{' '}
          {who === 'allowance' ? 'On DreamStream’s allowance: a share of the usage, never dollars.' : 'On an own key: dollars.'}
        </p>
        <div>
          <GhostButton className="tap-target" data-action="read-plan" onClick={() => setOpen(true)}>
            <LayoutTemplate className="h-4 w-4" aria-hidden /> Read the plan
          </GhostButton>
        </div>
      </div>
      {open && doc && <StoryboardReader studio={studio} doc={doc} onExit={() => setOpen(false)} onReadDrawn={() => setOpen(false)} />}
    </main>
  );
}

const scene: QaAppScene = { id: 'storyboard', title: 'Read: the storyboard, a half-drawn comic read before it is drawn', Scene: StoryboardScene };
export default scene;
