// The speaker on a set of choices (fn-readaloud): one press reads the question and every choice's words aloud in this
// device's own voice (free; the words never leave the device), a second press stops. It sits on every Picked-for-you
// card and, for a young or simple creator, on the Director's questions, so a child who reads slowly can still choose.
// Without a local voice for the words' language it is not there at all. One speech channel for the app
// (services/speech.ts): it stops a reply being read, and Listen or Read to me stops it.

import React, { useEffect, useRef, useState } from 'react';
import { Square, Volume2 } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { pickReadAloudVoice, readAloudLang, toSpokenText } from '../../../../services/readAloud';
import { speak, speechSupported, useSpeechVoices, type SpeechHandle } from '../../../../services/speech';
import { FOCUS_RING } from '../../../chat/studioDesign';

export interface SpeakChoicesProps {
  question?: string;
  labels: readonly string[];
  /** 'kid': a 48 px target for a young or simple creator; otherwise 44 px. */
  size?: 'default' | 'kid';
  className?: string;
}

const browserLanguages = (): readonly string[] =>
  typeof navigator === 'undefined' ? [] : navigator.languages?.length ? navigator.languages : navigator.language ? [navigator.language] : [];

/** What the speaker says: the question, then each choice, as plain words ('' when there is nothing to say). */
export const choicesScript = (question: string | undefined, labels: readonly string[]): string[] =>
  [question ?? '', ...labels].map((t) => toSpokenText(t || '').trim()).filter(Boolean);

export const SpeakChoices: React.FC<SpeakChoicesProps> = ({ question, labels, size = 'default', className }) => {
  const voices = useSpeechVoices();
  const [playing, setPlaying] = useState(false);
  const handle = useRef<SpeechHandle | null>(null);
  // Leaving the card stops what it was reading.
  useEffect(() => () => handle.current?.stop(), []);

  const pieces = choicesScript(question, labels);
  const { lang, confident } = readAloudLang(pieces.join('. '), browserLanguages(), typeof document !== 'undefined' ? document.documentElement.lang : '');
  const voice = speechSupported() && pieces.length ? pickReadAloudVoice(voices, lang, confident) : null;
  if (!voice) return null;

  const toggle = () => {
    if (handle.current?.active) {
      handle.current.stop();
      return;
    }
    setPlaying(true);
    // speak() can end before it returns (the device refused the words): `h` is still null then.
    let h: SpeechHandle | null = null;
    h = speak(
      pieces.map((text) => ({ text, voice, lang })),
      {
        onDone: () => {
          if (h === null || handle.current === h) handle.current = null;
          setPlaying(false);
        }
      }
    );
    handle.current = h.active ? h : null;
  };

  const label = playing ? 'Stop reading' : question ? 'Read the question and choices aloud' : 'Read the choices aloud';
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      title={label}
      aria-pressed={playing}
      data-speak-choices
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full text-[var(--ds-muted)] transition-colors duration-[var(--ds-motion-fast)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] aria-pressed:text-[var(--ds-ink)] motion-reduce:transition-none',
        size === 'kid' ? 'size-12' : 'size-11',
        FOCUS_RING,
        className
      )}
    >
      {playing ? <Square className="size-4" aria-hidden /> : <Volume2 className={size === 'kid' ? 'size-5' : 'size-[18px]'} aria-hidden />}
    </button>
  );
};

export default SpeakChoices;
