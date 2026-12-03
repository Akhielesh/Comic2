import React, { useEffect, useRef, useState } from 'react';
import { Square, Volume2 } from 'lucide-react';
import { DENSITY, FOCUS_RING, RADIUS_CONTROL } from './studioDesign';
import {
  languageName,
  pickReadAloudVoice,
  readAloudLang,
  readAloudSupported,
  speechChunks,
  toSpokenText
} from '../../services/readAloud';

// "Listen" on a finished reply: the device's own voice reads it, as plain spoken text (services/readAloud.ts), one
// sentence-sized piece after another, in the reply's language.
//
// SpeechSynthesis has one queue per window: starting a reply stops the one before it. A reading stops only when the
// person stops it, when its reply leaves the screen, or when a different version of the reply is shown — never because
// the reply re-rendered (a streaming reply used to cut its own reading off at the next word; Listen now waits for the
// turn to finish, ChatMessageView).

let stopActive: (() => void) | null = null;

/** Stop whatever reply is being read (the composer calls it when a voice take starts: the mic must not hear it). */
export const stopReadingAloud = (): void => {
  stopActive?.();
};

/** The reply's action-row button: 24 px with a mouse, 44 × 44 on touch (DENSITY.coarseSquare). */
export const REPLY_ACTION = `inline-flex min-h-6 items-center justify-center gap-1 px-1 font-bold hover:text-[var(--ds-ink)] ${RADIUS_CONTROL} ${DENSITY.coarseSquare} ${FOCUS_RING}`;

interface ReadReplyAloudProps {
  /** The reply as shown (Markdown). */
  text: string;
  /** Which version of the reply is shown: a change stops the reading (the words on screen changed). */
  resetKey?: string | number;
  /** Start reading as soon as this is set (once): a spoken-replies chat's newest answer. */
  autoPlay?: boolean;
  className?: string;
}

export function ReadReplyAloud({ text, resetKey, autoPlay = false, className }: ReadReplyAloudProps) {
  const [playing, setPlaying] = useState(false);
  const [notice, setNotice] = useState('');
  const owns = useRef<(() => void) | null>(null);
  // The newest words, read when a reading starts (a re-render never restarts or stops one).
  const textRef = useRef(text);
  textRef.current = text;
  const supported = readAloudSupported();

  // Warm the voice list (Chrome fills it asynchronously); stop on leaving the reply.
  useEffect(() => {
    if (supported) window.speechSynthesis.getVoices();
    return () => {
      owns.current?.();
    };
  }, [supported]);

  // Another version of the reply is on screen: what was being read is no longer there.
  const firstKey = useRef(true);
  useEffect(() => {
    if (firstKey.current) {
      firstKey.current = false;
      return;
    }
    owns.current?.();
  }, [resetKey]);

  const start = (fromAuto: boolean) => {
    const synth = window.speechSynthesis;
    const spokenText = toSpokenText(textRef.current);
    if (!spokenText) return;
    const { lang, confident } = readAloudLang(
      spokenText,
      typeof navigator !== 'undefined' ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : [],
      document.documentElement.lang
    );
    const voices = synth.getVoices();
    // An automatic reading that lands before the device listed its voices waits for the list once.
    if (fromAuto && voices.length === 0 && typeof synth.addEventListener === 'function') {
      const onVoices = () => {
        synth.removeEventListener('voiceschanged', onVoices);
        if (owns.current === waiting) {
          owns.current = null;
          start(false);
        }
      };
      const waiting = () => {
        synth.removeEventListener('voiceschanged', onVoices);
        if (owns.current === waiting) owns.current = null;
      };
      owns.current = waiting;
      synth.addEventListener('voiceschanged', onVoices);
      return;
    }
    const voice = pickReadAloudVoice(voices, lang, confident);
    if (!voice) {
      const named = voices.some((v) => v.localService) && confident ? languageName(lang) : null;
      setNotice(named ? `Install a ${named} voice on this device to listen to this reply.` : 'Install a voice on this device to listen to replies.');
      return;
    }
    stopActive?.();
    const chunks = speechChunks(spokenText, 220, lang);
    let next = 0;
    const finish = () => {
      if (owns.current !== stop) return;
      owns.current = null;
      if (stopActive === stop) stopActive = null;
      setPlaying(false);
    };
    const stop = () => {
      finish();
      synth.cancel();
    };
    // One piece at a time: the next starts when the last one ends, so Stop is immediate between sentences.
    const speakNext = () => {
      if (owns.current !== stop) return;
      if (next >= chunks.length) {
        finish();
        return;
      }
      const piece = new SpeechSynthesisUtterance(chunks[next++]);
      piece.voice = voice;
      piece.lang = voice.lang || lang;
      piece.onend = speakNext;
      piece.onerror = finish;
      try {
        synth.speak(piece);
      } catch {
        finish();
        setNotice('Your device could not play this reply.');
      }
    };
    owns.current = stop;
    stopActive = stop;
    setNotice('');
    setPlaying(true);
    speakNext();
  };

  // A spoken-replies chat reads its newest answer once, as soon as it lands.
  const autoPlayed = useRef(false);
  useEffect(() => {
    if (!autoPlay || autoPlayed.current || !supported) return;
    autoPlayed.current = true;
    start(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPlay, supported]);

  if (!supported || !text.trim()) return null;

  const toggle = () => {
    if (playing) {
      owns.current?.();
      return;
    }
    start(false);
  };

  // The visible word is the name (WCAG 2.5.3): "Listen", or "Stop" while it reads; the title says what it does.
  return (
    <>
      <button
        type="button"
        onClick={toggle}
        data-reading={playing || undefined}
        title={playing ? 'Stop reading this reply aloud' : 'Read this reply aloud on this device'}
        className={className ?? REPLY_ACTION}
      >
        {playing ? <Square className="h-3 w-3" aria-hidden /> : <Volume2 className="h-3 w-3" aria-hidden />}
        {playing ? 'Stop' : 'Listen'}
      </button>
      {notice && <span role="status">{notice}</span>}
    </>
  );
}
