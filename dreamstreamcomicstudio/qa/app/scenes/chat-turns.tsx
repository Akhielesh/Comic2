// QA scene `chat-turns`: every state an answer can be in, one under the other, in the real ChatMessageView on synthetic
// data (no network, no spend): waiting, slow, tools, switched, thinking, writing, finished, stopped, cut and each failure.
//
//   ?surface=app&scene=chat-turns
//
// What it checks: one line above the answer in every state, no answer actions under an empty answer, and failure cards
// whose way forward fits the cause.

import React, { useMemo } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, INK, OVERLINE } from '../../../components/chat/studioDesign';
import { ChatMessageView } from '../../../components/chat/ChatMessageView';
import { CHAT_COLUMN } from '../../../components/chat/chatColumn';
import { setTurnLive, type TurnLive } from '../../../services/chatStreams';
import type { ChatFailureKind } from '../../../services/chatErrors';
import type { ChatTurn } from '../../../services/chatStorage';
import type { QaAppScene } from '../index';

const noop = () => undefined;
const ANSWER = 'Low tide is at 07:42 and high tide at 14:05.\n\n- Set off before nine, while the path is dry.\n- Be back over the causeway by noon.\n\n1. Check the board at the harbour.\n2. Tell someone when you expect to be back.';

interface State {
  name: string;
  turn: Partial<ChatTurn>;
  /** A run in progress: how long ago it began and entered this phase, and its live facts. */
  live?: Omit<TurnLive, 'startedAt' | 'phaseAt'> & { ago: number };
}

const failed = (name: string, kind: ChatFailureKind, extra: Partial<NonNullable<ChatTurn['failure']>> = {}): State => ({
  name, turn: { content: '', error: true, failure: { kind, model: 'fixture/large', modelName: 'Fixture Large', ...extra } }
});

const STATES: State[] = [
  { name: 'Just sent', turn: {}, live: { phase: 'preparing', ago: 300 } },
  { name: 'The server is starting', turn: {}, live: { phase: 'preparing', ago: 6_000 } },
  { name: 'Asking, longer than usual', turn: {}, live: { phase: 'asking', accepted: true, modelName: 'Fixture Large', expectedMs: 4_000, ago: 14_000 } },
  { name: 'Switched', turn: {}, live: { phase: 'asking', accepted: true, modelName: 'Fixture Mini', fromName: 'Fixture Large', reason: 'MODEL_TIMEOUT', ago: 4_000 } },
  { name: 'Thinking', turn: { reasoning: 'The person wants tide times.\nLow water first, then the way back before the path floods.' }, live: { phase: 'thinking', accepted: true, modelName: 'Fixture Mid', ago: 5_000 } },
  {
    name: 'Using tools',
    turn: {
      activity: [
        { tool: 'web_search', status: 'done', round: 1, query: 'tide times harbour', summary: '6 results' },
        { tool: 'get_weather', status: 'running', round: 1, query: 'Harbour, Saturday' },
        { tool: 'get_news', status: 'running', round: 1 }
      ]
    },
    live: { phase: 'tools', accepted: true, modelName: 'Fixture Mid', ago: 8_000 }
  },
  { name: 'Writing', turn: { content: 'Low tide is at 07:42 and high' }, live: { phase: 'writing', accepted: true, modelName: 'Fixture Mid', ago: 9_000 } },
  {
    name: 'Finished, after a switch',
    turn: {
      content: ANSWER, model: 'fixture/fixture-mini', requestedModel: 'fixture/fixture-large', durationMs: 12_400, reasoning: 'Tide times, then the way back.',
      attempts: [
        { model: 'fixture/fixture-large', modelName: 'Fixture Large', provider: 'openrouter', ok: false, code: 'MODEL_TIMEOUT', ms: 9_000 },
        { model: 'fixture/fixture-mini', modelName: 'Fixture Mini', provider: 'openrouter', ok: true, ttftMs: 800, ms: 3_400 }
      ],
      toolEvents: [
        { tool: 'web_search', ok: true, query: 'tide times harbour', summary: '6 results' },
        { tool: 'get_weather', ok: false, query: 'Harbour, Saturday', summary: 'The weather service did not answer' }
      ] as ChatTurn['toolEvents'],
      citations: [{ url: 'https://tides.example.test/harbour', title: 'Harbour tide tables' }, { url: 'https://coast.example.test/paths', title: 'Paths that flood' }]
    }
  },
  { name: 'Finished, plain', turn: { content: 'About twenty minutes on foot.', model: 'fixture/fixture-mid', durationMs: 1_900 } },
  { name: 'Stopped part-way', turn: { content: 'Low tide is at 07:42 and high', stopped: true } },
  { name: 'Stopped before a word', turn: { stopped: true } },
  { name: 'Out of length', turn: { content: 'Low tide is at 07:42, and the path stays', model: 'fixture/fixture-mid', durationMs: 22_000, finishReason: 'length' } },
  { name: 'Connection lost part-way', turn: { content: 'Low tide is at 07:42 and high', interrupted: { kind: 'connection-lost', partial: true } } },
  failed('Too slow', 'timeout'),
  failed('Busy', 'busy', { retryAfterSec: 20 }),
  failed('Many requests', 'too-fast', { retryAfterSec: 20 }),
  failed('Our key turned down', 'service-refused'),
  failed('A picture on Free only', 'model-cannot', { code: 'NO_FREE_VISION_MODEL' }),
  failed('Not available', 'model-unavailable'),
  failed('Needs a key', 'needs-key'),
  failed('Offline', 'offline'),
  failed('Our side', 'server'),
  { name: 'Failed while answering again', turn: { content: 'About twenty minutes on foot.', durationMs: 1_900, variants: [{ content: 'About twenty minutes on foot.', durationMs: 1_900, createdAt: 1 }], failure: { kind: 'timeout', modelName: 'Fixture Large', model: 'fixture/large' } } }
];

function ChatTurnsScene() {
  const turns = useMemo(() => STATES.map((state, i) => {
    const now = Date.now();
    const id = `qa-turn-${i}`;
    if (state.live) {
      const { ago, ...live } = state.live;
      setTurnLive(id, { ...live, startedAt: now - ago, phaseAt: now - ago });
    }
    return { ...state, turn: { id, role: 'assistant', content: '', createdAt: now, startedAt: now - (state.live?.ago ?? 0), ...state.turn } as ChatTurn };
  }), []);
  return (
    <main aria-labelledby="chat-turns-title" className={cn('min-h-[100dvh] min-w-0 px-3 py-6 sm:px-4', CANVAS_BG, INK)}>
      <h1 id="chat-turns-title" className="sr-only">Every state of an answer</h1>
      <div className={cn(CHAT_COLUMN, 'space-y-8')}>
        {turns.map(({ name, turn, live }) => (
          <section key={turn.id} aria-label={name} data-qa-state={name}>
            <h2 className={cn('mb-2', OVERLINE)}>{name}</h2>
            <ChatMessageView
              turn={turn} sessionId="qa" isLast generating={Boolean(live)} onRegenerate={noop} onBranch={noop} onSelectVariant={noop}
              onFailureAction={noop} onContinue={noop} canUseAuto
            />
          </section>
        ))}
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'chat-turns', title: 'Chat: every state of an answer', Scene: ChatTurnsScene };
export default scene;
