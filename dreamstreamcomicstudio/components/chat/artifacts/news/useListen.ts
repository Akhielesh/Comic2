// Listen to an article on this device, block by block, so the page can show where the voice is and the person can go
// back a paragraph. It speaks through the app's one voice (services/speech.ts): starting here stops whoever was speaking.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ArticleBlock } from '../../../../shared/article';
import { installVoiceWords, languageName, pickReadAloudVoice, readAloudLang, speechChunks } from '../../../../services/readAloud';
import { speak, speechSupported, type SpeechHandle } from '../../../../services/speech';
import { spokenBlocks } from './articleText';

export const LISTEN_RATES = [1, 1.25, 1.5, 0.8] as const;

export interface Listen {
  /** This device can speak and there is something to read. */
  can: boolean;
  playing: boolean;
  /** The block being read. */
  block: number | null;
  /** Its place among the blocks that are read, from 1, and how many there are. */
  at: number;
  of: number;
  rate: number;
  /** Why it did not start, in words. */
  notice: string;
  /** Read from this block on (the first one when left out). */
  play(fromBlock?: number): void;
  stop(): void;
  step(by: 1 | -1): void;
  nextRate(): void;
}

export const useListen = (blocks: readonly ArticleBlock[], title: string, pageLang?: string): Listen => {
  const supported = speechSupported();
  const spoken = useMemo(() => spokenBlocks(blocks), [blocks]);
  const [index, setIndex] = useState<number | null>(null);
  const [rate, setRate] = useState<number>(LISTEN_RATES[0]);
  const [notice, setNotice] = useState('');
  const handle = useRef<SpeechHandle | null>(null);

  const stop = useCallback(() => {
    handle.current?.stop();
    handle.current = null;
    setIndex(null);
  }, []);

  // The voices arrive a moment after they are first asked for. Leaving the article stops the voice.
  useEffect(() => {
    if (supported) window.speechSynthesis.getVoices();
    setNotice('');
    return stop;
  }, [supported, spoken, stop]);

  const start = (from: number, speed: number) => {
    if (!supported || !spoken[from]) return;
    const sample = spoken.slice(0, 6).map((s) => s.text).join(' ');
    const guess = readAloudLang(sample, [...(navigator.languages ?? [navigator.language])], document.documentElement.lang);
    // What the page says it is written in, when that is a language; else what its words look like.
    const said = pageLang && languageName(pageLang) ? pageLang : '';
    const lang = said || guess.lang;
    const sure = Boolean(said) || guess.confident;
    const voice = pickReadAloudVoice(window.speechSynthesis.getVoices(), lang, sure);
    if (!voice) {
      const name = sure ? languageName(lang) : null;
      return setNotice(installVoiceWords(name, name ? 'this article' : 'articles'));
    }
    setNotice('');
    const pieces = spoken.slice(from).flatMap((s, i) => speechChunks(from === 0 && i === 0 ? `${title}. ${s.text}` : s.text, 220, lang).map((text) => ({ at: from + i, text })));
    // An earlier reading that this one replaces must not put the place back.
    const mine: { handle: SpeechHandle | null } = { handle: null };
    setIndex(from);
    mine.handle = speak(pieces.map((p) => ({ text: p.text, lang, voice, rate: speed })), {
      onPiece: (i) => setIndex(pieces[i].at),
      onDone: (reason) => {
        if (handle.current !== mine.handle) return;
        handle.current = null;
        setIndex(null);
        if (reason === 'failed') setNotice('Your device could not read this article aloud.');
      }
    });
    handle.current = mine.handle;
    if (!mine.handle.active) {
      handle.current = null;
      setIndex(null);
    }
  };

  const go = (from: number, speed = rate) => {
    const last = handle.current;
    handle.current = null;
    last?.stop();
    start(Math.min(spoken.length - 1, Math.max(0, from)), speed);
  };

  return {
    can: supported && spoken.length > 0,
    playing: index !== null,
    block: index === null ? null : spoken[index]?.block ?? null,
    at: index === null ? 0 : index + 1,
    of: spoken.length,
    rate,
    notice,
    play: (fromBlock) => go(fromBlock === undefined ? 0 : Math.max(0, spoken.findIndex((s) => s.block >= fromBlock))),
    stop,
    step: (by) => index !== null && go(index + by),
    nextRate: () => {
      const next = LISTEN_RATES[(LISTEN_RATES.indexOf(rate as (typeof LISTEN_RATES)[number]) + 1) % LISTEN_RATES.length];
      setRate(next);
      if (index !== null) go(index, next);
    }
  };
};
