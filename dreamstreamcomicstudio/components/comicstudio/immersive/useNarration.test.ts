// Read to me (fn-readaloud): the narrator keeps the book in step with the voice. It reads a line, moves on when the
// voice ends, turns the page after a page's last line (a breath, or a longer hold on a wordless page), lets a turn the
// person makes take over, pauses when the tab is hidden, and hands the headphone buttons over to Media Session.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { resetSpeechForTests, speak, stopSpeaking } from '../../../services/speech';
import type { BookView } from './readerLayout';
import type { ReaderEvent } from './readerMachine';
import type { NarrationLine, NarrationVoice } from './narration';
import { lineForView, TURN_BREATH_MS, useNarration, WORDLESS_HOLD_MS, type UseNarrationArgs } from './useNarration';

type Utterance = { text: string; lang?: string; rate?: number; volume?: number; onend?: () => void; onerror?: () => void };
const spoken: Utterance[] = [];
const synth = {
  getVoices: () => [],
  speak: vi.fn((u: Utterance) => spoken.push(u)),
  cancel: vi.fn(),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn()
};
const handlers = new Map<string, unknown>();
const mediaSession = {
  metadata: null as unknown,
  playbackState: 'none',
  setActionHandler: vi.fn((action: string, fn: unknown) => {
    if (fn) handlers.set(action, fn);
    else handlers.delete(action);
  })
};
let visibility: 'visible' | 'hidden' = 'visible';

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  vi.stubGlobal('MediaMetadata', class { constructor(public init: unknown) {} });
  Object.defineProperty(navigator, 'mediaSession', { value: mediaSession, configurable: true });
  Object.defineProperty(document, 'visibilityState', { get: () => visibility, configurable: true });
  visibility = 'visible';
  spoken.length = 0;
  handlers.clear();
  vi.clearAllMocks();
  resetSpeechForTests();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const L = (id: string, itemIndex: number, text: string, over: Partial<NarrationLine> = {}): NarrationLine => ({ id: `${itemIndex}:${id}`, itemIndex, lineId: id, kind: 'speech', text, ...over });
// Items: 0 cover, 1 page 1, 2 page 2 (wordless), 3 page 3. One view per item, then the End card.
const SCRIPT = [L('title', 0, 'Pond Days', { kind: 'title', lineId: undefined }), L('a', 1, 'Wait for me!'), L('b', 1, 'Too slow'), L('c', 3, 'The end of the pond')];
const VIEWS: BookView[] = [0, 1, 2, 3].map((i) => ({ key: `v${i}`, items: [i], slots: [] }) as unknown as BookView).concat([{ key: 'end', items: [], slots: [] } as unknown as BookView]);
const VOICES: NarrationVoice[] = [{ name: 'Ava', lang: 'en-US', localService: true, default: true }];

const setup = (over: Partial<UseNarrationArgs<NarrationVoice>> = {}) => {
  const dispatch = vi.fn<(e: ReaderEvent) => void>();
  const base: UseNarrationArgs<NarrationVoice> = { script: SCRIPT, voices: VOICES, lang: 'en', speed: 1, views: VIEWS, view: 1, layout: 'single', phase: 'reading', settled: true, dispatch, media: { title: 'Pond Days' }, ...over };
  const hook = renderHook((props: UseNarrationArgs<NarrationVoice>) => useNarration(props), { initialProps: base });
  const rerender = (patch: Partial<UseNarrationArgs<NarrationVoice>>) => hook.rerender({ ...base, ...patch });
  return { ...hook, dispatch, rerender };
};
const endLine = () => act(() => spoken[spoken.length - 1].onend?.());

describe('lineForView', () => {
  it('starts a view at its first line, a wordless view at the next line on, the End card at none', () => {
    expect(lineForView(SCRIPT, VIEWS, 0)).toBe(0);
    expect(lineForView(SCRIPT, VIEWS, 1)).toBe(1);
    expect(lineForView(SCRIPT, VIEWS, 2)).toBe(3);
    expect(lineForView(SCRIPT, VIEWS, 4)).toBe(-1);
  });
});

describe('useNarration', () => {
  it('reads the page in view line by line, then turns the page after a breath and reads on', () => {
    const { result, dispatch, rerender } = setup();
    act(() => result.current.play());
    expect(result.current.status).toBe('playing');
    expect(spoken.map((u) => u.text)).toEqual(['Wait for me!']);
    expect(result.current.line?.lineId).toBe('a');
    endLine();
    expect(spoken[1].text).toBe('Too slow');
    endLine();
    // The page is read: nothing spoken until the page has turned.
    expect(spoken).toHaveLength(2);
    expect(dispatch).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(TURN_BREATH_MS));
    expect(dispatch).toHaveBeenCalledWith({ type: 'STEP', delta: 1 });
    // Page 2 has no words: it holds longer, then turns again.
    rerender({ view: 2 });
    act(() => vi.advanceTimersByTime(WORDLESS_HOLD_MS - 1));
    expect(dispatch).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(1));
    expect(dispatch).toHaveBeenCalledTimes(2);
    // A turn under way: wait for it to settle before speaking.
    rerender({ view: 3, settled: false });
    expect(spoken).toHaveLength(2);
    rerender({ view: 3, settled: true });
    expect(spoken[2].text).toBe('The end of the pond');
    // After the last line: on to the End card, and stop.
    endLine();
    expect(dispatch).toHaveBeenLastCalledWith({ type: 'STEP', delta: 1 });
    expect(result.current.status).toBe('idle');
  });

  it('a turn the person makes takes over: reading carries on from that page', () => {
    const { result, rerender } = setup();
    act(() => result.current.play());
    expect(spoken[0].text).toBe('Wait for me!');
    rerender({ view: 3 });
    // The old line is cut off and the new page's first line starts.
    expect(synth.cancel).toHaveBeenCalled();
    expect(spoken[spoken.length - 1].text).toBe('The end of the pond');
    expect(result.current.status).toBe('playing');
  });

  it('pause keeps the line and Play says it again; next and previous step lines and turn to them', () => {
    const { result, dispatch } = setup();
    act(() => result.current.play());
    act(() => result.current.toggle());
    expect(result.current.status).toBe('paused');
    expect(result.current.line?.lineId).toBe('a');
    act(() => result.current.toggle());
    expect(spoken.map((u) => u.text)).toEqual(['Wait for me!', 'Wait for me!']);
    act(() => result.current.next());
    expect(spoken[spoken.length - 1].text).toBe('Too slow');
    act(() => result.current.next());
    // The next line is on page 3: narration turns there itself.
    expect(dispatch).toHaveBeenCalledWith({ type: 'GOTO', view: 3 });
    act(() => result.current.prev());
    expect(result.current.line?.lineId).toBe('b');
  });

  it('the tab going to the background pauses the voice', () => {
    const { result } = setup();
    act(() => result.current.play());
    visibility = 'hidden';
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(synth.cancel).toHaveBeenCalled();
    expect(result.current.status).toBe('paused');
    // A late end from the cancelled line reads nothing more.
    spoken[0].onend?.();
    expect(spoken).toHaveLength(1);
  });

  it('anything else speaking (Listen, the mic) pauses it on its line; Play says that line again', () => {
    const { result } = setup();
    act(() => result.current.play());
    act(() => {
      speak([{ text: 'A reply read aloud', lang: 'en' }]);
    });
    expect(result.current.status).toBe('paused');
    expect(result.current.line?.lineId).toBe('a');
    act(() => result.current.play());
    act(() => stopSpeaking());
    expect(result.current.status).toBe('paused');
    act(() => result.current.play());
    expect(spoken.map((u) => u.text)).toEqual(['Wait for me!', 'A reply read aloud', 'Wait for me!', 'Wait for me!']);
  });

  it('starting during the cover intro opens the book first', () => {
    const { result, dispatch } = setup({ view: 0, phase: 'intro' });
    act(() => result.current.play());
    expect(dispatch).toHaveBeenCalledWith({ type: 'INTRO_DONE' });
  });

  it('a whisper is quieter, and the person’s speed reaches the voice', () => {
    const script = [L('w', 1, 'psst', { kind: 'whisper', speakerId: 'c_frog' })];
    const { result } = setup({ script, speed: 1.25 });
    act(() => result.current.play());
    expect(spoken[0].volume).toBeLessThan(1);
    expect(spoken[0].rate).toBeGreaterThan(1);
  });

  it('headphone and lock-screen buttons work while reading; a Table read flags the line on next', () => {
    const onMediaNext = vi.fn();
    const { result, unmount } = setup({ onMediaNext });
    expect(handlers.size).toBe(0);
    act(() => result.current.play());
    expect([...handlers.keys()].sort()).toEqual(['nexttrack', 'pause', 'play', 'previoustrack', 'stop']);
    expect(mediaSession.playbackState).toBe('playing');
    act(() => (handlers.get('nexttrack') as () => void)());
    expect(onMediaNext).toHaveBeenCalledWith(expect.objectContaining({ lineId: 'a' }));
    act(() => (handlers.get('pause') as () => void)());
    expect(result.current.status).toBe('paused');
    unmount();
    expect(handlers.size).toBe(0);
    expect(synth.cancel).toHaveBeenCalled();
  });

  it('Play on the End card starts again from the beginning, once the book is back at the cover', () => {
    const { result, dispatch, rerender } = setup({ view: 4 });
    act(() => result.current.play());
    expect(dispatch).toHaveBeenCalledWith({ type: 'GOTO', view: 0 });
    expect(result.current.line?.kind).toBe('title');
    expect(spoken).toHaveLength(0);
    rerender({ view: 0 });
    expect(spoken.map((u) => u.text)).toEqual(['Pond Days']);
  });
});
