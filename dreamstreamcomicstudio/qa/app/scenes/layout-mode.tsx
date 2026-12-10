// QA scene `layout-mode` (LAY-3; the scene contract is in qa/app/index.tsx): shape it by hand
// (docs/features/pro-edit.md § Layout mode, page-compositions.md § Shape it by hand). A synthetic drawn page shown in its
// frames, in Layout mode: the lines between pictures (grab pills, sliders), panel 2 chosen with its corners, the bar
// (Bigger · Split · Join · Edge · More) presented as the device asks — docked under the page on a phone in portrait, a
// 300 px rail beside it on a phone in landscape, a popover beside the chosen panel on a tablet or a desktop — and the
// fit words below the tools.
//
//   ?surface=app&scene=layout-mode               panel 2 chosen, fits its drawing, on DreamStream's allowance
//                                 &state=reshaped the line between the rows moved up: panel 2 needs a redraw to fit,
//                                                 "Redraw panel 2 to fit" with its share of the usage (no $)
//                                 &state=order    panels 2 and 3 swapped: the soft reading-order note and Renumber
//                                 &who=key        on an own key (dollars)
//                                 &kids=1         56 px round handles, Bigger · Split · Join, plain words
//                                 &pick=0         nothing chosen: the lines and the panels' buttons only
//
// Over the browser-safe QA controller (components/comicstudio/testing/qaController.ts): nothing reaches the network
// and nothing spends; every edit is recorded in window.__qaOps (one `patch` per gesture or key press) and a redraw ask
// as an `act` with its quote. The allowance view reads a synthetic usage status published before the first render, so
// no status is fetched. Synthetic comic only.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import type { ComicDoc } from '../../../shared/comic/doc';
import { layoutModeOf } from '../../../shared/comic/editor/handLayout';
import { ComicPageView } from '../../../components/comicstudio/board/ComicPageView';
import { GhostButton } from '../../../components/comicstudio/board/ui';
import { LayoutMode } from '../../../components/comicstudio/layout/LayoutMode';
import { handLayoutDemoDoc, type HandDemoState } from '../../../components/comicstudio/layout/LayoutGallery';
import { layoutWords, presentationFor, RAIL_PX } from '../../../components/comicstudio/layout/layoutPresentation';
import { useFormFactor } from '../../../components/comicstudio/mobile/useFormFactor';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import { publishAllowanceStatus, type AllowanceStatus } from '../../../services/usageAllowance';
import type { QaAppScene } from '../index';

/** A synthetic governed usage status: 62% left, one Standard page about 1.2% of the usage. */
const QA_ALLOWANCE: AllowanceStatus = {
  enabled: true, governed: true, pctUsed: 38, pctLeft: 62, exhausted: false, crossed: [30], resetsAt: null,
  friendlyUnits: { standardPages: 50, draftPages: 120, pctPerStandardPage: 1.2, label: 'about 50 standard comic pages left' },
  usePlatformAllowance: true, byokFallbackMode: 'ask', byokAvailable: false
};

/** The panel chosen as the scene opens. */
export const LAYOUT_MODE_SCENE_PANEL_N = 2;

/** The scene's comic: the gallery's hand-layout page, under the scene's own id. */
export const layoutModeSceneDoc = (state: HandDemoState = 'fits'): ComicDoc => ({ ...handLayoutDemoDoc(state), id: 'proj_qa_layout_mode' });

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

function LayoutModeScene() {
  const state = useMemo(() => param<HandDemoState>('state', ['fits', 'reshaped', 'order'], 'fits'), []);
  const who = useMemo(() => param<'allowance' | 'key'>('who', ['allowance', 'key'], 'allowance'), []);
  const kids = useMemo(() => param<'0' | '1'>('kids', ['0', '1'], '0') === '1', []);
  const pick = useMemo(() => param<'1' | '0'>('pick', ['1', '0'], state === 'order' ? '0' : '1') === '1', [state]);
  const byok = who === 'key';
  const [init] = useState<QaSceneInit>(() => {
    if (!byok) publishAllowanceStatus(QA_ALLOWANCE);
    return { doc: layoutModeSceneDoc(state), tab: 'pages', caps: { composedPages: true, ...(byok ? { byok: true } : {}), ...(kids ? { youngCreator: true as const } : {}) } };
  });
  const studio = useQaController(init);
  const ff = useFormFactor();
  const phone = ff.coarse && (ff.widthClass === 'compact' || ff.heightClass === 'compact');
  const presentation = presentationFor({ phone, landscape: phone && ff.heightClass === 'compact', width: ff.width });
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [preview, setPreview] = useState<ComicDoc | null>(null);
  const [on, setOn] = useState(true);
  const doc = studio.doc;
  const page = doc?.pages[0];
  const view = doc && page ? layoutModeOf(doc, page, studio.caps) : { on: false as const };
  const shown = preview ?? doc;
  const panelId = pick ? (page?.panels.find((p) => p.n === LAYOUT_MODE_SCENE_PANEL_N)?.id ?? null) : null;
  const words = layoutWords(kids);
  return (
    <main aria-labelledby="layout-mode-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-3 px-4 pb-8 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Comic Studio · Page editor · {words.mode}</p>
        <h1 id="layout-mode-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          Shape the page by hand
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>
          {words.hint} Every change re-crops the drawing for free and has an Undo.{' '}
          {byok ? 'On an own key: dollars.' : 'On DreamStream’s allowance: a share of the usage, never dollars.'}
        </p>
        {shown && page && (
          <div
            className={cn('relative flex w-full min-w-0 gap-3', presentation === 'rail' ? 'flex-row items-start' : 'flex-col', presentation === 'popover' && 'min-h-[40rem]')}
            data-testid="layout-mode-stage"
            data-presentation={presentation}
          >
            <figure className={cn('m-0 w-full min-w-0 max-w-[420px] pb-6', presentation === 'rail' && 'max-w-[min(420px,60%)]')}>
              <ComicPageView doc={shown} page={shown.pages[0]} alt={`Page ${page.n}`} loading="eager" develop={false} className="isolate overflow-visible">
                {on && view.on && (
                  <LayoutMode
                    studio={studio}
                    page={page}
                    view={view}
                    rtl={false}
                    presentation={presentation}
                    barHost={host}
                    byok={byok}
                    onPreviewDoc={setPreview}
                    onLeave={() => setOn(false)}
                    initialPanelId={panelId}
                  />
                )}
              </ComicPageView>
            </figure>
            <div
              ref={setHost}
              data-testid="layout-bar-host"
              data-presentation={presentation}
              className={cn(presentation === 'popover' ? 'pointer-events-none absolute inset-0' : 'min-w-0', presentation === 'rail' && 'shrink-0 self-stretch')}
              style={presentation === 'rail' ? { width: RAIL_PX } : undefined}
            />
            {!on && (
              <GhostButton size="sm" className="self-start coarse:min-h-11" data-testid="layout-mode-reopen" onClick={() => setOn(true)}>
                {words.mode}
              </GhostButton>
            )}
          </div>
        )}
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'layout-mode', title: 'Page editor: Layout mode (lines, corners, the panel bar, fit words and Redraw to fit)', Scene: LayoutModeScene };
export default scene;
