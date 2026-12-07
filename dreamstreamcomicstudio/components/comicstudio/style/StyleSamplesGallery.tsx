// Gallery demos (Settings → Gallery → Comic Studio) for "Your drawings lead" (style-from-drawings.md): the Your drawings
// tile before the drawings lead (Draw like these), while they lead (one sent first, one kept, Exactly like mine |
// Inspired by them), and empty; the composer's "Draw my comic like these drawings?" nudge; and the Look card ("What I
// learned from your drawings") in each state: measured with [Read my drawings · ≈X], studying, read (chips, steps, the
// crop it was seen in), the kids card, stale, failed, two styles, few drawings, published art and a photo to leave out.
// Each demo is live on a local copy of a synthetic comic (the ops apply here, nothing is sent; Read only shows the
// studying state). The "drawings" are SVG doodles made here and the traits are made-up words; never a real person's
// drawing or name.

import React from 'react';
import { createEmptyDoc, type ComicDoc, type RefAsset, type StyleProfile, type StyleTrait } from '../../../shared/comic/doc';
import { applyOps, type DocOp, type StudioAction } from '../../../shared/comic/ops';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import { STYLE_MEASURES } from '../../../shared/comic/style/fingerprint';
import { handSamplesOf, profileKeyOf } from '../../../shared/comic/style/sampleSet';
import type { StudioController } from '../types';
import { LookCard } from './LookCard';
import { YourDrawingsTile } from './YourDrawingsTile';
import { StyleNudge } from './StyleNudge';

/** A felt-tip doodle as an SVG data URL: a round creature with a crayon fill, on white paper. */
export const doodle = (fill: string, ears: boolean): string =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><rect width="160" height="160" fill="#fff"/>${ears ? '<path d="M52 52 L44 22 L70 44 M108 52 L116 22 L90 44" fill="none" stroke="#1b1b1b" stroke-width="5" stroke-linejoin="round"/>' : ''}<ellipse cx="80" cy="90" rx="44" ry="40" fill="${fill}" stroke="#1b1b1b" stroke-width="5"/><circle cx="66" cy="82" r="5" fill="#1b1b1b"/><circle cx="94" cy="82" r="5" fill="#1b1b1b"/><path d="M68 102 Q80 112 92 102" fill="none" stroke="#1b1b1b" stroke-width="4" stroke-linecap="round"/><path d="M40 138 q10 -8 20 0 t20 0 t20 0 t20 0" fill="none" stroke="#3b7dd8" stroke-width="4" stroke-linecap="round"/></svg>`
  )}`;

export const IMAGES: Record<string, string> = {
  'gallery/drawing-1.png': doodle('#f6c344', true),
  'gallery/drawing-2.png': doodle('#e94b3c', false),
  'gallery/drawing-3.png': doodle('#4caf50', true),
  'gallery/drawing-4.png': doodle('#9c6ade', false),
  'gallery/inbox-1.png': doodle('#3b7dd8', true),
  'gallery/inbox-2.png': doodle('#f39ac1', false)
};

export const drawing = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ path, source: 'upload', at: 1, w: 800, h: 800, photo: false, ...extra });

export const comic = (edit: (doc: ComicDoc) => void): ComicDoc => {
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

// ── The Look card's comics: made-up traits on the doodles above ─────────────────────────────────

const trait = (id: string, axis: StyleTrait['axis'], value: string, alts: string[], extra: Partial<StyleTrait> = {}): StyleTrait => ({ id, axis, value, alts, conf: 0.8, ...extra });

/** The profile of the comic's drawings as they are now: measured, or read with made-up words. */
export const profileOf = (doc: ComicDoc, extra: Partial<StyleProfile> = {}, readOf?: readonly RefAsset[]): StyleProfile => {
  const hand = handSamplesOf(doc);
  const key = profileKeyOf(hand);
  const centre = Object.fromEntries(STYLE_MEASURES.map((k) => [k, 0.4])) as StyleProfile['centre'];
  const bands = Object.fromEntries(STYLE_MEASURES.map((k) => [k, [0.3, 0.5]])) as StyleProfile['bands'];
  return {
    v: 1,
    key,
    status: 'measured',
    at: 1,
    samples: hand.map((r) => r.path),
    bands,
    centre,
    palette: ['#f6c344', '#e94b3c', '#4caf50', '#1b1b1b'],
    ...(readOf ? { readKey: profileKeyOf(readOf) } : {}),
    ...extra
  };
};

export const READ: Partial<StyleProfile> = {
  status: 'read',
  readAt: 2,
  medium: 'marker_crayon',
  finish: 'naive',
  colour: 'full',
  traits: [
    trait('t_lines', 'lines', 'thick wobbly marker outlines', ['thin neat outlines', 'no outlines'], { evidence: { sample: 'gallery/drawing-1.png', box: [250, 120, 750, 620] } }),
    trait('t_colour', 'colour', 'bright flat fills that go over the lines', ['soft pastel fills'], { evidence: { sample: 'gallery/drawing-2.png', box: [200, 300, 800, 850] } }),
    trait('t_faces', 'faces', 'dot eyes and a wide curve smile', ['big round eyes'], { evidence: { sample: 'gallery/drawing-3.png', box: [350, 420, 650, 720] } }),
    trait('t_space', 'space', 'lots of white paper around each figure', ['busy full backgrounds'])
  ],
  never: ['shading', 'gradients', 'outlines in colour']
};

const lookComic = (refs: RefAsset[], profile: (doc: ComicDoc) => StyleProfile | undefined): ComicDoc =>
  comic((d) => {
    d.style.refs = refs;
    d.style.lead = 'samples';
    d.style.strength = 'exact';
    d.style.profile = profile(d);
  });

export const THREE_DRAWINGS = [drawing('gallery/drawing-1.png'), drawing('gallery/drawing-2.png'), drawing('gallery/drawing-3.png')];
const withRead = (extra: Partial<StyleProfile> = {}) => (d: ComicDoc) => profileOf(d, { ...READ, ...extra }, handSamplesOf(d));

const LOOK_MEASURED = lookComic(THREE_DRAWINGS, (d) => profileOf(d));
const LOOK_STUDYING = lookComic(THREE_DRAWINGS, (d) => profileOf(d, { status: 'reading' }));
const LOOK_READ = lookComic(THREE_DRAWINGS, withRead());
const LOOK_STALE = lookComic([...THREE_DRAWINGS, drawing('gallery/drawing-4.png')], (d) => profileOf(d, READ, THREE_DRAWINGS));
const LOOK_FAILED = lookComic(THREE_DRAWINGS, (d) => profileOf(d, { status: 'failed' }));
const LOOK_MIXED = lookComic(
  [...THREE_DRAWINGS, drawing('gallery/drawing-4.png')],
  withRead({ groups: [['gallery/drawing-1.png', 'gallery/drawing-3.png'], ['gallery/drawing-2.png', 'gallery/drawing-4.png']] })
);
const LOOK_THIN = lookComic([drawing('gallery/drawing-1.png'), drawing('gallery/drawing-2.png')], withRead({ name: 'Sunday markers' }));
const LOOK_PUBLISHED = lookComic(THREE_DRAWINGS, withRead({ published: true }));
const LOOK_BLOCKED = lookComic(THREE_DRAWINGS, withRead({ notDrawings: ['gallery/drawing-3.png'] }));

export type Who = 'allowance' | 'own-key';

/**
 * A local studio over one synthetic comic: ops apply to the copy here, nothing reaches a server. On the allowance the
 * prices read as a share of the usage; on an own key, in dollars. Read my drawings only shows the studying state; a
 * caller's `onAct` plays any other action on the copy (the Same hand demos).
 */
export const useGalleryStudio = (
  initial: ComicDoc,
  who: Who = 'allowance',
  onAct?: (doc: ComicDoc, action: StudioAction) => ComicDoc,
  images: Readonly<Record<string, string>> = IMAGES
): StudioController => {
  const [doc, setDoc] = React.useState(initial);
  return React.useMemo(() => {
    const caps: StudioCaps =
      who === 'own-key' ? { ...DEFAULT_CAPS, styleSamples: true, byok: true } : { ...DEFAULT_CAPS, styleSamples: true, usage: { governed: true, pctLeft: 62, exhausted: false, pctPerStandardPage: 2 } };
    return {
      doc,
      caps,
      byok: who === 'own-key',
      urlFor: (asset?: { path?: string } | string | null) => {
        const path = typeof asset === 'string' ? asset : asset?.path;
        return path ? images[path] : undefined;
      },
      patch: async (ops: DocOp[]) => setDoc((d) => applyOps(d, ops)),
      act: async (action: StudioAction) => {
        if (action.type === 'read_style') setDoc((d) => (d.style.profile ? { ...d, style: { ...d.style, profile: { ...d.style.profile, status: 'reading' } } } : d));
        else if (onAct) setDoc((d) => onAct(d, action));
        return undefined;
      },
      refresh: async () => undefined,
      runClientAction: () => undefined,
      openPage: () => undefined,
      setTab: () => undefined,
      uploadRef: async () => ({}),
      undo: () => undefined,
      canUndo: false,
      canRedo: false
    } as unknown as StudioController;
  }, [doc, who, onAct, images]);
};

export const Demo: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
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

const LookDemo: React.FC<{ doc: ComicDoc; who?: Who; kids?: boolean; variant?: 'card' | 'panel' }> = ({ doc, who, kids, variant = 'card' }) => {
  const studio = useGalleryStudio(doc, who);
  return (
    <div className="max-w-[30rem]">
      <LookCard variant={variant} studio={studio} kids={kids ?? false} />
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
      <Demo title="The Look card, measured: Read my drawings states its cost (a share of the usage on the allowance).">
        <LookDemo doc={LOOK_MEASURED} />
      </Demo>
      <Demo title="Studying your drawings: a quiet scan on each, and you can leave.">
        <LookDemo doc={LOOK_STUDYING} />
      </Demo>
      <Demo title="What I learned: tap the words, a step either way, say it your way, Not this; free, with Undo.">
        <LookDemo doc={LOOK_READ} />
      </Demo>
      <Demo title="The kids card: Lines, Colours, Faces in big chips and Yes, like that!">
        <LookDemo doc={LOOK_READ} kids />
      </Demo>
      <Demo title="Stale: a drawing was added since the read; Read again (dollars on an own key).">
        <LookDemo doc={LOOK_STALE} who="own-key" />
      </Demo>
      <Demo title="Failed: the measured words stay; Read again.">
        <LookDemo doc={LOOK_FAILED} />
      </Demo>
      <Demo title="Two styles: which should lead? Or mix them.">
        <LookDemo doc={LOOK_MIXED} />
      </Demo>
      <Demo title="Two drawings, named by the person: add one or two more for a closer match.">
        <LookDemo doc={LOOK_THIN} />
      </Demo>
      <Demo title="Published art: followed as inspiration only.">
        <LookDemo doc={LOOK_PUBLISHED} />
      </Demo>
      <Demo title="In the Style panel, with a picture that looks like a photo or writing to leave out.">
        <LookDemo doc={LOOK_BLOCKED} variant="panel" />
      </Demo>
    </div>
  );
}

export default StyleSamplesGallery;
