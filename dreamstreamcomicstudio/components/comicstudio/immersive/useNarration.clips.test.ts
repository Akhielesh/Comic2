// The cast Table read in the reader (TR-1): a line with a recording plays it through the one speech owner (never over
// the device's voice), at the person's speed, the next line fetched ahead; a recording that will not play falls back
// to the device's voice.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { resetSpeechForTests, speak } from '../../../services/speech';
import type { BookView } from './readerLayout';
import type { ReaderEvent } from './readerMachine';
import type { ClipRef, NarrationLine, NarrationVoice } from './narration';
import { CLIP_WAIT_MS, useNarration, type UseNarrationArgs } from './useNarration';

type FakeAudio = { src: string; playbackRate: number; volume: number; onended: (() => void) | null; onerror: (() => void) | null; play: ReturnType<typeof vi.fn>; pause: ReturnType<typeof vi.fn> };
const audios: FakeAudio[] = [];
const utterances: { text: string; onend?: () => void }[] = [];
/** What the device's voice said (a silent unlock utterance is not a line). */
const said = () => utterances.filter((u) => u.text.trim());
const fetched: string[] = [];

beforeEach(() => {
  vi.stubGlobal('Audio', class {
    src = '';
    playbackRate = 1;
    volume = 1;
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;
    play = vi.fn(() => Promise.resolve());
    pause = vi.fn();
    constructor() {
      audios.push(this as unknown as FakeAudio);
    }
  });
  vi.stubGlobal('speechSynthesis', { getVoices: () => [], speak: vi.fn((u: { text: string }) => utterances.push(u)), cancel: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (fetched.push(url), new Response(new Blob(['RIFF']), { status: 200 }))));
  URL.createObjectURL = vi.fn((b: Blob) => `blob:${b.size}`) as unknown as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn();
  audios.length = 0;
  utterances.length = 0;
  fetched.length = 0;
  resetSpeechForTests();
});
afterEach(() => vi.unstubAllGlobals());

const L = (id: string, text: string): NarrationLine => ({ id: `1:${id}`, itemIndex: 1, lineId: id, kind: 'speech', text });
const SCRIPT = [L('a', 'Wait for me!'), L('b', 'Too slow'), L('c', 'Hush')];
const VIEWS = [{ key: 'v1', items: [1], slots: [] }, { key: 'end', items: [], slots: [] }] as unknown as BookView[];
const VOICES: NarrationVoice[] = [{ name: 'Ava', lang: 'en-US', localService: true, default: true }];
const CLIPS: Record<string, string> = { a: 'https://signed/a.wav', b: 'https://signed/b.wav' };

const setup = (over: Partial<UseNarrationArgs<NarrationVoice>> = {}) => {
  const dispatch = vi.fn<(e: ReaderEvent) => void>();
  const args: UseNarrationArgs<NarrationVoice> = {
    script: SCRIPT,
    voices: VOICES,
    lang: 'en',
    speed: 1.25,
    views: VIEWS,
    view: 0,
    layout: 'single',
    phase: 'reading',
    settled: true,
    dispatch,
    clipFor: (line) => (line.lineId && CLIPS[line.lineId] ? { key: line.lineId, url: CLIPS[line.lineId] } : undefined),
    ...over
  };
  return renderHook(() => useNarration(args));
};

describe('useNarration with the cast’s recordings', () => {
  it('plays the recording at the person’s speed, fetches the next ahead, then moves on', async () => {
    const hook = setup();
    act(() => hook.result.current.play());
    const player = audios[0];
    expect(player.src).toBe('https://signed/a.wav');
    expect(player.playbackRate).toBe(1.25);
    expect(said()).toHaveLength(0);
    expect(fetched).toContain('https://signed/b.wav');
    await act(async () => player.onended?.());
    expect(hook.result.current.line?.lineId).toBe('b');
  });

  it('a line with no recording is read by the device’s voice; the device speaking stops the recording', async () => {
    const hook = setup();
    act(() => hook.result.current.play());
    await act(async () => audios[0].onended?.());
    await act(async () => audios[0].onended?.());
    expect(hook.result.current.line?.lineId).toBe('c');
    expect(said().map((u) => u.text)).toEqual(['Hush']);
    // One owner: speech started by anyone stops the clip player.
    const again = setup();
    act(() => again.result.current.play());
    const player = audios[0];
    act(() => void speak([{ text: 'Listen', lang: 'en' }]));
    expect(player.pause).toHaveBeenCalled();
  });

  it('a recording that will not play falls back to the device’s voice for that line', async () => {
    const hook = setup();
    act(() => hook.result.current.play());
    await act(async () => audios[0].onerror?.());
    expect(said().map((u) => u.text)).toEqual(['Wait for me!']);
    expect(hook.result.current.line?.lineId).toBe('a');
  });

  it('an edition this device cannot speak: the lines the cast did not record are skipped, never read in another language', async () => {
    // English voices only, a Telugu edition: "a" has a recording, "b" and "c" do not.
    const te = SCRIPT.map((l) => ({ ...l }));
    const hook = setup({ script: te, lang: 'te' });
    act(() => hook.result.current.play());
    expect(audios[0].src).toBe('https://signed/a.wav');
    await act(async () => audios[0].onended?.());
    // "b" has a recording too (CLIPS): it plays; "c" has none and no Telugu voice: skipped.
    await act(async () => audios[0].onended?.());
    expect(said()).toHaveLength(0);
    expect(hook.result.current.status).toBe('idle');
  });

  it('with no device voice, a line the cast did not record is skipped', async () => {
    const hook = setup({ voices: [] });
    act(() => hook.result.current.play());
    await act(async () => audios[0].onended?.());
    await act(async () => audios[0].onended?.());
    expect(said()).toHaveLength(0);
    expect(hook.result.current.status).toBe('idle');
  });

  // A rerenderable hook: the links change as the studio signs them.
  const live = (links: Record<string, string | 'pending' | undefined>, over: Partial<UseNarrationArgs<NarrationVoice>> = {}) => {
    const clipFor = vi.fn((line: NarrationLine): ClipRef | undefined => {
      const v = line.lineId ? links[line.lineId] : undefined;
      if (!v) return undefined;
      return v === 'pending' ? { key: `p/${line.lineId}`, pending: true } : { key: `p/${line.lineId}`, url: v };
    });
    const args = (): UseNarrationArgs<NarrationVoice> => ({
      script: SCRIPT,
      voices: VOICES,
      lang: 'en',
      speed: 1,
      views: VIEWS,
      view: 0,
      layout: 'single',
      phase: 'reading',
      settled: true,
      dispatch: vi.fn(),
      clipFor,
      ...over
    });
    const hook = renderHook((p: { n: number }) => (void p.n, useNarration(args())), { initialProps: { n: 0 } });
    let n = 0;
    return { hook, clipFor, rerender: () => hook.rerender({ n: (n += 1) }) };
  };

  it('a line whose link is still on its way waits for it, then the cast plays it (never skipped, never the device’s voice)', () => {
    const links: Record<string, string | 'pending'> = { a: 'pending', b: 'pending' };
    const { hook, clipFor, rerender } = live(links, { voices: [] });
    act(() => hook.result.current.play());
    // Waiting on "a": nothing plays, nothing is spoken, the line stays.
    expect(audios.filter((x) => x.src && !x.src.startsWith('data:'))).toHaveLength(0);
    expect(said()).toHaveLength(0);
    expect(hook.result.current.line?.lineId).toBe('a');
    // Its link and the next lines' are asked for as it comes up.
    expect(clipFor.mock.calls.map(([l]) => l.lineId)).toEqual(expect.arrayContaining(['a', 'b', 'c']));
    links.a = 'https://signed/a2.wav';
    rerender();
    expect(audios[0].src).toBe('https://signed/a2.wav');
    expect(hook.result.current.line?.lineId).toBe('a');
  });

  it('a link that never comes: after the wait, that line falls back (here: no voice for it, so it is skipped)', () => {
    vi.useFakeTimers();
    try {
      const { hook } = live({ a: 'pending', b: 'https://signed/b.wav' }, { voices: [] });
      act(() => hook.result.current.play());
      expect(hook.result.current.line?.lineId).toBe('a');
      act(() => vi.advanceTimersByTime(CLIP_WAIT_MS));
      expect(hook.result.current.line?.lineId).toBe('b');
      expect(audios[0].src).toBe('https://signed/b.wav');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a link that would not play falls back for that link only: the renewed link plays the cast again', async () => {
    const links: Record<string, string> = { a: 'https://signed/a.wav' };
    const { hook, rerender } = live(links);
    act(() => hook.result.current.play());
    await act(async () => audios[0].onerror?.());
    expect(said().map((u) => u.text)).toEqual(['Wait for me!']);
    // Paused, the link renewed, Play again: the cast reads it.
    act(() => hook.result.current.pause());
    links.a = 'https://signed/a-renewed.wav';
    rerender();
    act(() => hook.result.current.play());
    expect(audios[0].src).toBe('https://signed/a-renewed.wav');
  });
});
