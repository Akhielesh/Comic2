// @vitest-environment jsdom
// A card's Connect button opens Settings over the chat, on Connectors with the account ticked, and the panel gets out of
// the way by itself once that account is linked. Real AIChatPlatform over an in-memory IndexedDB; the panel, the network
// and chrome are faked.
import React from 'react';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createFakeIndexedDb } from '../../tests/fakeIndexedDb';

const U = '77777777-7777-4777-8777-777777777777';

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: '77777777-7777-4777-8777-777777777777', email: 'u@example.com', user_metadata: { display_name: 'U' } } })
}));
vi.mock('../../services/billing', () => ({ getAdminAccess: vi.fn(async () => ({ isAdmin: false })) }));
vi.mock('../../services/modelCatalog', async (orig) => ({ ...(await orig<object>()), fetchModelCatalog: vi.fn(async () => ({ models: [] })) }));
vi.mock('../../services/clientContext', () => ({ gatherClientContext: vi.fn(async () => undefined) }));
vi.mock('../../services/telemetry', () => ({ captureError: vi.fn(), captureEvent: vi.fn() }));
vi.mock('./AllowanceBanner', () => ({ AllowanceBanner: () => null }));
vi.mock('../usage/UsageMeter', () => ({ UsageMeter: () => null }));
vi.mock('./ChatModelPicker', () => ({ ChatModelPicker: () => null }));
vi.mock('./ChatConversation', () => ({
  ChatConversation: (p: { onToggleSidebar: () => void }) => <><p>the chat</p><button onClick={p.onToggleSidebar}>show chats</button></>
}));
vi.mock('./ChatSettingsModal', () => ({
  ChatSettingsModal: (p: { initialTab?: string; accountsWanted?: readonly string[]; onClose: () => void }) => (
    <div role="dialog" aria-label="Settings">
      <p>{`${p.initialTab}: ${(p.accountsWanted ?? []).join(', ')}`}</p>
      <button onClick={p.onClose}>close settings</button>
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

const idb = createFakeIndexedDb();
vi.stubGlobal('indexedDB', idb);
afterAll(() => vi.unstubAllGlobals());

import { AIChatPlatform } from './AIChatPlatform';
import { openChatSettings, tellAccountsLinked } from './chatSettingsLink';
import { setChatSessionUser } from '../../services/chatStorage';
import { setLocalOwner } from '../../services/localOwner';

vi.setConfig({ testTimeout: 40_000 });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  idb.reset();
  setLocalOwner(U);
  setChatSessionUser(U);
});
afterEach(cleanup);

it('nobody takes the request without a chat on the page', () => {
  expect(openChatSettings({ tab: 'connectors', accounts: ['gmail'] })).toBe(false);
});

it('opens on Connectors with the account ticked and closes only once that account is linked', async () => {
  render(<AIChatPlatform onBack={() => {}} projects={[]} />);
  await screen.findByText('the chat', undefined, { timeout: 15_000 });
  let taken = false;
  act(() => { taken = openChatSettings({ tab: 'connectors', accounts: ['gmail'] }); });
  expect(taken).toBe(true);
  expect(await screen.findByText('connectors: gmail')).toBeTruthy();

  act(() => tellAccountsLinked(['github']));
  expect(screen.queryByRole('dialog', { name: 'Settings' })).not.toBeNull();
  act(() => tellAccountsLinked(['github', 'gmail']));
  expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull();

  // Closed by hand: a link made later does not reopen or close anything, and the next open starts with nothing ticked.
  act(() => { openChatSettings({ tab: 'connectors', accounts: ['gmail'] }); });
  fireEvent.click(await screen.findByRole('button', { name: 'close settings' }));
  expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull();
  act(() => { openChatSettings({ tab: 'connectors' }); });
  expect(await screen.findByText('connectors:')).toBeTruthy();
});

it('opened from the list of chats on a phone, Settings takes its place instead of standing behind it', async () => {
  render(<AIChatPlatform onBack={() => {}} projects={[]} />);
  await screen.findByText('the chat', undefined, { timeout: 15_000 });
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const list = () => screen.queryByRole('button', { name: 'More' });
  for (const way of [() => press('More'), () => fireEvent.click(screen.getByTitle('Account, theme & exit'))]) {
    press('show chats');
    expect(list()).toBeTruthy();
    way();
    press('Settings');
    expect(await screen.findByRole('dialog', { name: 'Settings' })).toBeTruthy();
    expect(list()).toBeNull();
    press('close settings');
  }
});
