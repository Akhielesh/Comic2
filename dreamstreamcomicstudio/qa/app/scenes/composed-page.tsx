// QA scene `composed-page` (LAY-2; the scene contract is in qa/app/index.tsx): drawn to the layout
// (docs/features/page-compositions.md § Drawn to the layout). A synthetic comic lettered over the art, with
// COMIC_COMPOSED_PAGES on and each page composed with a cells layout, as the board's page cards show them:
//
//   ?surface=app&scene=composed-page               all four pages, on DreamStream's allowance (a share of the usage, no $)
//                                  &state=ok       page 1: drawn into its cells and checked: shown in its frames, no word
//                                  &state=loose    page 2: "Panel 2 is cropped tight." · Reframe (free)
//                                  &state=off      page 3: "Page 3 didn't follow its layout." · Keep it as drawn (free) ·
//                                                  Redraw to the layout (priced) · Make panels editable (free)
//                                  &state=drawing  page 4: drawing into its cells, each cell sweeping
//                                  &who=key        on an own key (dollars)
//
// Over the browser-safe QA controller (components/comicstudio/testing/qaController.ts): nothing reaches the network
// and nothing spends; Keep, Redraw, Make panels editable and Undo are recorded in window.__qaOps. The allowance view
// reads a synthetic usage status published before the first render, so no status is fetched. Synthetic comic only.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import { PageCard } from '../../../components/comicstudio/board/PagesTab';
import { CELLS_DEMO_PAGES, cellsDemoDoc, type CellsDemoState } from '../../../components/comicstudio/layout/LayoutGallery';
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

const STATES = ['all', ...CELLS_DEMO_PAGES.map((p) => p.state)] as const;
export type ComposedPageSceneState = 'all' | CellsDemoState;

/** The scene's comic: the gallery's cells comic, under the scene's own id. */
export const composedPageSceneDoc = () => ({ ...cellsDemoDoc(), id: 'proj_qa_composed_page' });

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

function ComposedPageScene() {
  const who = useMemo(() => param<'allowance' | 'key'>('who', ['allowance', 'key'], 'allowance'), []);
  const state = useMemo(() => param<ComposedPageSceneState>('state', STATES, 'all'), []);
  const byok = who === 'key';
  const [init] = useState<QaSceneInit>(() => {
    if (!byok) publishAllowanceStatus(QA_ALLOWANCE);
    return { doc: composedPageSceneDoc(), tab: 'pages', caps: { composedPages: true, ...(byok ? { byok: true } : {}) } };
  });
  const studio = useQaController(init);
  const compact = useFormFactor().widthClass === 'compact';
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const doc = studio.doc;
  const shown = state === 'all' ? CELLS_DEMO_PAGES.map((p) => p.id) : CELLS_DEMO_PAGES.filter((p) => p.state === state).map((p) => p.id);
  const pages = doc ? doc.pages.filter((p) => shown.includes(p.id as (typeof shown)[number])) : [];
  return (
    <main aria-labelledby="composed-page-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <div className="mx-auto flex w-full min-w-0 max-w-5xl flex-col gap-3 px-4 pb-8 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Comic Studio · Pages</p>
        <h1 id="composed-page-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          Drawn to the layout
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>
          Each page is drawn into its layout’s cells and cut to its frames; the page says honestly when it didn’t follow.
          Keeping a page as drawn and making its panels editable are free.{' '}
          {byok ? 'On an own key: dollars.' : 'On DreamStream’s allowance: a share of the usage, never dollars.'}
        </p>
        {doc && (
          <div className={cn('grid min-w-0 gap-3', state === 'all' ? 'grid-cols-1 medium:grid-cols-2 lg:grid-cols-4' : 'max-w-sm grid-cols-1')}>
            {pages.map((page) => (
              <PageCard
                key={page.id}
                studio={studio}
                doc={doc}
                page={page}
                byok={byok}
                compact={compact}
                selected={selected.has(page.id)}
                onToggleSelect={() =>
                  setSelected((s) => {
                    const next = new Set(s);
                    if (next.has(page.id)) next.delete(page.id);
                    else next.add(page.id);
                    return next;
                  })
                }
              />
            ))}
          </div>
        )}
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'composed-page', title: 'Pages: drawn to the layout (ok, loose, off, drawing into its cells)', Scene: ComposedPageScene };
export default scene;
