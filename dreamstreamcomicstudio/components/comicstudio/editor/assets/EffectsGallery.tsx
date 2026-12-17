// Gallery demo "Effects and sound words" (fn-effects; docs/features/pro-edit.md § Effects for everyone): the Effects
// picker on a drawn page of a synthetic comic, every tile previewed on the page's own drawing, the sound words in the
// base SFX faces and what is already in the panel; beside it the page with what was added. A tap lands on the local copy
// (nothing reaches a server, nothing spends). The QA scene `effects` and the tests read the same synthetic comic.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../../lib/utils';
import { MUTED, RADIUS_CONTROL } from '../../../chat/studioDesign';
import { createEmptyDoc, emptyRender, type ComicDoc, type Page } from '../../../../shared/comic/doc';
import { applyOps, type DocOp } from '../../../../shared/comic/ops';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities';
import { effectTileOps, soundWordOps } from '../../../../shared/comic/assets/effects';
import { composeScene } from '../../compose/pageNodes';
import { ComposeLayer } from '../../compose/ComposeLayer';
import type { StudioController, StudioSelection } from '../../types';
import { EffectsPicker } from './EffectsPicker';

/** The demo page's drawing: a synthetic night street in three panels (an inline SVG, no file). */
export const EFFECTS_DEMO_ART =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 900"><rect width="600" height="900" fill="#f7f3ea"/>` +
      `<rect x="12" y="12" width="576" height="290" fill="#2c3e64"/><circle cx="470" cy="80" r="34" fill="#f3e2a0"/><rect x="40" y="200" width="120" height="102" fill="#1b2540"/><rect x="200" y="160" width="90" height="142" fill="#22305a"/><rect x="330" y="190" width="200" height="112" fill="#1b2540"/>` +
      `<rect x="12" y="314" width="282" height="574" fill="#c9d6e8"/><circle cx="153" cy="520" r="62" fill="#e8b48f"/><rect x="98" y="590" width="110" height="200" rx="30" fill="#4f6fb0"/>` +
      `<rect x="306" y="314" width="282" height="574" fill="#f0d6c4"/><circle cx="447" cy="520" r="62" fill="#e0a37c"/><rect x="392" y="590" width="110" height="200" rx="30" fill="#b5523b"/>` +
      `</svg>`
  );

/** A synthetic drawn page: one wide panel over two, overlay lettering; with rain in panel 1 and hearts in panel 3. */
export const effectsDemoDoc = (opts: { seeded?: boolean } = {}): ComicDoc => {
  const doc = createEmptyDoc('proj_effects_demo', 'Night Market', 1_700_000_000_000);
  doc.format = { ...doc.format, lettering: 'overlay', pageAspect: '2:3' };
  const page: Page = {
    id: 'pg_fx_1',
    n: 1,
    summary: 'The rain starts as the two friends meet.',
    layout: 'Row 1: one wide establishing panel. Row 2: two equal panels side by side.',
    panels: [
      { id: 'pn_fx_1', n: 1, size: 'wide', shot: 'establishing', action: 'The street at night.', castIds: [], lines: [] },
      { id: 'pn_fx_2', n: 2, size: 'medium', shot: 'medium', action: 'Ada looks up.', castIds: [], lines: [] },
      { id: 'pn_fx_3', n: 3, size: 'medium', shot: 'medium', action: 'Ben grins.', castIds: [], lines: [] }
    ],
    render: { ...emptyRender(), status: 'ready', asset: { path: 'gallery/effects-page.svg', source: 'generated', at: 1, w: 600, h: 900 } },
    balloons: []
  };
  doc.pages = [page];
  if (!opts.seeded) return doc;
  const ops: DocOp[] = [];
  const add = (r: ReturnType<typeof effectTileOps>) => {
    if (r.ok) ops.push(...r.ops);
  };
  add(effectTileOps(doc, page, 'rain', { panelId: 'pn_fx_1' }, { id: 'ly_fx_rain' }));
  add(effectTileOps(doc, page, 'hearts', { panelId: 'pn_fx_3' }, { id: 'ly_fx_hearts' }));
  const word = soundWordOps(doc, page, 'pn_fx_2', 'WHOOSH', 'skewed', { id: 'ln_fx_whoosh' });
  if (word.ok) ops.push(...word.ops);
  return applyOps(doc, ops);
};

/** A local studio over one synthetic comic: ops apply to the copy here; nothing reaches a server. */
export const useEffectsDemoStudio = (initial: ComicDoc, onOps?: (ops: DocOp[]) => void): StudioController => {
  const [doc, setDoc] = useState(initial);
  const [selection, setSelection] = useState<StudioSelection | null>(null);
  return useMemo(
    () =>
      ({
        doc,
        caps: DEFAULT_CAPS,
        selection,
        setSelection,
        urlFor: (asset?: { path?: string } | string | null) => {
          const path = typeof asset === 'string' ? asset : asset?.path;
          return path === 'gallery/effects-page.svg' ? EFFECTS_DEMO_ART : undefined;
        },
        patch: async (ops: DocOp[]) => {
          onOps?.(ops);
          setDoc((d) => applyOps(d, ops));
        },
        act: async () => undefined,
        refresh: async () => undefined,
        runClientAction: () => undefined,
        openPage: () => undefined,
        setTab: () => undefined,
        uploadRef: async () => ({}),
        undo: () => undefined,
        canUndo: false,
        canRedo: false
      }) as unknown as StudioController,
    [doc, selection, onOps]
  );
};

/** The page as it is now, its effects composed over the drawing (the same tree every renderer draws). */
export const EffectsDemoPage: React.FC<{ doc: ComicDoc; page: Page; className?: string }> = ({ doc, page, className }) => {
  const scene = useMemo(() => composeScene(doc, page, { resolve: { rasterUrl: EFFECTS_DEMO_ART } }), [doc, page]);
  return (
    <div className={cn('relative w-full overflow-hidden', RADIUS_CONTROL, className)} style={{ aspectRatio: '2 / 3' }} data-testid="effects-demo-page">
      <img src={EFFECTS_DEMO_ART} alt={`Page ${page.n} with its effects`} className="absolute inset-0 h-full w-full object-fill" />
      <ComposeLayer scene={scene} />
    </div>
  );
};

const PickerDemo: React.FC = () => {
  const studio = useEffectsDemoStudio(effectsDemoDoc({ seeded: true }));
  const doc = studio.doc!;
  const page = doc.pages[0];
  return (
    <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,220px)]">
      <EffectsPicker studio={studio} doc={doc} page={page} panelId="pn_fx_1" testId="effects-gallery-picker" />
      <figure className="m-0 min-w-0">
        <EffectsDemoPage doc={doc} page={page} />
        <figcaption className={cn('mt-1.5 text-[12px]', MUTED)}>The page: rain in panel 1, WHOOSH in panel 2, hearts in panel 3. A tap adds to it here.</figcaption>
      </figure>
    </div>
  );
};

export const EffectsGallery: React.FC = () => (
  <div className="flex min-w-0 flex-col gap-4" data-testid="effects-gallery">
    <PickerDemo />
  </div>
);

export default EffectsGallery;
