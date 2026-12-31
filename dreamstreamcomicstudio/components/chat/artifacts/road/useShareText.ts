// Words for somebody else: the share sheet of a phone, or the clipboard. Nothing leaves the device before the person has
// pressed the button and picked where it goes.
import { useCallback, useEffect, useRef, useState } from 'react';
import { announce } from '../../../ds';

export const useShareText = (): { share(text: string, title?: string): Promise<void>; said: string | null } => {
  const [said, setSaid] = useState<string | null>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const share = useCallback(async (text: string, title?: string) => {
    const say = (words: string) => {
      announce(words);
      setSaid(words);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setSaid(null), 4000);
    };
    // A share sheet belongs to a phone; on a desk the clipboard is the shorter way.
    if (typeof navigator.share === 'function' && window.matchMedia?.('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title, text });
        return;
      } catch (e) {
        if ((e as DOMException).name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      say('Copied');
    } catch {
      say('Copying is not allowed here');
    }
  }, []);
  return { share, said };
};
