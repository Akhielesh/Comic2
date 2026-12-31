// Gallery demo "Redraw your changes" (VIS-2; docs/features/direct.md § The Redraw tray): the Redraw tray and the Change
// card on the synthetic comic the Panel sheet's demo uses — one change waiting (with its free light filter), two
// waiting (Redraw all asks for one Approve), a whole book in a new look (one button for all its pages), a page drawing, a
// landed take (Before/After, Back to the earlier take) and the big-picture words. Taps land on the local copy: a redraw answers at once that nothing is drawn or charged here.

import React, { useMemo } from 'react';
import { cn } from '../../../../lib/utils';
import { MUTED, OVERLINE } from '../../../chat/studioDesign';
import { pageSpecHash, type AssetRef, type Card, type ComicDoc } from '../../../../shared/comic/doc';
import { applyOps } from '../../../../shared/comic/ops';
import { partsOf } from '../../../../shared/comic/parts';
import { directEdit, type DirectChange } from '../../../../shared/comic/direct/ops';
import type { StudioController } from '../../types';
import { directDemoDoc, useDirectDemoStudio } from './DirectGallery';
import { RedrawTray } from './RedrawTray';
import { ChatChangeCard } from './ChatChangeCard';
import { OptionsCard } from '../../conversation/cards/OptionsCard';

export type RedrawDemoState = 'one' | 'many' | 'drawing' | 'take';

const PANELS = [
  { x: 6, y: 6, w: 588, h: 438 },
  { x: 6, y: 456, w: 288, h: 438 },
  { x: 306, y: 456, w: 288, h: 438 }
];

/** A synthetic page drawing (three panels, the after take a shade darker in panel 2): no network, no real art. */
export const demoArt = (asset?: AssetRef | string | null): string | undefined => {
  const path = typeof asset === 'string' ? asset : asset?.path;
  if (!path) return undefined;
  const after = path.includes('after');
  const rects = PANELS.map((b, i) => `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="${i === 1 && after ? '#2b3a67' : '#e9e4d8'}" stroke="#222" stroke-width="6"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 900"><rect width="600" height="900" fill="#fff"/>${rects}<circle cx="${after ? 450 : 420}" cy="660" r="${after ? 90 : 50}" fill="${after ? '#f2d16b' : '#c86b4a'}"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
};

const apply = (doc: ComicDoc, panelId: string, changes: DirectChange[]): ComicDoc => {
  let next = doc;
  for (const change of changes) {
    const edit = directEdit(next, { pageId: next.pages[0].id, panelId }, change);
    if (edit.ok) next = applyOps(next, edit.ops);
  }
  return next;
};

/** The demo comic in each state (the QA scene `redraw-tray` reads the same). */
export const redrawDemoDoc = (state: RedrawDemoState, opts: { kids?: boolean } = {}): ComicDoc => {
  const drawn = directDemoDoc('drawn', opts);
  if (state === 'take') {
    const doc = apply(drawn, 'pn_direct_2', [{ kind: 'shot', shot: 'close_up' }]);
    const page = doc.pages[0];
    const render = {
      ...page.render,
      asset: { path: 'gallery/direct-page-after.svg', source: 'generated' as const, at: 2, w: 600, h: 900 },
      parentPath: 'gallery/direct-page.svg',
      origin: 'edit' as const,
      costUsd: 0.048,
      updatedAt: 2,
      change: { kind: 'direct' as const, panelIds: ['pn_direct_2'], picks: ['shot:close_up'], followed: [{ pick: 'shot:close_up', words: 'close-up', result: 'yes' as const }] },
      history: [{ ...page.render.asset!, ...(page.render.parts ? { parts: page.render.parts } : {}) }]
    };
    const landed = { ...doc, pages: [{ ...page, render }] };
    landed.pages[0].render = { ...render, parts: partsOf(landed, landed.pages[0]), specHash: pageSpecHash(landed, landed.pages[0]) };
    return landed;
  }
  let doc = apply(drawn, 'pn_direct_2', [{ kind: 'shot', shot: 'close_up' }, { kind: 'mood', mood: 'night' }]);
  if (state === 'many') doc = apply(doc, 'pn_direct_3', [{ kind: 'face', castId: 'c_leo', face: 'laughing' }]);
  if (state === 'drawing') doc = { ...doc, pages: doc.pages.map((p) => ({ ...p, render: { ...p.render, status: 'rendering' as const } })) };
  return doc;
};

/** The same comic with `pages` drawn pages, all of them out of date since the book got a new look. */
export const changedBookDemoDoc = (pages = 6): ComicDoc => {
  const drawn = directDemoDoc('drawn');
  const [page] = drawn.pages;
  return {
    ...drawn,
    pages: Array.from({ length: pages }, (_, i) => ({
      ...page,
      id: `pg_direct_${i + 1}`,
      n: i + 1,
      panels: page.panels.map((p) => ({ ...p, id: `${p.id}_${i + 1}`, lines: p.lines.map((l) => ({ ...l, id: `${l.id}_${i + 1}` })) })),
      balloons: [],
      render: { status: 'stale' as const, history: [], asset: page.render.asset }
    }))
  };
};

/** The demo studio with synthetic pictures for the page's takes. */
const useRedrawDemoStudio = (doc: ComicDoc): StudioController => {
  const studio = useDirectDemoStudio(doc);
  // The demo's take "landed while you were here" (the real studio records it from the landing's ops event).
  return useMemo(() => ({ ...studio, urlFor: (asset?: AssetRef | string | null) => demoArt(asset), takeLanded: () => true }) as StudioController, [studio]);
};

const Demo: React.FC<{ title: string; note: string; state: RedrawDemoState | 'book'; kids?: boolean; testId: string }> = ({ title, note, state, kids, testId }) => {
  const initial = useMemo(() => (state === 'book' ? changedBookDemoDoc() : redrawDemoDoc(state, { kids })), [state, kids]);
  const studio = useRedrawDemoStudio(initial);
  return (
    <figure className="m-0 flex min-w-0 flex-col gap-1.5" data-testid={testId}>
      <figcaption className="flex min-w-0 flex-col gap-0.5">
        <span className={OVERLINE}>{title}</span>
        <span className={cn('text-[12px] leading-snug', MUTED)}>{note}</span>
      </figcaption>
      {studio.doc && <RedrawTray studio={studio} doc={studio.doc} byok defaultOpen={state !== 'book'} />}
    </figure>
  );
};

/** VIS-5: "Closer or wider?" as the Director asks it, drawn by the Panel sheet's glyphs (a tap here sends nothing). */
const PICTURE_QUESTION: Extract<Card, { type: 'options' }> = {
  type: 'options',
  id: 'demo_closer_wider',
  question: 'Closer or wider?',
  choices: [
    { id: 'c1', label: 'Closer', consequence: 'Recommended · her face fills the panel', visual: { kind: 'shot', shot: 'close_up', angle: 'low' } },
    { id: 'c2', label: 'Wider', consequence: 'The whole street in view', visual: { kind: 'shot', shot: 'wide' } },
    { id: 'c3', label: 'At night', visual: { kind: 'mood', mood: 'night' } },
    { id: 'c4', label: 'Laughing', visual: { kind: 'face', face: 'laughing' } }
  ]
};

const DirectorDemos: React.FC = () => {
  const initial = useMemo(() => redrawDemoDoc('take'), []);
  const studio = useRedrawDemoStudio(initial);
  const page = studio.doc?.pages[0];
  const card: Extract<Card, { type: 'change' }> | null =
    page?.render.asset?.path && page.render.parentPath && page.render.change?.panelIds?.length
      ? { type: 'change', id: 'demo_change', pageId: page.id, panelIds: page.render.change.panelIds, path: page.render.asset.path, parentPath: page.render.parentPath }
      : null;
  const message = { id: 'demo_msg', role: 'assistant' as const, text: '', at: 0 };
  return (
    <>
      <figure className="m-0 flex min-w-0 flex-col gap-1.5" data-testid="redraw-gallery-question">
        <figcaption className="flex min-w-0 flex-col gap-0.5">
          <span className={OVERLINE}>The Director asks in pictures</span>
          <span className={cn('text-[12px] leading-snug', MUTED)}>A shot, a light, a pose or a face, drawn by the Panel sheet's own pictures.</span>
        </figcaption>
        <OptionsCard card={PICTURE_QUESTION} studio={{ ...studio, send: async () => undefined } as never} />
      </figure>
      {card && (
        <figure className="m-0 flex min-w-0 flex-col gap-1.5" data-testid="redraw-gallery-chat-change">
          <figcaption className="flex min-w-0 flex-col gap-0.5">
            <span className={OVERLINE}>A redraw the Director started, in the chat</span>
            <span className={cn('text-[12px] leading-snug', MUTED)}>"Make panel 2 a close-up at night" lands as this card: keep it, go back for free, or try another.</span>
          </figcaption>
          <ChatChangeCard card={card} message={message} studio={studio} />
        </figure>
      )}
    </>
  );
};

export const RedrawGallery: React.FC = () => (
  <div className="grid min-w-0 gap-5 lg:grid-cols-2" data-testid="redraw-gallery">
    <Demo title="One change waiting" note="Panel 2 became a close-up at night: a free light filter shows the night now; one panel redraw draws it for real." state="one" testId="redraw-gallery-one" />
    <Demo title="Two changes waiting" note="Two panels changed: each is its own small redraw, and Redraw all asks for one Approve first." state="many" testId="redraw-gallery-many" />
    <Demo title="A new look for the whole book" note="Every page changed: one button draws them all, at the price the chat shows. One at a time opens the pages." state="book" testId="redraw-gallery-book" />
    <Demo title="While a page draws" note="Changes wait until the page finishes; nothing here can start a second run." state="drawing" testId="redraw-gallery-drawing" />
    <Demo title="A redraw landed" note="Before and after, side by side (a slider on phones): keep it, go back to the earlier take for free, or try another." state="take" testId="redraw-gallery-take" />
    <Demo title="Big pictures" note="A picture book: the same tray in plain words." state="one" kids testId="redraw-gallery-kids" />
    <DirectorDemos />
  </div>
);

export default RedrawGallery;
