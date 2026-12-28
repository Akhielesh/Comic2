// Gallery demo "Your book and its languages" (Settings → Gallery → Comic Studio): the book card on a comic half drawn
// (its cover and first pages as art, the rest as numbered plans, the chosen page large beside its panels in words) and
// the translation card with one line to look at. An invented comic drawn inline; nothing is sent and nothing spends.

import React from 'react';
import { createEmptyDoc, emptyRender, normalizeDoc, type ComicDoc, type Line, type Msg, type Page, type Panel } from '../../../shared/comic/doc';
import { applyOps } from '../../../shared/comic/ops';
import { lineSourceHash } from '../../../shared/comic/i18n';
import { TranslationCard } from '../i18n/TranslationCard';
import { Demo, useGalleryStudio } from '../style/StyleSamplesGallery';
import { BreakdownCard } from './BreakdownCard';

const INKS = ['#24405c', '#c65f3f', '#e2b04a', '#3f7f7a', '#6a5488'];

/** One simple drawn page: a wide shot over two smaller panels, in the book's colours. */
const drawing = (i: number): string => {
  const c = (k: number) => INKS[(i + k) % INKS.length];
  return `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1500"><rect width="1000" height="1500" fill="#fdfaf3"/>` +
      `<rect x="20" y="20" width="960" height="700" fill="${c(0)}"/><circle cx="${300 + i * 90}" cy="210" r="80" fill="${c(2)}"/>` +
      `<path d="M20 540 Q260 480 500 540 T980 540 V720 H20Z" fill="${c(3)}"/><path d="M${340 + i * 30} 500 h240 l-40 60 h-160z" fill="#fdfaf3"/>` +
      `<rect x="20" y="740" width="470" height="740" fill="${c(4)}"/><circle cx="255" cy="1060" r="130" fill="${c(1)}"/>` +
      `<rect x="510" y="740" width="470" height="740" fill="${c(1)}"/><circle cx="745" cy="1060" r="110" fill="${c(2)}"/></svg>`
  )}`;
};

const DRAWN = 3;
const pathOf = (n: number) => `gallery/book-page-${n}.png`;
/** The demo studio's pictures by path (the cover is page 0). */
const IMAGES: Readonly<Record<string, string>> = Object.fromEntries(Array.from({ length: DRAWN + 1 }, (_, n) => [pathOf(n), drawing(n)]));

const PAGES: ReadonlyArray<{ summary: string; beats: ReadonlyArray<[shot: Panel['shot'], action: string, words?: string]> }> = [
  { summary: 'Nila finds the harbour lamp has gone out', beats: [['establishing', 'The harbour before sunrise, every boat still'], ['medium', 'Nila lifts the cold lamp', 'It has never gone out before.'], ['close_up', 'Her breath fogs the glass']] },
  { summary: 'She rows out to ask the lighthouse', beats: [['wide', 'A small boat on flat grey water'], ['medium', 'Nila rows with the lamp between her knees'], ['insert', 'A thread of smoke still in the wick', 'Hold on.']] },
  { summary: 'The keeper trades a flame for a story', beats: [['full', 'The keeper opens the door in his slippers', 'You rowed? In this?'], ['close_up', 'Nila begins to tell it'], ['wide', 'The tower lit from inside']] },
  { summary: 'Home with the light, and the whole town awake', beats: [['wide', 'The little boat, glowing'], ['medium', 'Windows open one by one'], ['close_up', 'Nila sets the lamp back', 'There you are.']] }
];

/** An invented four-page comic: the cover and three pages drawn, the last one still a plan. */
export const bookGalleryDoc = (): ComicDoc => {
  const base = createEmptyDoc('doc_gallery_book', 'The Harbour Lamp', 1);
  const art = (n: number) => ({ ...emptyRender(), status: 'ready' as const, asset: { path: pathOf(n), source: 'generated' as const, at: 1, w: 1000, h: 1500 } });
  const line = (id: string, text: string): Line => ({ id, kind: 'speech', text });
  return normalizeDoc({
    ...base,
    format: { ...base.format, pageAspect: '2:3', pageCount: PAGES.length },
    style: { ...base.style, palette: INKS },
    cast: [{ id: 'gl_bk_nila', name: 'Nila', tier: 'lead', look: { summary: 'A girl in a yellow raincoat' }, refs: [], sheet: emptyRender() }],
    cover: { ...base.cover, render: art(0) },
    pages: PAGES.map(
      (p, i): Page => ({
        id: `gl_bk_pg${i + 1}`,
        n: i + 1,
        summary: p.summary,
        layout: 'One wide panel, then two side by side.',
        panels: p.beats.map(([shot, action, words], k) => ({
          id: `gl_bk_${i + 1}_${k + 1}`,
          n: k + 1,
          size: k === 0 ? 'wide' : 'medium',
          shot,
          action,
          castIds: ['gl_bk_nila'],
          lines: words ? [line(`gl_bk_l_${i + 1}_${k + 1}`, words)] : []
        })),
        render: i < DRAWN ? art(i + 1) : emptyRender(),
        balloons: []
      })
    )
  });
};

const LANGUAGES = ['es', 'fr', 'hi', 'ja', 'ko', 'pt'];

/** The same comic, all drawn, in six languages: one Korean line still wants a look. The words are copies: the card never shows them. */
export const translatedGalleryDoc = (): ComicDoc => {
  let doc = bookGalleryDoc();
  const lines = doc.pages.flatMap((p) => p.panels.flatMap((pn) => pn.lines));
  for (const lang of LANGUAGES) {
    doc = applyOps(doc, [
      { op: 'edition', lang, patch: {} },
      ...lines.map((l, i) => ({
        op: 'translation' as const,
        lang,
        lineId: l.id,
        patch: { text: l.text, status: 'reviewed' as const, sourceHash: lineSourceHash(l), at: 1, ...(lang === 'ko' && i === 1 ? { issue: { severity: 'major' as const, note: 'This reads more formal than Nila sounds.' } } : {}) }
      }))
    ]);
  }
  return doc;
};

const MESSAGE: Msg = { id: 'gl_bk_msg', role: 'assistant', text: '', at: 1 };

export function BookGallery() {
  const book = useGalleryStudio(React.useMemo(bookGalleryDoc, []), 'allowance', undefined, IMAGES);
  const translated = useGalleryStudio(React.useMemo(translatedGalleryDoc, []), 'allowance', undefined, IMAGES);
  return (
    <div className="flex flex-col gap-5" data-slot="book-gallery">
      <Demo title="Your book · drawn pages are the art, a page still to draw is its plan">
        <BreakdownCard card={{ type: 'breakdown', id: 'gl_bk_card', cover: true }} message={MESSAGE} studio={book} />
      </Demo>
      <Demo title="Its languages · one line to look at">
        <TranslationCard card={{ type: 'translation', id: 'gl_bk_tr', languages: LANGUAGES }} message={MESSAGE} studio={translated} />
      </Demo>
    </div>
  );
}

export default BookGallery;
