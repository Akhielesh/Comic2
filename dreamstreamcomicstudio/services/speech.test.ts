// The app's one speech channel (fn-readaloud): one owner at a time, pieces one after another, a stop that is immediate,
// the iOS unlock once per page, and local voices only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { isSpeaking, resetSpeechForTests, speak, stopSpeaking, unlockSpeech, useHasVoice, useSpeechVoices, voiceFor } from './speech';

type Utterance = { text: string; voice?: unknown; lang?: string; rate?: number; pitch?: number; volume?: number; onend?: () => void; onerror?: () => void };
const spoken: Utterance[] = [];
const listeners = new Set<() => void>();
const synth = {
  getVoices: vi.fn((): unknown[] => []),
  speak: vi.fn((u: Utterance) => spoken.push(u)),
  cancel: vi.fn(),
  addEventListener: vi.fn((_: string, fn: () => void) => listeners.add(fn)),
  removeEventListener: vi.fn((_: string, fn: () => void) => listeners.delete(fn))
};

beforeEach(() => {
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  vi.clearAllMocks();
  spoken.length = 0;
  listeners.clear();
  resetSpeechForTests();
});
afterEach(() => vi.unstubAllGlobals());

const EN = { name: 'Local English', localService: true, lang: 'en-US', default: true } as unknown as SpeechSynthesisVoice;
const AR = { name: 'Local Arabic', localService: true, lang: 'ar-SA' } as unknown as SpeechSynthesisVoice;
const ONLINE_FR = { name: 'Online French', localService: false, lang: 'fr-FR' } as unknown as SpeechSynthesisVoice;

describe('speak', () => {
  it('speaks the pieces one after another with their voice and sound, then ends', () => {
    const onDone = vi.fn();
    speak(
      [
        { text: 'One.', lang: 'en', voice: EN, rate: 1.1, pitch: 0.9, volume: 0.5 },
        { text: '   ', lang: 'en' },
        { text: 'Two.', lang: 'en' }
      ],
      { onDone }
    );
    expect(spoken).toHaveLength(1);
    expect(spoken[0]).toMatchObject({ text: 'One.', voice: EN, lang: 'en-US', rate: 1.1, pitch: 0.9, volume: 0.5 });
    spoken[0].onend?.();
    expect(spoken).toHaveLength(2);
    expect(spoken[1]).toMatchObject({ text: 'Two.', lang: 'en' });
    expect(isSpeaking()).toBe(true);
    spoken[1].onend?.();
    expect(onDone).toHaveBeenCalledWith('end');
    expect(isSpeaking()).toBe(false);
  });

  it('keeps one owner: a new speaker stops the one before it, and stopSpeaking stops anyone', () => {
    const first = vi.fn();
    const second = vi.fn();
    speak([{ text: 'Reply.', lang: 'en' }], { onDone: first });
    speak([{ text: 'Page one.', lang: 'en' }], { onDone: second });
    expect(first).toHaveBeenCalledWith('stopped');
    expect(synth.cancel).toHaveBeenCalledOnce();
    // The cancelled piece's late events change nothing.
    spoken[0].onerror?.();
    spoken[0].onend?.();
    expect(first).toHaveBeenCalledTimes(1);
    expect(spoken).toHaveLength(2);
    stopSpeaking();
    expect(second).toHaveBeenCalledWith('stopped');
    expect(synth.cancel).toHaveBeenCalledTimes(2);
    stopSpeaking();
    expect(synth.cancel).toHaveBeenCalledTimes(2);
  });

  it('a handle stops only itself, once', () => {
    const onDone = vi.fn();
    const h = speak([{ text: 'Hello.', lang: 'en' }], { onDone });
    h.stop();
    h.stop();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(h.active).toBe(false);
    expect(synth.cancel).toHaveBeenCalledOnce();
  });

  it('reports a voice error and a device that refuses to speak', () => {
    const onDone = vi.fn();
    speak([{ text: 'Hi.', lang: 'en' }], { onDone });
    spoken[0].onerror?.();
    expect(onDone).toHaveBeenCalledWith('error');
    synth.speak.mockImplementationOnce(() => {
      throw new Error('blocked');
    });
    const refused = vi.fn();
    speak([{ text: 'Hi.', lang: 'en' }], { onDone: refused });
    expect(refused).toHaveBeenCalledWith('failed');
  });

  it('ends at once where the browser cannot speak', () => {
    vi.unstubAllGlobals();
    vi.stubGlobal('speechSynthesis', undefined);
    const onDone = vi.fn();
    speak([{ text: 'Hi.', lang: 'en' }], { onDone });
    expect(onDone).toHaveBeenCalledWith('failed');
  });
});

describe('unlockSpeech', () => {
  it('speaks one silent utterance, once per page', () => {
    unlockSpeech();
    unlockSpeech();
    expect(synth.speak).toHaveBeenCalledOnce();
    expect(spoken[0].volume).toBe(0);
  });
});

describe('unlockSpeech and the clip player (iOS: an <audio> plays later only after a play inside a tap)', () => {
  type FakeAudio = { src: string; volume: number; paused: boolean; play: ReturnType<typeof vi.fn>; pause: ReturnType<typeof vi.fn> };
  const players: FakeAudio[] = [];
  const stubAudio = (play: () => Promise<void>) => {
    players.length = 0;
    vi.stubGlobal('Audio', class {
      src = '';
      volume = 1;
      paused = true;
      playbackRate = 1;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      play = vi.fn(play);
      pause = vi.fn();
      constructor() {
        players.push(this as unknown as FakeAudio);
      }
    });
  };

  it('unlocks the player even while the device’s voice is speaking (a reply being read), once', async () => {
    stubAudio(() => Promise.resolve());
    speak([{ text: 'A reply, read aloud.', lang: 'en' }]);
    expect(isSpeaking()).toBe(true);
    unlockSpeech();
    expect(players[0].play).toHaveBeenCalledTimes(1);
    expect(players[0].src).toMatch(/^data:audio\/wav/);
    // The reply keeps speaking: the silence plays on the player, a different channel.
    expect(isSpeaking()).toBe(true);
    await Promise.resolve();
    unlockSpeech();
    expect(players[0].play).toHaveBeenCalledTimes(1);
  });

  it('a silent play the browser refused leaves the player locked, so the next tap tries again', async () => {
    let refuse = true;
    stubAudio(() => (refuse ? Promise.reject(Object.assign(new Error('no gesture'), { name: 'NotAllowedError' })) : Promise.resolve()));
    unlockSpeech();
    await Promise.resolve();
    await Promise.resolve();
    refuse = false;
    unlockSpeech();
    expect(players[0].play).toHaveBeenCalledTimes(2);
    await Promise.resolve();
    unlockSpeech();
    expect(players[0].play).toHaveBeenCalledTimes(2);
  });
});

describe('voices', () => {
  it('uses local voices only: the language or nothing', () => {
    expect(voiceFor([EN, AR], 'ar')).toBe(AR);
    expect(voiceFor([EN, ONLINE_FR], 'fr')).toBeNull();
    expect(voiceFor([EN], 'en-GB')).toBe(EN);
  });

  it('useHasVoice follows the device list as it fills', () => {
    const { result } = renderHook(() => useHasVoice('ar'));
    expect(result.current).toBe(false);
    synth.getVoices.mockReturnValue([EN, AR]);
    act(() => listeners.forEach((fn) => fn()));
    expect(result.current).toBe(true);
  });

  it('one list for the page: one listener and the same array for every control, let go when the last one leaves', () => {
    synth.getVoices.mockReturnValue([EN, AR]);
    const a = renderHook(() => useSpeechVoices());
    const b = renderHook(() => useSpeechVoices());
    expect(synth.addEventListener).toHaveBeenCalledTimes(1);
    expect(a.result.current).toEqual([EN, AR]);
    expect(b.result.current).toBe(a.result.current);
    // The device says the list changed, but it holds the same voices: the same array, so nothing re-renders.
    const before = a.result.current;
    synth.getVoices.mockReturnValue([EN, AR]);
    act(() => listeners.forEach((fn) => fn()));
    expect(a.result.current).toBe(before);
    synth.getVoices.mockReturnValue([EN]);
    act(() => listeners.forEach((fn) => fn()));
    expect(a.result.current).toEqual([EN]);
    a.unmount();
    expect(listeners.size).toBe(1);
    b.unmount();
    expect(listeners.size).toBe(0);
  });
});
