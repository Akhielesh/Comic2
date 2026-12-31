// @vitest-environment jsdom
// What a turn is allowed once, on a card's button, and what the picker's "Only the model I chose" sends. The request is
// read as the chat hands it over; services/chatRouting.test.ts holds what is then put on the wire. Real AIChatPlatform +
// chatStorage over an in-memory IndexedDB; the network and chrome are faked.
import React from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createFakeIndexedDb } from '../../tests/fakeIndexedDb';
import type { ChatSession } from '../../services/chatStorage';
import type { TurnFailureAction } from './TurnNotice';
import type { CatalogModel } from '../../services/modelCatalog';

const U = '77777777-7777-4777-8777-777777777777';

type Body = {
  messages: unknown[]; model?: string; source?: string; routing?: string; lockedSource?: string; preferredSource?: string;
  onlyThisModel?: boolean; allowPaidTurn?: boolean;
};
const net = vi.hoisted(() => ({ asked: [] as unknown[], catalog: [] as unknown[] }));
const asked = () => net.asked as Body[];

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: '77777777-7777-4777-8777-777777777777', email: 'u@example.com', user_metadata: { display_name: 'U' } } })
}));
vi.mock('../../services/billing', () => ({ getAdminAccess: vi.fn(async () => ({ isAdmin: false })) }));
vi.mock('../../services/modelCatalog', async (orig) => ({
  ...(await orig<typeof import('../../services/modelCatalog')>()),
  fetchModelCatalog: vi.fn(async () => ({ models: net.catalog }))
}));
// Every turn fails: the card's buttons are what is tested.
vi.mock('../../services/chatApi', async (orig) => ({
  ...(await orig<typeof import('../../services/chatApi')>()),
  sendChatMessageStream: vi.fn(async (body: unknown) => {
    net.asked.push(body);
    throw Object.assign(new Error('It did not answer.'), { status: 502, code: 'BAD_GATEWAY' });
  }),
  runSwarmStream: vi.fn(),
  updateChatMemory: vi.fn(async () => ({ memory: '' })),
  generateChatTitle: vi.fn(async () => ({ title: '' })),
  fetchFollowUps: vi.fn(async () => ({ suggestions: [] })),
  friendlyChatError: (e: unknown) => String((e as Error)?.message || e)
}));
vi.mock('../../services/clientContext', () => ({ gatherClientContext: vi.fn(async () => undefined) }));
vi.mock('../../services/telemetry', () => ({ captureError: vi.fn(), captureEvent: vi.fn() }));
vi.mock('../../services/recipes', () => ({ runRecipe: vi.fn() }));
vi.mock('./AllowanceBanner', () => ({ AllowanceBanner: () => null }));
vi.mock('../usage/UsageMeter', () => ({ UsageMeter: () => null }));
vi.mock('./ChatModelPicker', () => ({
  ChatModelPicker: (props: { onSelect: (m: CatalogModel) => void; onSelectAuto: (s: null) => void; onlyThisModel?: boolean; onOnlyThisModel?: (on: boolean) => void }) => (
    <div>
      <p data-testid="only">{props.onlyThisModel ? 'only' : 'any'}</p>
      <button onClick={() => props.onSelect(net.catalog[0] as CatalogModel)}>pick a model</button>
      <button onClick={() => props.onSelectAuto(null)}>pick auto</button>
      <button onClick={() => props.onOnlyThisModel?.(!props.onlyThisModel)}>only this model</button>
    </div>
  )
}));
vi.mock('../../services/supabase', async () => {
  const { createFakeChatSyncCloud, makeFakeChatSyncSupabase } = await import('../../services/chatSync.testkit');
  const fake = makeFakeChatSyncSupabase(createFakeChatSyncCloud());
  return {
    supabase: {
      ...fake,
      auth: {
        ...fake.auth,
        getSession: async () => ({ data: { session: null } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } })
      }
    }
  };
});
vi.mock('./ChatConversation', () => ({
  ChatConversation: (props: {
    session: ChatSession;
    onSend: (t: string, a: never[]) => void;
    onFailureAction: (turnId: string, action: TurnFailureAction) => void;
    onOpenModelPicker: () => void;
  }) => {
    const answer = [...props.session.turns].reverse().find((t) => t.role === 'assistant');
    const act = (action: TurnFailureAction) => () => answer && props.onFailureAction(answer.id, action);
    return (
      <div>
        <p data-testid="mode">{props.session.autoMode ? 'auto' : props.session.modelId}</p>
        <button onClick={() => props.onSend('Tides today', [])}>ask</button>
        <button onClick={act('use-auto')}>use auto</button>
        <button onClick={act('allow-paid')}>allow paid</button>
        <button onClick={props.onOpenModelPicker}>models</button>
      </div>
    );
  }
}));

const idb = createFakeIndexedDb();
vi.stubGlobal('indexedDB', idb);
afterAll(() => vi.unstubAllGlobals());

import { AIChatPlatform } from './AIChatPlatform';
import { listChatSessions, setChatSessionUser } from '../../services/chatStorage';
import { __resetChatStreamsForTests } from '../../services/chatStreams';
import { setLocalOwner } from '../../services/localOwner';
import { isFreeOnly, setFreeOnly } from '../../services/freeOnlyMode';
import { clearModelSelection, getLockedSource, setLockedSource } from '../../services/modelSelection';

vi.setConfig({ testTimeout: 40_000 });

const flush = async () => {
  for (let i = 0; i < 20; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
};
const click = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await flush();
};
const open = async () => {
  render(<AIChatPlatform onBack={() => {}} projects={[]} />);
  await screen.findByRole('button', { name: 'ask' }, { timeout: 15_000 });
  await flush();
};
const lastAsked = () => asked()[asked().length - 1];

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  clearModelSelection();
  idb.reset();
  __resetChatStreamsForTests();
  net.asked = [];
  net.catalog = [{
    id: 'fixture/one', name: 'Fixture One', source: 'openrouter', contextLength: 64_000, inputModalities: ['text'], outputModalities: ['text'], supportedParameters: ['tools'],
    pricing: { promptPerToken: 0.000001, completionPerToken: 0.000002, imagePerImage: 0, requestFlat: 0 },
    isFree: false, costClass: 'paid', roles: [], costBand: 'low', drawbacks: [], possibilities: []
  }];
  setFreeOnly(false);
  setLocalOwner(U);
  setChatSessionUser(U);
  await listChatSessions();
});
afterEach(() => {
  cleanup();
  clearModelSelection();
});

describe('Retry with Auto', () => {
  it('goes past a service held in Settings, for that one turn', async () => {
    setLockedSource('openai');
    await open();
    await click('ask');
    // An ordinary turn leaves the lock to services/chatRouting.ts, which sends it by name.
    expect(lastAsked().routing).toBeUndefined();
    await click('use auto');
    expect(asked()).toHaveLength(2);
    expect(lastAsked()).toMatchObject({ routing: 'auto' });
    for (const key of ['model', 'source', 'lockedSource', 'preferredSource'] as const) expect(lastAsked()[key], key).toBeUndefined();
    // The setting is as it was, and holds the next turn again.
    expect(getLockedSource()).toBe('openai');
    await click('ask');
    expect(lastAsked().routing).toBeUndefined();
  });

  it('takes a chat with a chosen model back to Auto', async () => {
    await open();
    await click('models');
    await click('pick a model');
    await click('ask');
    expect(lastAsked()).toMatchObject({ model: 'fixture/one', source: 'openrouter' });
    await click('use auto');
    expect(screen.getByTestId('mode').textContent).toBe('auto');
    expect(lastAsked().model).toBeUndefined();
  });
});

it('a paid model is allowed for one message, and Free only stays on', async () => {
  setFreeOnly(true);
  await open();
  await click('ask');
  expect(lastAsked().allowPaidTurn).toBeUndefined();
  await click('allow paid');
  expect(lastAsked().allowPaidTurn).toBe(true);
  expect(isFreeOnly()).toBe(true);
  await click('ask');
  expect(lastAsked().allowPaidTurn).toBeUndefined();
});

it('"Only the model I chose" goes with every turn of that chat until it is off, or Auto is back', async () => {
  await open();
  await click('models');
  await click('pick a model');
  await click('ask');
  expect(lastAsked().onlyThisModel).toBeUndefined();
  await click('models');
  await click('only this model');
  expect(screen.getByTestId('only').textContent).toBe('only');
  await click('ask');
  expect(lastAsked()).toMatchObject({ model: 'fixture/one', onlyThisModel: true });
  // It is kept with the chat.
  expect((await listChatSessions()).some((s) => s.onlyThisModel === true)).toBe(true);
  await click('pick auto');
  await click('ask');
  expect(lastAsked().onlyThisModel).toBeUndefined();
});
