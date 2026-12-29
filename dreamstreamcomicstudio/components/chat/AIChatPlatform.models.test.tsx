// @vitest-environment jsdom
// Chat's models and handoffs, end to end in the real AIChatPlatform over an in-memory IndexedDB (fx-chatmodels):
//  - the Library's "Use in chat" for a picture opens a NEW chat in Auto that can take it, and the turn goes to a model
//    that sees pictures (code-chat-auto-no-images);
//  - with the model selector hidden in Settings, "Branch + new model" opens Settings → General instead of an invisible
//    picker that locked the page and popped up later; a Settings lock reads "Locked · <name>" in the header pill and
//    gives the chat its features (code-chat-hidden-picker-dead-actions);
//  - "Ask the chat" queued while Chat is still loading lands in a new chat, never dropped or over another chat's draft
//    (code-chat-ask-in-chat-race);
//  - "Talk by voice" is read once: a voice chat with spoken replies, and the flag leaves the address bar
//    (ux-app-voice-entry-noop, code-chat-voice-param-sticky).
// The network, the auth context and the heavy chrome are faked; the conversation pane is a probe that shows its props.
import React from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createFakeIndexedDb } from '../../tests/fakeIndexedDb';
import type { ChatAttachment, ChatSession } from '../../services/chatStorage';
import type { CatalogModel } from '../../services/modelCatalog';
import type { ChatModelFeatures } from '../../services/chatFeatures';

const U = '55555555-5555-4555-8555-555555555555';

const net = vi.hoisted(() => ({
  streams: [] as { body: { model?: string; source?: string; messages?: unknown[] }; resolve: (v: unknown) => void }[],
  catalog: [] as unknown[],
  /** Holds the chat list load (a slow IndexedDB on a cold open) until released. */
  gate: null as null | Promise<void>
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: '55555555-5555-4555-8555-555555555555', email: 'v@example.com', user_metadata: { display_name: 'V' } } })
}));
vi.mock('../../services/billing', () => ({ getAdminAccess: vi.fn(async () => ({ isAdmin: false })) }));
vi.mock('../../services/modelCatalog', async (orig) => ({
  ...(await orig<typeof import('../../services/modelCatalog')>()),
  fetchModelCatalog: vi.fn(async () => ({ models: net.catalog }))
}));
vi.mock('../../services/chatApi', () => ({
  sendChatMessageStream: vi.fn(
    (body: { model?: string }) =>
      new Promise((resolve) => {
        net.streams.push({ body, resolve });
      })
  ),
  runSwarmStream: vi.fn(),
  updateChatMemory: vi.fn(async () => ({ memory: '' })),
  generateChatTitle: vi.fn(async () => ({ title: '' })),
  friendlyChatError: (e: unknown) => String(e)
}));
vi.mock('../../services/chatStorage', async (orig) => {
  const real = await orig<typeof import('../../services/chatStorage')>();
  return {
    ...real,
    listChatSessions: vi.fn(async (...args: Parameters<typeof real.listChatSessions>) => {
      if (net.gate) await net.gate;
      return real.listChatSessions(...args);
    })
  };
});
vi.mock('../../services/clientContext', () => ({ gatherClientContext: vi.fn(async () => undefined) }));
vi.mock('../../services/telemetry', () => ({ captureError: vi.fn(), captureEvent: vi.fn() }));
vi.mock('../../services/recipes', () => ({ runRecipe: vi.fn() }));
vi.mock('./AllowanceBanner', () => ({ AllowanceBanner: () => null }));
vi.mock('../usage/UsageMeter', () => ({ UsageMeter: () => null }));
vi.mock('./ChatModelPicker', () => ({ ChatModelPicker: () => <div>Model picker</div> }));
vi.mock('../connectors/ConnectorsPage', () => ({ ConnectorsPage: () => null }));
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
// The Library: one picture to hand over.
vi.mock('./LibraryView', () => {
  const LibraryView = (props: { onUseInChat: (item: unknown) => void }) => (
    <button
      onClick={() =>
        props.onUseInChat({ id: 'lib-1', kind: 'image', origin: 'upload', name: 'harbour.png', url: 'data:image/png;base64,AAAA', mimeType: 'image/png', createdAt: 1 })
      }
    >
      Use harbour.png in chat
    </button>
  );
  return { LibraryView, default: LibraryView };
});
// The conversation pane as a probe: what it was given, and its two actions.
vi.mock('./ChatConversation', () => ({
  ChatConversation: (props: {
    session: ChatSession;
    features: ChatModelFeatures;
    seedText?: string;
    seedAttachment?: { name?: string; dataUrl?: string } | null;
    voiceEntry?: boolean;
    lockedModel?: { name: string } | null;
    onSend: (t: string, a: ChatAttachment[]) => void;
    onBranch: (turnId: string, chooseNew: boolean) => void;
  }) => (
    <div>
      <p data-testid="session">{props.session.id}</p>
      <p data-testid="turns">{props.session.turns.length}</p>
      <p data-testid="seed">{props.seedText || ''}</p>
      <p data-testid="attachment">{props.seedAttachment?.name || ''}</p>
      <p data-testid="vision">{props.features.vision ? 'sees pictures' : 'no pictures'}</p>
      <p data-testid="voice">{props.voiceEntry ? 'voice entry' : 'typed'}</p>
      <p data-testid="spoken">{props.session.spokenReplies ? 'spoken replies' : 'silent'}</p>
      <p data-testid="locked">{props.lockedModel?.name || ''}</p>
      <button
        onClick={() =>
          props.onSend('What is in it?', [
            { id: 'att-1', name: props.seedAttachment?.name || 'x.png', mimeType: 'image/png', kind: 'image', dataUrl: props.seedAttachment?.dataUrl || 'data:image/png;base64,AAAA' }
          ])
        }
      >
        send picture
      </button>
      <button onClick={() => props.onBranch(props.session.turns[props.session.turns.length - 1]?.id || '', true)}>branch new model</button>
    </div>
  )
}));

const idb = createFakeIndexedDb();
vi.stubGlobal('indexedDB', idb);
afterAll(() => vi.unstubAllGlobals());

import { AIChatPlatform } from './AIChatPlatform';
import { createEmptySession, listChatSessions, queueChatSeed, saveChatSession, setChatSessionUser, setLastActiveChatSessionId } from '../../services/chatStorage';
import { __resetChatStreamsForTests } from '../../services/chatStreams';
import { setLocalOwner } from '../../services/localOwner';
import { setLockedChatModel, setShowChatModelSelector } from '../../services/appSettings';
import { getActiveModelInfo } from '../../services/activeModelBeacon';

const model = (id: string, sees: boolean, contextLength: number): CatalogModel =>
  ({
    id,
    name: id === 'vendor/sees' ? 'Sees Pictures' : id === 'vendor/steady' ? 'Steady Model' : 'Long Text',
    source: 'openrouter',
    contextLength,
    inputModalities: sees ? ['text', 'image'] : ['text'],
    outputModalities: ['text'],
    supportedParameters: ['tools'],
    pricing: { promptPerToken: 0.000001, completionPerToken: 0.000002, imagePerImage: 0, requestFlat: 0 },
    isFree: false,
    costClass: 'paid',
    supportsImageOutput: false,
    supportsImageInput: sees,
    supportsJsonOutput: false,
    roles: [],
    costBand: 'low',
    drawbacks: [],
    possibilities: []
  }) as unknown as CatalogModel;
const TEXT = model('vendor/long-text', false, 400_000);
const SEES = model('vendor/sees', true, 32_000);
const STEADY = model('vendor/steady', true, 64_000);

const flush = async () => {
  for (let i = 0; i < 20; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
};
const mount = async () => {
  const view = render(<AIChatPlatform onBack={() => {}} projects={[]} />);
  await flush();
  return view;
};
const text = (id: string) => screen.getByTestId(id).textContent;

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  idb.reset();
  __resetChatStreamsForTests();
  net.streams = [];
  net.catalog = [TEXT, SEES, STEADY];
  net.gate = null;
  setLocalOwner(U);
  setChatSessionUser(U);
  window.history.replaceState(null, '', '/?view=chat');
  vi.stubGlobal('speechSynthesis', { getVoices: () => [], speak: vi.fn(), cancel: vi.fn() });
  vi.stubGlobal('SpeechSynthesisUtterance', class {});
  await listChatSessions();
});
afterEach(() => {
  cleanup();
  document.body.style.overflow = '';
});

const storedChat = async (over: Partial<ChatSession> = {}): Promise<ChatSession> => {
  const s = createEmptySession({
    title: 'Old chat',
    turns: [
      { id: 'u1', role: 'user', content: 'Plan the harbour pages', createdAt: 1 },
      { id: 'a1', role: 'assistant', content: 'Start with the morning.', createdAt: 2, durationMs: 800 }
    ],
    ...over
  });
  await saveChatSession(s);
  setLastActiveChatSessionId(s.id);
  return s;
};

describe('the Library hands a picture to Auto', () => {
  it('opens a new chat (never the blank one already there) that takes it, and the turn goes to a model that sees', async () => {
    net.catalog = [TEXT, SEES];
    const old = await storedChat();
    // A blank chat pinned to a model that cannot see pictures: reusing it is how the picture used to be refused.
    const blank = createEmptySession({ title: 'New chat', autoMode: false, modelId: TEXT.id, modelName: 'Long Text', source: 'openrouter' });
    await saveChatSession(blank);
    window.history.replaceState(null, '', '/?view=chat&cview=library');
    await mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Use harbour.png in chat' }));
    await flush();
    expect([old.id, blank.id]).not.toContain(text('session'));
    expect(text('turns')).toBe('0');
    expect(text('attachment')).toBe('harbour.png');
    expect(text('vision')).toBe('sees pictures');
    fireEvent.click(screen.getByRole('button', { name: 'send picture' }));
    await waitFor(() => expect(net.streams).toHaveLength(1));
    // Auto names no model: the server routes the turn, and a picture only to a model that sees (routes/chat.ts).
    expect(net.streams[0].body.model).toBeUndefined();
    expect(JSON.stringify(net.streams[0].body.messages)).toContain('image_url');
  });

  it('an Auto chat limited to a source with no model that sees hands the picture to Auto over every source', async () => {
    // Auto · NVIDIA here has no model that can see pictures (none of its models is in the catalog).
    net.catalog = [TEXT, SEES];
    const old = await storedChat({ autoMode: true, lockedSource: 'nvidia', modelId: null, modelName: 'Auto · NVIDIA', source: null });
    window.history.replaceState(null, '', '/?view=chat&cview=library');
    await mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Use harbour.png in chat' }));
    await flush();
    expect(text('session')).not.toBe(old.id);
    expect(text('vision')).toBe('sees pictures');
    expect(text('attachment')).toBe('harbour.png');
    fireEvent.click(screen.getByRole('button', { name: 'send picture' }));
    await waitFor(() => expect(net.streams).toHaveLength(1));
    expect(net.streams[0].body.model).toBeUndefined();
    expect(net.streams[0].body.source).not.toBe('nvidia');
  });

  it('a chat pinned to a model that cannot see pictures hands the picture to a new Auto chat', async () => {
    await storedChat({ autoMode: false, modelId: TEXT.id, modelName: 'Long Text', source: 'openrouter' });
    window.history.replaceState(null, '', '/?view=chat&cview=library');
    await mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Use harbour.png in chat' }));
    await flush();
    expect(text('vision')).toBe('sees pictures');
    expect(text('attachment')).toBe('harbour.png');
  });
});

describe('a Settings lock and a hidden selector', () => {
  it('"Branch + new model" opens Settings on General when the selector is hidden; no picker, now or later', async () => {
    await storedChat();
    setShowChatModelSelector(false);
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'branch new model' }));
    await flush();
    expect(screen.getByText('Locked model')).toBeInTheDocument();
    expect(screen.queryByText('Model picker')).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Close settings' })[0]);
    await flush();
    expect(document.body.style.overflow).toBe('');
    // Showing the selector again never pops a stale picker up.
    act(() => setShowChatModelSelector(true));
    await flush();
    expect(screen.queryByText('Model picker')).toBeNull();
  });

  it('with the selector shown, "Branch + new model" opens the picker', async () => {
    await storedChat();
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'branch new model' }));
    await flush();
    expect(screen.getByText('Model picker')).toBeInTheDocument();
  });

  it('an Auto chat answered by the lock says "Locked · <name>" and takes the locked model’s features', async () => {
    net.catalog = [TEXT, STEADY];
    setLockedChatModel({ id: STEADY.id, source: 'openrouter', name: 'Steady Model' });
    await storedChat();
    await mount();
    expect(text('locked')).toBe('Steady Model');
    expect(getActiveModelInfo()?.label).toBe('Locked · Steady Model');
    expect(text('vision')).toBe('sees pictures');
    fireEvent.click(screen.getByRole('button', { name: 'send picture' }));
    await waitFor(() => expect(net.streams).toHaveLength(1));
    expect(net.streams[0].body.model).toBe(STEADY.id);
  });

  it('a chat pinned to its own model keeps its name, not the lock', async () => {
    setLockedChatModel({ id: STEADY.id, source: 'openrouter', name: 'Steady Model' });
    await storedChat({ autoMode: false, modelId: TEXT.id, modelName: 'Long Text', source: 'openrouter' });
    await mount();
    expect(text('locked')).toBe('');
    expect(getActiveModelInfo()?.label).toBe('Long Text');
    expect(text('vision')).toBe('no pictures');
  });
});

describe('"Ask the chat" from elsewhere', () => {
  it('queued while Chat is still loading, it lands in a new chat once the chats are in; the old chat is untouched', async () => {
    const old = await storedChat();
    let release!: () => void;
    net.gate = new Promise<void>((r) => (release = r));
    render(<AIChatPlatform onBack={() => {}} projects={[]} />);
    await flush();
    expect(screen.queryByTestId('session')).toBeNull(); // still loading
    queueChatSeed('About this:\n\n"""\nthe lighthouse\n"""');
    await act(async () => release());
    await flush();
    expect(text('seed')).toContain('the lighthouse');
    expect(text('session')).not.toBe(old.id);
    expect(text('turns')).toBe('0');
    const again = (await listChatSessions()).find((s) => s.id === old.id);
    expect(again?.turns).toHaveLength(2);
  });

  it('queued while another Chat view is open (Library), it opens a new chat with it', async () => {
    await storedChat();
    window.history.replaceState(null, '', '/?view=chat&cview=library');
    await mount();
    await screen.findByRole('button', { name: 'Use harbour.png in chat' });
    act(() => queueChatSeed('Add this to my calendar: lunch Friday'));
    await flush();
    expect(text('seed')).toBe('Add this to my calendar: lunch Friday');
    expect(text('turns')).toBe('0');
  });
});

describe('"Talk by voice"', () => {
  it('opens a voice chat with spoken replies once; the flag leaves the address and a later visit is a normal chat', async () => {
    const old = await storedChat();
    window.history.replaceState(null, '', '/?view=chat&voice=1');
    const first = await mount();
    expect(window.location.search).toBe('?view=chat');
    expect(text('voice')).toBe('voice entry');
    expect(text('spoken')).toBe('spoken replies');
    expect(text('session')).not.toBe(old.id);
    first.unmount();
    await mount();
    expect(text('voice')).toBe('typed');
  });
});
