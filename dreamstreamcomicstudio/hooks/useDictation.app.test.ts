// ios2-media: inside the iPhone app that takes dictation itself (Studio bridge v2 `dictate`, EXPERIENCE.md § 6.6), a
// take is the app's: the words come back once and wait in the box (never sent by themselves); a "no" or "not now" is
// one line and the keyboard, never the page's own engines. With a v1 app or outside the app nothing changes (the
// IOS-1 cases in useDictation.test.ts).
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const model = vi.hoisted(() => ({ loads: 0 }));
vi.mock('../services/dictation/whisperEngine', () => ({
  whisperReady: () => false,
  loadWhisper: () => {
    model.loads += 1;
    return new Promise(() => undefined);
  },
  transcribe: vi.fn()
}));

import { useDictation, type FinalInfo } from './useDictation';
import { voiceAutoSend } from '../services/dictation/autoSend';
import { resetAppBridgeForTests, startAppBridge } from '../services/appBridge';
import { loadDictationBridge } from './appDictation';

type Message = { id: string; type: string; v: number } & Record<string, unknown>;
const sent: Message[] = [];
let dictateReply: (m: Message) => Promise<unknown> = (m) => Promise.resolve({ v: 1, id: m.id, status: 'success', text: 'a dragon who sings' });
const install = (opts: { version?: number; actions?: string[]; dictation?: string } = {}) => {
  const postMessage = vi.fn((m: Message) => {
    sent.push(m);
    if (m.type === 'bridge.hello') return Promise.resolve({ v: 1, id: m.id, status: 'success', version: opts.version ?? 2, actions: opts.actions ?? ['app.context', 'dictate', 'mic.request'] });
    if (m.type === 'app.context') return Promise.resolve({ v: 1, id: m.id, status: 'success', surface: 'studio', buyOnWeb: false, ...(opts.dictation ? { dictation: opts.dictation } : {}) });
    if (m.type === 'dictate') return dictateReply(m);
    return Promise.resolve({ v: 1, id: m.id, status: 'success' });
  });
  (window as unknown as { webkit?: unknown }).webkit = { messageHandlers: { dsBridge: { postMessage } } };
};
const settle = async () => {
  for (let i = 0; i < 8; i++) await act(async () => { await Promise.resolve(); });
};
const setup = () => {
  const onFinal = vi.fn<(text: string, info: FinalInfo) => void>();
  const hook = renderHook(() => useDictation({ onFinal }));
  return { ...hook, onFinal };
};

beforeEach(() => {
  sent.length = 0;
  model.loads = 0;
  dictateReply = (m) => Promise.resolve({ v: 1, id: m.id, status: 'success', text: 'a dragon who sings' });
  resetAppBridgeForTests();
  localStorage.setItem('ds.dictation.v1', JSON.stringify({ engine: 'webspeech', model: 'base' }));
});
afterEach(() => {
  delete (window as unknown as { webkit?: unknown }).webkit;
  resetAppBridgeForTests();
  localStorage.clear();
});

describe('useDictation: the app’s own dictation (bridge v2)', () => {
  it('a tap asks the app; its words arrive once as a finished take, and never send by themselves', async () => {
    install({ dictation: 'native' });
    await startAppBridge();
    const { result, onFinal } = setup();
    await settle();
    act(() => result.current.start());
    await settle();
    expect(sent.filter((m) => m.type === 'dictate')).toHaveLength(1);
    expect(sent.find((m) => m.type === 'dictate')).not.toHaveProperty('lang');
    expect(onFinal).toHaveBeenCalledTimes(1);
    const [text, info] = onFinal.mock.calls[0];
    expect(text).toBe('a dragon who sings');
    expect(info).toEqual({ end: 'user', engine: 'app' });
    // "Send when I tap Done" acts for browser dictation only: the app's words wait for the person.
    expect(voiceAutoSend({ chosen: true, info, text, lang: 'en-US' })).toBe('wait');
    expect(result.current.status).toBe('idle');
    // The page's engines never ran.
    expect(model.loads).toBe(0);
    expect(sent.some((m) => m.type === 'mic.request')).toBe(false);
  });

  it('the hello not answered yet: a tap on the private model waits for it, then asks the app', async () => {
    install({ dictation: 'native' });
    const { result, onFinal } = setup();
    // No browser dictation here (jsdom has none), so the stored choice reads as the private model.
    expect(result.current.settings.engine).toBe('whisper');
    act(() => result.current.start());
    await settle();
    expect(sent.filter((m) => m.type === 'dictate')).toHaveLength(1);
    expect(onFinal).toHaveBeenCalledWith('a dragon who sings', { end: 'user', engine: 'app' });
  });

  it('denied keeps the keyboard with one line, and asks again on the next tap', async () => {
    dictateReply = (m) => Promise.resolve({ v: 1, id: m.id, status: 'denied' });
    install({ dictation: 'native' });
    await startAppBridge();
    const { result, onFinal } = setup();
    act(() => result.current.start());
    await settle();
    expect(onFinal).not.toHaveBeenCalled();
    expect(result.current.status).toBe('error');
    expect(result.current.errorInfo).toMatchObject({ code: 'app-denied', action: 'type' });
    act(() => result.current.start());
    await settle();
    expect(sent.filter((m) => m.type === 'dictate')).toHaveLength(2);
    expect(model.loads).toBe(0);
  });

  it('unavailable says so once in a line; the next tap shows it again without asking or falling back', async () => {
    dictateReply = (m) => Promise.resolve({ v: 1, id: m.id, status: 'unavailable' });
    install({ dictation: 'native' });
    await startAppBridge();
    const { result } = setup();
    act(() => result.current.start());
    await settle();
    expect(result.current.errorInfo).toMatchObject({ code: 'app-unavailable', action: 'type' });
    expect(result.current.errorInfo?.message).toBe("Dictation isn't available here; you can type instead.");
    act(() => result.current.dismissError());
    act(() => result.current.start());
    await settle();
    expect(sent.filter((m) => m.type === 'dictate')).toHaveLength(1);
    expect(result.current.errorInfo).toMatchObject({ code: 'app-unavailable' });
    expect(model.loads).toBe(0);
  });

  it('cancelled in the app ends quietly; Discard here drops words that come back late', async () => {
    let answer: (v: unknown) => void = () => undefined;
    dictateReply = (m) => new Promise((resolve) => (answer = () => resolve({ v: 1, id: m.id, status: 'cancelled' })));
    install({ dictation: 'native' });
    await startAppBridge();
    const { result, onFinal } = setup();
    act(() => result.current.start());
    await settle();
    answer(undefined);
    await settle();
    expect(result.current.status).toBe('idle');
    expect(result.current.errorInfo).toBeNull();
    // A take discarded on the web: the words the app hands back later never land.
    dictateReply = (m) => new Promise((resolve) => (answer = () => resolve({ v: 1, id: m.id, status: 'success', text: 'too late' })));
    act(() => result.current.start());
    await settle();
    act(() => result.current.cancel());
    answer(undefined);
    await settle();
    expect(onFinal).not.toHaveBeenCalled();
    expect(result.current.status).toBe('idle');
  });

  it('“Don’t add the words” while the app listens: the mic waits for the app, never sends a second dictate, and drops the words', async () => {
    let answer: (v: unknown) => void = () => undefined;
    dictateReply = (m) => new Promise((resolve) => (answer = () => resolve({ v: 1, id: m.id, status: 'success', text: 'not wanted' })));
    install({ dictation: 'native' });
    await startAppBridge();
    const { result, onFinal } = setup();
    act(() => result.current.start());
    await settle();
    act(() => result.current.cancel());
    // The app still owns its take: the bar says it is finishing there, and the mic cannot start another.
    expect(result.current.status).toBe('recording');
    expect(result.current.liveEngine).toBe('app');
    expect(result.current.appDropping).toBe(true);
    act(() => result.current.start());
    await settle();
    expect(sent.filter((m) => m.type === 'dictate')).toHaveLength(1);
    answer(undefined);
    await settle();
    expect(onFinal).not.toHaveBeenCalled();
    expect(result.current.status).toBe('idle');
    expect(result.current.appDropping).toBe(false);
    // Free again: the next tap asks the app.
    dictateReply = (m) => Promise.resolve({ v: 1, id: m.id, status: 'success', text: 'wanted' });
    act(() => result.current.start());
    await settle();
    expect(sent.filter((m) => m.type === 'dictate')).toHaveLength(2);
    expect(onFinal).toHaveBeenCalledWith('wanted', { end: 'user', engine: 'app' });
  });

  it('another mic’s take still out in the app: this tap asks nothing, shows no error and gives nothing up', async () => {
    let answer: (v: unknown) => void = () => undefined;
    dictateReply = (m) => new Promise((resolve) => (answer = () => resolve({ v: 1, id: m.id, status: 'success', text: 'from the dock' })));
    install({ dictation: 'native' });
    await startAppBridge();
    const dock = setup();
    const composer = setup();
    act(() => dock.result.current.start());
    await settle();
    act(() => composer.result.current.start());
    await settle();
    expect(sent.filter((m) => m.type === 'dictate')).toHaveLength(1);
    expect(composer.result.current.status).toBe('idle');
    expect(composer.result.current.errorInfo).toBeNull();
    answer(undefined);
    await settle();
    expect(dock.onFinal).toHaveBeenCalledWith('from the dock', { end: 'user', engine: 'app' });
    expect(composer.onFinal).not.toHaveBeenCalled();
  });

  it('Done and Escape on the web never end the app’s take (it ends in the app)', async () => {
    let answer: (v: unknown) => void = () => undefined;
    dictateReply = (m) => new Promise((resolve) => (answer = () => resolve({ v: 1, id: m.id, status: 'success', text: 'kept' })));
    install({ dictation: 'native' });
    await startAppBridge();
    const { result, onFinal } = setup();
    act(() => result.current.start());
    await settle();
    expect(result.current.status).toBe('recording');
    expect(result.current.liveEngine).toBe('app');
    act(() => result.current.stop());
    act(() => result.current.stop('escape'));
    expect(result.current.status).toBe('recording');
    answer(undefined);
    await settle();
    expect(onFinal).toHaveBeenCalledWith('kept', { end: 'user', engine: 'app' });
  });

  it('native without dictate on offer is the keyboard: one line, nothing asked, no page engine', async () => {
    install({ dictation: 'native', actions: ['app.context', 'mic.request'] });
    await startAppBridge();
    const { result } = setup();
    act(() => result.current.start());
    await settle();
    expect(result.current.errorInfo).toMatchObject({ code: 'app-unavailable' });
    expect(sent.some((m) => m.type === 'dictate' || m.type === 'mic.request')).toBe(false);
    expect(model.loads).toBe(0);
  });

  describe('a tap before the hello has answered, with browser dictation chosen', () => {
    // The browser's dictation, which must start inside the person's tap (WebKit refuses it later as a blocked mic).
    const recognisers: FakeRecognition[] = [];
    class FakeRecognition {
      continuous = false;
      interimResults = false;
      lang = '';
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      constructor() {
        recognisers.push(this);
      }
      start = vi.fn();
      stop = vi.fn(() => queueMicrotask(() => this.onend?.()));
      abort = vi.fn(() => queueMicrotask(() => this.onend?.()));
    }
    /** An app whose hello answers only when the test says so. */
    const installSlow = (opts: { version: number; dictation?: string }) => {
      let answerHello: () => void = () => undefined;
      const hello = new Promise<void>((resolve) => (answerHello = resolve));
      const postMessage = vi.fn((m: Message) => {
        sent.push(m);
        if (m.type === 'bridge.hello')
          return hello.then(() => ({ v: 1, id: m.id, status: 'success', version: opts.version, actions: ['app.context', 'dictate', 'mic.request'] }));
        if (m.type === 'app.context') return Promise.resolve({ v: 1, id: m.id, status: 'success', surface: 'studio', buyOnWeb: false, ...(opts.dictation ? { dictation: opts.dictation } : {}) });
        if (m.type === 'dictate') return dictateReply(m);
        return Promise.resolve({ v: 1, id: m.id, status: 'success' });
      });
      (window as unknown as { webkit?: unknown }).webkit = { messageHandlers: { dsBridge: { postMessage } } };
      return () => answerHello();
    };
    /** Taps the mic and counts the recognisers made inside the tap itself (before any promise settles). */
    const tap = (start: () => void): number => {
      let made = -1;
      act(() => {
        start();
        made = recognisers.length;
      });
      return made;
    };
    beforeEach(() => {
      recognisers.length = 0;
      vi.stubGlobal('SpeechRecognition', FakeRecognition);
    });
    afterEach(() => vi.unstubAllGlobals());

    it('a v1 app: the browser’s dictation starts inside the tap, as IOS-1 did, and the hello changes nothing', async () => {
      const answerHello = installSlow({ version: 1 });
      const { result, onFinal } = setup();
      expect(result.current.settings.engine).toBe('webspeech');
      expect(tap(result.current.start)).toBe(1);
      expect(recognisers[0].start).toHaveBeenCalledTimes(1);
      expect(result.current.status).toBe('recording');
      expect(result.current.liveEngine).toBe('browser-cloud');
      answerHello();
      await startAppBridge();
      await settle();
      expect(result.current.liveEngine).toBe('browser-cloud');
      expect(sent.some((m) => m.type === 'dictate' || m.type === 'mic.request')).toBe(false);
      act(() => result.current.stop());
      await settle();
      expect(onFinal).toHaveBeenCalledWith('', { end: 'user', engine: 'browser-cloud' });
      expect(model.loads).toBe(0);
    });

    it('a v2 app whose context does not say native: the same, inside the tap', async () => {
      const answerHello = installSlow({ version: 2 });
      const { result } = setup();
      expect(tap(result.current.start)).toBe(1);
      expect(result.current.liveEngine).toBe('browser-cloud');
      answerHello();
      await startAppBridge();
      await settle();
      expect(sent.some((m) => m.type === 'dictate')).toBe(false);
      act(() => result.current.cancel());
      expect(result.current.status).toBe('idle');
    });

    it('a native v2 app: that first take is the browser’s (it cannot wait); once the hello has answered, the next tap asks the app', async () => {
      const answerHello = installSlow({ version: 2, dictation: 'native' });
      const { result, onFinal } = setup();
      expect(tap(result.current.start)).toBe(1);
      expect(sent.some((m) => m.type === 'dictate')).toBe(false);
      act(() => result.current.cancel());
      answerHello();
      await startAppBridge();
      await loadDictationBridge(); // what the mic's own control loads on the page (useAppDictation)
      await settle();
      // No second recogniser: the app takes this one.
      expect(tap(result.current.start)).toBe(1);
      await settle();
      expect(sent.filter((m) => m.type === 'dictate')).toHaveLength(1);
      expect(onFinal).toHaveBeenCalledWith('a dragon who sings', { end: 'user', engine: 'app' });
    });
  });

  it('a v2 app that says keyboard, and a v1 app, keep the page’s own dictation', async () => {
    install({ dictation: 'keyboard' });
    await startAppBridge();
    localStorage.setItem('ds.dictation.v1', JSON.stringify({ engine: 'whisper', model: 'base' }));
    const { result } = setup();
    act(() => result.current.start());
    await settle();
    expect(sent.some((m) => m.type === 'dictate')).toBe(false);
    expect(model.loads).toBe(1);
    act(() => result.current.cancel());
    resetAppBridgeForTests();
    sent.length = 0;
    install({ version: 1, dictation: 'native' });
    await startAppBridge();
    const v1 = setup();
    act(() => v1.result.current.start());
    await settle();
    expect(sent.some((m) => m.type === 'dictate')).toBe(false);
    expect(model.loads).toBe(2);
  });
});
