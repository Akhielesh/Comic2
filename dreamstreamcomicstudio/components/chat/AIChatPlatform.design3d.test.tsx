// @vitest-environment jsdom
// A 3D design in a chat (`design_3d`, made by `build_3d_design`): the newest one goes back with the next request so the
// model changes it part by part, and a design open beside the chat follows the design each answer leaves.
// Real AIChatPlatform + chatStorage over an in-memory IndexedDB; the network, the conversation pane and the 3D panel
// are faked (no WebGL here). Synthetic data only.
import React from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createFakeIndexedDb } from '../../tests/fakeIndexedDb';
import type { ChatArtifact, ChatRequest } from '../../apiTypes';
import type { ChatSession } from '../../services/chatStorage';

const U = '77777777-7777-4777-8777-777777777777';

const net = vi.hoisted(() => ({
  streams: [] as { body: ChatRequest; resolve: (v: unknown) => void }[]
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: '77777777-7777-4777-8777-777777777777', email: 'u@example.com', user_metadata: { display_name: 'U' } } })
}));
vi.mock('../../services/billing', () => ({ getAdminAccess: vi.fn(async () => ({ isAdmin: false })) }));
vi.mock('../../services/modelCatalog', async (orig) => ({
  ...(await orig<typeof import('../../services/modelCatalog')>()),
  fetchModelCatalog: vi.fn(async () => ({ models: [] }))
}));
vi.mock('../../services/chatApi', () => ({
  sendChatMessageStream: vi.fn(
    (body: ChatRequest, opts: { signal?: AbortSignal }) =>
      new Promise((resolve, reject) => {
        net.streams.push({ body, resolve });
        opts.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      })
  ),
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
// The conversation pane: its buttons send, regenerate the last answer, and open the chat's first design beside it (what
// the card's own button does).
vi.mock('./ChatConversation', async () => {
  const { useChatPanel } = await import('./panelContext');
  return {
    ChatConversation: (props: { session: ChatSession; onSend: (t: string, a: never[]) => void; onRegenerate: (turnId: string) => void }) => {
      const openPanel = useChatPanel();
      const lastAssistant = [...props.session.turns].reverse().find((t) => t.role === 'assistant');
      const firstDesign = props.session.turns.flatMap((t) => t.artifacts ?? []).find((a) => a.type === 'design_3d');
      return (
        <div>
          <button onClick={() => props.onSend('Make the arms longer', [])}>send</button>
          <button onClick={() => lastAssistant && props.onRegenerate(lastAssistant.id)}>regenerate</button>
          <button onClick={() => firstDesign && openPanel?.(firstDesign)}>open design</button>
        </div>
      );
    }
  };
});
vi.mock('./artifacts/design3d/Design3DPanel', () => ({
  default: ({ data }: { data: { title: string } }) => <div data-testid="design-panel">{data.title}</div>
}));

const idb = createFakeIndexedDb();
vi.stubGlobal('indexedDB', idb);
// A wide screen: the panel sits beside the chat, where it follows the newest design.
const narrowMatchMedia = window.matchMedia;
window.matchMedia = ((query: string) => ({ ...narrowMatchMedia(query), matches: true })) as typeof window.matchMedia;
afterAll(() => {
  window.matchMedia = narrowMatchMedia;
  vi.unstubAllGlobals();
});

import { AIChatPlatform } from './AIChatPlatform';
import { listChatSessions, setChatSessionUser } from '../../services/chatStorage';
import { __resetChatStreamsForTests } from '../../services/chatStreams';
import { setLocalOwner } from '../../services/localOwner';

const design = (title: string, version: number): ChatArtifact => ({
  type: 'design_3d',
  data: {
    title,
    units: 'mm',
    version,
    parts: [
      { id: 'body', name: 'Body', kind: 'box', size: [40, 20, 10], material: 'abs' },
      { id: 'arm', name: 'Arm', kind: 'cylinder', radius: 3, height: 60, attach: { to: 'body', face: 'right' } }
    ],
    changed: ['arm'],
    warnings: ['Arm does not touch any other part.']
  }
});

const flush = async () => {
  for (let i = 0; i < 20; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
};
const mount = async () => {
  render(<AIChatPlatform onBack={() => {}} projects={[]} />);
  await screen.findByRole('button', { name: 'send' });
};
const press = async (name: string, streams: number) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await waitFor(() => expect(net.streams).toHaveLength(streams));
};
const answer = async (i: number, artifacts: ChatArtifact[]) => {
  await act(async () => {
    net.streams[i].resolve({ text: 'Here it is.', model: 'test/model', artifacts });
  });
  await flush();
};
const sentDesign = (i: number) => net.streams[i].body.design3d as { title: string; version: number; parts: { id: string }[] } | undefined;

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  idb.reset();
  __resetChatStreamsForTests();
  net.streams = [];
  setLocalOwner(U);
  setChatSessionUser(U);
  await listChatSessions();
});
afterEach(() => cleanup());

describe('the newest 3D design goes back with the next request', () => {
  it('sends none in a chat without one, then the last design of the answer, as the scene alone', async () => {
    await mount();
    await press('send', 1);
    expect('design3d' in net.streams[0].body).toBe(false);
    // One answer that built the design and then fixed it: two cards on the turn.
    await answer(0, [design('First build', 1), design('Checked and fixed', 1)]);

    await press('send', 2);
    expect(sentDesign(1)).toMatchObject({ title: 'Checked and fixed', version: 1, units: 'mm' });
    expect(sentDesign(1)?.parts.map((p) => p.id)).toEqual(['body', 'arm']);
    expect(Object.keys(sentDesign(1) ?? {}).sort()).toEqual(['parts', 'title', 'units', 'version']);
  });

  it('a regenerate sends the design as it was before the answer being replaced', async () => {
    await mount();
    await press('send', 1);
    await answer(0, [design('Drone', 1)]);
    await press('send', 2);
    await answer(1, [design('Drone with longer arms', 2)]);

    await press('regenerate', 3);
    expect(sentDesign(2)).toMatchObject({ title: 'Drone', version: 1 });
  });
});

describe('a 3D design open beside the chat', () => {
  it('never opens by itself, shows the design under its own title, and follows the design each answer leaves', async () => {
    await mount();
    await press('send', 1);
    await answer(0, [design('Drone', 1)]);
    expect(screen.queryByTestId('design-panel')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'open design' }));
    expect((await screen.findByTestId('design-panel')).textContent).toBe('Drone');
    expect(screen.getByRole('button', { name: 'Close Drone' })).toBeTruthy();

    await press('send', 2);
    await answer(1, [design('Longer arms, first try', 2), design('Drone with longer arms', 2)]);
    expect(screen.getByTestId('design-panel').textContent).toBe('Drone with longer arms');
    expect(screen.getByRole('button', { name: 'Close Drone with longer arms' })).toBeTruthy();

    // An answer with no design leaves the panel as it is.
    await press('send', 3);
    await answer(2, []);
    expect(screen.getByTestId('design-panel').textContent).toBe('Drone with longer arms');
  });
});
