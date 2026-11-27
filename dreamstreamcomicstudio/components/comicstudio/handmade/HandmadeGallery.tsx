// Gallery demos (Settings → Gallery → Comic Studio) for a handmade book's cast and look: a cast card drawn by the artist,
// one only in the words, the look card and the storyboard's conversation card. Synthetic only: the "drawings" are
// SVG stick figures made here and the words are an invented line; never a real child's book.

import React from 'react';
import { createEmptyDoc, type Card, type ComicDoc, type Msg } from '../../../shared/comic/doc';
import { castIdOfName } from '../../../shared/comic/handmade/cast';
import { HANDMADE_LOOK_NAME, HANDMADE_LOOK_WORDS } from '../../../shared/comic/handmade/style';
import type { StudioController } from '../types';
import { ARTWORK_LINE, WORDS_LINE, type CastCardView, type LookView } from './castModel';
import { HandmadeCastCard } from './HandmadeCastCard';
import { HandmadePlanCard } from './HandmadePlanCard';
import { LookCard } from './LookCard';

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

const urlFor = (path: string | undefined) => (path === 'gallery:pip' ? figure('#e94b3c', '#7a4a21') : path === 'gallery:board' ? BOARD : undefined);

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

export function HandmadeGallery() {
  const doc = React.useMemo(storyboardDoc, []);
  const studio = React.useMemo(() => ({ doc }) as unknown as StudioController, [doc]);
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
    </div>
  );
}

export default HandmadeGallery;
