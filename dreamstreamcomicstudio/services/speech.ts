// The device's voice: one speech channel for the whole app (fn-readaloud).
//
// Listen on a reply (ReadReplyAloud), Read to me in every reader (immersive/useNarration) and the speaker on a set of
// choices (conversation/cards/SpeakChoices) all speak through here, with the browser's own speech synthesis and only
// the voices on this device: the words never leave it, nothing calls /api and nothing costs. What to say (plain words,
// sentence-sized pieces, the language, the voice) comes from services/readAloud.ts.
//
// SpeechSynthesis has one queue per window, so this module keeps one owner: starting to speak stops whoever spoke
// before (their `onDone('stopped')` runs), and `stopSpeaking()` stops anyone (the composer's mic calls it). The owner's
// cast Table read plays its recorded lines through the same owner (playClip), so a clip and the voice never overlap. Pieces are
// spoken one after another (the next starts when the last ends), so a stop between sentences is immediate and a long
// text never stalls a browser that cuts long utterances short.

import { useSyncExternalStore } from 'react';
import { pickReadAloudVoice, readAloudSupported } from './readAloud';

/** True where the browser can speak (the Web Speech synthesis API). */
export const speechSupported = readAloudSupported;

/** One piece of speech: its words, the voice and language, and how it sounds (1 = the voice's own). */
export interface SpeechPiece {
  text: string;
  lang: string;
  voice?: SpeechSynthesisVoice | null;
  rate?: number;
  pitch?: number;
  volume?: number;
}

/**
 * Why speaking ended: 'end' (the last piece finished), 'stopped' (stop() or someone else started), 'error' (the voice
 * reported an error), 'failed' (the device refused to speak at all).
 */
export type SpeechDone = 'end' | 'stopped' | 'error' | 'failed';

export interface SpeakOptions {
  /** Called once, however speaking ends. */
  onDone?(reason: SpeechDone): void;
  /** Called as each piece starts (index into the pieces). */
  onPiece?(index: number): void;
}

export interface SpeechHandle {
  /** Stop now (onDone('stopped')); nothing when it already ended. */
  stop(): void;
  /** Still speaking (or about to). */
  readonly active: boolean;
}

interface Owner {
  handle: SpeechHandle;
  end(reason: SpeechDone): void;
  /** A recorded clip playing through the shared player (not the device's speech). */
  clip?: true;
}

let owner: Owner | null = null;

/** Stop whatever is speaking (a reply, a reader, a set of choices). */
export const stopSpeaking = (): void => {
  owner?.handle.stop();
};

/** Whether anything is speaking through this module right now. */
export const isSpeaking = (): boolean => !!owner;

/**
 * Speak the pieces in order. Whoever spoke before is stopped first. Returns a handle whose stop() is immediate.
 * Where speech is not supported it ends at once with 'failed'.
 */
export function speak(pieces: readonly SpeechPiece[], opts: SpeakOptions = {}): SpeechHandle {
  let done = false;
  const handle: SpeechHandle = {
    stop: () => {
      if (done) return;
      end('stopped');
      try {
        window.speechSynthesis.cancel();
      } catch {
        // A device that cannot cancel has nothing left to say for this owner either way.
      }
    },
    get active() {
      return !done;
    }
  };
  const end = (reason: SpeechDone) => {
    if (done) return;
    done = true;
    if (owner?.handle === handle) owner = null;
    opts.onDone?.(reason);
  };
  if (!speechSupported()) {
    end('failed');
    return handle;
  }
  owner?.handle.stop();
  const synth = window.speechSynthesis;
  const list = pieces.filter((p) => p.text.trim());
  let next = 0;
  owner = { handle, end };
  const speakNext = () => {
    if (done) return;
    if (next >= list.length) {
      end('end');
      return;
    }
    const at = next++;
    const p = list[at];
    const u = new SpeechSynthesisUtterance(p.text);
    if (p.voice) u.voice = p.voice;
    u.lang = p.voice?.lang || p.lang;
    if (p.rate !== undefined) u.rate = p.rate;
    if (p.pitch !== undefined) u.pitch = p.pitch;
    if (p.volume !== undefined) u.volume = p.volume;
    u.onend = speakNext;
    // A cancelled piece reports 'interrupted' or 'canceled' after the stop already ended this owner (done is set).
    u.onerror = () => end('error');
    try {
      opts.onPiece?.(at);
      synth.speak(u);
    } catch {
      end('failed');
    }
  };
  speakNext();
  return handle;
}

// ── Recorded clips: the owner's cast Table read (TR-1) ───────────────────────────────────────────────────────────────
// A recorded line plays through ONE shared <audio> element and takes the same owner slot as speech: playing a clip stops
// whoever spoke (or played) before, and speak() or stopSpeaking() stops the clip. So the cast and the device's voice
// never talk over each other. The element is unlocked inside the first tap (unlockSpeech), which iOS needs before a
// later play() may start outside a gesture.

let player: HTMLAudioElement | null = null;
const audioSupported = (): boolean => typeof window !== 'undefined' && typeof window.Audio === 'function';
const playerOf = (): HTMLAudioElement => (player ??= new Audio());

/** A tenth of a second of silence (unlocks the player inside a tap). */
const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';

/** Play a recorded clip (a URL or a preloaded blob URL) at `rate` (the reader's speed; the pitch is kept). */
export function playClip(src: string, opts: { rate?: number; onDone?(reason: SpeechDone): void } = {}): SpeechHandle {
  let done = false;
  const audio = audioSupported() ? playerOf() : null;
  const handle: SpeechHandle = {
    stop: () => {
      if (done) return;
      end('stopped');
      try {
        audio?.pause();
      } catch {
        // Nothing playing.
      }
    },
    get active() {
      return !done;
    }
  };
  const end = (reason: SpeechDone) => {
    if (done) return;
    done = true;
    if (owner?.handle === handle) owner = null;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
    }
    opts.onDone?.(reason);
  };
  if (!audio) {
    end('failed');
    return handle;
  }
  owner?.handle.stop();
  owner = { handle, end, clip: true };
  try {
    audio.volume = 1;
    audio.src = src;
    audio.playbackRate = opts.rate && Number.isFinite(opts.rate) ? Math.min(2, Math.max(0.5, opts.rate)) : 1;
    (audio as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true;
    audio.onended = () => end('end');
    audio.onerror = () => end('error');
    const started = audio.play();
    // A play() the browser refused (no gesture yet, a source it cannot load): the line is given back to the caller.
    if (started && typeof started.catch === 'function') started.catch((err: { name?: string }) => (err?.name === 'AbortError' ? undefined : end('failed')));
  } catch {
    end('failed');
  }
  return handle;
}

/** Recorded clips fetched ahead (key → blob URL), the newest few kept: the next line starts without a gap. */
const CLIP_CACHE = 6;
const clipLoads = new Map<string, Promise<string | null>>();
const clipReady = new Map<string, string>();

/** The blob URL of a clip already fetched, if any. */
export const preloadedClip = (key: string): string | undefined => clipReady.get(key);

/** Fetch a clip ahead of time (once per key). Resolves to its blob URL, or null when it could not be fetched. */
export function preloadClip(key: string, url: string): Promise<string | null> {
  const known = clipLoads.get(key);
  if (known) return known;
  if (typeof fetch !== 'function' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return Promise.resolve(null);
  const load = fetch(url, { mode: 'cors', credentials: 'omit' })
    .then((res) => (res.ok ? res.blob() : null))
    .then((blob) => {
      if (!blob) {
        clipLoads.delete(key);
        return null;
      }
      const href = URL.createObjectURL(blob);
      clipReady.set(key, href);
      return href;
    })
    .catch(() => {
      clipLoads.delete(key);
      return null;
    });
  clipLoads.set(key, load);
  while (clipLoads.size > CLIP_CACHE) {
    const oldest = clipLoads.keys().next().value as string;
    clipLoads.delete(oldest);
    const href = clipReady.get(oldest);
    clipReady.delete(oldest);
    if (href && player?.src !== href) URL.revokeObjectURL(href);
  }
  return load;
}

let unlocked = false;
/** The shared clip player was played inside a tap (iOS lets it play later, outside one). Its own flag: speech unlocked
 *  says nothing about it. */
let audioUnlocked = false;
let audioUnlocking = false;

/**
 * Inside a tap or click: let speech and recorded clips that start later, outside the gesture, play. iOS Safari plays
 * speechSynthesis only after a first speak() inside a user gesture (one silent utterance, once per page), and an
 * <audio> element only after a play() inside one. Each is remembered on its own, and the player's only once its silent
 * play was not refused, so a tap that could not unlock it (another tap's play still settling) leaves the next tap to.
 */
export const unlockSpeech = (): void => {
  unlockClips();
  if (unlocked || !speechSupported()) return;
  unlocked = true;
  try {
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    window.speechSynthesis.speak(u);
  } catch {
    // Nothing to unlock on this device.
  }
};

/** Inside a tap: unlock the clip player only (a reader playing the cast's recordings calls it on Play, so a first tap
 *  that could not unlock it, or one made before any recording, is never the last chance). */
export const unlockClips = (): void => {
  if (audioUnlocked || audioUnlocking || !audioSupported()) return;
  const a = playerOf();
  // A recording is playing through it: it plays, so it is unlocked; never cut it off with the silence.
  if (owner?.clip) {
    if (!a.paused) audioUnlocked = true;
    return;
  }
  // Otherwise the player is idle (the device's voice may be speaking: a different channel), so the silent play is safe.
  try {
    a.src = SILENT_WAV;
    a.volume = 0;
    audioUnlocking = true;
    const settle = (ok: boolean) => {
      audioUnlocking = false;
      if (ok) audioUnlocked = true;
    };
    const p = a.play();
    // Played, or interrupted by the first real clip (its play inside this tap counted): unlocked. Refused: not yet.
    if (p && typeof p.then === 'function') p.then(() => settle(true), (err: { name?: string }) => settle(err?.name === 'AbortError'));
    else settle(true);
  } catch {
    audioUnlocking = false;
  }
};

// ── The device's voices: one list for the whole page ──────────────────────────────────────────────────────────────────
// Every control that speaks reads the same list (one `voiceschanged` listener per page, the same array for everyone).
// Chrome fills it a moment after load; the list is re-read when it says so, and whenever a first reader subscribes.

const NO_VOICES: readonly SpeechSynthesisVoice[] = [];
let voiceList: readonly SpeechSynthesisVoice[] = NO_VOICES;
const voiceSubs = new Set<() => void>();
let hookedSynth: SpeechSynthesis | null = null;

const sameVoice = (a: SpeechSynthesisVoice, b: SpeechSynthesisVoice) =>
  a === b || (a.name === b.name && a.lang === b.lang && a.localService === b.localService && a.default === b.default && a.voiceURI === b.voiceURI);

/** Read the device's list again; true when it changed (the same array is kept otherwise). */
const refreshVoices = (): boolean => {
  let fresh: readonly SpeechSynthesisVoice[] = NO_VOICES;
  if (speechSupported()) {
    try {
      fresh = window.speechSynthesis.getVoices() || NO_VOICES;
    } catch {
      fresh = NO_VOICES;
    }
  }
  if (fresh.length === voiceList.length && fresh.every((v, i) => sameVoice(v, voiceList[i]))) return false;
  voiceList = fresh.length ? fresh : NO_VOICES;
  return true;
};

const onVoicesChanged = () => {
  if (refreshVoices()) voiceSubs.forEach((fn) => fn());
};

const subscribeVoices = (fn: () => void): (() => void) => {
  voiceSubs.add(fn);
  const synth = speechSupported() ? window.speechSynthesis : null;
  if (synth && synth !== hookedSynth && typeof synth.addEventListener === 'function') {
    hookedSynth?.removeEventListener?.('voiceschanged', onVoicesChanged);
    synth.addEventListener('voiceschanged', onVoicesChanged);
    hookedSynth = synth;
  }
  // Voices listed while nobody listened.
  onVoicesChanged();
  return () => {
    voiceSubs.delete(fn);
    if (!voiceSubs.size && hookedSynth) {
      hookedSynth.removeEventListener?.('voiceschanged', onVoicesChanged);
      hookedSynth = null;
    }
  };
};

/** The list as it stands (read fresh while nothing listens, so a first render is never stale). */
const voicesNow = (): readonly SpeechSynthesisVoice[] => {
  if (!voiceSubs.size) refreshVoices();
  return voiceList;
};

/** Test seam: forget the unlock, the owner and the voice list (each test starts with a fresh page). */
export const resetSpeechForTests = (): void => {
  unlocked = false;
  audioUnlocked = false;
  audioUnlocking = false;
  owner = null;
  player = null;
  clipLoads.clear();
  clipReady.clear();
  hookedSynth?.removeEventListener?.('voiceschanged', onVoicesChanged);
  hookedSynth = null;
  voiceSubs.clear();
  voiceList = NO_VOICES;
};

/** The device's voices (local and online; callers keep only local ones), re-read when the device lists them. */
export function useSpeechVoices(): readonly SpeechSynthesisVoice[] {
  return useSyncExternalStore(subscribeVoices, voicesNow, () => NO_VOICES);
}

/** A local voice for the language (the exact locale, then the same language), or null when this device has none. */
export const voiceFor = <V extends SpeechSynthesisVoice>(voices: readonly V[], lang: string): V | null => pickReadAloudVoice(voices, lang, true);

/**
 * Whether this device can read `lang` aloud with a local voice (controls that speak hide otherwise). `confident`
 * false (a reply whose words did not say its language: Listen then reads it in any local voice) asks for any local
 * voice, as pickReadAloudVoice picks one. A component re-renders only when the answer changes, not when the list does
 * (every reply in a long thread asks).
 */
export function useHasVoice(lang: string | null | undefined, confident = true): boolean {
  return useSyncExternalStore(
    subscribeVoices,
    () => !!lang && speechSupported() && pickReadAloudVoice(voicesNow(), lang, confident) !== null,
    () => false
  );
}
