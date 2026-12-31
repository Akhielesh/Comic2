// @vitest-environment jsdom
// A chat says itself where it may be answered. The app-wide text model belongs to the comic tools: left over from a
// library pick, it used to pin every Auto chat to one model of one service.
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

import { post, postStream } from './apiClient';
import { isChatModelPath, withChatRouting } from './chatRouting';
import { setFreeOnly } from './freeOnlyMode';
import { clearModelSelection, setLockedSource, setPreferredSource, setSelectedModel } from './modelSelection';

const messages = [{ role: 'user', content: 'Hello' }];
let sent: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];

beforeEach(() => {
  window.localStorage.clear();
  clearModelSelection();
  sent = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      sent.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    })
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe('what a chat request says', () => {
  it('Auto stays Auto with an app-wide text model saved', async () => {
    setSelectedModel('text', 'gpt-4o', 'specific', 'openai');
    await postStream('/api/chat/stream', { messages });
    await post('/api/chat/title', { messages });
    for (const request of sent) {
      expect(request.headers).not.toHaveProperty('X-Text-Model');
      expect(request.headers).not.toHaveProperty('X-Text-Source');
      expect(request.body).toEqual({ messages, routing: 'auto' });
    }
    // The comic tools still get it.
    await post('/api/text/generate', { prompt: 'x' });
    expect(sent[2].headers).toMatchObject({ 'X-Text-Model': 'gpt-4o', 'X-Text-Source': 'openai' });
    expect(sent[2].body).toEqual({ prompt: 'x' });
  });

  it('a model picked in the chat is a pick, and the two promises of Settings go along by name', () => {
    expect(withChatRouting('/api/chat/stream', { model: 'vendor/a', messages })).toEqual({ model: 'vendor/a', messages, routing: 'pinned' });
    setPreferredSource('text', 'gemini');
    expect(withChatRouting('/api/chat', { messages })).toMatchObject({ routing: 'auto', preferredSource: 'gemini' });
    setLockedSource('openai');
    const locked = withChatRouting('/api/chat', { messages });
    expect(locked).toMatchObject({ lockedSource: 'openai' });
    expect(locked).not.toHaveProperty('preferredSource');
  });

  it('a turn that says itself how it is routed leaves a lock for once', () => {
    setLockedSource('openai');
    expect(withChatRouting('/api/chat', { messages, routing: 'auto' })).toEqual({ messages, routing: 'auto' });
  });

  it('only the calls that ask a model carry it', () => {
    for (const path of ['/api/chat', '/api/chat/swarm', '/api/chat/board-extract', '/api/chat/memory/import', '/api/recipes/run']) expect(isChatModelPath(path)).toBe(true);
    for (const path of ['/api/chat/tool-refresh', '/api/chat/memory/list', '/api/chat/unfurl?url=x', '/api/recipes', '/api/text/generate']) expect(isChatModelPath(path)).toBe(false);
    expect(withChatRouting('/api/chat/tool-refresh', { tool: 'x' })).toEqual({ tool: 'x' });
  });
});

describe('a paid model for one message while Free only is on', () => {
  it('leaves the mark off that request alone, and never sends the permission itself', async () => {
    setFreeOnly(true);
    await postStream('/api/chat/stream', { messages, allowPaidTurn: true });
    await post('/api/chat', { messages, allowPaidTurn: true });
    await post('/api/chat', { messages });
    expect(sent.map((r) => r.headers['X-Free-Only'])).toEqual([undefined, undefined, 'true']);
    expect(sent[0].body).toEqual({ messages, routing: 'auto' });
  });

  it('is for the chat only', async () => {
    setFreeOnly(true);
    await post('/api/text/generate', { prompt: 'x', allowPaidTurn: true });
    expect(sent[0].headers['X-Free-Only']).toBe('true');
  });
});
