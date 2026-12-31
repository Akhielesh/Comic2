// A phrase said by the device's own voice (services/speech.ts): in its own language, a little slowly, or not at all. A
// phrase in the wrong accent helps nobody, so without a voice for the language it says that instead.
import { useCallback, useEffect, useRef, useState } from 'react';
import { languageName, pickReadAloudVoice, readAloudLang } from '../../../../services/readAloud';
import { speak, speechSupported, type SpeechHandle } from '../../../../services/speech';

export interface Say {
  can: boolean;
  /** The phrase being said. */
  saying: number | null;
  notice: string;
  /** Says it; pressed again while it speaks, it stops. */
  say(text: string, index: number, rate?: number): void;
  stop(): void;
}

export const useSay = (languageCode: string | undefined, sample: string): Say => {
  const can = speechSupported();
  const [saying, setSaying] = useState<number | null>(null);
  const [notice, setNotice] = useState('');
  const handle = useRef<SpeechHandle | null>(null);
  const stop = useCallback(() => {
    const last = handle.current;
    handle.current = null;
    last?.stop();
    setSaying(null);
  }, []);
  useEffect(() => {
    if (can) window.speechSynthesis.getVoices();
    return stop;
  }, [can, stop]);
  const say = useCallback(
    (text: string, index: number, rate = 0.85) => {
      const again = handle.current && saying === index;
      stop();
      if (again || !can) return;
      const guess = readAloudLang(sample);
      const lang = languageCode ?? (guess.confident ? guess.lang : null);
      const voice = lang ? pickReadAloudVoice(window.speechSynthesis.getVoices(), lang, true) : null;
      if (!lang || !voice) {
        const name = lang ? languageName(lang) : null;
        setNotice(`This device has no ${name ? `${name} ` : ''}voice. Open the phrase large and show it instead.`);
        return;
      }
      setNotice('');
      setSaying(index);
      const mine: { handle: SpeechHandle | null } = { handle: null };
      mine.handle = speak([{ text, lang, voice, rate }], {
        onDone: (reason) => {
          if (handle.current !== mine.handle) return;
          handle.current = null;
          setSaying(null);
          if (reason === 'failed' || reason === 'error') setNotice('Your device could not say this.');
        }
      });
      handle.current = mine.handle;
    },
    [can, languageCode, sample, saying, stop]
  );
  return { can, saying, notice, say, stop };
};
