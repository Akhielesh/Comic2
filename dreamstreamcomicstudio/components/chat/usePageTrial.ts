import { useCallback, useEffect, useRef, useState } from 'react';
import { keepTrial, NOT_TRIED, readProbe, trialOf, withError, type PageTrial } from './pageTrial';

/** Seconds without a sign of life before a page counts as stuck: starting a 3D scene can hold a phone for a few. */
const SILENT_S = 8;
/** Seconds of trying, while the page is on screen, before it is given up. */
const GIVE_UP_S = 30;

interface PageTrialState {
  /** The page in the frame is being tried out: it must run with `previewDoc(html, true)`. */
  trying: boolean;
  /** What is known about the page: from the trial, and from errors since. */
  trial: PageTrial | undefined;
  /** Every message the page's frame sends. */
  onSay: (data: unknown) => void;
  /** The person wants the page now: leave it to them. */
  stop: () => void;
}

/**
 * Tries a page out once (pageTrial.ts), then keeps listening for its errors. `wanted` is false for a page that was here
 * before the person was; `shown` is whether its frame is on the page.
 */
export const usePageTrial = (html: string, { wanted, shown }: { wanted: boolean; shown: boolean }): PageTrialState => {
  const [known, setKnown] = useState(() => ({ html, trial: trialOf(html), left: false }));
  // The page of an answer can still change under the card: the server mends it before the answer is final.
  const now = known.html === html ? known : { html, trial: trialOf(html), left: false };
  if (now !== known) setKnown(now);

  const trying = wanted && shown && !now.trial && !now.left;
  const heard = useRef({ since: 0, ever: false, on: true, so: NOT_TRIED });

  const settle = useCallback((trial: PageTrial | undefined) => {
    if (trial) keepTrial(html, trial);
    setKnown({ html, trial, left: true });
  }, [html]);

  useEffect(() => {
    if (!trying) return;
    heard.current = { since: 0, ever: false, on: true, so: NOT_TRIED };
    let seconds = 0;
    const id = window.setInterval(() => {
      // A tab in the background slows every timer down: that says nothing about the page.
      if (document.hidden) return;
      const it = heard.current;
      it.since += 1;
      // Scrolled away, the browser holds its animation frames and the trial waits.
      if (it.on) seconds += 1;
      if (it.ever && it.since > SILENT_S) settle({ ...it.so, silent: true });
      else if (seconds > GIVE_UP_S) settle(undefined);
    }, 1_000);
    return () => window.clearInterval(id);
  }, [trying, settle]);

  const onSay = useCallback((data: unknown) => {
    const word = readProbe(data);
    if (!word) return;
    const add = (trial: PageTrial | undefined): PageTrial | undefined =>
      word.kind === 'error' ? withError(trial, word.error) : word.kind === 'refused' ? { ...(trial ?? NOT_TRIED), refused: true } : trial;
    if (!trying) {
      if (word.kind === 'error' || word.kind === 'refused') settle(add(trialOf(html)));
      return;
    }
    const it = heard.current;
    heard.current = { since: 0, ever: true, on: word.kind === 'alive' ? word.on : it.on, so: add(it.so) ?? NOT_TRIED };
    if (word.kind === 'tried') settle(word.trial);
    else if (word.kind === 'left') settle(undefined);
  }, [trying, settle, html]);

  const stop = useCallback(() => { if (trying) settle(undefined); }, [trying, settle]);

  return { trying, trial: now.trial, onSay, stop };
};
