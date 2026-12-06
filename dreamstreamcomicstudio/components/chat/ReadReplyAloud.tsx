import React, { useEffect, useRef, useState } from 'react';
import { Square, Volume2 } from 'lucide-react';
import { DENSITY, FOCUS_RING, RADIUS_CONTROL } from './studioDesign';
import { languageName, pickReadAloudVoice, readAloudLang, speechChunks, toSpokenText } from '../../services/readAloud';
import { speak, speechSupported, stopSpeaking, type SpeechHandle } from '../../services/speech';

// "Listen" on a finished reply: the device's own voice reads it, as plain spoken text (services/readAloud.ts), one
// sentence-sized piece after another, in the reply's language.
//
// It speaks through the app's one speech channel (services/speech.ts): starting a reply stops the one before it, and a
// reader's Read to me or a set of choices being read. A reading stops only when the person stops it, when its reply
// leaves the screen, or when a different version of the reply is shown — never because the reply re-rendered (a
// streaming reply used to cut its own reading off at the next word; Listen now waits for the turn to finish,
// ChatMessageView).

/**
 * What Listen reads for `text` and in which language: its spoken text, the language (the reply's own when its words
 * say so, else the device's), and whether the reply's words said it (`confident`). A control that offers Listen asks
 * the same question (services/speech.ts useHasVoice with this language), so it never shows Listen for a reply this
 * device cannot voice, nor hides it for one it can. Null when there is nothing to read.
 */
export const replyReadingOf = (text: string): { spokenText: string; lang: string; confident: boolean } | null => {
  const spokenText = toSpokenText(text);
  if (!spokenText) return null;
  const nav = typeof navigator !== 'undefined' ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : [];
  const { lang, confident } = readAloudLang(spokenText, nav, typeof document !== 'undefined' ? document.documentElement.lang : '');
  return { spokenText, lang, confident };
};

/** Stop whatever is being read aloud (the composer calls it when a voice take starts: the mic must not hear it). */
export const stopReadingAloud = (): void => {
  stopSpeaking();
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
  const supported = speechSupported();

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
    const reading = replyReadingOf(textRef.current);
    if (!reading) return;
    const { spokenText, lang, confident } = reading;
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
    // One piece at a time (services/speech.ts): the next starts when the last one ends, so Stop is immediate between
    // sentences.
    let handle: SpeechHandle | null = null;
    const stop = () => handle?.stop();
    owns.current = stop;
    setNotice('');
    setPlaying(true);
    handle = speak(
      speechChunks(spokenText, 220, lang).map((text) => ({ text, voice, lang })),
      {
        onDone: (reason) => {
          if (owns.current === stop) owns.current = null;
          setPlaying(false);
          if (reason === 'failed') setNotice('Your device could not play this reply.');
        }
      }
    );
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
