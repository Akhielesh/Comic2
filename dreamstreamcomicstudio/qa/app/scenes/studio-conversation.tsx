// QA scene `studio-conversation`: the studio's conversation (ConversationPane, its composer and its result cards) as
// the middle of the screen, on an invented nine-page book.
//
//   ?surface=app&scene=studio-conversation                 a drawn book: "Your book" shows its pages and cover
//                                         &show=partial    the same book half drawn: plans only where nothing is drawn
//                                         &show=languages  a translation into ten languages, one of them to review
//                                         &show=empty      a new comic
//                                         &voice=simple    the calm voices' composer
//                                         &busy=1          the Director is working
//
// Over the browser-safe QA controller (components/comicstudio/testing/qaController.ts): nothing reaches the network and
// nothing spends. The words are written here; the languages' words are copies of the source, which the card never shows.

import React, { useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, INK } from '../../../components/chat/studioDesign';
import { applyOps } from '../../../shared/comic/ops';
import { coverSpecHash, normalizeDoc, pageSpecHash, type Card, type ComicDoc, type Msg } from '../../../shared/comic/doc';
import { lineSourceHash } from '../../../shared/comic/i18n';
import { ConversationPane } from '../../../components/comicstudio/conversation/ConversationPane';
import { QA_NOW, makeQaDoc } from '../../../components/comicstudio/testing/qaFixtures';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import type { QaAppScene } from '../index';

export const SHOWS = ['book', 'partial', 'languages', 'empty'] as const;
export type StudioConversationShow = (typeof SHOWS)[number];

const TEN = ['es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ta', 'te', 'de', 'id'] as const;

const SUMMARIES = [
  'Maya takes the parcel as the first drops hit the tea stall',
  'Arjun cuts through the fish market to get ahead',
  'The two race side by side along the sea wall',
  'A flooded street stops Maya, and the pigeons show a way up',
  'Across the rooftops with the bicycle on her shoulder',
  'Arjun slips, and Maya goes back for him',
  'They share one bicycle through the last of the rain',
  'The door opens before anyone can knock',
  'The parcel was a pair of dry shoes, for her'
];
const ACTIONS = ['Rain over the harbour, the city going grey', 'Maya tucks the parcel under her coat', 'Arjun looks back over his shoulder', 'A close look at the wet address label', 'The pigeons lift off the wires together'];

/** Nine pages of the QA fixture with a story and colours of their own, all drawn (or the first four, for `partial`). */
const bookOf = (show: StudioConversationShow): ComicDoc => {
  const base = makeQaDoc('chat-14');
  const doc: ComicDoc = {
    ...base,
    // Nothing else is at work: the fixture's half-drawn look sample would read as a picture still on its way.
    style: { ...base.style, options: [], palette: ['#1f2a44', '#c8553d', '#e0a458', '#3d6b7d', '#5b4b8a'] },
    pages: base.pages.map((p, i) => ({
      ...p,
      summary: SUMMARIES[i % SUMMARIES.length],
      panels: p.panels.map((pn, j) => ({ ...pn, action: ACTIONS[(i + j) % ACTIONS.length] })),
      ...(show === 'partial' && i >= 4 ? { render: { status: 'none' as const, history: [] }, balloons: [] } : {})
    }))
  };
  // Drawn from the words above, so nothing reads as out of date.
  const drawn = { ...doc, pages: doc.pages.map((p) => (p.render.asset ? { ...p, render: { ...p.render, status: 'ready' as const, specHash: pageSpecHash(doc, p) } } : p)) };
  return { ...drawn, cover: { ...drawn.cover, render: { ...drawn.cover.render, specHash: coverSpecHash(drawn) } } };
};

/** Every line in ten languages, all reviewed but one Korean line. */
const translated = (doc: ComicDoc): ComicDoc => {
  const at = QA_NOW;
  let next = doc;
  for (const lang of TEN) {
    next = applyOps(next, [{ op: 'edition', lang, patch: {} }], at);
    const lines = doc.pages.flatMap((p) => p.panels.flatMap((pn) => pn.lines));
    next = applyOps(
      next,
      lines.map((l, i) => ({
        op: 'translation' as const,
        lang,
        lineId: l.id,
        patch: {
          text: l.text,
          status: 'reviewed' as const,
          sourceHash: lineSourceHash(l),
          at,
          ...(lang === 'ko' && i === 2 ? { issue: { severity: 'major' as const, note: 'This reads more formal than Maya sounds.' } } : {})
        }
      })),
      at
    );
  }
  return next;
};

export const studioConversationDoc = (show: StudioConversationShow): ComicDoc => {
  if (show === 'empty') return makeQaDoc('empty');
  let doc = bookOf(show);
  if (show === 'languages') doc = translated(doc);
  let at = QA_NOW - 90_000;
  const msgs: Msg[] = [];
  const user = (text: string) => msgs.push({ id: `sc_u${msgs.length}`, role: 'user', text, at: (at += 1000) });
  const reply = (text: string, cards?: Card[], extra: Partial<Msg> = {}) => msgs.push({ id: `sc_a${msgs.length}`, role: 'assistant', text, at: (at += 1000), ...(cards ? { cards } : {}), ...extra });
  user('A courier races the monsoon across the city with one parcel. Nine pages, and the ending should be kind.');
  reply(
    'I kept it to one day and one storm. Maya and Arjun start as rivals, and the flooded street in the middle is where that changes. The parcel stays closed until the last page, so the reader wonders with them.\n\nTwo things I would watch: page 5 has no words, which gives the rooftops room, and page 8 ends on the door so the turn to page 9 does the work.'
  );
  user('I love the wordless page. Can I see the whole book?');
  reply(show === 'partial' ? 'Here it is. Four pages are drawn and five are still plans.' : 'Here it is, cover to last page. Pick any page to see its panels.', [{ type: 'breakdown', id: 'sc_book', cover: true }]);
  if (show === 'languages') {
    user('Translate it into every language you can check well.');
    reply(
      'Translated into 10 languages. Korean has 1 line to review. 9 are ready to publish.',
      [{ type: 'translation', id: 'sc_tr', languages: [...TEN] }],
      { nextSteps: [{ label: 'Review translations', client: { type: 'open_tab', tab: 'languages' } }, { label: 'Publish', client: { type: 'open_share' } }] }
    );
  }
  return normalizeDoc({ ...doc, conversation: msgs });
};

const paramOf = (name: string): string | null => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get(name));
const showOf = (v: string | null): StudioConversationShow => ((SHOWS as readonly string[]).includes(v || '') ? (v as StudioConversationShow) : 'book');

/** `voice=simple`: the comic's own setting, as a person who asked the Director to talk simpler has it. */
const inVoice = (doc: ComicDoc, voice: string | null): ComicDoc => (voice === 'simple' ? { ...doc, settings: { ...doc.settings, voice: 'simple' } } : doc);

function StudioConversationScene() {
  const [init] = useState<QaSceneInit>(() => ({
    doc: inVoice(studioConversationDoc(showOf(paramOf('show'))), paramOf('voice')),
    tab: 'pages',
    mode: paramOf('mode') === 'pro' ? 'pro' : 'easy',
    caps: { admin: true, simple: true },
    ...(paramOf('img') === 'png' ? { img: 'png' as const } : {}),
    ...(paramOf('busy') === '1' ? { state: 'busy' as const } : {})
  }));
  const studio = useQaController(init);
  return (
    <main aria-label="Studio conversation" className={cn('flex h-[100dvh] min-h-0 min-w-0 flex-col', CANVAS_BG, INK)}>
      <h1 className="sr-only">Studio conversation</h1>
      <div className="min-h-0 flex-1">
        <ConversationPane studio={studio} />
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'studio-conversation', title: 'Studio conversation: composer, your book, translations', Scene: StudioConversationScene };
export default scene;
