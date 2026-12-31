// Reads the step on screen with the device's own voice (services/speech.ts), and each next one, until it is turned off.
import { useCallback, useEffect, useRef, useState } from 'react';
import { installVoiceWords, languageName, pickReadAloudVoice, readAloudLang, speechChunks } from '../../../../services/readAloud';
import { speak, speechSupported, type SpeechHandle } from '../../../../services/speech';

export interface StepVoice {
  can: boolean;
  /** Reading is on: every step is read as it comes up. */
  on: boolean;
  speaking: boolean;
  /** Why it did not start, in words. */
  notice: string;
  toggle(): void;
}

export const useStepVoice = (text: string, sample: string): StepVoice => {
  const can = speechSupported();
  const [on, setOn] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [notice, setNotice] = useState('');
  const handle = useRef<SpeechHandle | null>(null);

  const stop = useCallback(() => {
    const last = handle.current;
    handle.current = null;
    last?.stop();
    setSpeaking(false);
  }, []);
  // The voices arrive a moment after they are first asked for.
  useEffect(() => {
    if (can) window.speechSynthesis.getVoices();
    return stop;
  }, [can, stop]);

  useEffect(() => {
    if (!on || !can || !text) return;
    const guess = readAloudLang(sample, [...(navigator.languages ?? [navigator.language])], document.documentElement.lang);
    const voice = pickReadAloudVoice(window.speechSynthesis.getVoices(), guess.lang, guess.confident);
    if (!voice) {
      const name = guess.confident ? languageName(guess.lang) : null;
      setNotice(installVoiceWords(name));
      setOn(false);
      return;
    }
    setNotice('');
    const mine: { handle: SpeechHandle | null } = { handle: null };
    setSpeaking(true);
    mine.handle = speak(speechChunks(text, 220, guess.lang).map((t) => ({ text: t, lang: guess.lang, voice, rate: 0.95 })), {
      onDone: (reason) => {
        if (handle.current !== mine.handle) return;
        handle.current = null;
        setSpeaking(false);
        if (reason === 'failed') {
          setNotice('Your device could not read this aloud.');
          setOn(false);
        }
      }
    });
    handle.current = mine.handle;
    return stop;
  }, [on, can, text, sample, stop]);

  return { can, on, speaking, notice, toggle: () => setOn((x) => !x) };
};
