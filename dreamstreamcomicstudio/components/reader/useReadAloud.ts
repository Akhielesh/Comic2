// Reading the file aloud on this device, sentence by sentence. The sentence being read is a mark on the page, so the
// reader can follow it; at the end of a page or a slide it goes on with the next one. It speaks through the app's one
// voice (services/speech.ts): starting here stops whoever was speaking.
import { useCallback, useEffect, useRef, useState } from 'react';
import { languageName, pickReadAloudVoice, readAloudLang, speechChunks } from '../../services/readAloud';
import { speak, speechSupported, type SpeechHandle } from '../../services/speech';
import type { ReaderHandle, ReaderMark, ReaderPlace } from '../../services/reader/types';

export const RATES = [1, 1.25, 1.5, 0.8] as const;
export const SPEAKING = 'speaking';
/** Pages without a word that are passed over before it stops. */
const MOST_EMPTY = 5;

export interface ReadAloud {
  can: boolean;
  playing: boolean;
  /** The sentence being read, for the page to mark. */
  mark: ReaderMark | null;
  rate: number;
  notice: string;
  play(from: ReaderPlace): void;
  stop(): void;
  /** A sentence on or back. */
  step(by: 1 | -1): void;
  nextRate(): void;
}

/** The page or slide after this one, for a file that has them. */
export const nextStep = (place: ReaderPlace, count: number | undefined): ReaderPlace | null => {
  if (place.in === 'page') return !count || place.page < count ? { in: 'page', page: place.page + 1 } : null;
  if (place.in === 'slide') return !count || place.slide < count ? { in: 'slide', slide: place.slide + 1 } : null;
  return null;
};

export const useReadAloud = (handle: ReaderHandle | null): ReadAloud => {
  const supported = speechSupported();
  const [playing, setPlaying] = useState(false);
  const [mark, setMark] = useState<ReaderMark | null>(null);
  const [rate, setRate] = useState<number>(RATES[0]);
  const [notice, setNotice] = useState('');
  const voice = useRef<SpeechHandle | null>(null);
  /** What is being read: the sentences of this stretch, and which of them. */
  const now = useRef<{ place: ReaderPlace; pieces: string[]; at: number } | null>(null);
  /** A stretch asked for after another start no longer counts. */
  const turn = useRef(0);

  const stop = useCallback(() => {
    turn.current += 1;
    voice.current?.stop();
    voice.current = null;
    now.current = null;
    setPlaying(false);
    setMark(null);
  }, []);

  useEffect(() => {
    if (supported) window.speechSynthesis.getVoices();
    return stop;
  }, [supported, handle, stop]);

  /** Where it goes on: the next page or slide, or as far on in a text as the last stretch reached. */
  const after = (place: ReaderPlace): ReaderPlace | null => nextStep(place, handle?.capabilities.steps?.count) ?? handle?.wordsAfter?.(place) ?? null;

  const say = (mine: number, speed: number): void => {
    const reading = now.current;
    if (!reading || !handle) return;
    const rest = reading.pieces.slice(reading.at);
    const sample = reading.pieces.slice(0, 8).join(' ');
    const { lang, confident } = readAloudLang(sample, [...(navigator.languages ?? [navigator.language])], document.documentElement.lang);
    const picked = pickReadAloudVoice(window.speechSynthesis.getVoices(), lang, confident);
    if (!picked) {
      const name = confident ? languageName(lang) : null;
      setNotice(name ? `Install a voice for ${name} on this device to listen to this file.` : 'Install a voice on this device to listen to files.');
      return stop();
    }
    const from = reading.at;
    let done = false;
    const next = speak(rest.map((text) => ({ text, lang, voice: picked, rate: speed })), {
      onPiece: (i) => {
        if (mine !== turn.current) return;
        reading.at = from + i;
        // The words before it tell this sentence from the same one further up.
        const before = reading.pieces[reading.at - 1]?.slice(-40);
        setMark({ id: SPEAKING, as: 'shown', passage: { text: reading.pieces[reading.at], from: reading.place, label: '', ...(before ? { before } : {}) } });
      },
      onDone: (reason) => {
        done = true;
        if (mine !== turn.current) return;
        if (reason === 'end') return void read(mine, after(reading.place), speed);
        if (reason === 'failed' || reason === 'error') setNotice('Your device could not read this file aloud.');
        stop();
      }
    });
    if (!done) voice.current = next;
  };

  const read = async (mine: number, place: ReaderPlace | null, speed: number): Promise<void> => {
    let at = place;
    for (let empty = 0; handle && at && empty <= MOST_EMPTY; empty += 1) {
      const words = await handle.wordsAt(at).catch(() => '');
      if (mine !== turn.current) return;
      const pieces = speechChunks(words, 220).filter((p) => p.trim());
      if (pieces.length) {
        now.current = { place: at, pieces, at: 0 };
        return say(mine, speed);
      }
      at = after(at);
    }
    if (mine !== turn.current) return;
    if (!now.current) setNotice('There are no words from here on to read aloud.');
    stop();
  };

  const again = (speed: number): void => {
    turn.current += 1;
    const last = voice.current;
    voice.current = null;
    last?.stop();
    say(turn.current, speed);
  };

  return {
    can: supported && Boolean(handle?.capabilities.listen),
    playing,
    mark,
    rate,
    notice,
    play: (from) => {
      stop();
      setNotice('');
      setPlaying(true);
      void read(turn.current, from, rate);
    },
    stop,
    step: (by) => {
      const reading = now.current;
      if (!reading) return;
      reading.at = Math.min(reading.pieces.length - 1, Math.max(0, reading.at + by));
      again(rate);
    },
    nextRate: () => {
      const next = RATES[(RATES.indexOf(rate as (typeof RATES)[number]) + 1) % RATES.length];
      setRate(next);
      if (now.current) again(next);
    }
  };
};
