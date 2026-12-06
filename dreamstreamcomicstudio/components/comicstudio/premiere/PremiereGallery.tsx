// Gallery demo "The finish line" (Settings → Gallery → Comic Studio; docs/features/comic-reader.md § Premiere and
// docs/features/settled-cards.md § While it draws): the "While it draws" card for a grown-up (title ideas, the free book
// pages, the inside cover, the page turn) and for a young creator (who the book is for, three short title picks); the
// Meet the cast page drawn from the cast's sheets; "Your comic is ready" as a still frame; and the owner's End card
// after the premiere, on an own key (dollars), on DreamStream's allowance (a share of the usage, never dollars) and for
// a young creator (Read it again · Read to me · Make another: no Library, no price).
// Synthetic only: an invented comic drawn here as inline pictures; a pick changes the demo's own copy of the comic
// (with Undo); nothing reaches the server and nothing spends (Make a cover does nothing here, at the built-in prices).

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import { createEmptyDoc, emptyRender, normalizeDoc, type AssetRef, type Character, type ComicDoc, type FinishingCard as FinishingCardData, type RenderState } from '../../../shared/comic/doc';
import { applyOps, type DocOp } from '../../../shared/comic/ops';
import { OVERLINE, RADIUS_PANEL } from '../../chat/studioDesign';
import { EndCard } from '../immersive/EndCard';
import { FinishingCardBody } from '../timeline/FinishingCard';
import { PlateView } from '../timeline/PlateView';
import type { StudioController } from '../types';
import { OwnerPremiereSteps } from './OwnerPremiereSteps';
import { PremiereLayer } from './PremiereLayer';

// ── The invented comic's pictures (inline SVG, nothing fetched) ─────────────────────────────────────────────────────

const svg = (w: number, h: number, body: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${body}</svg>`)}`;

/** One figure of a model sheet: a round head on a body, seen from the front (0), three-quarter (1) or side (2). */
const figure = (x: number, fill: string, ears: boolean, view: number) =>
  `<g transform="translate(${x} 0)">` +
  `<ellipse cx="0" cy="720" rx="${150 - view * 30}" ry="230" fill="${fill}"/>` +
  `<circle cx="${view * 20}" cy="360" r="120" fill="${fill}"/>` +
  (ears ? `<path d="M-90 290 L-60 170 L-20 260 Z M20 260 L60 170 L90 290 Z" fill="${fill}"/>` : '') +
  `<circle cx="${-35 + view * 30}" cy="350" r="12" fill="black"/>` +
  (view < 2 ? `<circle cx="${35 + view * 30}" cy="350" r="12" fill="black"/>` : '') +
  `</g>`;

/** A landscape model sheet: the same character three times, left to right (the cast page shows the front view). */
const sheet = (fill: string, ears: boolean) => svg(1536, 1024, `<rect width="1536" height="1024" fill="ivory"/>${[256, 768, 1280].map((x, i) => figure(x, fill, ears, i)).join('')}`);

const COVER_ART = svg(
  768,
  1024,
  '<rect width="768" height="1024" fill="midnightblue"/><circle cx="590" cy="190" r="90" fill="lemonchiffon"/>' +
    '<path d="M0 820 Q384 700 768 820 L768 1024 L0 1024 Z" fill="darkslategray"/>' +
    '<circle cx="470" cy="610" r="70" fill="gold" opacity="0.35"/><circle cx="470" cy="610" r="34" fill="gold"/>' +
    '<path d="M250 820 Q240 640 330 600 L360 520 L390 600 Q440 640 420 820 Z" fill="darkorange"/>'
);

const PAGE_ART = (sky: string) =>
  svg(
    768,
    1152,
    `<rect width="768" height="1152" fill="white"/><rect x="32" y="32" width="704" height="520" fill="${sky}"/>` +
      '<rect x="32" y="584" width="336" height="536" fill="lightsteelblue"/><rect x="400" y="584" width="336" height="536" fill="wheat"/>' +
      '<circle cx="200" cy="420" r="60" fill="darkorange"/><circle cx="560" cy="840" r="44" fill="gold"/>'
  );

const ART: Record<string, string> = {
  'gallery/premiere/cover.svg': COVER_ART,
  'gallery/premiere/page-1.svg': PAGE_ART('slateblue'),
  'gallery/premiere/page-2.svg': PAGE_ART('midnightblue'),
  'gallery/premiere/pip.svg': sheet('darkorange', true),
  'gallery/premiere/juno.svg': sheet('steelblue', false),
  'gallery/premiere/moth.svg': sheet('rosybrown', true)
};

const urlOf = (path: string | undefined): string | undefined => (path ? ART[path] : undefined);
const urlFor = (asset?: AssetRef | string | null): string | undefined => urlOf(typeof asset === 'string' ? asset : asset?.path ?? undefined);

const drawn = (path: string, w: number, h: number): RenderState => ({ status: 'ready', history: [], asset: { path, w, h, source: 'generated', at: 0 } });

const member = (id: string, name: string, tier: Character['tier'], kind: Character['kind'], path: string): Character => ({
  id,
  name,
  tier,
  ...(kind ? { kind } : {}),
  look: { summary: name },
  refs: [],
  sheet: drawn(path, 1536, 1024)
});

/** An invented two-page comic, every page drawn: a fox with a lantern on the night of the lantern walk. */
export const premiereGalleryDoc = (opts: { cover?: boolean } = {}): ComicDoc => {
  const doc = createEmptyDoc('gallery_premiere', 'The Lantern Fox', 0);
  return normalizeDoc({
    ...doc,
    brief: { ...doc.brief, logline: 'A small fox lights the way home on the night of the lantern walk.' },
    cover: { ...doc.cover, render: opts.cover === false ? emptyRender() : drawn('gallery/premiere/cover.svg', 768, 1024) },
    cast: [
      member('gl_pm_pip', 'Pip', 'lead', 'animal', 'gallery/premiere/pip.svg'),
      member('gl_pm_juno', 'Juno', 'support', undefined, 'gallery/premiere/juno.svg'),
      member('gl_pm_moth', 'Moth', 'support', 'animal', 'gallery/premiere/moth.svg')
    ],
    pages: [1, 2].map((n) => ({
      id: `gl_pm_pg${n}`,
      n,
      summary: n === 1 ? 'Pip finds a lantern' : 'Pip leads everyone home',
      layout: 'Row 1: one wide panel. Row 2: two panels.',
      panels: [{ id: `gl_pm_p${n}`, n: 1, size: 'wide' as const, shot: 'wide' as const, action: 'Pip holds up the lantern', castIds: ['gl_pm_pip'], lines: [] }],
      render: drawn(`gallery/premiere/page-${n}.svg`, 768, 1152),
      balloons: []
    }))
  });
};

/** The "While it draws" card as the Director leaves it: three title ideas and a blurb for the back cover. */
export const PREMIERE_GALLERY_CARD: FinishingCardData = {
  type: 'finishing',
  id: 'gl_pm_finishing',
  titles: ['Pip and the Night Lights', 'Lantern Night', 'The Fox Who Glowed'],
  blurb: 'One small fox, one borrowed lantern, and the longest night of the year.'
};

type Who = 'own-key' | 'allowance' | 'young';

const capsFor = (who: Who): StudioCaps =>
  who === 'allowance'
    ? { ...DEFAULT_CAPS, usage: { governed: true, pctLeft: 62, exhausted: false, pctPerStandardPage: 2 } }
    : who === 'young'
      ? { ...DEFAULT_CAPS, youngCreator: true }
      : { ...DEFAULT_CAPS, byok: true };

/** A fake studio over the demo's own copy of the comic: a pick applies here (with Undo); nothing else is sent. */
const useDemoStudio = (initial: () => ComicDoc, who: Who): StudioController => {
  const [doc, setDoc] = useState(initial);
  return useMemo(
    () =>
      ({
        doc,
        caps: capsFor(who),
        byok: who === 'own-key',
        busy: false,
        canUndo: false,
        undoLabel: null,
        undo: () => undefined,
        patch: async (ops: DocOp[]) => setDoc((d) => applyOps(d, ops, Date.now())),
        act: async () => ({ ok: true }),
        send: async () => undefined,
        runClientAction: () => undefined,
        urlFor
      }) as unknown as StudioController,
    [doc, who]
  );
};

const Figure: React.FC<{ caption: string; children: React.ReactNode; className?: string; slot?: string }> = ({ caption, children, className, slot }) => (
  <figure className={cn('m-0 min-w-0 space-y-2 border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-3', RADIUS_PANEL, className)} data-premiere-demo={slot}>
    <figcaption className={OVERLINE}>{caption}</figcaption>
    {children}
  </figure>
);

const noop = () => undefined;

const FinishingDemo: React.FC<{ kids: boolean }> = ({ kids }) => {
  const studio = useDemoStudio(premiereGalleryDoc, kids ? 'young' : 'own-key');
  return <FinishingCardBody card={PREMIERE_GALLERY_CARD} doc={studio.doc as ComicDoc} studio={studio} kids={kids} />;
};

/** The owner's End card after the premiere, on the reader's paper (its own token set rides on [data-reader-root]). */
const EndDemo: React.FC<{ who: Who }> = ({ who }) => {
  const studio = useDemoStudio(() => premiereGalleryDoc({ cover: false }), who);
  const doc = studio.doc as ComicDoc;
  return (
    <div className="relative h-[340px] min-w-0 overflow-hidden bg-[var(--ds-reader-paper-back)]" data-reader-root="" data-reader-room="night">
      <EndCard
        doc={doc}
        active={false}
        chapters={[]}
        dense
        onReadAgain={noop}
        ownerSteps={
          <OwnerPremiereSteps
            studio={studio}
            doc={doc}
            kids={who === 'young'}
            {...(who === 'young' ? { voice: 'young' as const } : {})}
            readAgain={noop}
            onShare={noop}
            onPublish={noop}
            onReadToMe={who === 'young' ? noop : undefined}
            onLeave={noop}
            fixedPrices
          />
        }
      />
    </div>
  );
};

export const PremiereGallery: React.FC = () => {
  const finished = useMemo(() => premiereGalleryDoc(), []);
  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="premiere-gallery">
      <div className="grid min-w-0 gap-3 lg:grid-cols-2">
        <Figure caption="While it draws · grown-ups" slot="finishing">
          <FinishingDemo kids={false} />
        </Figure>
        <Figure caption="While it draws · a young creator" slot="finishing-kids">
          <FinishingDemo kids />
        </Figure>
      </div>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <Figure caption="Meet the cast · free, made by software" slot="cast-page">
          <div className="mx-auto w-full max-w-[280px] overflow-hidden border border-[var(--ds-hairline)]">
            <PlateView doc={finished} kind="cast" urlFor={urlOf} />
          </div>
        </Figure>
        <Figure caption="Your comic is ready · once per comic" slot="premiere">
          <div className="min-w-0 overflow-hidden">
            <PremiereLayer doc={finished} urlFor={urlFor} onRead={noop} onClose={noop} inline />
          </div>
        </Figure>
      </div>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Figure caption="The End · own key" slot="end-own-key">
          <EndDemo who="own-key" />
        </Figure>
        <Figure caption="The End · allowance" slot="end-allowance">
          <EndDemo who="allowance" />
        </Figure>
        <Figure caption="The End · a young creator" slot="end-young">
          <EndDemo who="young" />
        </Figure>
      </div>
    </div>
  );
};

export default PremiereGallery;
