// Gallery demos (Settings → Gallery → Comic Studio) for a handmade book: a cast card drawn by the artist, one only in
// the words, the look card, the storyboard's conversation card, the chat's draft offer for a book (Make the storyboard),
// the Style check (page 1 beside the cover), the Comes
// Alive stage (handwriting becoming the drawing) and the artist's name hidden on shared copies (the by-line card with
// its live paper preview, and the state that asks for a box). Synthetic only: the "drawings" are SVG stick figures made
// here, the "handwriting" is invented squiggles on ruled lines, the by-line a scribble and the words an invented line;
// never a real child's book or name.

import React from 'react';
import { createEmptyDoc, type Card, type ComicDoc, type Msg } from '../../../shared/comic/doc';
import { castIdOfName } from '../../../shared/comic/handmade/cast';
import { HANDMADE_LOOK_NAME, HANDMADE_LOOK_WORDS } from '../../../shared/comic/handmade/style';
import type { StudioController } from '../types';
import { ARTWORK_LINE, WORDS_LINE, type CastCardView, type LookView } from './castModel';
import { HandmadeCastCard } from './HandmadeCastCard';
import { HandmadePlanCard } from './HandmadePlanCard';
import { LookCard } from './LookCard';
import type { RevealView } from '../../../shared/comic/handmade/draw';
import { ComesAlive } from './ComesAlive';
import { StyleCheckCard } from './StyleCheckCard';
import type { StyleCheckView } from './drawModel';
import { BylineControls } from './BylineCard';
import type { BylineView } from './bylineModel';
import { DraftOfferCard } from '../conversation/cards/DraftOfferCard';

/** A marker-and-crayon stick figure as an SVG data URL (round head, dot eyes, a crayon dress). */
const figure = (dress: string, hair: string): string =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 160"><rect width="120" height="160" fill="#fff"/><path d="M60 62 L38 120 L82 120 Z" fill="${dress}" stroke="#1b1b1b" stroke-width="4" stroke-linejoin="round"/><circle cx="60" cy="40" r="20" fill="#fff" stroke="#1b1b1b" stroke-width="4"/><path d="M42 30 Q30 50 36 70" fill="none" stroke="${hair}" stroke-width="6" stroke-linecap="round"/><circle cx="53" cy="38" r="2.5" fill="#1b1b1b"/><circle cx="67" cy="38" r="2.5" fill="#1b1b1b"/><path d="M52 47 Q60 54 68 47" fill="none" stroke="#1b1b1b" stroke-width="3" stroke-linecap="round"/><path d="M50 120 L46 148 M70 120 L74 148 M44 80 L24 100 M76 80 L96 100" stroke="#1b1b1b" stroke-width="4" stroke-linecap="round"/></svg>`
  )}`;
const BOARD = figure('#e94b3c', '#7a4a21');
const PIP = castIdOfName('n_pip');
const TAM = castIdOfName('n_tam');

const drawn: CastCardView = { characterId: PIP, name: 'Pip', thing: false, from: 'cover', cropPath: 'gallery:pip', look: { summary: '', hair: 'brown ponytail', outfit: 'red dress' }, note: ARTWORK_LINE, figureId: 'f1' };
const words: CastCardView = { characterId: TAM, name: 'Tam', thing: false, from: 'words', look: { summary: 'Drawn the way the cover draws people.' }, note: WORDS_LINE, storyWords: 'Tam was a rabbit with very long ears.' };
const look: LookView = { kind: 'drawn', name: HANDMADE_LOOK_NAME, words: HANDMADE_LOOK_WORDS, boardPath: 'gallery:board', palette: ['#e94b3c', '#f6c344', '#3b7dd8', '#4caf50'] };

/** A synthetic cover: ruled paper, the stick figure, a title scribble at the top and a by-line scribble at the bottom. */
const COVER = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400"><rect width="300" height="400" fill="#f4f1e6"/>${Array.from({ length: 21 }, (_, k) => `<line x1="0" x2="300" y1="${48 + k * 16}" y2="${48 + k * 16}" stroke="#8fb0d8" stroke-width="1"/>`).join('')}<line x1="36" x2="36" y1="0" y2="400" stroke="#d88f8f" stroke-width="1"/><path d="M70 40 q20 -18 40 0 t40 0 t40 0 t40 0" fill="none" stroke="#1b1b1b" stroke-width="5" stroke-linecap="round"/><g transform="translate(90 90) scale(1)"><path d="M60 62 L38 120 L82 120 Z" fill="#e94b3c" stroke="#1b1b1b" stroke-width="4" stroke-linejoin="round"/><circle cx="60" cy="40" r="20" fill="#fff" stroke="#1b1b1b" stroke-width="4"/><path d="M50 120 L46 148 M70 120 L74 148" stroke="#1b1b1b" stroke-width="4" stroke-linecap="round"/></g><path d="M100 362 q8 -10 16 0 t16 0 t16 0 t16 0 t16 0 t16 0" fill="none" stroke="#1b1b1b" stroke-width="4" stroke-linecap="round"/></svg>`
)}`;
const BYLINE_PAPER = { base: '#f4f1e6', rule: { color: '#8fb0d8', pitch: 0.04, first: 0.12, width: 0.0025 }, margin: { color: '#d88f8f', x: 0.12 }, aspect: 0.75 };
const hidden: BylineView = {
  state: 'pending',
  hide: true,
  noName: false,
  box: [310, 870, 380, 70],
  source: 'found',
  coverPath: 'gallery:cover',
  aspect: 0.75,
  paper: BYLINE_PAPER,
  sentence: 'The name at the bottom of the cover is the artist’s. Shared copies hide it.',
  status: 'Hidden on shared copies',
  tone: 'hidden'
};
const noBox: BylineView = { ...hidden, state: 'no_box', box: undefined, source: 'none', sentence: 'We didn’t find a name on the cover. If there is one, draw a box over it.', status: 'Not hidden yet', tone: 'needs' };

/** A ruled notebook page with invented squiggle "handwriting" (no words). */
const notebook = (lines: number): string =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 160"><rect width="120" height="160" fill="#f7f5ee"/><path d="M18 0 V160" stroke="#e27a7e" stroke-width="0.8"/>${Array.from({ length: 13 }, (_, i) => `<path d="M0 ${18 + i * 11} H120" stroke="#96bae2" stroke-width="0.6"/>`).join('')}${Array.from({ length: lines }, (_, i) => `<path d="M24 ${16 + i * 11} q6 -5 12 0 t12 0 t12 0 t12 0 t12 0" fill="none" stroke="#3a3a46" stroke-width="1.4" stroke-linecap="round"/>`).join('')}</svg>`
  )}`;
/** A drawn comic page on the same paper: two panels with the stick figures. */
const comicPage = (dress: string): string =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 160"><rect width="120" height="160" fill="#f7f5ee"/>${Array.from({ length: 13 }, (_, i) => `<path d="M0 ${18 + i * 11} H120" stroke="#96bae2" stroke-width="0.6"/>`).join('')}<path d="M8 8 L112 9 L111 76 L9 75 Z M8 84 L112 85 L111 152 L9 151 Z" fill="#fff" stroke="#1b1b1b" stroke-width="2.5" stroke-linejoin="round"/><circle cx="40" cy="40" r="9" fill="#fff" stroke="#1b1b1b" stroke-width="2"/><path d="M40 49 L30 70 L50 70 Z" fill="${dress}" stroke="#1b1b1b" stroke-width="2"/><circle cx="80" cy="118" r="9" fill="#fff" stroke="#1b1b1b" stroke-width="2"/><path d="M80 127 L70 146 L90 146 Z" fill="#3b7dd8" stroke="#1b1b1b" stroke-width="2"/><circle cx="96" cy="26" r="8" fill="#f6c344" stroke="#1b1b1b" stroke-width="2"/></svg>`
  )}`;

const GALLERY_IMAGES: Record<string, string> = {
  'gallery:pip': figure('#e94b3c', '#7a4a21'),
  'gallery:board': BOARD,
  'gallery:cover': COVER,
  'gallery:then1': notebook(9),
  'gallery:then2': notebook(11),
  'gallery:then3': notebook(7),
  'gallery:page1': comicPage('#e94b3c'),
  'gallery:page2': comicPage('#4caf50')
};
const urlFor = (path: string | undefined) => (path ? GALLERY_IMAGES[path] : undefined);

const pilotPage = { id: 'gl_hm_p1', n: 1, summary: '', layout: '', panels: [], render: { status: 'ready' as const, history: [] }, balloons: [] };
const styleCheck: StyleCheckView = {
  page: pilotPage,
  pagePath: 'gallery:page1',
  coverPath: 'gallery:cover',
  check: { ok: true, text: 'Thick marker lines and flat crayon fill match the cover.' },
  approve: { label: 'Looks like the cover: draw the other 14 · ≈7%', spoken: 'Looks like the cover: draw the other 14, about 7% of your usage', usd: 0.97, gateId: 'gl_hm_gate', overBudget: false },
  redrawFailed: false,
  others: 14,
  chips: [],
  redraw: { label: 'Redraw page 1 · ≈0.5%', spoken: 'Redraw page 1, about 0.5% of your usage', usd: 0.07, action: { type: 'handmade_redraw', pageId: 'gl_hm_p1', quotedUsd: 0.07 } }
};
const reveal: RevealView = {
  pages: [
    { pageId: 'gl_hm_p1', n: 1, state: 'drawn', photos: [], then: ['gallery:then1'], art: 'gallery:page1', check: { ok: true, text: 'Thick marker lines and flat crayon fill match the cover.' } },
    { pageId: 'gl_hm_p2', n: 2, state: 'drawing', photos: [], then: ['gallery:then2'] },
    { pageId: 'gl_hm_p3', n: 3, state: 'waiting', photos: [], then: ['gallery:then3'] }
  ],
  drawn: 1,
  total: 3,
  current: 'gl_hm_p2',
  line: '1 of 3 drawn'
};

/** The Style check and the Comes Alive stage, live: "Not quite" opens the look chips; nothing is sent anywhere. */
function DrawDemos() {
  const [verdict, setVerdict] = React.useState<'not_quite' | undefined>(undefined);
  const [chips, setChips] = React.useState<StyleCheckView['chips']>([]);
  return (
    <>
      <figure className="m-0 space-y-1.5 sm:col-span-2">
        <figcaption className="text-[11px] font-medium text-[var(--ds-muted)]">The Style check · page 1 beside the cover</figcaption>
        <StyleCheckCard
          view={{ ...styleCheck, ...(verdict ? { verdict } : {}), chips }}
          urlFor={urlFor}
          wide
          onApprove={() => undefined}
          onOffer={() => undefined}
          onVerdict={(v) => setVerdict(v ?? undefined)}
          onChip={(id) => setChips((on) => (on.includes(id) ? on.filter((c) => c !== id) : [...on, id]))}
          onRedraw={() => undefined}
        />
      </figure>
      <figure className="m-0 space-y-1.5 sm:col-span-2">
        <figcaption className="text-[11px] font-medium text-[var(--ds-muted)]">Comes Alive · the handwriting becomes the drawing</figcaption>
        <ComesAlive view={reveal} urlFor={urlFor} presentation="desktop" />
      </figure>
    </>
  );
}

/** A two-page synthetic storyboard (every line bound to its words), for the plan card. */
const storyboardDoc = (): ComicDoc => {
  const doc = createEmptyDoc('gallery_handmade', 'The Kite Day', 0);
  const line = (id: string, kind: 'caption' | 'speech', text: string, from: number, speakerId?: string) => ({ id, kind, text, ...(speakerId ? { speakerId } : {}), src: { segmentId: 's1_1', from, to: from + text.split(' ').length } });
  const page = (n: number, lines: ReturnType<typeof line>[]) => ({ id: `gl_hm_p${n}`, n, summary: '', layout: 'Row 1: one wide panel.', panels: [{ id: `gl_hm_pn${n}`, n: 1, size: 'wide' as const, shot: 'full' as const, action: 'Pip and Tam on a green hill.', castIds: [PIP, TAM], lines }], render: { status: 'none' as const, history: [] }, balloons: [] });
  const card: Card = { type: 'handmade_plan', id: 'gl_hm_card', pages: 2, words: 19 };
  const msg: Msg = { id: 'gl_hm_msg', role: 'assistant', text: '', at: 0, cards: [card] };
  return {
    ...doc,
    cast: [
      { id: PIP, name: 'Pip', tier: 'lead', look: { summary: '' }, refs: [], sheet: { status: 'none', history: [] } },
      { id: TAM, name: 'Tam', tier: 'support', look: { summary: '' }, refs: [], sheet: { status: 'none', history: [] } }
    ],
    pages: [page(1, [line('l1', 'caption', 'Once there was a fox called Pip.', 0), line('l2', 'speech', 'Can we fly the kite?', 7, PIP)]), page(2, [line('l3', 'speech', 'Yes please, said Tam.', 12, TAM)])],
    conversation: [msg]
  };
};

/**
 * A confirmed book with no storyboard yet: the chat's draft offer makes the storyboard (never a new story). It has one
 * read page of invented words, since the offer, like the storyboard, offers nothing for a book with no words.
 */
const offerStudio = () => {
  const base = createEmptyDoc('gallery_handmade_offer', 'The Kite Day', 0);
  const line = (id: string, text: string, i: number) => ({ id, text, box: [80, 100 + i * 90, 840, 70], conf: 0.95, kind: 'text' });
  const read = {
    key: 'gallery',
    status: 'ready',
    model: 'gallery',
    kind: 'story',
    startsMid: false,
    endsMid: false,
    lines: [line('l1', 'Once there was a fox called Pip.', 0), line('l2', '“Can we fly the kite?” asked Pip.', 1), line('l3', '“Yes please,” said Tam.', 2)]
  };
  const page = { id: 'gl_hm_page1', role: 'page', captureRank: 0, cleanup: { confidence: 0.9, flags: [] }, read };
  const handmade = { v: 1, status: 'confirmed', photos: [page], order: [{ photoId: page.id }], share: { hideByline: true }, text: { confirmedAt: 1, spelling: 'as_written', tags: 'keep', words: 18 } };
  const doc = { ...base, handmade } as unknown as ComicDoc;
  return { doc, act: async () => undefined, busy: false, messageBusy: false, renderingTotal: 0 };
};
const OFFER = { type: 'draft_offer' as const, id: 'gl_hm_offer', idea: 'Pip and Tam fly a kite.' };

export function HandmadeGallery() {
  const doc = React.useMemo(storyboardDoc, []);
  const studio = React.useMemo(() => ({ doc }) as unknown as StudioController, [doc]);
  const offer = React.useMemo(offerStudio, []);
  const card = doc.conversation[0].cards![0] as Extract<Card, { type: 'handmade_plan' }>;
  return (
    <div className="grid gap-4 sm:grid-cols-2" data-slot="handmade-gallery">
      <figure className="m-0 space-y-1.5">
        <figcaption className="text-[11px] font-medium text-[var(--ds-muted)]">Handmade book · a cast card drawn by the artist</figcaption>
        <HandmadeCastCard card={drawn} urlFor={urlFor} onLook={() => undefined} />
      </figure>
      <figure className="m-0 space-y-1.5">
        <figcaption className="text-[11px] font-medium text-[var(--ds-muted)]">Someone only in the words</figcaption>
        <HandmadeCastCard card={words} urlFor={urlFor} onLook={() => undefined} onSnap={() => undefined} onPick={() => undefined} />
      </figure>
      <figure className="m-0 space-y-1.5">
        <figcaption className="text-[11px] font-medium text-[var(--ds-muted)]">The look card · drawn like the cover</figcaption>
        <LookCard look={look} urlFor={urlFor} onChange={() => undefined} />
      </figure>
      <figure className="m-0 space-y-1.5">
        <figcaption className="text-[11px] font-medium text-[var(--ds-muted)]">The storyboard card · every word kept</figcaption>
        <HandmadePlanCard card={card} message={doc.conversation[0]} studio={studio} />
      </figure>
      <figure className="m-0 space-y-1.5">
        <figcaption className="text-[11px] font-medium text-[var(--ds-muted)]">The chat’s draft offer · makes the storyboard, never a new story</figcaption>
        <DraftOfferCard card={OFFER} studio={offer} />
      </figure>
      <DrawDemos />
      <figure className="m-0 space-y-1.5">
        <figcaption className="text-[11px] font-medium text-[var(--ds-muted)]">The artist’s name · hidden on shared copies</figcaption>
        <BylineControls view={hidden} urlFor={urlFor} onHide={() => undefined} onBox={() => undefined} onNoName={() => undefined} onRetry={() => undefined} />
      </figure>
      <figure className="m-0 space-y-1.5">
        <figcaption className="text-[11px] font-medium text-[var(--ds-muted)]">No name found · draw a box over it</figcaption>
        <BylineControls view={noBox} urlFor={urlFor} onHide={() => undefined} onBox={() => undefined} onNoName={() => undefined} onRetry={() => undefined} />
      </figure>
    </div>
  );
}

export default HandmadeGallery;
