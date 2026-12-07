// Gallery demos (Settings → Gallery → Comic Studio) for Same hand on every page (style-from-drawings.md § Same hand):
// the Style check after page 1 passed and after it missed (side by side, and the phone's wipe with its slider); a page
// tile that reads "Same hand", one "Drifting" in Exactly with [Redraw closer to your drawings · ≈x], and one drifting in
// Inspired (the words only); and the Look card's "Characters in your drawings" with one figure already used as drawn.
// Each demo is live on a local copy of a synthetic comic (nothing is sent; Keep going and Redraw only change the copy).
// The drawings and the pages are SVG doodles made here; never a real person's drawing or name.

import React from 'react';
import type { Card, Character, ComicDoc, Page, QcStyle, StyleCheckCard as StyleCheckCardData, StyleFigure } from '../../../shared/comic/doc';
import type { StudioAction } from '../../../shared/comic/ops';
import { PageCard } from '../board/PagesTab';
import { useCostFormat } from '../board/costFormat';
import { LookCard } from './LookCard';
import { StyleCheckChatCard } from './StyleCheckChatCard';
import { comic, Demo, doodle, drawing, IMAGES, profileOf, READ, THREE_DRAWINGS, useGalleryStudio } from './StyleSamplesGallery';

/** A drawn page in the doodles' felt-tip: two panels with the round creature, the lines thinner when it drifted. */
const pageArt = (fill: string, stroke: number, shaded: boolean): string =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 160"><rect width="120" height="160" fill="#fff"/><path d="M8 8 H112 V76 H8 Z M8 84 H112 V152 H8 Z" fill="none" stroke="#1b1b1b" stroke-width="${stroke}"/>${shaded ? '<defs><linearGradient id="s" x1="0" x2="1"><stop offset="0" stop-color="#000" stop-opacity="0.35"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient></defs>' : ''}<ellipse cx="60" cy="46" rx="24" ry="20" fill="${fill}" stroke="#1b1b1b" stroke-width="${stroke}"/>${shaded ? '<ellipse cx="60" cy="46" rx="24" ry="20" fill="url(#s)"/>' : ''}<circle cx="52" cy="42" r="2.5" fill="#1b1b1b"/><circle cx="68" cy="42" r="2.5" fill="#1b1b1b"/><ellipse cx="40" cy="122" rx="18" ry="16" fill="${fill}" stroke="#1b1b1b" stroke-width="${stroke}"/><path d="M70 130 q8 -6 16 0 t16 0" fill="none" stroke="#3b7dd8" stroke-width="${stroke}" stroke-linecap="round"/></svg>`
  )}`;

/** The doodles, the pages, and each drawing's figure as its own crop (figure-<drawing>). */
const SAME_HAND_IMAGES: Readonly<Record<string, string>> = {
  ...IMAGES,
  'gallery/page-same.png': pageArt('#f6c344', 4, false),
  'gallery/page-drift.png': pageArt('#f6c344', 1.2, true),
  'gallery/figure-1.png': doodle('#f6c344', true),
  'gallery/figure-2.png': doodle('#e94b3c', false),
  'gallery/figure-3.png': doodle('#4caf50', true)
};

const PASS: QcStyle = { fit: { score: 0.86, flags: [] }, sameHand: 0.82 };
const MISS: QcStyle = { fit: { score: 0.52, flags: ['thin_lines', 'shading'] }, sameHand: 0.41 };

const page = (n: number, art: string | null, style?: QcStyle): Page => ({
  id: `gl_sh_p${n}`,
  n,
  summary: n === 1 ? 'The harbour cat wakes on a coil of rope.' : 'The cat follows a gull along the pier.',
  layout: 'Row 1: one wide panel. Row 2: one wide panel.',
  panels: [],
  balloons: [],
  render: art
    ? { status: 'ready', asset: { path: art, source: 'generated', at: 1, w: 960, h: 1280 }, history: [], ...(style ? { qc: { score: 0.8, issues: [], checkedAt: 1, style } } : {}) }
    : { status: 'none', history: [] }
});

const FIGURES: StyleFigure[] = [
  { sample: 'gallery/drawing-1.png', box: [180, 120, 820, 880], kind: 'animal' },
  { sample: 'gallery/drawing-3.png', box: [200, 150, 800, 900], kind: 'creature' }
];

const castMember = (id: string, name: string, extra: Partial<Character> = {}): Character => ({
  id,
  name,
  tier: 'lead',
  look: { summary: '' },
  refs: [],
  sheet: { status: 'none', history: [] },
  ...extra
} as Character);

/** The cast member who is the first drawing's cat, used exactly as drawn (what adopt_figure leaves behind). */
const ADOPTED = castMember('gl_sh_pip', 'Pip', {
  artSource: 'artwork',
  refs: [drawing('gallery/figure-1.png', { source: 'derived', derivedFrom: 'gallery/drawing-1.png', subject: 'artwork', addedBy: 'import', figure: { box: [180, 120, 820, 880] } })],
  sheet: { status: 'ready', asset: { path: 'gallery/figure-1.png', source: 'derived', at: 1 }, history: [] }
});

const sameHandComic = (opts: { strength?: 'exact' | 'inspired'; pages: Page[]; pilot?: 'pass' | 'miss'; adopted?: boolean; card?: StyleCheckCardData }): ComicDoc =>
  comic((d) => {
    d.style.refs = [drawing('gallery/drawing-1.png', { best: true }), drawing('gallery/drawing-2.png'), drawing('gallery/drawing-3.png')];
    d.style.lead = 'samples';
    d.style.strength = opts.strength ?? 'exact';
    d.style.profile = profileOf(d, { ...READ, figures: FIGURES }, THREE_DRAWINGS);
    d.pages = opts.pages;
    d.cast = [opts.adopted ? ADOPTED : castMember('gl_sh_pip', 'Pip'), castMember('gl_sh_gull', 'Gull', { tier: 'support' })];
    if (opts.pilot) d.style.pilot = { pageId: 'gl_sh_p1', verdict: opts.pilot, at: 1 };
    if (opts.card) {
      const card: Card = opts.card;
      d.conversation = [{ id: 'gl_sh_msg', role: 'assistant', text: '', at: 1, cards: [card] }];
    }
  });

const CHECK_CARD: StyleCheckCardData = { type: 'style_check', id: 'gl_sh_card', pageId: 'gl_sh_p1', rest: ['gl_sh_p2', 'gl_sh_p3'], cover: true };
const REST = [page(2, null), page(3, null)];

const CHECK_PASS = sameHandComic({ pages: [page(1, 'gallery/page-same.png', PASS), ...REST], pilot: 'pass', card: CHECK_CARD });
const CHECK_MISS = sameHandComic({ pages: [page(1, 'gallery/page-drift.png', MISS), ...REST], pilot: 'miss', card: CHECK_CARD });
const TILE_SAME = sameHandComic({ pages: [page(1, 'gallery/page-same.png', PASS)] });
const TILE_DRIFT = sameHandComic({ pages: [page(1, 'gallery/page-drift.png', MISS)] });
const TILE_INSPIRED = sameHandComic({ strength: 'inspired', pages: [page(1, 'gallery/page-drift.png', MISS)] });
const FIGURES_COMIC = sameHandComic({ pages: [page(1, 'gallery/page-same.png', PASS)], adopted: true });

/**
 * What the copy does with a tap: Keep going keeps a missed page 1 (the card settles to its kept state) or, after page 1
 * passed, starts the rest; Redraw shows page 1 drawing again; a figure becomes the character's own picture (the shape
 * adopt_figure leaves behind, its box recorded) and Undo puts the character back. Nothing is sent.
 */
const playOnCopy = (doc: ComicDoc, action: StudioAction): ComicDoc => {
  if (action.type === 'style_keep' && doc.style.pilot?.verdict === 'pass') {
    return { ...doc, pages: doc.pages.map((p) => (p.id === action.pageId ? p : { ...p, render: { ...p.render, status: 'rendering' } })), cover: { ...doc.cover, render: { ...doc.cover.render, status: 'queued' } } };
  }
  if (action.type === 'style_keep') return { ...doc, style: { ...doc.style, pilot: { pageId: action.pageId, verdict: 'kept', at: 2 } } };
  if (action.type === 'adopt_figure_undo') {
    const back = (c: Character): Character => ({ ...c, artSource: undefined, refs: c.refs.filter((r) => r.path !== action.path), sheet: { status: 'none', history: [] } });
    const cast = doc.cast.flatMap((c) => (c.id !== action.characterId ? [c] : c.id.startsWith('gl_sh_new_') ? [] : [back(c)]));
    return { ...doc, cast };
  }
  if (action.type === 'render_pages') return { ...doc, pages: doc.pages.map((p) => (action.pageIds?.includes(p.id) ? { ...p, render: { ...p.render, status: 'rendering' } } : p)) };
  if (action.type === 'adopt_figure') {
    const path = `gallery/figure-${action.sample.replace(/\D/g, '') || '1'}.png`;
    const ref = drawing(path, { source: 'derived', derivedFrom: action.sample, subject: 'artwork', addedBy: 'import', figure: { box: [...action.box] as StyleFigure['box'] } });
    const adopt = (c: Character): Character => ({ ...c, artSource: 'artwork', refs: [ref, ...c.refs], sheet: { status: 'ready', asset: { path, source: 'derived', at: 2 }, history: [] } });
    const id = action.characterId ?? `gl_sh_new_${doc.cast.length}`;
    const cast = action.characterId ? doc.cast.map((c) => (c.id === id ? adopt(c) : c)) : [...doc.cast, adopt(castMember(id, 'Someone new', { tier: 'support' }))];
    return { ...doc, cast };
  }
  return doc;
};

const CheckDemo: React.FC<{ doc: ComicDoc; layout: 'side' | 'phone' }> = ({ doc, layout }) => {
  const studio = useGalleryStudio(doc, 'allowance', playOnCopy, SAME_HAND_IMAGES);
  const card = studio.doc?.conversation[0]?.cards?.[0];
  if (card?.type !== 'style_check') return null;
  return (
    <div className={layout === 'phone' ? 'max-w-[22rem]' : 'max-w-[36rem]'}>
      <StyleCheckChatCard card={card} studio={studio} layout={layout} />
    </div>
  );
};

const TileDemo: React.FC<{ doc: ComicDoc }> = ({ doc }) => {
  const studio = useGalleryStudio(doc, 'allowance', playOnCopy, SAME_HAND_IMAGES);
  const cost = useCostFormat(studio.caps);
  const live = studio.doc;
  if (!live) return null;
  return (
    <div className="max-w-[20rem]">
      <PageCard studio={studio} doc={live} page={live.pages[0]} selected={false} onToggleSelect={() => undefined} byok={false} cost={cost} />
    </div>
  );
};

const FiguresDemo: React.FC = () => {
  const studio = useGalleryStudio(FIGURES_COMIC, 'allowance', playOnCopy, SAME_HAND_IMAGES);
  return (
    <div className="max-w-[30rem]">
      <LookCard variant="card" studio={studio} kids={false} />
    </div>
  );
};

export function SameHandGallery() {
  return (
    <div className="grid min-w-0 gap-5">
      <Demo title="The Style check, page 1 drawn again closer and passing: Keep going draws the rest under the approval already given.">
        <CheckDemo doc={CHECK_PASS} layout="side" />
      </Demo>
      <Demo title="The Style check, page 1 missed in Exactly: Redraw page 1 closer (a direct ask with its cost), Keep going (the same approval), Change the look (free).">
        <CheckDemo doc={CHECK_MISS} layout="side" />
      </Demo>
      <Demo title="On a phone: one picture over the other, moved by a swipe or the slider.">
        <CheckDemo doc={CHECK_MISS} layout="phone" />
      </Demo>
      <Demo title="A page that reads as the same hand.">
        <TileDemo doc={TILE_SAME} />
      </Demo>
      <Demo title="Drifting in Exactly: what moved, and Redraw closer to your drawings (never automatic).">
        <TileDemo doc={TILE_DRIFT} />
      </Demo>
      <Demo title="Drifting in Inspired: the words only.">
        <TileDemo doc={TILE_INSPIRED} />
      </Demo>
      <Demo title="Characters in your drawings: one already used exactly as drawn; This is… or Someone new for the other (free, with Undo).">
        <FiguresDemo />
      </Demo>
    </div>
  );
}

export default SameHandGallery;
