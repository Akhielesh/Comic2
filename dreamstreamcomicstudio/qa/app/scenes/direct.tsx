// QA scene `direct` (VIS-1; the scene contract is in qa/app/index.tsx): Direct a panel with pictures
// (docs/features/direct.md). One synthetic comic, its page in "Change a panel" mode with panel 2's Panel sheet open
// beside it (a popover on a tablet or a desktop, a bottom sheet on a phone, a side sheet on a touch tablet):
//
//   ?surface=app&scene=direct                    a page not drawn yet: every pick is a free change to the plan
//                             &state=changed      drawn, then panel 2 changed: "Changed since drawn" and Redraw panel 2
//                             &state=drawn        drawn and matching its plan
//                             &who=kids           a picture book: Camera · Faces · Light, big tiles and the Magic row
//                             &who=allowance      on DreamStream's allowance: the redraw's price as a share (no $)
//                             &tab=mood|people|words|fix|camera   the tab it opens on (words: VIS-5's try-on)
//
// Over the browser-safe QA controller (components/comicstudio/testing/qaController.ts): picks apply to the local doc
// with a real undo stack; a Redraw is recorded in window.__qaOps and nothing is drawn or spent. Synthetic comic only.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import type { DirectTab } from '../../../shared/comic/direct/profile';
import { ComicPageView } from '../../../components/comicstudio/board/ComicPageView';
import { GhostButton } from '../../../components/comicstudio/board/ui';
import PanelPickLayer from '../../../components/comicstudio/layout/PanelPickLayer';
import { __resetPanelFixRuns } from '../../../components/comicstudio/layout/panelFixModel';
import { directDemoDoc, type DirectDemoState } from '../../../components/comicstudio/layout/direct/DirectGallery';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import { publishAllowanceStatus, type AllowanceStatus } from '../../../services/usageAllowance';
import type { QaAppScene } from '../index';

export type DirectSceneWho = 'key' | 'allowance' | 'kids';

/** A synthetic governed usage status: 62% left, one Standard page about 1.2% of the usage. */
const QA_ALLOWANCE: AllowanceStatus = {
  enabled: true, governed: true, pctUsed: 38, pctLeft: 62, exhausted: false, crossed: [30], resetsAt: null,
  friendlyUnits: { standardPages: 50, draftPages: 120, pctPerStandardPage: 1.2, label: 'about 50 standard comic pages left' },
  usePlatformAllowance: true, byokFallbackMode: 'ask', byokAvailable: false
};

/** The panel whose sheet opens. */
export const DIRECT_SCENE_PANEL_ID = 'pn_direct_2';

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

function DirectScene() {
  const state = useMemo(() => param<DirectDemoState>('state', ['planned', 'drawn', 'changed'], 'planned'), []);
  const who = useMemo(() => param<DirectSceneWho>('who', ['key', 'allowance', 'kids'], 'key'), []);
  const tab = useMemo(() => param<DirectTab>('tab', ['camera', 'mood', 'people', 'words', 'fix'], 'camera'), []);
  const [init] = useState<QaSceneInit>(() => {
    if (who === 'allowance') publishAllowanceStatus(QA_ALLOWANCE);
    __resetPanelFixRuns();
    return { doc: directDemoDoc(state, { kids: who === 'kids' }), tab: 'pages', caps: who === 'key' ? { byok: true } : {} };
  });
  const studio = useQaController(init);
  const [picking, setPicking] = useState(true);
  const doc = studio.doc;
  const page = doc?.pages[0];
  return (
    <main aria-labelledby="direct-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-3 px-4 pb-8 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Comic Studio · Pages</p>
        <h1 id="direct-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          Direct a panel
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>
          Tap a panel, then a picture: the camera, the light, a face or a pose. {state === 'planned' ? 'The page is not drawn yet, so every pick is free.' : 'The page is drawn: a pick is saved to the plan, and Redraw draws only that panel again.'}
        </p>
        {doc && page && (
          <figure className="m-0 flex w-full min-w-0 max-w-[420px] flex-col gap-2">
            <ComicPageView
              doc={doc}
              page={page}
              imageUrl={undefined}
              urlForPath={(path, widthPx) => studio.urlFor(path, widthPx ? { width: widthPx } : undefined)}
              alt={`Page ${page.n}`}
              loading="eager"
              develop={false}
              className={picking ? 'isolate' : undefined}
            >
              {picking && <PanelPickLayer studio={studio} page={page} onClose={() => setPicking(false)} initialPanelId={DIRECT_SCENE_PANEL_ID} initialTab={tab} />}
            </ComicPageView>
            <figcaption className="flex min-w-0 items-center justify-between gap-2">
              <span className={cn('text-[12px]', MUTED)}>Page {page.n}</span>
              <GhostButton size="xs" aria-pressed={picking} data-testid="change-a-panel" onClick={() => setPicking((on) => !on)}>
                {picking ? 'Done' : 'Change a panel'}
              </GhostButton>
            </figcaption>
          </figure>
        )}
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'direct', title: 'Pages: direct a panel with pictures (camera, light, people, Redraw)', Scene: DirectScene };
export default scene;
