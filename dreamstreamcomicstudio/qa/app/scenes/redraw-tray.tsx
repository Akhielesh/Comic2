// QA scene `redraw-tray` (VIS-2; the scene contract is in qa/app/index.tsx): the Redraw tray (docs/features/direct.md)
// on the synthetic comic of the `direct` scene, open, above a page card:
//
//   ?surface=app&scene=redraw-tray                one change waiting (panel 2: a close-up at night, its light filter)
//                                 &state=many      two panels changed: Redraw all asks for one Approve
//                                 &state=drawing   the page is drawing: its changes wait
//                                 &state=take      a redraw landed: the Change card (Before/After, Back, Try another)
//                                 &who=allowance   on DreamStream's allowance: prices as a share of usage (no $)
//                                 &who=kids        a picture book: the tray's plain words
//
// Over the browser-safe QA controller: a Redraw is recorded in window.__qaOps; nothing is drawn or spent.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import { RedrawTray } from '../../../components/comicstudio/layout/direct/RedrawTray';
import { __resetKeptTakes } from '../../../components/comicstudio/layout/direct/ChangeCard';
import { redrawDemoDoc, type RedrawDemoState } from '../../../components/comicstudio/layout/direct/RedrawGallery';
import { __resetPanelFixRuns } from '../../../components/comicstudio/layout/panelFixModel';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import { publishAllowanceStatus, type AllowanceStatus } from '../../../services/usageAllowance';
import type { QaAppScene } from '../index';

type Who = 'key' | 'allowance' | 'kids';

const QA_ALLOWANCE: AllowanceStatus = {
  enabled: true, governed: true, pctUsed: 38, pctLeft: 62, exhausted: false, crossed: [30], resetsAt: null,
  friendlyUnits: { standardPages: 50, draftPages: 120, pctPerStandardPage: 1.2, label: 'about 50 standard comic pages left' },
  usePlatformAllowance: true, byokFallbackMode: 'ask', byokAvailable: false
};

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

function RedrawTrayScene() {
  const state = useMemo(() => param<RedrawDemoState>('state', ['one', 'many', 'drawing', 'take'], 'one'), []);
  const who = useMemo(() => param<Who>('who', ['key', 'allowance', 'kids'], 'key'), []);
  const [init] = useState<QaSceneInit>(() => {
    if (who === 'allowance') publishAllowanceStatus(QA_ALLOWANCE);
    __resetPanelFixRuns();
    __resetKeptTakes();
    return { doc: redrawDemoDoc(state, { kids: who === 'kids' }), tab: 'pages', caps: who === 'key' ? { byok: true } : {} };
  });
  const qa = useQaController(init);
  // The scene's take "landed while you were here" (the real studio records it from the landing's ops event).
  const studio = useMemo(() => ({ ...qa, takeLanded: () => true }), [qa]);
  const doc = studio.doc;
  return (
    <main aria-labelledby="redraw-tray-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-3 px-4 pb-8 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Comic Studio · Pages</p>
        <h1 id="redraw-tray-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          Redraw your changes
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>
          Changes to drawn panels wait here, each with its price. One tap redraws one; Redraw all asks for one Approve first.
        </p>
        {doc && <RedrawTray studio={studio} doc={doc} byok={who === 'key'} defaultOpen />}
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'redraw-tray', title: 'Pages: the Redraw tray (changes waiting, Redraw all, the Change card)', Scene: RedrawTrayScene };
export default scene;
