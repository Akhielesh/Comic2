// QA scene `picked-card` (kids-talk KID-2; the scene contract is in qa/app/index.tsx): the Director asks less
// (docs/features/live-agent.md § Picked for you, § Asking), in the real reply rows. A Picked card reports what it chose
// as picture tiles: a radiogroup whose picked tile shows a check and the word "Picked"; a tap on another applies it at
// once (pick_option, free, no model call) and the toast offers Undo.
//
//   ?surface=app&scene=picked-card                  a Picked card (6 pages; 4, 8 and 10 one tap away)
//                                 &state=drawing    a drawing: the look and the hero, just the hero, or just the look
//                                 &state=question   one clear question: what each choice means, one Recommended, You decide
//                                 &state=must-ask   who is in a photo: no You decide
//
// Tiles are 88 px at 320, 104 px from 390, 128 px on a tablet and 160 px on a desktop; a phone held sideways shows 4
// across; with ?dir=rtl the row and the arrow keys mirror. Over the browser-safe QA controller
// (components/comicstudio/testing/qaController.ts): nothing reaches the network and nothing spends; a pick, an answer
// or "You decide" is recorded in window.__qaOps. Synthetic comic and words only.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import { ToastHost } from '../../../components/ds/Toast';
import type { Card, ComicDoc, Msg } from '../../../shared/comic/doc';
import { AssistantMessage, UserBubble } from '../../../components/comicstudio/conversation/MessageItem';
import { QA_NOW, makeQaDoc, qaImagePath } from '../../../components/comicstudio/testing/qaFixtures';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import type { QaAppScene } from '../index';

export const PICKED_CARD_STATES = ['picked', 'drawing', 'question', 'must-ask'] as const;
export type PickedCardState = (typeof PICKED_CARD_STATES)[number];

const pages = (n: number) => ({
  id: `pc_p${n}`,
  label: `${n} pages`,
  visual: { kind: 'pages' as const, count: n },
  action: { type: 'patch' as const, ops: [{ op: 'format' as const, patch: { pageCount: n } }] }
});

/** The creator's drawing: a QA picture (the harness draws it; nothing is fetched). */
const DRAWING = qaImagePath('fox-drawing', 1200, 900);
const drawing = (id: string, label: string, consequence: string) => ({
  id,
  label,
  consequence,
  visual: { kind: 'drawing' as const, path: DRAWING },
  action: { type: 'patch' as const, ops: [] }
});

const CARDS: Record<PickedCardState, { ask: string; reply: string; card: Card }> = {
  picked: {
    ask: 'A fox who finds a hidden lake',
    reply: 'I planned it and made it 6 pages. Tap another length to change it.',
    card: { type: 'options', id: 'pc_pages', question: 'I made it 6 pages.', about: 'pages', blocking: false, picked: 'pc_p6', choices: [pages(4), pages(6), pages(8), pages(10)] }
  },
  drawing: {
    ask: 'Here is my drawing of the fox',
    reply: 'I love it! I used it for the look and the hero.',
    // As the server writes it (server/src/comic/refs/carried.ts drawingsPicked).
    card: {
      type: 'options',
      id: 'pc_drawing',
      question: 'I used your drawing for the look, and the fox in it as the hero.',
      about: 'drawing',
      blocking: false,
      picked: 'pc_dr_both',
      choices: [
        drawing('pc_dr_both', 'Draw like this', 'The look and the hero'),
        { id: 'pc_dr_hero', label: 'Just the hero', consequence: 'The hero only; the look stays as it was', visual: { kind: 'cast', characterId: 'pc_hero' }, action: { type: 'patch', ops: [] } },
        drawing('pc_dr_look', 'Just the look', 'Shows how to draw it')
      ]
    }
  },
  question: {
    ask: 'A comic about friends at the lake',
    reply: 'One thing before I plan it.',
    card: {
      type: 'options',
      id: 'pc_hero',
      question: 'Who is the hero?',
      allowCustom: true,
      choices: [
        { id: 'pc_fox', label: 'The fox', consequence: 'Page 1 opens in the woods', recommended: true },
        { id: 'pc_owl', label: 'The owl', consequence: 'Page 1 opens at night' },
        { id: 'pc_frog', label: 'The frog', consequence: 'Page 1 opens by the water' }
      ]
    }
  },
  'must-ask': {
    ask: 'Put this photo in the comic',
    reply: 'Before I draw anyone from it:',
    card: {
      type: 'options',
      id: 'pc_photo',
      question: 'Who is in this photo?',
      about: 'photo_person',
      allowCustom: true,
      choices: [
        { id: 'pc_maya', label: 'Maya', consequence: 'She becomes a character' },
        { id: 'pc_place', label: 'Just the place', consequence: 'Only the background is used' }
      ]
    }
  }
};

/** The scene's comic: lake-1p, the ask, and the reply carrying this state's card. */
export const pickedCardSceneDoc = (state: PickedCardState): ComicDoc => {
  const base = makeQaDoc('lake-1p');
  const { ask, reply, card } = CARDS[state];
  const msgs: Msg[] = [
    { id: 'pc_qa_u0', role: 'user', text: ask, at: QA_NOW + 900 },
    { id: 'pc_qa_a0', role: 'assistant', text: reply, at: QA_NOW + 1_000, cards: [card] }
  ];
  // The comic holds what its card picked: a tile reads Picked only while the comic still holds it (shared/comic/pickedTile.ts).
  const format = state === 'picked' ? { ...base.format, pageCount: 6 } : base.format;
  return { ...base, id: 'proj_qa_picked', format, conversation: msgs };
};

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

const Column: React.FC<{ state: PickedCardState }> = ({ state }) => {
  const [init] = useState<QaSceneInit>(() => ({ doc: pickedCardSceneDoc(state), tab: 'pages', caps: { simple: true } }));
  const studio = useQaController(init);
  const msgs = studio.doc?.conversation || [];
  const last = msgs[msgs.length - 1]?.id;
  return (
    <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-6 px-4 pb-8 pt-2 sm:px-6">
      <div role="log" aria-label="Messages" className="flex min-w-0 flex-col gap-6">
        {msgs.map((m) =>
          m.role === 'user' ? (
            <UserBubble key={m.id} text={m.text} attachments={m.attachments} urlFor={studio.urlFor} studio={studio} latest />
          ) : (
            <AssistantMessage key={m.id} msg={m} studio={studio} showSuggestions={m.id === last} />
          )
        )}
      </div>
    </div>
  );
};

const LEADS: Record<PickedCardState, string> = {
  picked: 'The Director picked and carried on: the picked tile is checked; a tap on another applies it free, with Undo.',
  drawing: 'A drawing is used for the look and the hero; a tap keeps just the hero or just the look.',
  question: 'One clear question: what each choice means, one Recommended, and You decide.',
  'must-ask': 'Only the creator can answer this: no You decide.'
};

function PickedCardScene() {
  const state = useMemo(() => param<PickedCardState>('state', PICKED_CARD_STATES, 'picked'), []);
  const dir = useMemo(() => param<'ltr' | 'rtl'>('dir', ['ltr', 'rtl'], 'ltr'), []);
  return (
    <main aria-labelledby="picked-card-title" dir={dir} className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <header className="mx-auto flex w-full min-w-0 max-w-3xl shrink-0 flex-col gap-2 px-4 pb-2 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Director chat</p>
        <h1 id="picked-card-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          Picked for you
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>{LEADS[state]}</p>
      </header>
      <Column state={state} />
      <ToastHost />
    </main>
  );
}

const scene: QaAppScene = { id: 'picked-card', title: 'Director chat: Picked for you tiles and one clear question', Scene: PickedCardScene };
export default scene;
