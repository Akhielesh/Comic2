// QA scene `chat-picker`: choosing who answers a chat, and the search box (Command K), on synthetic models with every
// state a row can have. The two GETs it needs are answered here; nothing reaches the network and nothing spends.
//
//   ?surface=app&scene=chat-picker            the model picker
//   ?surface=app&scene=chat-picker&open=search the search box

import React, { useMemo } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, INK } from '../../../components/chat/studioDesign';
import { ChatModelPicker } from '../../../components/chat/ChatModelPicker';
import { CommandPalette } from '../../../components/chat/CommandPalette';
import { createEmptySession } from '../../../services/chatStorage';
import type { CatalogModel } from '../../../services/modelCatalog';
import type { ModelHealthReport } from '../../../shared/chatStream';
import type { QaAppScene } from '../index';

const MIN = 60_000;
const model = (id: string, name: string, description: string, price: number, patch: Partial<CatalogModel> = {}): CatalogModel => ({
  id, name, description, source: 'openrouter', createdAt: 1, inputModalities: ['text'], outputModalities: ['text'], supportedParameters: ['tools'],
  pricing: { promptPerToken: price / 4e6, completionPerToken: price / 1e6, imagePerImage: 0, requestFlat: 0 },
  pricingKnown: true, pricingOrigin: 'provider', catalogOrigin: 'live', isFree: price === 0, costClass: price === 0 ? 'free_verified' : 'paid',
  supportsImageOutput: false, supportsImageInput: false, supportsJsonOutput: true, roles: ['text-brain'], costBand: 'low', drawbacks: [], possibilities: [], ...patch
});
const reads: Partial<CatalogModel> = { inputModalities: ['text', 'image'], supportsImageInput: true };
const thinks: Partial<CatalogModel> = { supportedParameters: ['tools', 'reasoning'] };
const MODELS: CatalogModel[] = [
  model('anthropic/harbour-3', 'Harbour 3', 'Careful with long documents and code. Follows instructions closely.', 15, { ...reads, ...thinks, createdAt: 9 }),
  model('openai/lantern-large', 'Lantern Large', 'An all-round model for writing, planning and pictures.', 10, { ...reads, createdAt: 8 }),
  model('google/pier-flash', 'Pier Flash', 'Quick answers to everyday questions.', 2.5, { ...reads, createdAt: 7 }),
  model('deepseek/tide-chat', 'Tide Chat', 'Good at maths and code for little.', 0.9, { ...thinks, createdAt: 6 }),
  model('qwen/reef-72b', 'Reef 72B', 'Strong in many languages.', 0.6, { createdAt: 5 }),
  model('mistralai/gull-medium', 'Gull Medium', 'Short, direct answers in European languages.', 2, { createdAt: 4 }),
  model('qwen/reef-405b:free', 'Reef 405B with a very long name that has to end somewhere on a phone', 'A very large open model.', 0, { createdAt: 3 }),
  model('nvidia/mole-70b', 'Mole 70B', 'An open model for long answers.', 0, { source: 'nvidia', createdAt: 2 }),
  model('openai/own-key-model', 'Own Key Model', 'Runs on your own account.', 8, { source: 'openai', createdAt: 2 }),
  ...Array.from({ length: 48 }, (_, i) => model(`other/buoy-${i + 1}`, `Buoy ${i + 1}`, 'A small open model.', 0.2))
];

const report = (): ModelHealthReport => ({
  checkedAt: new Date().toISOString(),
  models: {
    'anthropic/harbour-3': { state: 'working', ok: 12, failed: 0, p50TtftMs: 1200 },
    'openai/lantern-large': { state: 'slow', ok: 4, failed: 1, p50TtftMs: 11_000 },
    'google/pier-flash': { state: 'working', ok: 40, failed: 1, p50TtftMs: 600 },
    'qwen/reef-72b': { state: 'trouble', ok: 0, failed: 5, lastFailAt: Date.now() - 4 * MIN }
  },
  providers: { nvidia: { state: 'trouble', ok: 0, failed: 6 } }
});

/** Answers this scene's two reads in the page; everything else goes on as before. */
const answerInPage = () => {
  const real = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (url.includes('/api/models/catalog')) return json({ models: MODELS, count: MODELS.length, total: MODELS.length, fetchedAt: Date.now(), degraded: false });
    if (url.includes('/api/chat/models/health')) return json(report());
    return real(input, init);
  };
};

const noop = () => undefined;
const chat = (id: string, title: string, hoursAgo: number) =>
  createEmptySession({ id, title, updatedAt: Date.now() - hoursAgo * 60 * MIN, turns: [{ id: `${id}-t`, role: 'user', content: title, createdAt: 1 }] });

function PickerScene() {
  const search = new URLSearchParams(window.location.search).get('open') === 'search';
  useMemo(answerInPage, []);
  return (
    <main aria-labelledby="picker-title" className={cn('min-h-[100dvh] min-w-0', CANVAS_BG, INK)}>
      <h1 id="picker-title" className="sr-only">Choosing a model</h1>
      {search ? (
        <CommandPalette
          open onClose={noop} onResume={noop} onAsk={noop}
          sessions={[chat('a', 'Harbour festival comic', 1), chat('b', 'Names for the dog', 27), chat('c', 'Lantern colours', 80)]}
          commands={{
            newChat: noop, talk: noop, chooseModel: noop, exportChat: noop, openView: noop, openSettings: noop, openBoard: noop, openComic: noop, setTheme: noop,
            theme: 'light', boards: [{ id: '1', name: 'Harbour money' }], comics: [{ id: '2', name: 'The Lantern Keeper' }]
          }}
        />
      ) : (
        <ChatModelPicker selectedModelId="google/pier-flash" hasMessages recentIds={['google/pier-flash', 'openai/lantern-large']} onSelect={noop} onSelectAuto={noop} onClose={noop} />
      )}
    </main>
  );
}

const scene: QaAppScene = { id: 'chat-picker', title: 'Chat: the model picker and the search box', Scene: PickerScene };
export default scene;
