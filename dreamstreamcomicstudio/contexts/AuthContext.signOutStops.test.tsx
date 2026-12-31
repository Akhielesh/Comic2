// @vitest-environment jsdom
// Signing out in the middle of an answer. The server ends the answer only for the person it belongs to, so it has to
// hear that before the session is gone: with the REAL auth client, apiClient and stream registry; only the network is
// faked.
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/deviceSessions', () => ({ registerDevice: vi.fn(async () => undefined) }));

import { AuthProvider, useAuth } from './AuthContext';
import { STOP_HEARD_MS, beginStream } from '../services/chatStreams';
import { supabase } from '../services/supabase';
import { stopChatTurn } from '../services/turnStream';

const KEY = 'dreamstream_auth_token';
const A = '11111111-1111-4111-8111-111111111111';
const now = Math.floor(Date.now() / 1000);
const token = `header.${btoa(JSON.stringify({ sub: A, exp: now + 3600, session_id: 's-a' }))}.sig`;
const sessionA = {
  access_token: token, refresh_token: 'refresh-a', token_type: 'bearer', expires_in: 3600, expires_at: now + 3600,
  user: { id: A, aud: 'authenticated', email: 'a@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
};

const heard: string[] = [];
let stopTakes: Promise<void>;
vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init: RequestInit = {}) => {
  const path = String(url);
  if (path.includes('/logout')) heard.push('signed out');
  if (path.endsWith('/stop')) {
    const headers = init.headers as Record<string, string>;
    await stopTakes;
    heard.push(headers.Authorization === `Bearer ${token}` ? 'stopped as the person' : 'stopped as nobody');
  }
  return new Response(path.includes('/logout') ? null : JSON.stringify({ ok: true, data: null, keys: [], stopped: true }), {
    status: path.includes('/logout') ? 204 : 200, headers: { 'content-type': 'application/json' }
  });
}));
afterAll(() => {
  void supabase.auth.stopAutoRefresh();
  vi.unstubAllGlobals();
});

let auth: ReturnType<typeof useAuth> | null = null;
const WhoAmI = () => {
  auth = useAuth();
  return <span data-testid="who">{auth.loading ? 'loading' : (auth.user?.id ?? 'signed-out')}</span>;
};
const settle = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

beforeEach(async () => {
  heard.length = 0;
  stopTakes = Promise.resolve();
  localStorage.setItem(KEY, JSON.stringify(sessionA));
  await act(async () => { render(<AuthProvider><WhoAmI /></AuthProvider>); });
  await settle();
  expect(screen.getByTestId('who').textContent).toBe(A);
});
afterEach(() => cleanup());

/** An answer being written, whose stop is told to the server as the chat does it. */
const writing = () => {
  const run = new AbortController();
  run.signal.addEventListener('abort', () => stopChatTurn('run-of-this-answer'), { once: true });
  beginStream('a-chat', run);
};

describe('signing out while an answer is written', () => {
  it('ends the answer first and the session after it', async () => {
    writing();
    stopTakes = new Promise((r) => setTimeout(r, 60));
    await act(async () => { await auth!.signOut(); });
    expect(heard).toEqual(['stopped as the person', 'signed out']);
    expect(screen.getByTestId('who').textContent).toBe('signed-out');
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('does not wait for a server that does not answer', async () => {
    writing();
    stopTakes = new Promise(() => undefined);
    const before = Date.now();
    await act(async () => { await auth!.signOut(); });
    expect(heard).toEqual(['signed out']);
    expect(Date.now() - before).toBeLessThan(STOP_HEARD_MS + 2_000);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('waits for nothing when no answer was being written', async () => {
    await act(async () => { await auth!.signOut(); });
    expect(heard).toEqual(['signed out']);
  });
});
