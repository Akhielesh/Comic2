// QA scene `work-receipts` (kids-talk ag-receipts; the scene contract is in qa/app/index.tsx): a Director reply with its
// work receipt (docs/features/work-receipts.md), in the real reply rows. The row under the reply reads "Changed 4 things
// · Details" and shares its line with the rating; Details list each change with its own Undo (inline on a tablet or a
// desktop, a bottom sheet from a 44 px row on a phone), the redraw of page 1 with "Keep the previous version", and the
// turn's steps.
//
//   ?surface=app&scene=work-receipts                     the redraw landed
//                                   &state=drawing       page 1 still drawing (no button on it yet)
//                                   &state=changed       the title changed since (that item says so, no Undo)
//                                   &voice=young         an under-13 account (everyday words)
//
// Over the browser-safe QA controller (components/comicstudio/testing/qaController.ts): nothing reaches the network and
// nothing spends; an Undo is a real patch on the scene's copy of the comic, recorded in window.__qaOps. Synthetic comic
// and words only.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import type { ComicDoc } from '../../../shared/comic/doc';
import type { Voice } from '../../../shared/comic/voice';
import { AssistantMessage, UserBubble } from '../../../components/comicstudio/conversation/MessageItem';
import { receiptDemo, type ReceiptDemoState } from '../../../components/comicstudio/conversation/receiptDemo';
import { QA_NOW, makeQaDoc } from '../../../components/comicstudio/testing/qaFixtures';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import type { QaAppScene } from '../index';

/** The scene's comic: lake-1p after the demo turn (an outfit, a title, a line, a redraw of page 1). */
export const workReceiptsSceneDoc = (voice: Voice, state: ReceiptDemoState): ComicDoc => {
  const base = { ...makeQaDoc('lake-1p'), id: 'proj_qa_work_receipts', conversation: [] };
  return receiptDemo(base, { voice, state, failedStep: state === 'changed', at: QA_NOW }).doc;
};

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

const Column: React.FC<{ voice: Voice; state: ReceiptDemoState }> = ({ voice, state }) => {
  const [init] = useState<QaSceneInit>(() => ({
    doc: workReceiptsSceneDoc(voice, state),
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
            <AssistantMessage key={m.id} msg={m} studio={studio} rating={m.id === last ? 'latest' : 'older'} />
          )
        )}
      </div>
    </div>
  );
};

function WorkReceiptsScene() {
  const state = useMemo(() => param<ReceiptDemoState>('state', ['landed', 'drawing', 'changed'], 'landed'), []);
  const voice = useMemo(() => param<Voice>('voice', ['young', 'simple', 'balanced', 'detailed'], 'balanced'), []);
  return (
    <main aria-labelledby="work-receipts-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <header className="mx-auto flex w-full min-w-0 max-w-3xl shrink-0 flex-col gap-2 px-4 pb-2 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Director chat</p>
        <h1 id="work-receipts-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          Work receipts
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>
          {state === 'drawing'
            ? 'Page 1 is still drawing: its line has no button yet.'
            : state === 'changed'
              ? 'The title changed after the reply, so that change can’t be undone here; one step couldn’t finish.'
              : 'What the reply changed, each change with its own Undo, and the redraw’s previous version.'}
        </p>
      </header>
      <Column voice={voice} state={state} />
    </main>
  );
}

const scene: QaAppScene = { id: 'work-receipts', title: 'Director chat: what a reply changed, with an Undo for each change', Scene: WorkReceiptsScene };
export default scene;
