// Gallery demos (Settings → Gallery → Comic Studio) for "Use what's already yours" (STY-4; style-from-drawings.md § Reuse
// and refusals): one live "Use a look from…" sheet, with the screen (a phone at 320, a phone on its side at 852 × 393, a
// tablet, a desktop) and what it shows (My comics, a comic still opening, "No other comics yet", My images, This comic,
// Camera and Files) picked above it, one at a time so the Gallery stays light; the chat's picture options (one tap
// adopts, free, with Undo); the Look card's "From:" line; and every reason a picture can't be used, with its closest
// looks or its one step. Each demo is live on a local copy of a synthetic comic: an adoption adds the picture here, a
// refusal posts its note here, and no comic, picture or adoption request leaves the page. The pictures are SVG doodles
// made here and every title is invented.

import React, { useMemo, useRef, useState } from 'react';
import { createEmptyDoc, SOURCE_CODES, type Card, type Character, type ComicDoc, type Msg, type Place, type RefAsset, type RefOwner, type RenderState, type SourceCode, type SourceNoteCard } from '../../../shared/comic/doc';
import { applyOps, type DocOp, type StudioAction } from '../../../shared/comic/ops';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import { itemIdOf } from '../../../shared/comic/style/sourceRules';
import { SOURCE_OFFER_OF, SOURCE_SHOWS_LOOKS, sourceWords } from '../../../shared/comic/style/sourceWords';
import { Segmented } from '../../ds/Segmented';
import { OptionsCard } from '../conversation/cards/OptionsCard';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import type { FormFactor } from '../mobile/formFactor';
import type { StudioController } from '../types';
import type { ComicStudioController } from '../useStudio';
import { BlockedImageNote } from './BlockedImageNote';
import { LookCard } from './LookCard';
import { SourceSheet, type SourceLoaders } from './SourceSheet';
import type { SheetComic, SheetImage, SourceTabId } from './sourceModel';

// ── Pictures (SVG doodles on white paper) ─────────────────────────────────────────────────────────────────────────

const svg = (body: string): string =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><rect width="160" height="160" fill="#fff"/>${body}</svg>`)}`;

const INK = 'stroke="#1b1b1b" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"';

const ART = {
  dragon: svg(`<path d="M30 110 Q40 60 80 62 Q120 64 128 100 Q110 124 76 122 Q46 122 30 110Z" fill="#f39c3c" ${INK}/><path d="M96 66 L104 40 L114 70" fill="#f6c344" ${INK}/><circle cx="110" cy="88" r="5" fill="#1b1b1b"/><path d="M128 100 q14 -2 20 -14" fill="none" ${INK}/>`),
  lantern: svg(`<rect x="52" y="44" width="56" height="76" rx="22" fill="#e94b3c" ${INK}/><path d="M60 44 h40 M60 120 h40 M80 20 v24" fill="none" ${INK}/><path d="M80 120 v18" fill="none" stroke="#f6c344" stroke-width="5"/>`),
  hill: svg(`<path d="M0 120 Q60 60 160 110 V160 H0Z" fill="#4caf50" ${INK}/><circle cx="118" cy="40" r="16" fill="#f6c344" ${INK}/>`),
  cover: svg(`<rect x="12" y="12" width="136" height="136" fill="#1f3a68"/><circle cx="50" cy="50" r="10" fill="#e94b3c"/><circle cx="104" cy="38" r="8" fill="#f6c344"/><circle cx="120" cy="80" r="10" fill="#e94b3c"/><path d="M20 140 Q80 100 140 140" fill="#2e7d4f" ${INK}/>`),
  garden: svg(`<circle cx="80" cy="60" r="30" fill="#e8e3ff" ${INK}/><path d="M40 140 q10 -40 20 0 M70 140 q10 -50 20 0 M100 140 q10 -40 20 0" fill="#9c6ade" ${INK}/>`),
  kite: svg(`<path d="M80 20 L116 70 L80 120 L44 70Z" fill="#3b7dd8" ${INK}/><path d="M80 120 q-10 14 4 22 q-14 8 -2 16" fill="none" ${INK}/>`),
  photo: svg(`<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9bc4e8"/><stop offset="1" stop-color="#e8d2a6"/></linearGradient></defs><rect width="160" height="160" fill="url(#g)"/><ellipse cx="80" cy="112" rx="40" ry="10" fill="#c9a36b" opacity="0.6"/>`),
  list: svg(`<path d="M24 34 h96 M24 58 h112 M24 82 h84 M24 106 h104 M24 130 h70" fill="none" stroke="#3b3b3b" stroke-width="5" stroke-linecap="round"/>`),
  cat: svg(`<path d="M52 52 L44 22 L70 44 M108 52 L116 22 L90 44" fill="none" ${INK}/><ellipse cx="80" cy="90" rx="44" ry="40" fill="#f6c344" ${INK}/><circle cx="66" cy="82" r="5" fill="#1b1b1b"/><circle cx="94" cy="82" r="5" fill="#1b1b1b"/>`),
  boat: svg(`<path d="M30 100 h100 l-16 26 h-68Z" fill="#e94b3c" ${INK}/><path d="M80 100 V36 L118 92Z" fill="#fff" ${INK}/><path d="M0 134 q20 -8 40 0 t40 0 t40 0 t40 0" fill="none" stroke="#3b7dd8" stroke-width="5"/>`)
} as const;

// ── This comic, the person's other comics, and their Images (all invented) ──────────────────────────────────────

const OWNER = 'demo-owner';
const THIS_ID = 'gallery-this';
const lane = (comic: string, file: string): string => `u/${OWNER}/p/${comic}/${file}`;
const asset = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ path, source: 'upload', at: 1, w: 900, h: 900, photo: false, ...extra });
const ready = (path: string): RenderState => ({ status: 'ready', asset: { path, source: 'generated', at: 1, w: 900, h: 900 }, history: [] });

/** Every picture a demo can show, by path (the adopted copies are added as they land). */
const PICTURES = new Map<string, string>([
  [lane(THIS_ID, 'refs/cat.webp'), ART.cat],
  [lane(THIS_ID, 'refs/boat.webp'), ART.boat],
  [lane(THIS_ID, 'sheets/pip.webp'), ART.cat],
  [lane(THIS_ID, 'refs/from-sky.webp'), ART.dragon],
  [lane('sky-lanterns', 'cover.webp'), ART.cover],
  [lane('sky-lanterns', 'sheets/ember.webp'), ART.dragon],
  [lane('sky-lanterns', 'sheets/hill.webp'), ART.hill],
  [lane('sky-lanterns', 'refs/lantern.webp'), ART.lantern],
  [lane('sky-lanterns', 'refs/beach.webp'), ART.photo],
  [lane('sky-lanterns', 'refs/list.webp'), ART.list]
]);

const character = (id: string, name: string, sheet?: string): Character =>
  ({ id, name, tier: 'lead', look: { description: '' }, refs: [], sheet: sheet ? ready(sheet) : { status: 'none', history: [] } }) as unknown as Character;
const place = (id: string, name: string, sheet?: string): Place => ({ id, name, look: '', refs: [], sheet: sheet ? ready(sheet) : { status: 'none', history: [] } }) as Place;

/** The comic the demos work in: two drawings in Style, Pip (with a drawn sheet, the This comic tab's picture) and the harbour steps. */
const thisComic = (edit?: (d: ComicDoc) => void): ComicDoc => {
  const d = createEmptyDoc(THIS_ID, 'The harbour cat', 1);
  d.style.refs = [asset(lane(THIS_ID, 'refs/cat.webp'), { caption: 'The cat drawing' }), asset(lane(THIS_ID, 'refs/boat.webp'), { caption: 'The boat drawing' })];
  d.cast = [character('c_pip', 'Pip', lane(THIS_ID, 'sheets/pip.webp'))];
  d.places = [place('pl_steps', 'Harbour steps')];
  edit?.(d);
  return d;
};

/** "Sky Lanterns": a cover, a dragon's sheet, a place, and three uploads (one a photo, one mostly writing). */
const skyLanterns = (): ComicDoc => {
  const d = createEmptyDoc('sky-lanterns', 'Sky Lanterns', 1);
  d.cover = { ...d.cover, render: ready(lane('sky-lanterns', 'cover.webp')) };
  d.cast = [character('c_ember', 'Ember', lane('sky-lanterns', 'sheets/ember.webp'))];
  d.places = [place('pl_hill', 'Lantern hill', lane('sky-lanterns', 'sheets/hill.webp'))];
  d.style.refs = [
    asset(lane('sky-lanterns', 'refs/lantern.webp'), { caption: 'A red paper lantern drawn in marker' }),
    asset(lane('sky-lanterns', 'refs/beach.webp'), { photo: true, caption: 'A photo of a beach' }),
    asset(lane('sky-lanterns', 'refs/list.webp'), { caption: 'A page of handwriting' })
  ];
  return d;
};

const COMICS: readonly SheetComic[] = [
  { id: 'sky-lanterns', title: 'Sky Lanterns', cover: ART.cover, updatedAt: 3 },
  { id: 'moon-garden', title: 'Moon Garden', cover: ART.garden, updatedAt: 2 },
  { id: 'rooftop-kites', title: 'Rooftop Kites', cover: ART.kite, updatedAt: 1 }
];

const IMAGE_FILES = ['0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e', '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d', '2b3c4d5e-6f70-4182-9a3b-4c5d6e7f8091'];
const IMAGES: SheetImage[] = [
  { imageId: `u/${OWNER}/standalone/${IMAGE_FILES[0]}.webp`, imageUrl: ART.kite },
  { imageId: `u/${OWNER}/standalone/${IMAGE_FILES[1]}.webp`, imageUrl: ART.garden },
  { imageId: `u/${OWNER}/standalone/${IMAGE_FILES[2]}.webp`, imageUrl: ART.lantern }
];

/** What the local studio knows about each picture it may be asked to adopt (the server's own facts, made up). */
interface Known {
  src: string;
  label: string;
  /** The other comic's title ('image' for Images; absent for this comic). */
  title?: string;
  /** A rule that keeps it out of the look (a photo, writing, a tiny picture), as the server would say. */
  styleRefusal?: SourceCode;
}

const KNOWN = new Map<string, Known>([
  [itemIdOf({ kind: 'comic', projectId: 'sky-lanterns', path: lane('sky-lanterns', 'cover.webp') }), { src: ART.cover, label: 'Cover', title: 'Sky Lanterns' }],
  [itemIdOf({ kind: 'comic', projectId: 'sky-lanterns', path: lane('sky-lanterns', 'sheets/ember.webp') }), { src: ART.dragon, label: 'Ember’s sheet', title: 'Sky Lanterns' }],
  [itemIdOf({ kind: 'comic', projectId: 'sky-lanterns', path: lane('sky-lanterns', 'sheets/hill.webp') }), { src: ART.hill, label: 'Lantern hill', title: 'Sky Lanterns' }],
  [itemIdOf({ kind: 'comic', projectId: 'sky-lanterns', path: lane('sky-lanterns', 'refs/lantern.webp') }), { src: ART.lantern, label: 'A red paper lantern', title: 'Sky Lanterns' }],
  [itemIdOf({ kind: 'comic', projectId: 'sky-lanterns', path: lane('sky-lanterns', 'refs/beach.webp') }), { src: ART.photo, label: 'A photo of a beach', title: 'Sky Lanterns', styleRefusal: 'photo_as_style' }],
  [itemIdOf({ kind: 'comic', projectId: 'sky-lanterns', path: lane('sky-lanterns', 'refs/list.webp') }), { src: ART.list, label: 'A page of handwriting', title: 'Sky Lanterns', styleRefusal: 'writing' }],
  [itemIdOf({ kind: 'comic', projectId: THIS_ID, path: lane(THIS_ID, 'refs/cat.webp') }), { src: ART.cat, label: 'The cat drawing' }],
  [itemIdOf({ kind: 'comic', projectId: THIS_ID, path: lane(THIS_ID, 'refs/boat.webp') }), { src: ART.boat, label: 'The boat drawing' }],
  [itemIdOf({ kind: 'comic', projectId: THIS_ID, path: lane(THIS_ID, 'sheets/pip.webp') }), { src: ART.cat, label: 'Pip’s sheet' }],
  [itemIdOf({ kind: 'image', file: `${IMAGE_FILES[0]}.webp` }), { src: ART.kite, label: 'Image 1', title: 'image' }],
  [itemIdOf({ kind: 'image', file: `${IMAGE_FILES[1]}.webp` }), { src: ART.garden, label: 'Image 2', title: 'image' }],
  [itemIdOf({ kind: 'image', file: `${IMAGE_FILES[2]}.webp` }), { src: ART.lantern, label: 'Image 3', title: 'image', styleRefusal: 'too_small' }]
]);

/** The three closest looks a refusal shows (sample looks the app ships art for). */
const LOOKS = ['watercolor-storybook', 'ligne-claire', 'indie-risograph'];

const noteFor = (code: SourceCode, itemId?: string, n = 0): SourceNoteCard => {
  const offer = SOURCE_OFFER_OF[code];
  return {
    type: 'source_note',
    id: `card_note_${code}_${n}`,
    code,
    ...(SOURCE_SHOWS_LOOKS.has(code) ? { looks: LOOKS } : {}),
    ...(offer ? { offer } : {}),
    ...(code === 'over_rating' ? { limit: 'PG' as const } : {}),
    ...(itemId ? { itemId } : {})
  };
};

// ── A local studio over one synthetic comic ──────────────────────────────────────────────────────────────────────

const OUTCOME = { gated: false, aborted: false, retryable: false };
let adopted = 0;

/**
 * Ops apply to the copy here. library_use adds the picture (its own copy in this comic, with where it came from) or,
 * when a rule keeps it out, posts the note; pick_option adopts its picture and answers the question; use_preset only
 * says it worked. Nothing is sent.
 */
const useLocalStudio = (initial: () => ComicDoc): StudioController => {
  const [doc, setDoc] = useState(initial);
  const live = useRef(doc);
  live.current = doc;
  return useMemo(() => {
    const adopt = (itemId: string, to: RefOwner): { ok: boolean; error?: string; code?: string } => {
      const known = KNOWN.get(itemId);
      if (!known) return { ok: false, error: "I can't find that picture." };
      const refusal = to.kind === 'style' ? known.styleRefusal : undefined;
      if (refusal) {
        const words = sourceWords(refusal);
        adopted += 1;
        const msg: Msg = { id: `m_note_${adopted}`, role: 'assistant', text: words, at: Date.now(), cards: [noteFor(refusal, itemId, adopted)] };
        setDoc((d) => ({ ...d, conversation: [...d.conversation, msg] }));
        return { ok: false, error: words, code: refusal };
      }
      adopted += 1;
      const path = lane(THIS_ID, `refs/adopted-${adopted}.webp`);
      PICTURES.set(path, known.src);
      const provenance: RefAsset['provenance'] =
        known.title === 'image' ? { kind: 'image', item: itemId } : known.title ? { kind: 'comic', projectId: 'sky-lanterns', title: known.title, item: itemId } : { kind: 'upload' };
      const ops: DocOp[] = [{ op: 'ref_add', owner: to, ref: asset(path, { addedBy: 'library', provenance, caption: known.label }) }];
      if (to.kind === 'style' && live.current.style.lead !== 'samples') ops.push({ op: 'style_lead', lead: 'samples', strength: 'exact' });
      setDoc((d) => applyOps(d, ops));
      return { ok: true };
    };
    const answer = (msgId: string, cardId: string, optionId: string) =>
      setDoc((d) => ({
        ...d,
        conversation: d.conversation.map((m) =>
          m.id !== msgId ? m : { ...m, cards: (m.cards ?? []).map((c: Card) => (c.id === cardId && c.type === 'options' ? { ...c, answered: [optionId] } : c)) }
        )
      }));
    return {
      doc,
      caps: { ...DEFAULT_CAPS, styleSamples: true },
      byok: false,
      urlFor: (a?: { path?: string } | string | null) => {
        const path = typeof a === 'string' ? a : a?.path;
        return path ? PICTURES.get(path) : undefined;
      },
      patch: async (ops: DocOp[]) => setDoc((d) => applyOps(d, ops)),
      act: async (action: StudioAction) => {
        if (action.type === 'library_use') return { ...OUTCOME, ...adopt(action.itemId, action.to ?? { kind: 'style' }) };
        if (action.type === 'pick_option') {
          const card = live.current.conversation.find((m) => m.id === action.msgId)?.cards?.find((c) => c.id === action.cardId);
          const choice = card?.type === 'options' ? card.choices.find((c) => c.id === action.optionId) : undefined;
          const act = choice?.action;
          if (!act || act.type !== 'library_use') return { ...OUTCOME, ok: false, error: 'That choice has gone.' };
          const out = adopt(act.itemId, act.to ?? { kind: 'style' });
          if (out.ok) answer(action.msgId, action.cardId, action.optionId);
          return { ...OUTCOME, ...out };
        }
        return { ...OUTCOME, ok: true };
      },
      send: async () => undefined,
      setTab: () => undefined,
      refresh: async () => undefined,
      uploadRef: async () => ({}),
      undo: () => undefined,
      canUndo: false,
      canRedo: false
    } as unknown as StudioController;
  }, [doc]);
};

/** The sheet's requests, answered here: Sky Lanterns opens (or, for the loading demo, never does); Images lists three. */
const LOADERS: Partial<SourceLoaders> = {
  loadComic: async (id) => {
    if (id !== 'sky-lanterns') return { doc: createEmptyDoc(id, 'A comic', 1), urls: {} };
    const doc = skyLanterns();
    const urls = Object.fromEntries([...PICTURES].filter(([p]) => p.includes('/p/sky-lanterns/')));
    return { doc, urls };
  },
  sign: async () => ({}),
  loadImages: async () => IMAGES
};
const STILL_LOADING: Partial<SourceLoaders> = { ...LOADERS, loadComic: () => new Promise(() => undefined) };

// ── Demos ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const PHONE_320 = formFactorFor({ w: 320, h: 640, coarse: true });
const PHONE_SIDEWAYS = formFactorFor({ w: 852, h: 393, coarse: true });
const TABLET = formFactorFor({ w: 768, h: 1024, coarse: true });
const DESKTOP = formFactorFor({ w: 1440, h: 900 });

/** The screens the sheet is shown on: a phone at 320, a phone on its side, a tablet, a desktop. */
const SCREENS = {
  phone: { label: 'Phone 320', ff: PHONE_320, width: 'max-w-[320px]', words: 'a phone at 320: one pane, two columns' },
  sideways: { label: 'Sideways', ff: PHONE_SIDEWAYS, width: 'max-w-[852px]', words: 'a phone on its side (852 × 393): one pane, three columns' },
  tablet: { label: 'Tablet', ff: TABLET, width: 'max-w-[768px]', words: 'a tablet: the covers beside the open comic' },
  desktop: { label: 'Desktop', ff: DESKTOP, width: undefined, words: 'a desktop: two panes, four columns in a tab' }
} as const;
type ScreenId = keyof typeof SCREENS;
const SOURCE_GALLERY_SCREENS = Object.keys(SCREENS) as ScreenId[];

/** What the sheet shows: each tab, a comic still opening, and no other comics. */
const STATES = {
  comics: { label: 'My comics', words: 'My comics, newest first; Sky Lanterns open. Tap a picture: Use as the look, Use for a character ▸, Use for a place ▸ (free, with Undo).' },
  opening: { label: 'Opening', words: 'Opening a comic: its pictures shimmer and the change is read out politely.' },
  empty: { label: 'No comics', words: 'No other comics yet.' },
  images: { label: 'My images', words: 'My images: the Image workspace’s saved pictures (Image 3 is too small for the look).' },
  this: { label: 'This comic', words: 'This comic: its own pictures, for a character or a place.' },
  files: { label: 'Camera', words: 'Camera and Files: the device’s own picker.' }
} as const;
type StateId = keyof typeof STATES;
const SOURCE_GALLERY_STATES = Object.keys(STATES) as StateId[];

const Demo: React.FC<{ title: string; children: React.ReactNode; width?: string }> = ({ title, children, width }) => (
  <figure className="m-0 min-w-0">
    <figcaption className="mb-1.5 text-[12px] text-[var(--ds-muted)]">{title}</figcaption>
    <div className={width}>{children}</div>
  </figure>
);

const SheetDemo: React.FC<{ ff: FormFactor; tab?: SourceTabId; comics?: readonly SheetComic[]; open?: string; loaders?: Partial<SourceLoaders>; files?: boolean }> = ({
  ff,
  tab = 'comics',
  comics = COMICS,
  open,
  loaders = LOADERS,
  files
}) => {
  const studio = useLocalStudio(() => thisComic());
  const [picked, setPicked] = useState(false);
  return (
    <FormFactorProvider value={ff}>
      <SourceSheet
        inline
        open
        onClose={() => undefined}
        studio={studio}
        initialTab={tab}
        comics={comics}
        openComicId={open}
        loaders={loaders}
        onPickFiles={files ? () => setPicked(true) : undefined}
      />
      {picked && <p className="m-0 mt-1.5 text-[12px] text-[var(--ds-muted)]">Here the device’s own camera and file picker opens.</p>}
    </FormFactorProvider>
  );
};

/** One live sheet: pick the screen and what it shows (one at a time, so the Gallery stays light). */
const SheetShowcase: React.FC = () => {
  const [screen, setScreen] = useState<ScreenId>('tablet');
  const [state, setState] = useState<StateId>('comics');
  const s = SCREENS[screen];
  const tab: SourceTabId = state === 'opening' || state === 'empty' ? 'comics' : state;
  // A phone opens on the covers (a tap opens one); elsewhere Sky Lanterns is open beside them.
  const open = (state === 'comics' && screen !== 'phone') || state === 'opening' ? 'sky-lanterns' : undefined;
  return (
    <div className="grid min-w-0 gap-2" data-slot="source-showcase" data-screen={screen} data-state={state}>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Segmented<ScreenId> size="sm" label="Screen" value={screen} onChange={setScreen} options={SOURCE_GALLERY_SCREENS.map((id) => ({ value: id, label: SCREENS[id].label }))} />
        <Segmented<StateId> size="sm" label="What it shows" value={state} onChange={setState} options={SOURCE_GALLERY_STATES.map((id) => ({ value: id, label: STATES[id].label }))} />
      </div>
      <Demo title={`Use a look from… on ${s.words}. ${STATES[state].words}`} width={s.width}>
        <SheetDemo
          key={`${screen}:${state}`}
          ff={s.ff}
          tab={tab}
          open={open}
          comics={state === 'empty' ? [] : COMICS}
          loaders={state === 'opening' ? STILL_LOADING : LOADERS}
          files={state === 'files'}
        />
      </Demo>
    </div>
  );
};

/** A question with picture options, as find_images makes it: one tap adopts. */
const pictureQuestion = (): Extract<Card, { type: 'options' }> => {
  const own = (path: string) => itemIdOf({ kind: 'comic', projectId: THIS_ID, path });
  return {
    type: 'options',
    id: 'q_pictures',
    question: 'Which of your drawings should Pip look like?',
    choices: [
      { id: 'o_cat', label: 'The cat drawing', visual: { kind: 'image', path: lane(THIS_ID, 'refs/cat.webp'), from: 'upload' }, action: { type: 'library_use', itemId: own(lane(THIS_ID, 'refs/cat.webp')), to: { kind: 'character', id: 'c_pip' } } },
      { id: 'o_boat', label: 'The boat drawing', visual: { kind: 'image', path: lane(THIS_ID, 'refs/boat.webp'), from: 'upload' }, action: { type: 'library_use', itemId: own(lane(THIS_ID, 'refs/boat.webp')), to: { kind: 'character', id: 'c_pip' } } }
    ]
  };
};

const PicturesDemo: React.FC<{ ff: FormFactor }> = ({ ff }) => {
  const card = useMemo(pictureQuestion, []);
  const studio = useLocalStudio(() => thisComic((d) => d.conversation.push({ id: 'm_find', role: 'assistant', text: 'I found these in your comic.', at: 1, cards: [card] })));
  const live = (studio.doc?.conversation.find((m) => m.id === 'm_find')?.cards ?? []).find((c) => c.id === card.id) as typeof card | undefined;
  const message = studio.doc?.conversation.find((m) => m.id === 'm_find');
  return (
    <FormFactorProvider value={ff}>
      <OptionsCard card={live ?? card} studio={studio as unknown as ComicStudioController} message={message} />
    </FormFactorProvider>
  );
};

const FromDemo: React.FC = () => {
  const itemId = itemIdOf({ kind: 'comic', projectId: 'sky-lanterns', path: lane('sky-lanterns', 'sheets/ember.webp') });
  const studio = useLocalStudio(() =>
    thisComic((d) => {
      d.style.refs = [
        ...d.style.refs,
        asset(lane(THIS_ID, 'refs/from-sky.webp'), { addedBy: 'library', provenance: { kind: 'comic', projectId: 'sky-lanterns', title: 'Sky Lanterns', item: itemId } })
      ];
      d.style.lead = 'samples';
      d.style.strength = 'exact';
    })
  );
  return (
    <div className="max-w-[30rem]">
      <LookCard variant="card" studio={studio} kids={false} />
    </div>
  );
};

const NoteDemo: React.FC<{ code: SourceCode }> = ({ code }) => {
  const itemId = code === 'photo_as_style' ? itemIdOf({ kind: 'comic', projectId: 'sky-lanterns', path: lane('sky-lanterns', 'refs/beach.webp') }) : undefined;
  const studio = useLocalStudio(() => thisComic());
  return <BlockedImageNote note={noteFor(code, itemId)} studio={studio} />;
};

export function SourceGallery() {
  return (
    <div className="grid min-w-0 gap-5" data-slot="source-gallery">
      <SheetShowcase />
      <Demo title="Picture options in the chat: one tap adopts, free, with Undo (4 at most on a phone, 6 elsewhere)." width="max-w-[34rem]">
        <PicturesDemo ff={DESKTOP} />
      </Demo>
      <Demo title="The Look card: a sample from another comic says where it came from.">
        <FromDemo />
      </Demo>
      {SOURCE_CODES.map((code) => (
        <Demo key={code} title={`Can't use that one (${code.replace(/_/g, ' ')}): one sentence${SOURCE_SHOWS_LOOKS.has(code) ? ' and the closest looks' : SOURCE_OFFER_OF[code] ? ' and one step instead' : ''}.`} width="max-w-[30rem]">
          <NoteDemo code={code} />
        </Demo>
      ))}
    </div>
  );
}

export default SourceGallery;
