// The device's voice: one speech channel for the whole app (fn-readaloud).
//
// Listen on a reply (ReadReplyAloud), Read to me in every reader (immersive/useNarration) and the speaker on a set of
// choices (conversation/cards/SpeakChoices) all speak through here, with the browser's own speech synthesis and only
// the voices on this device: the words never leave it, nothing calls /api and nothing costs. What to say (plain words,
// sentence-sized pieces, the language, the voice) comes from services/readAloud.ts.
//
// SpeechSynthesis has one queue per window, so this module keeps one owner: starting to speak stops whoever spoke
// before (their `onDone('stopped')` runs), and `stopSpeaking()` stops anyone (the composer's mic calls it). Pieces are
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

let unlocked = false;

/**
 * Inside a tap or click: let speech that starts later, outside the gesture, play. iOS Safari plays speechSynthesis only
 * after a first speak() inside a user gesture; one silent utterance, once per page, is that first speak.
 */
export const unlockSpeech = (): void => {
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
  owner = null;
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
