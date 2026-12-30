// Gallery demos (Settings → Gallery → Comic Studio) for Studio Originals as looks (STY-5; style-from-drawings.md §
// Studio Originals as looks): a Library card's one row of actions, "Start a comic like this" beside "Use this look",
// whose sheet asks where the look goes ([New comic], the person's newest 6 comics, More…) on the screen picked above it
// (a phone at 320, a phone on its side at 852 × 393, a tablet, a desktop) and in either direction; the End card of an
// Original for a signed-in reader; the Look card when only the Original leads (its crops, its words, its palette and
// "From: <title>") and when the person's drawings lead too (each trait says where it comes from and swaps, Mix them,
// Only my drawings); and the Style panel's "Use this look" for the presets with sample art. Each demo is live on a
// local copy of a synthetic comic: nothing is fetched, adopted or sent, and every comic title but the Original's own is
// invented. The Original's pictures are its static thumbnail (public/assets/original-looks), the drawings SVG doodles.

import React, { useMemo, useRef, useState } from 'react';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import { createEmptyDoc, type ComicDoc, type RefAsset, type StyleProfile, type StyleTrait } from '../../../shared/comic/doc';
import { applyOps, type DocOp, type StudioAction } from '../../../shared/comic/ops';
import { ORIGINAL_STYLE_KITS, originalLookOf } from '../../../shared/comic/originalStyles';
import { STYLE_MEASURES } from '../../../shared/comic/style/fingerprint';
import { kitRefsOf } from '../../../shared/comic/style/mix';
import { profileKeyOf } from '../../../shared/comic/style/sampleSet';
import { getStylePreset } from '../../../shared/comic/stylePresets';
import { COMIC_STUDIO_VERSION } from '../../../services/studioDeepLink';
import type { Project } from '../../../types';
import { Button } from '../../ds/Button';
import { Segmented } from '../../ds/Segmented';
import { MUTED, WRAP_TEXT } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { presetOps } from '../board/boardModel';
import { EndCard } from '../immersive/EndCard';
import { LOOK_ACTIONS, lookActionHrefs } from '../library/originalLooks';
import { isSampleLook, sampleThumbnailUrl } from '../library/sampleArt';
import type { FormFactor } from '../mobile/formFactor';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import type { StudioController } from '../types';
import { LookCard } from './LookCard';
import { PresetLookRow } from './PresetLookRow';
import { UseLookSheet } from './UseLookSheet';

// ── The Original and the person's drawings ─────────────────────────────────────────────────────────────────────

const KIT = ORIGINAL_STYLE_KITS['glass-hills'];
const SLUG = 'DSOriginalWest001';

const svg = (body: string): string =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><rect width="160" height="160" fill="#fff"/>${body}</svg>`)}`;
const STROKE = 'stroke="#1b1b1b" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"';
const DOODLES = [
  svg(`<circle cx="80" cy="70" r="36" fill="#f6c344" ${STROKE}/><circle cx="68" cy="64" r="5" fill="#1b1b1b"/><circle cx="92" cy="64" r="5" fill="#1b1b1b"/><path d="M62 84 q18 16 36 0" fill="none" ${STROKE}/>`),
  svg(`<path d="M20 130 Q80 40 140 130Z" fill="#4caf50" ${STROKE}/><circle cx="124" cy="36" r="14" fill="#e94b3c" ${STROKE}/>`),
  svg(`<rect x="40" y="50" width="80" height="70" fill="#3b7dd8" ${STROKE}/><path d="M32 54 L80 20 L128 54" fill="#e94b3c" ${STROKE}/>`)
];

const OWNER = 'demo-owner';
const HERE = 'gallery-looks';
const drawingPath = (i: number) => `u/${OWNER}/p/${HERE}/style/drawing-${i}.png`;
const cropPath = (i: number) => `u/${OWNER}/p/${HERE}/ref/original-${KIT.key}-${i}.webp`;
const presetPath = (id: string) => `u/${OWNER}/p/${HERE}/ref/preset-${id}.webp`;

const MINE: RefAsset[] = DOODLES.map((_, i) => ({ path: drawingPath(i), source: 'upload', at: 1, w: 800, h: 800, photo: false }));
const CROPS: RefAsset[] = KIT.crops.map((c, i) => ({
  path: cropPath(i),
  source: 'upload',
  at: 2,
  w: c.w,
  h: c.h,
  photo: false,
  role: 'inspiration',
  addedBy: 'library',
  caption: c.alt,
  provenance: { kind: 'original', key: KIT.key, title: KIT.title, item: `original:${KIT.key}` }
}));

/** Every picture a demo shows, by path: the drawings, the Original's crops (its one static thumbnail), a preset's sample. */
const pictureFor = (path: string | undefined): string | undefined => {
  if (!path) return undefined;
  const drawing = MINE.findIndex((r) => r.path === path);
  if (drawing >= 0) return DOODLES[drawing];
  if (path.startsWith(`u/${OWNER}/p/${HERE}/ref/original-`)) return KIT.thumb;
  const preset = /\/ref\/preset-([a-z-]+)\.webp$/.exec(path)?.[1];
  return preset && isSampleLook(preset) ? sampleThumbnailUrl(preset) : undefined;
};

const measured = (refs: readonly RefAsset[]): StyleProfile => {
  const centre = Object.fromEntries(STYLE_MEASURES.map((k) => [k, 0.45])) as StyleProfile['centre'];
  const bands = Object.fromEntries(STYLE_MEASURES.map((k) => [k, [0.35, 0.55]])) as StyleProfile['bands'];
  return { v: 1, key: profileKeyOf(refs), status: 'measured', at: 1, samples: refs.map((r) => r.path), bands, centre, palette: ['#f6c344', '#3b7dd8', '#e94b3c'] };
};
const trait = (id: string, axis: StyleTrait['axis'], value: string, alts: string[]): StyleTrait => ({ id, axis, value, alts, conf: 0.8 });
/** The person's drawings, read: their own words for the lines, the colour and the faces (invented). */
const readMine = (): StyleProfile => ({
  ...measured(MINE),
  status: 'read',
  readKey: profileKeyOf(MINE),
  readAt: 2,
  medium: 'marker_crayon',
  finish: 'naive',
  colour: 'full',
  traits: [
    trait('t_lines', 'lines', 'thick wobbly marker outlines', ['thin neat outlines']),
    trait('t_colour', 'colour', 'bright flat fills', ['soft pastel fills']),
    trait('t_faces', 'faces', 'dot eyes and a wide smile', ['big round eyes'])
  ],
  never: ['shading']
});

const baseDoc = (): ComicDoc => {
  const doc = createEmptyDoc(HERE, 'The Lantern Fox', 1);
  doc.brief = { ...doc.brief, title: 'The Lantern Fox', logline: 'A fox carries a lantern across the hills to find the way home.' };
  return doc;
};

/** Start a comic like this: only the Original leads (its crops in Style, its look on the profile), Inspired. */
const kitOnlyDoc = (): ComicDoc => {
  const doc = baseDoc();
  doc.style = { ...doc.style, status: 'drafted', refs: CROPS, lead: 'samples', strength: 'inspired', profile: { ...measured([]), samples: [], original: originalLookOf(KIT) } };
  return doc;
};

/** The person's drawings (read) lead with the Original: the card asks once whether to mix them. */
const mixedDoc = (): ComicDoc => {
  const doc = baseDoc();
  doc.style = { ...doc.style, status: 'drafted', refs: [...MINE, ...CROPS], lead: 'samples', strength: 'exact', profile: { ...readMine(), original: originalLookOf(KIT) } };
  return doc;
};

/** No drawings, no Library look: the Style panel's presets with sample art offer "Use this look". */
const presetDoc = (): ComicDoc => {
  const doc = baseDoc();
  const heroic = getStylePreset('modern-heroic')!;
  return applyOps(doc, presetOps(doc, heroic));
};

// ── A local studio over one synthetic comic ─────────────────────────────────────────────────────────────────────

/** As the server's measure does after a patch: with the Original's crops gone, its look leaves the profile too. */
const settled = (doc: ComicDoc): ComicDoc => {
  const profile = doc.style.profile;
  if (!profile?.original || kitRefsOf(doc).length) return doc;
  const { original: _gone, ...rest } = profile;
  return { ...doc, style: { ...doc.style, profile: rest } };
};

const OUTCOME = { gated: false, aborted: false, retryable: false };

/**
 * Ops apply to the copy here. library_use `original:<key>` puts the Original's look back as it was (the Undo of "Only my
 * drawings"); `preset:<id>` sets the preset's words with its sample picture leading at Inspired. Nothing is sent.
 */
const useLocalStudio = (initial: () => ComicDoc, caps: StudioCaps): StudioController => {
  const [doc, setDoc] = useState(initial);
  const first = useRef(initial);
  const live = useRef(doc);
  live.current = doc;
  return useMemo(() => {
    const libraryUse = (itemId: string): { ok: boolean; error?: string } => {
      if (itemId.startsWith('original:')) {
        setDoc(first.current());
        return { ok: true };
      }
      const presetId = itemId.startsWith('preset:') ? itemId.slice('preset:'.length) : '';
      const preset = presetId ? getStylePreset(presetId) : undefined;
      if (!preset) return { ok: false, error: "I can't find that look." };
      const d = live.current;
      const ops: DocOp[] = [
        ...presetOps(d, preset).filter((op) => op.op !== 'style_lead'),
        ...(d.style.refs ?? []).filter((r) => r.provenance?.kind === 'preset' || r.provenance?.kind === 'original').map((r): DocOp => ({ op: 'ref_remove', owner: { kind: 'style' }, path: r.path })),
        {
          op: 'ref_add',
          owner: { kind: 'style' },
          ref: { path: presetPath(preset.id), source: 'upload', at: 3, w: 640, h: 640, photo: false, role: 'inspiration', addedBy: 'library', provenance: { kind: 'preset', presetId: preset.id, item: itemId } }
        } as DocOp,
        { op: 'style_lead', lead: 'samples', strength: 'inspired' }
      ];
      setDoc(applyOps(d, ops));
      return { ok: true };
    };
    return {
      doc,
      caps,
      byok: true,
      urlFor: (a?: { path?: string } | string | null) => pictureFor(typeof a === 'string' ? a : a?.path),
      isUnsignable: () => false,
      patch: async (ops: DocOp[]) => setDoc((d) => settled(applyOps(d, ops))),
      act: async (action: StudioAction) => (action.type === 'library_use' ? { ...OUTCOME, ...libraryUse(action.itemId) } : { ...OUTCOME, ok: true }),
      send: async () => undefined,
      setTab: () => undefined,
      refresh: async () => undefined,
      uploadRef: async () => ({}),
      undo: () => undefined,
      canUndo: false,
      canRedo: false
    } as unknown as StudioController;
  }, [doc, caps]);
};

const SAMPLES_ON: StudioCaps = { ...DEFAULT_CAPS, styleSamples: true };
const PRESET_BOARD_ON: StudioCaps = { ...SAMPLES_ON, presetBoard: true };

// ── Demos ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The person's comics, newest first (invented): eight, so the sheet shows six and More…. */
const MY_COMICS: Project[] = ['Sky Lanterns', 'Rooftop Kites', 'The Paper Boat', 'Moth and Moon', 'Pip Goes North', 'Tea for Ten', 'The Quiet Lighthouse', 'Snail Mail'].map(
  (name, i) => ({ id: `gallery-comic-${i + 1}`, name, createdAt: 1, updatedAt: 100 - i, state: { studioVersion: COMIC_STUDIO_VERSION } }) as unknown as Project
);

const SCREENS = {
  phone: { label: 'Phone 320', ff: formFactorFor({ w: 320, h: 640, coarse: true }), width: 'max-w-[320px]', words: 'a phone at 320: a bottom sheet with 56 px rows' },
  sideways: { label: 'Sideways', ff: formFactorFor({ w: 852, h: 393, coarse: true }), width: 'max-w-[852px]', words: 'a phone on its side (852 × 393): a bottom sheet in two columns' },
  tablet: { label: 'Tablet', ff: formFactorFor({ w: 768, h: 1024, coarse: true }), width: 'max-w-[768px]', words: 'a tablet: a popover on the button' },
  desktop: { label: 'Desktop', ff: formFactorFor({ w: 1440, h: 900 }), width: undefined, words: 'a desktop: a popover on the button' }
} as const;
type ScreenId = keyof typeof SCREENS;
const SCREEN_IDS = Object.keys(SCREENS) as ScreenId[];
type Direction = 'ltr' | 'rtl';

const Demo: React.FC<{ title: string; children: React.ReactNode; width?: string; slot?: string }> = ({ title, children, width, slot }) => (
  <figure className="m-0 min-w-0" data-slot={slot}>
    <figcaption className={cn('mb-1.5 text-[12px]', MUTED, WRAP_TEXT)}>{title}</figcaption>
    <div className={width}>{children}</div>
  </figure>
);

/** A Library card's one row of actions, and the sheet "Use this look" opens (nothing navigates here). */
const CardActionsDemo: React.FC<{ ff: FormFactor; dir: Direction }> = ({ ff, dir }) => {
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const useButton = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    useButton.current?.focus({ preventScroll: true });
  };
  return (
    <FormFactorProvider value={ff}>
      <div dir={dir} className="grid min-w-0 gap-2">
        <p className={cn('m-0 text-[13px] font-semibold text-[var(--ds-ink)]', WRAP_TEXT)}>{KIT.title}</p>
        <div className="flex min-w-0 flex-wrap gap-2" data-look-actions="">
          <Button variant="outline" size="sm" aria-label={LOOK_ACTIONS.startLabel(KIT.title)} onClick={() => setSaid('Here a new comic opens, led by the look of the book.')}>
            {LOOK_ACTIONS.start}
          </Button>
          <Button ref={useButton} variant="outline" size="sm" aria-label={LOOK_ACTIONS.useLabel(KIT.title)} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
            {LOOK_ACTIONS.use}
          </Button>
        </div>
        {said && (
          <p role="status" className={cn('m-0 text-[12px]', MUTED, WRAP_TEXT)}>
            {said}
          </p>
        )}
        <UseLookSheet
          open={open}
          onClose={close}
          anchorRef={useButton}
          book={KIT.title}
          projects={MY_COMICS}
          onNewComic={() => {
            close();
            setSaid('Here a new comic opens with the look of the book.');
          }}
          onComic={(id) => {
            close();
            setSaid(`Here “${MY_COMICS.find((p) => p.id === id)?.name ?? 'your comic'}” opens and the look is added, free, with Undo.`);
          }}
        />
      </div>
    </FormFactorProvider>
  );
};

/** One live card: pick the screen and the direction (one at a time, so the Gallery stays light). */
const SheetShowcase: React.FC = () => {
  const [screen, setScreen] = useState<ScreenId>('tablet');
  const [dir, setDir] = useState<Direction>('ltr');
  const s = SCREENS[screen];
  return (
    <div className="grid min-w-0 gap-2" data-slot="use-look-showcase" data-screen={screen} data-dir={dir}>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Segmented<ScreenId> size="sm" label="Screen" value={screen} onChange={setScreen} options={SCREEN_IDS.map((id) => ({ value: id, label: SCREENS[id].label }))} />
        <Segmented<Direction>
          size="sm"
          label="Direction"
          value={dir}
          onChange={setDir}
          options={[
            { value: 'ltr', label: 'Left to right' },
            { value: 'rtl', label: 'Right to left' }
          ]}
        />
      </div>
      <Demo title={`A Library card of a Studio Original, for a signed-in reader. “Use this look” asks where the look goes: New comic, your newest 6 comics, More…; on ${s.words}.`} width={s.width}>
        <CardActionsDemo key={`${screen}:${dir}`} ff={s.ff} dir={dir} />
      </Demo>
    </div>
  );
};

const noop = () => undefined;

/** The End card of a Studio Original for a signed-in reader who is not its owner, on the reader's paper. */
const EndCardDemo: React.FC = () => {
  const doc = useMemo(() => {
    const d = createEmptyDoc('gallery-original', KIT.title, 1);
    d.brief = { ...d.brief, title: KIT.title };
    return d;
  }, []);
  const hrefs = lookActionHrefs(SLUG);
  return (
    <div
      className="relative h-[340px] min-w-0 overflow-hidden bg-[var(--ds-reader-paper-back)]"
      data-reader-root=""
      data-reader-room="night"
      onClickCapture={(e) => {
        // Nothing navigates in the Gallery.
        if ((e.target as HTMLElement).closest('a')) e.preventDefault();
      }}
    >
      <EndCard
        doc={doc}
        active={false}
        chapters={[]}
        dense
        onReadAgain={noop}
        endCard={{ browseLibraryHref: '/library', lookActions: { title: KIT.title, startHref: hrefs.start, useHref: hrefs.use } }}
      />
    </div>
  );
};

const LookDemo: React.FC<{ initial: () => ComicDoc; caps?: StudioCaps }> = ({ initial, caps = SAMPLES_ON }) => {
  const studio = useLocalStudio(initial, caps);
  return (
    <div className="max-w-[30rem]">
      <LookCard variant="card" studio={studio} kids={false} />
    </div>
  );
};

const PresetDemo: React.FC = () => {
  const studio = useLocalStudio(presetDoc, PRESET_BOARD_ON);
  const lead = studio.doc?.style.lead === 'samples' ? studio.doc.style.name : undefined;
  return (
    <div className="grid max-w-[30rem] min-w-0 gap-2 p-1">
      <PresetLookRow studio={studio} />
      <p role="status" className={cn('m-0 text-[12px]', MUTED, WRAP_TEXT)}>
        {lead ? `The look is ${lead}, with its sample picture in Style.` : 'The look is Modern heroic, in words only.'}
      </p>
    </div>
  );
};

export function OriginalLooksGallery() {
  return (
    <div className="grid min-w-0 gap-5" data-slot="original-looks-gallery">
      <SheetShowcase />
      <Demo title="The End card of a Studio Original for a signed-in reader: the look’s two actions in the row, in place of Make comics like this." width="max-w-[34rem]" slot="original-end-card">
        <EndCardDemo />
      </Demo>
      <Demo title="Start a comic like this: only the Original leads. Its crops, its words, its palette and “From: <title>”; Inspired by default, Exactly allowed." slot="original-kit-only">
        <LookDemo initial={kitOnlyDoc} />
      </Demo>
      <Demo title="Mix with my drawings: each trait says where it comes from and swaps with one tap (free, with Undo); Mix them or Only my drawings." slot="original-mixed">
        <LookDemo initial={mixedDoc} />
      </Demo>
      <Demo title="The Style panel’s Use this look for the presets with sample art (COMIC_LIBRARY_PRESET_BOARD): the preset’s words with its picture, free, with Undo." slot="original-presets">
        <PresetDemo />
      </Demo>
    </div>
  );
}

export default OriginalLooksGallery;
