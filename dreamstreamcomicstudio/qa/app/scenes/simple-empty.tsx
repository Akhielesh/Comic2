// QA scene `simple-empty` (KID-3; the scene contract is in qa/app/index.tsx): the empty studio as the young and simple
// voices see it (docs/features/simple-creation.md § The right book), in the real ConversationPane. One question, three
// picture starters ("The smallest rescuer", "The paper boat", "A robot friend in space": art the app already ships),
// the other ways in, and the calmer composer under them: the mic first, no Quality or Format chip, and the book's
// shape one row of + away ("Book shape").
//
//   ?surface=app&scene=simple-empty               a grown-up in the simple voice
//                                   &who=young    a young creator
//                                   &dir=rtl      the row and its swipe mirror with the page
//
// On a phone the starters are one swipe row (the next one peeks in); a phone held sideways, a tablet and a desktop
// show the three across. A tap sends the picture's premise as the first message, the same as typing it. Over the
// browser-safe QA controller (components/comicstudio/testing/qaController.ts): nothing reaches the network and
// nothing spends; the send is a recorded op in window.__qaOps. Synthetic comic only.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import { ToastHost } from '../../../components/ds/Toast';
import type { ComicDoc } from '../../../shared/comic/doc';
import { ConversationPane } from '../../../components/comicstudio/conversation/ConversationPane';
import { makeQaDoc } from '../../../components/comicstudio/testing/qaFixtures';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import type { QaAppScene } from '../index';

export const SIMPLE_EMPTY_WHO = ['simple', 'young'] as const;
export type SimpleEmptyWho = (typeof SIMPLE_EMPTY_WHO)[number];

/** An empty comic; the simple voice is the comic's own setting, a young creator's comes from the account. */
export const simpleEmptySceneDoc = (who: SimpleEmptyWho): ComicDoc => {
  const base = makeQaDoc('empty');
  return who === 'simple' ? { ...base, id: 'proj_qa_simple_empty', settings: { ...base.settings, voice: 'simple' } } : { ...base, id: 'proj_qa_young_empty' };
};

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

const Pane: React.FC<{ who: SimpleEmptyWho }> = ({ who }) => {
  const [init] = useState<QaSceneInit>(() => ({
    doc: simpleEmptySceneDoc(who),
    tab: 'story',
    caps: who === 'young' ? { simple: true, youngCreator: true } : { simple: true }
  }));
  const studio = useQaController(init);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ConversationPane studio={studio} />
    </div>
  );
};

function SimpleEmptyScene() {
  const who = useMemo(() => param<SimpleEmptyWho>('who', SIMPLE_EMPTY_WHO, 'simple'), []);
  const dir = useMemo(() => param<'ltr' | 'rtl'>('dir', ['ltr', 'rtl'], 'ltr'), []);
  return (
    <main aria-labelledby="simple-empty-title" dir={dir} className={cn('flex h-[100dvh] min-h-0 min-w-0 flex-col', CANVAS_BG, INK)}>
      <header className="mx-auto flex w-full min-w-0 max-w-3xl shrink-0 flex-col gap-1 px-4 pb-2 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Director chat</p>
        <h1 id="simple-empty-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          Start from a picture
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>
          {who === 'young' ? 'A young creator’s empty studio' : 'The simple voice’s empty studio'}: three picture starters and a calmer composer.
        </p>
      </header>
      <Pane who={who} />
      <ToastHost />
    </main>
  );
}

const scene: QaAppScene = { id: 'simple-empty', title: 'Director chat: the empty studio for young and simple creators', Scene: SimpleEmptyScene };
export default scene;
