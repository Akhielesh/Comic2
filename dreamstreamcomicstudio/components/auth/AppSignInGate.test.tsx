// The sign-in page inside the iOS app (components/auth/AppSignInGate.tsx): the browser and a v1 app get it at once; a v2
// app that hosts the studio (`embedded`) is asked to sign in natively first (`auth.required`), with the page's own
// "Signing you in…" on screen and the sign-in page never mounted meanwhile; anything but a sign-in shows the page, once.
import React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as bridge from '../../services/appBridge';
import { APP_SIGNED_OUT_KEY } from '../../services/appHost';
import { AppSignInGate, signInGateStart } from './AppSignInGate';

type Message = { id: string; type: string };
const sent: Message[] = [];
let answerRequired: (status: string) => void = () => undefined;
const installApp = (version: number, context: Record<string, unknown>) => {
  sent.length = 0;
  const postMessage = (m: Message) => {
    sent.push(m);
    if (m.type === 'bridge.hello') return Promise.resolve({ v: 1, id: m.id, status: 'success', version, actions: ['app.context', 'auth.required', 'auth.handoff'] });
    if (m.type === 'app.context') return Promise.resolve({ v: 1, id: m.id, status: 'success', surface: 'studio', ...context });
    if (m.type === 'auth.required') return new Promise((resolve) => (answerRequired = (status) => resolve({ v: 1, id: m.id, status })));
    return Promise.resolve({ v: 1, id: m.id, status: 'denied' });
  };
  (window as unknown as { webkit?: unknown }).webkit = { messageHandlers: { dsBridge: { postMessage } } };
};
const gate = () => (
  <AppSignInGate bridge={bridge} loading={<p>Signing you in…</p>}>
    <p>Sign-in page</p>
  </AppSignInGate>
);

beforeEach(() => bridge.resetAppBridgeForTests());
afterEach(() => {
  cleanup();
  delete (window as unknown as { webkit?: unknown }).webkit;
  bridge.resetAppBridgeForTests();
});

describe('where it starts', () => {
  it('the browser: the page; the app before the bridge has loaded or answered: asking', () => {
    expect(signInGateStart(null, false)).toBe('form');
    expect(signInGateStart(bridge, false)).toBe('form');
    expect(signInGateStart(null, true)).toBe('asking');
    installApp(1, {});
    expect(signInGateStart(bridge, true)).toBe('asking');
  });

  it('a v1 app that has answered: the page at once, no loader frame', async () => {
    installApp(1, { embedded: true });
    await bridge.startAppBridge();
    expect(signInGateStart(bridge, true)).toBe('form');
    render(gate());
    expect(screen.getByText('Sign-in page')).toBeInTheDocument();
    expect(screen.queryByText('Signing you in…')).toBeNull();
    expect(sent.filter((m) => m.type === 'auth.required')).toHaveLength(0);
  });

  it('signed out here on purpose (the hold): the page at once, even in an embedded v2 app, and nothing asked', async () => {
    window.localStorage.setItem(APP_SIGNED_OUT_KEY, '1');
    try {
      installApp(2, { embedded: true });
      expect(signInGateStart(null, true)).toBe('form');
      render(gate());
      expect(screen.getByText('Sign-in page')).toBeInTheDocument();
      await act(async () => {
        await bridge.startAppBridge();
      });
      expect(sent.filter((m) => m.type === 'auth.required')).toHaveLength(0);
    } finally {
      window.localStorage.removeItem(APP_SIGNED_OUT_KEY);
    }
  });
});

describe('a v2 app that hosts the studio', () => {
  it('asks once with the loader up and the page unmounted; a cancel shows the page, and a remount never asks again', async () => {
    installApp(2, { embedded: true });
    await bridge.startAppBridge();
    const first = render(gate());
    await waitFor(() => expect(sent.filter((m) => m.type === 'auth.required')).toHaveLength(1));
    expect(screen.getByText('Signing you in…')).toBeInTheDocument();
    expect(screen.queryByText('Sign-in page')).toBeNull();
    // While it is out, another gate waits on the same ask.
    expect(signInGateStart(bridge, true)).toBe('asking');
    await act(async () => {
      answerRequired('cancelled');
    });
    await waitFor(() => expect(screen.getByText('Sign-in page')).toBeInTheDocument());
    first.unmount();
    render(gate());
    expect(screen.getByText('Sign-in page')).toBeInTheDocument();
    expect(sent.filter((m) => m.type === 'auth.required')).toHaveLength(1);
  });
});
