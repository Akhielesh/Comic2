// QA scene `effects` (fn-effects; the scene contract is in qa/app/index.tsx): Effects and sound words
// (docs/features/pro-edit.md § Effects for everyone). A drawn page of a synthetic comic (rain in panel 1, WHOOSH in
// panel 2, hearts in panel 3) drawn by the real page view, with the Effects drawer open on panel 2: a bottom sheet on a
// phone, a side sheet on a touch tablet, a popover on a desktop; twelve tiles, each the page's own drawing with the
// effect on it, the sound words and what is already there. A tap lands on the page at once (one free op, recorded in
// window.__qaOps); the new effect is selected and its handles show.
//
//   ?surface=app&scene=effects                the drawer open on panel 2
//                               &state=selected  the drawer shut, panel 1's rain selected with its handles
//
// Over the browser-safe QA controller (components/comicstudio/testing/qaController.ts): nothing reaches the network and
// nothing spends. Synthetic comic only.

import React, { useEffect, useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import type { ComicDoc } from '../../../shared/comic/doc';
import { ComicPageView } from '../../../components/comicstudio/board/ComicPageView';
import { EffectsButton } from '../../../components/comicstudio/board/EffectsEntry';
import { EFFECTS_DEMO_ART, effectsDemoDoc } from '../../../components/comicstudio/editor/assets/EffectsGallery';
import { OverlayHandles } from '../../../components/comicstudio/editor/stage/OverlayHandles';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import type { StudioController } from '../../../components/comicstudio/types';
import type { QaAppScene } from '../index';

export type EffectsSceneState = 'open' | 'selected';

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

function EffectsScene() {
  const state = useMemo(() => param<EffectsSceneState>('state', ['open', 'selected'], 'open'), []);
  const [init] = useState<QaSceneInit>(() => ({ doc: effectsDemoDoc({ seeded: true }), tab: 'pages' }));
  const base = useQaController(init);
  // The demo page's drawing is an inline picture (no file): every other path resolves as the controller does.
  const studio = useMemo<StudioController>(
    () => ({ ...base, urlFor: (asset, opts) => ((typeof asset === 'string' ? asset : asset?.path) === 'gallery/effects-page.svg' ? EFFECTS_DEMO_ART : base.urlFor(asset, opts)) }),
    [base]
  );
  const [preview, setPreview] = useState<ComicDoc | null>(null);
  const doc = studio.doc;
  const page = doc?.pages[0];
  // `state=selected`: panel 1's rain selected once, its handles on the page.
  const { setSelection } = studio;
  useEffect(() => {
    if (state === 'selected') setSelection({ pageId: 'pg_fx_1', lineIds: [], layerIds: ['ly_fx_rain'], surface: 'page_editor' });
  }, [state, setSelection]);
  const layerId = studio.selection?.pageId === page?.id ? studio.selection?.layerIds?.[0] : undefined;
  const shown = preview ?? doc;
  const shownPage = shown?.pages[0];
  return (
    <main aria-labelledby="effects-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-3 px-4 pb-8 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Comic Studio · Page editor</p>
        <h1 id="effects-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          Effects and sound words
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>Tap a tile to put it in the panel. Free, with one Undo; nothing is redrawn.</p>
        {doc && page && shown && shownPage && (
          <figure className="m-0 flex w-full min-w-0 max-w-[420px] flex-col gap-2">
            <ComicPageView
              doc={shown}
              page={shownPage}
              imageUrl={EFFECTS_DEMO_ART}
              urlForPath={(path, widthPx) => studio.urlFor(path, widthPx ? { width: widthPx } : undefined)}
              alt={`Page ${page.n}`}
              loading="eager"
              develop={false}
              guides
              className="overflow-visible"
            >
              {layerId && (
                <OverlayHandles
                  doc={doc}
                  page={page}
                  layerId={layerId}
                  onPreview={setPreview}
                  onCommit={(ops, label) => void studio.patch(ops, { undo: true, label })}
                  onRemove={(id, name) => {
                    void studio.patch([{ op: 'layer', pageId: page.id, id, patch: null }], { undo: true, label: `Remove ${name.toLowerCase()}` });
                    studio.setSelection(null);
                  }}
                  onDone={() => studio.setSelection(null)}
                />
              )}
            </ComicPageView>
            <figcaption className="flex min-w-0 items-center justify-between gap-2">
              <span className={cn('text-[12px]', MUTED)}>Page {page.n}</span>
              {/* The editor's own Effects button (it opens the drawer on panel 2 here). */}
              <EffectsButton studio={studio} page={page} panelId="pn_fx_2" defaultOpen={state === 'open'} />
            </figcaption>
          </figure>
        )}
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'effects', title: 'Page editor: effects and sound words (the drawer, live previews, handles)', Scene: EffectsScene };
export default scene;
