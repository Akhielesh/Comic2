// QA scene `chat-context`: a long chat and the room its model has, in the real conversation, on invented data (no
// network, no spend: the summary comes from the same code the server falls back to, in the page).
//
//   ?surface=app&scene=chat-context                a long chat, summed up, on a model with room (also: &state=…)
//   ?surface=app&scene=chat-context&open=1         the context view over it
//
// States: summed (the summary stands for the older messages), full (nearly full, automatic off), small (a smaller model
// is picked than the chat needs), short (a few messages), auto (nobody picked a model).
//
// What it checks: the ring keeps its place beside a long model name at 320 px, the divider and the kept marks are quiet,
// the line before a question names the model and what it will read, and the view reads well in half a phone.

import React, { useEffect, useState } from 'react';
import { ChatConversation } from '../../../components/chat/ChatConversation';
import { createCompactor, type ChatContextControls } from '../../../components/chat/context/compactor';
import { roomOf } from '../../../components/chat/context/contextPlan';
import { CANVAS_BG, INK } from '../../../components/chat/studioDesign';
import { cn } from '../../../lib/utils';
import { deriveModelFeatures } from '../../../services/chatFeatures';
import { createEmptySession, type ChatSession, type ChatTurn } from '../../../services/chatStorage';
import type { CatalogModel } from '../../../services/modelCatalog';
import { TRIP_FIRST, TRIP_SECOND } from '../../../shared/context/longChats';
import { printOf, type ChatContextRecord } from '../../../shared/context/record';
import type { QaAppScene } from '../index';

type State = 'summed' | 'full' | 'small' | 'short' | 'auto';
const SIZES: Record<State, number> = { summed: 64_000, full: 24_000, small: 16_000, short: 200_000, auto: 0 };

const TALK = [...TRIP_FIRST, ...TRIP_SECOND];
const TURNS: ChatTurn[] = TALK.map((t, i) => ({ id: `qa-context-${i}`, role: t.role, content: t.text, createdAt: 1_760_000_000_000 + i * 60_000 }));

const SUMMARY = `## What you want
- A calm week in Lisbon for two adults and a child, with no more than one early start.
- Stay close to a park, and keep dinners before seven.

## Decided
- Nine nights, 4 to 13 May, in one apartment near the castle.
- The day trip is by train, not by car.

## Facts to keep
- The apartment costs 1,284 EUR for the stay and is held until 2 March: https://stay.example.com/alfama-22
- The aquarium is 25 EUR for an adult and 15 EUR for a child.

## Still open
- Which evening is best for the river cruise?`;

const contextOf = (state: State): ChatContextRecord | undefined => {
  const covered = Math.min(TURNS.length - 6, 12);
  const summary = { text: SUMMARY, through: TURNS[covered - 1].id, print: printOf(TURNS.slice(0, covered)), turns: covered, madeBy: 'model' as const, asked: true as const, rounds: 1, at: 1 };
  if (state === 'summed') return { summary, pinned: [TURNS[covered].id, TURNS[2].id] };
  if (state === 'full') return { auto: false };
  if (state === 'auto') return { measured: { model: 'fixture/large', size: 128_000, instructions: 3_900, tools: 7_200, memory: 240 } };
  return undefined;
};

const sessionOf = (state: State): ChatSession => ({
  ...createEmptySession({ id: `qa-context-${state}`, title: 'A week in Lisbon' }),
  ...(state === 'auto' ? { autoMode: true } : { modelId: 'fixture/large', modelName: 'Fixture: Large Preview', source: 'openrouter', autoMode: false }),
  turns: state === 'short' ? TURNS.slice(0, 4) : TURNS,
  context: contextOf(state)
});

const modelOf = (size: number): CatalogModel | null =>
  size ? ({ id: 'fixture/large', name: 'Fixture: Large Preview', contextLength: size, source: 'openrouter', inputModalities: ['text'], outputModalities: ['text'], supportedParameters: ['tools'] } as unknown as CatalogModel) : null;

const noop = () => undefined;

function ChatContextScene() {
  const asked = new URLSearchParams(window.location.search);
  const wanted = asked.get('state') as State | null;
  const state: State = wanted && wanted in SIZES ? wanted : 'summed';
  const [session, setSession] = useState(() => sessionOf(state));
  const [controls] = useState((): ChatContextControls => {
    let now = session;
    return createCompactor(
      {
        session: () => now,
        change: (_id, updater) => { now = updater(now); setSession(now); },
        room: (s) => roomOf(SIZES[state], s.context),
        source: () => 'openrouter'
      },
      async () => ({ text: SUMMARY, madeBy: 'model' as const, model: 'fixture/small' })
    );
  });
  useEffect(() => {
    if (asked.has('open')) document.querySelector<HTMLButtonElement>('[data-context-ring]')?.click();
  }, []);
  return (
    <main aria-labelledby="chat-context-title" className={cn('min-w-0', CANVAS_BG, INK)}>
      <h1 id="chat-context-title" className="sr-only">Chat context</h1>
      <div className="flex h-[100dvh] min-h-0 min-w-0 overflow-hidden">
        <ChatConversation
          session={session} features={deriveModelFeatures(modelOf(SIZES[state]))} busy={false} sidebarOpen={false} contextControls={controls} mcpServers={[]}
          onToggleSidebar={noop} onOpenModelPicker={noop} onSend={noop} onStop={noop} onBranch={noop} onRegenerate={noop} onEditUserMessage={noop} onSelectVariant={noop}
          onReasoningChange={noop} onDreamstreamToggle={noop} onToggleConnector={noop} onToggleMcpServer={noop} onRenameTitle={noop}
        />
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'chat-context', title: 'Chat: how full it is, the summary and the kept messages', Scene: ChatContextScene };
export default scene;
