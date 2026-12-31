import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({
  supabase: {
    auth: {
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: () => undefined } } })),
      getSession: vi.fn(async () => ({ data: { session: null } }))
    }
  },
  isStoredSession: () => true
}));

import { post } from './apiClient';
import { addKey, clearAllKeys } from './apiKeys';
import { CHAT_PAY_WITH_CHANGED, chatPaysWith, leavesOwnKeyHome, setChatPaysWith } from './chatPayWith';
import { clearLocalOwner, setLocalOwner } from './localOwner';

const ONE = '11111111-1111-4111-8111-111111111111';
const TWO = '22222222-2222-4222-8222-222222222222';

beforeEach(() => {
  localStorage.clear();
  setLocalOwner(ONE);
});
afterEach(() => {
  clearAllKeys();
  clearLocalOwner();
  vi.unstubAllGlobals();
});

describe('who pays for Chat', () => {
  it('is the person’s own key until they choose DreamStream, and says when it changes', () => {
    const heard = vi.fn();
    window.addEventListener(CHAT_PAY_WITH_CHANGED, heard);
    expect(chatPaysWith()).toBe('own');
    expect(setChatPaysWith('dreamstream')).toBe(true);
    expect(chatPaysWith()).toBe('dreamstream');
    expect(setChatPaysWith('own')).toBe(true);
    expect(chatPaysWith()).toBe('own');
    expect(heard).toHaveBeenCalledTimes(2);
    window.removeEventListener(CHAT_PAY_WITH_CHANGED, heard);
  });

  it('belongs to the account: another one on this device starts with its own key', () => {
    setChatPaysWith('dreamstream');
    setLocalOwner(TWO);
    expect(chatPaysWith()).toBe('own');
  });

  it('cannot be chosen signed out', () => {
    clearLocalOwner();
    expect(setChatPaysWith('dreamstream')).toBe(false);
  });

  it('holds the key back only in Chat, and only where DreamStream can answer itself', () => {
    setChatPaysWith('dreamstream');
    expect(leavesOwnKeyHome('/api/chat/stream', { platformServed: true })).toBe(true);
    expect(leavesOwnKeyHome('/api/chat/stream', {})).toBe(false);
    expect(leavesOwnKeyHome('/api/comic/draw', { platformServed: true })).toBe(false);
    expect(leavesOwnKeyHome('/api/keys/balance', { platformServed: true })).toBe(false);
  });

  it('the request itself goes without that key, and with it again after switching back', async () => {
    addKey({ provider: 'openrouter', key: 'demo-openrouter-key' });
    addKey({ provider: 'deepseek', key: 'demo-deepseek-key' });
    const request = vi.fn(async (_url: string, _init: RequestInit) => Response.json({}));
    vi.stubGlobal('fetch', request);
    const sent = async (path: string) => {
      await post(path, {});
      return request.mock.calls.at(-1)![1].headers as Record<string, string>;
    };
    expect((await sent('/api/chat'))['X-OpenRouter-Key']).toBe('demo-openrouter-key');
    setChatPaysWith('dreamstream');
    const chat = await sent('/api/chat');
    expect(chat['X-OpenRouter-Key']).toBeUndefined();
    expect(chat['X-DeepSeek-Key']).toBe('demo-deepseek-key');
    expect((await sent('/api/text/script'))['X-OpenRouter-Key']).toBe('demo-openrouter-key');
    setChatPaysWith('own');
    expect((await sent('/api/chat'))['X-OpenRouter-Key']).toBe('demo-openrouter-key');
  });
});
