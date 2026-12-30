// @vitest-environment jsdom
// Chat shows the saved look and leaves it alone when the person goes elsewhere (docs/features/one-look.md). Leaving used
// to turn the page light while the saved choice stayed Dark. Same harness as AIChatPlatform.alerts.test.tsx.
import React from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createFakeIndexedDb } from '../../tests/fakeIndexedDb';

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: '44444444-4444-4444-8444-444444444444', email: 'u@example.com', user_metadata: { display_name: 'U' } } })
}));
vi.mock('../../services/billing', () => ({ getAdminAccess: vi.fn(async () => ({ isAdmin: false })) }));
vi.mock('../../services/modelCatalog', async (orig) => ({
  ...(await orig<typeof import('../../services/modelCatalog')>()),
  fetchModelCatalog: vi.fn(async () => ({ models: [] }))
}));
vi.mock('../../services/clientContext', () => ({ gatherClientContext: vi.fn(async () => undefined) }));
vi.mock('../../services/telemetry', () => ({ captureError: vi.fn(), captureEvent: vi.fn() }));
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
vi.mock('./ChatConversation', () => ({ ChatConversation: () => <p>chat is open</p> }));

vi.stubGlobal('indexedDB', createFakeIndexedDb());
afterAll(() => vi.unstubAllGlobals());

import { setAppearance } from '../../services/appearance';
import { AIChatPlatform } from './AIChatPlatform';

const html = document.documentElement;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  html.classList.remove('dark');
});

describe('Chat and the look', () => {
  it('Dark stays dark when the person leaves Chat, and Light stays light', async () => {
    for (const [look, dark] of [['dark', true], ['light', false]] as const) {
      setAppearance(look);
      const view = render(<AIChatPlatform onBack={() => {}} projects={[]} />);
      await screen.findByText('chat is open');
      expect(html.classList.contains('dark')).toBe(dark);
      view.unmount();
      expect(html.classList.contains('dark')).toBe(dark);
    }
  });
});
