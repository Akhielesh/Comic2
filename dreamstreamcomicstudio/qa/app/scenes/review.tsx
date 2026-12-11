// QA scene `review` (dr-eye; the scene contract is in qa/app/index.tsx): Review my comic
// (docs/features/comic-studio-v4.md § Review my comic). A synthetic drawn comic with a page check that doesn't match a
// cast sheet, a cast card that contradicts itself and the phone proof's own notes, open in the review screen: the
// real reader in a phone, a tablet and a desktop frame (side by side from 1200 px, one swipeable row on a phone) and the
// Director's notes beside or below them.
//
//   ?surface=app&scene=review           the review open
//                        &open=0       the Read tab's "Review my comic" button only (a tap opens it)
//
// Over the browser-safe QA controller (components/comicstudio/testing/qaController.ts): nothing reaches the network and
// nothing spends; Set aside, a fix and "Look closer" are recorded in window.__qaOps. Synthetic comic only.

import React, { useMemo, useState } from 'react';
import { ListChecks } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import type { ComicDoc, Page } from '../../../shared/comic/doc';
import { GhostButton } from '../../../components/comicstudio/board/ui';
import ReviewScreen from '../../../components/comicstudio/review/ReviewScreen';
import { makeQaDoc } from '../../../components/comicstudio/testing/qaFixtures';
import { useQaController } from '../../../components/comicstudio/testing/qaController';
import type { QaAppScene } from '../index';

/** The heist fixture's first pages with no approval open, a stored page check on its first drawn page and a contradicting cast card. */
export const reviewSceneDoc = (): ComicDoc => {
  const base = makeQaDoc('heist-12p');
  const index = base.pages.findIndex((p) => p.render.status === 'ready' && !!p.render.asset?.path);
  const pages = base.pages.map((p, i): Page => {
    if (i !== index) return p;
    const qc = {
      score: 0.62,
      issues: [],
      checkedAt: 1_700_000_000_000,
      findings: [{ id: 'qa_f1', kind: 'identity' as const, panel: 2, severity: 'major' as const, note: "The lead's jacket is red here; the cast sheet has it navy." }]
    };
    return { ...p, render: { ...p.render, qc } };
  });
  const cast = base.cast.map((c, i) => (i === 0 ? { ...c, look: { ...c.look, summary: `${c.look.summary || 'A thief'}, with green eyes`, eyes: 'brown' } } : c));
  // The first four pages: enough to show Show me moving the frames, light enough for the harness to mount quickly.
  const kept = pages.slice(0, Math.max(4, index + 1));
  return { ...base, id: 'proj_qa_review', gate: null, workPlan: undefined, pages: kept, cast } as ComicDoc;
};

const param = (name: string, fallback: string): string => {
  if (typeof window === 'undefined') return fallback;
  return new URLSearchParams(window.location.search).get(name) ?? fallback;
};

function ReviewScene() {
  const [init] = useState(() => ({ doc: reviewSceneDoc(), tab: 'read' as const }));
  const studio = useQaController(init);
  const startOpen = useMemo(() => param('open', '1') !== '0', []);
  const [open, setOpen] = useState(startOpen);
  const doc = studio.doc;
  return (
    <main aria-labelledby="review-scene-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-3 px-4 pb-8 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Comic Studio · Read</p>
        <h1 id="review-scene-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          Review my comic
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>The studio’s own checks and the comic on three screens. Free; nothing is drawn or sent.</p>
        <div>
          <GhostButton size="sm" onClick={() => setOpen(true)} data-action="review-comic">
            <ListChecks className="h-3.5 w-3.5" aria-hidden /> Review
          </GhostButton>
        </div>
      </div>
      {open && doc ? <ReviewScreen studio={studio} doc={doc} onClose={() => setOpen(false)} /> : null}
    </main>
  );
}

const scene: QaAppScene = { id: 'review', title: 'Read: Review my comic (the Director’s notes, the reader on a phone, a tablet and a desktop)', Scene: ReviewScene };
export default scene;
