// QA scene `adaptive-reply` (kids-talk KID-1; the scene contract is in qa/app/index.tsx): the Director's reply in the
// creator's voice (docs/features/simple-creation.md), in the real reply rows. The reply shows the voice's sentences and
// the rest waits behind More — a 44 px row on a phone, an inline link that opens the words on a tablet or a desktop —
// and the next-step chips stop at the voice's cap.
//
//   ?surface=app&scene=adaptive-reply                    balanced
//                                   &voice=young         an under-13 account (two short sentences, two chips)
//                                   &voice=simple|detailed
//                                   &state=question      the reply asks something with options: no chips under it
//
// Over the browser-safe QA controller (components/comicstudio/testing/qaController.ts): nothing reaches the network and
// nothing spends; a chip or an option is recorded in window.__qaOps. The reply is split the way the server splits it for
// this screen (shapeReply after the voice's shown sentences). Synthetic comic and words only.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import { Segmented } from '../../../components/ds';
import type { ComicDoc, Msg, NextStep, RenderState } from '../../../shared/comic/doc';
import { shapeReply, voiceProfile, type Surface, type Voice } from '../../../shared/comic/voice';
import { AssistantMessage, UserBubble } from '../../../components/comicstudio/conversation/MessageItem';
import { ADAPTIVE_REPLIES } from '../../../components/comicstudio/voice/AdaptiveReplyGallery';
import { surfaceOf } from '../../../components/comicstudio/voice/studioHint';
import { useFormFactor } from '../../../components/comicstudio/mobile/useFormFactor';
import { QA_NOW, makeQaDoc } from '../../../components/comicstudio/testing/qaFixtures';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import type { QaAppScene } from '../index';

export type AdaptiveReplyState = 'reply' | 'question';

const STEPS: NextStep[] = [
  { label: 'Draw page 2', say: 'Draw page 2' },
  { label: 'Darker red', say: 'Make the cape a darker red' },
  { label: 'Add a sidekick', say: 'Add a sidekick for Mia' },
  { label: 'Change the look', say: 'Try another look' },
  { label: 'Read it', say: 'Read it to me' }
];

const settled = <R extends RenderState>(r: R): R => (r.status === 'queued' || r.status === 'rendering' ? { ...r, status: 'ready' } : r);

/** The scene's comic: lake-1p with nothing drawing, the ask, and the reply in this voice, split for this screen. */
export const adaptiveReplySceneDoc = (voice: Voice, surface: Surface, state: AdaptiveReplyState): ComicDoc => {
  const base = makeQaDoc('lake-1p');
  const shaped = shapeReply(ADAPTIVE_REPLIES[voice], voiceProfile(voice, surface).shown);
  const reply: Msg =
    state === 'question'
      ? {
          id: 'ar_qa_a0',
          role: 'assistant',
          text: voice === 'young' ? 'What should Mia’s cape look like?' : 'Which red should Mia’s cape be?',
          at: QA_NOW + 1_000,
          cards: [
            {
              type: 'options',
              id: 'ar_qa_options',
              question: voice === 'young' ? 'Pick a cape' : 'Pick a red',
              choices: [
                { id: 'ar_bright', label: 'Bright red' },
                { id: 'ar_dark', label: 'Dark red' },
                { id: 'ar_stripes', label: 'Red with gold stripes' }
              ]
            }
          ],
          nextSteps: STEPS
        }
      : { id: 'ar_qa_a0', role: 'assistant', text: shaped.text, ...(shaped.more ? { more: shaped.more } : {}), at: QA_NOW + 1_000, nextSteps: STEPS };
  const msgs: Msg[] = [{ id: 'ar_qa_u0', role: 'user', text: 'Make Mia’s cape red and plan page 2', at: QA_NOW + 900 }, reply];
  return {
    ...base,
    id: 'proj_qa_adaptive_reply',
    conversation: msgs,
    // The comic's own choice is the voice (young: an under-13 account, whose Simple stays young).
    settings: { ...base.settings, voice: voice === 'young' ? 'simple' : voice },
    pages: base.pages.map((p) => ({ ...p, render: settled(p.render) })),
    cast: base.cast.map((c) => ({ ...c, sheet: settled(c.sheet) })),
    places: base.places.map((p) => ({ ...p, sheet: settled(p.sheet) })),
    style: { ...base.style, options: base.style.options.map((o) => ({ ...o, render: settled(o.render) })) },
    cover: { ...base.cover, render: settled(base.cover.render) }
  };
};

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

const Column: React.FC<{ voice: Voice; state: AdaptiveReplyState; surface: Surface }> = ({ voice, state, surface }) => {
  const [init] = useState<QaSceneInit>(() => ({
    doc: adaptiveReplySceneDoc(voice, surface, state),
    tab: 'pages',
    caps: { simple: true, ...(voice === 'young' ? { youngCreator: true as const } : {}) }
  }));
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

function AdaptiveReplyScene() {
  const ff = useFormFactor();
  const surface = surfaceOf(ff);
  const state = useMemo(() => param<AdaptiveReplyState>('state', ['reply', 'question'], 'reply'), []);
  const [voice, setVoice] = useState<Voice>(() => param<Voice>('voice', ['young', 'simple', 'balanced', 'detailed'], 'balanced'));
  return (
    <main aria-labelledby="adaptive-reply-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <header className="mx-auto flex w-full min-w-0 max-w-3xl shrink-0 flex-col gap-2 px-4 pb-2 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Director chat</p>
        <h1 id="adaptive-reply-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          Adaptive reply
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>
          {state === 'question' ? 'A reply that asks: its options are the next step, so no chips sit under it.' : 'The voice’s sentences, the rest behind More, and the voice’s chips.'}
        </p>
        {/* Four voices do not fit side by side on a phone without cutting "Balanced" short: a compact width stands the
            picker up, one row per voice (the ds answer for a container too narrow for its choices). */}
        <Segmented<Voice>
          label="Voice"
          className="w-full max-w-md"
          orientation={ff.widthClass === 'compact' ? 'vertical' : 'horizontal'}
          value={voice}
          onChange={setVoice}
          options={[
            { value: 'young', label: 'Young' },
            { value: 'simple', label: 'Simple' },
            { value: 'balanced', label: 'Balanced' },
            { value: 'detailed', label: 'Detailed' }
          ]}
        />
      </header>
      <Column key={`${voice}:${surface}`} voice={voice} state={state} surface={surface} />
    </main>
  );
}

const scene: QaAppScene = { id: 'adaptive-reply', title: 'Director chat: the reply in the creator’s voice (More, chips)', Scene: AdaptiveReplyScene };
export default scene;
