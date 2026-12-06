// Gallery demos (Settings → Gallery → Comic Studio) for "Your drawings lead" (style-from-drawings.md): the Your drawings
// tile before the drawings lead (Draw like these), while they lead (one sent first, one kept, Exactly like mine |
// Inspired by them), and empty; the composer's "Draw my comic like these drawings?" nudge. Each demo is live on a local
// copy of a synthetic comic (the ops apply here, nothing is sent). The "drawings" are SVG doodles made here; never a
// real person's drawing or name.

import React from 'react';
import { createEmptyDoc, type ComicDoc, type RefAsset } from '../../../shared/comic/doc';
import { applyOps, type DocOp } from '../../../shared/comic/ops';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import type { StudioController } from '../types';
import { YourDrawingsTile } from './YourDrawingsTile';
import { StyleNudge } from './StyleNudge';

/** A felt-tip doodle as an SVG data URL: a round creature with a crayon fill, on white paper. */
const doodle = (fill: string, ears: boolean): string =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><rect width="160" height="160" fill="#fff"/>${ears ? '<path d="M52 52 L44 22 L70 44 M108 52 L116 22 L90 44" fill="none" stroke="#1b1b1b" stroke-width="5" stroke-linejoin="round"/>' : ''}<ellipse cx="80" cy="90" rx="44" ry="40" fill="${fill}" stroke="#1b1b1b" stroke-width="5"/><circle cx="66" cy="82" r="5" fill="#1b1b1b"/><circle cx="94" cy="82" r="5" fill="#1b1b1b"/><path d="M68 102 Q80 112 92 102" fill="none" stroke="#1b1b1b" stroke-width="4" stroke-linecap="round"/><path d="M40 138 q10 -8 20 0 t20 0 t20 0 t20 0" fill="none" stroke="#3b7dd8" stroke-width="4" stroke-linecap="round"/></svg>`
  )}`;

const IMAGES: Record<string, string> = {
  'gallery/drawing-1.png': doodle('#f6c344', true),
  'gallery/drawing-2.png': doodle('#e94b3c', false),
  'gallery/drawing-3.png': doodle('#4caf50', true),
  'gallery/inbox-1.png': doodle('#3b7dd8', true),
  'gallery/inbox-2.png': doodle('#f39ac1', false)
};

const drawing = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ path, source: 'upload', at: 1, w: 800, h: 800, photo: false, ...extra });

const comic = (edit: (doc: ComicDoc) => void): ComicDoc => {
  const doc = createEmptyDoc('gallery-drawings', 'The harbour cat', 1);
  edit(doc);
  return doc;
};

const NOT_LEADING = comic((d) => {
  d.style.refs = [drawing('gallery/drawing-1.png'), drawing('gallery/drawing-2.png'), drawing('gallery/drawing-3.png')];
});
const LEADING = comic((d) => {
  d.style.refs = [drawing('gallery/drawing-1.png', { best: true }), drawing('gallery/drawing-2.png'), drawing('gallery/drawing-3.png', { hidden: true })];
  d.style.lead = 'samples';
  d.style.strength = 'exact';
});
const EMPTY = comic(() => undefined);
const SENT = comic((d) => {
  d.refInbox = [drawing('gallery/inbox-1.png'), drawing('gallery/inbox-2.png')];
});

/** A local studio over one synthetic comic: ops apply to the copy here, nothing reaches a server. */
const useGalleryStudio = (initial: ComicDoc): StudioController => {
  const [doc, setDoc] = React.useState(initial);
  return React.useMemo(
    () =>
      ({
        doc,
        caps: { ...DEFAULT_CAPS, styleSamples: true },
        urlFor: (asset?: { path?: string } | string | null) => {
          const path = typeof asset === 'string' ? asset : asset?.path;
          return path ? IMAGES[path] : undefined;
        },
        patch: async (ops: DocOp[]) => setDoc((d) => applyOps(d, ops)),
        act: async () => undefined,
        refresh: async () => undefined,
        uploadRef: async () => ({}),
        undo: () => undefined,
        canUndo: false,
        canRedo: false
      }) as unknown as StudioController,
    [doc]
  );
};

const Demo: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <figure className="m-0 min-w-0">
    <figcaption className="mb-1.5 text-[12px] text-[var(--ds-muted)]">{title}</figcaption>
    {children}
  </figure>
);

const TileDemo: React.FC<{ doc: ComicDoc; variant?: 'hero' | 'compact' }> = ({ doc, variant }) => {
  const studio = useGalleryStudio(doc);
  return <YourDrawingsTile studio={studio} variant={variant} />;
};

const NudgeDemo: React.FC = () => {
  const studio = useGalleryStudio(SENT);
  const [taken, setTaken] = React.useState<string[] | null>(null);
  return (
    <div className="rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-3">
      <StyleNudge studio={studio} photos={[{ path: 'gallery/inbox-1.png' }, { path: 'gallery/inbox-2.png' }]} onTaken={setTaken} />
      {taken && <p className="m-0 text-[12px] text-[var(--ds-muted)]">Moved {taken.length} drawings to Style. They lead the look now.</p>}
    </div>
  );
};

export function StyleSamplesGallery() {
  return (
    <div className="grid min-w-0 gap-5">
      <Demo title="Before they lead: three drawings in Style, Draw like these.">
        <TileDemo doc={NOT_LEADING} variant="hero" />
      </Demo>
      <Demo title="Leading: one sent first, one kept and not sent, Exactly like mine or Inspired by them.">
        <TileDemo doc={LEADING} variant="hero" />
      </Demo>
      <Demo title="Compact (the Style panel), with no drawings yet.">
        <div className="max-w-[24rem]">
          <TileDemo doc={EMPTY} />
        </div>
      </Demo>
      <Demo title="The composer, after two drawings were sent.">
        <NudgeDemo />
      </Demo>
    </div>
  );
}

export default StyleSamplesGallery;
