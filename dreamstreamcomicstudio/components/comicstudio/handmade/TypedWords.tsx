// A page's words typing in as it is read (the Read step's moment): a few words per animation frame, once per text in
// this visit; under reduced motion, or for words already shown, they are simply there. Screen readers get the whole
// text at once (the typing is visual only).

import React, { useEffect, useState } from 'react';
import { useReducedMotion } from '../../ds/useReducedMotion';
import { cn } from '../../../lib/utils';

/** Texts that have typed in already (a re-render or a step switch never types them again). */
const shown = new Set<string>();
const WORDS_PER_FRAME = 1;
const FRAMES_PER_STEP = 3;

export function TypedWords({ text, className }: { text: string; className?: string }) {
  const reduced = useReducedMotion();
  const words = text.split(/(\s+)/);
  const done = reduced || shown.has(text);
  const [count, setCount] = useState(done ? words.length : 0);
  useEffect(() => {
    if (done) {
      setCount(words.length);
      return undefined;
    }
    let raf = 0;
    let frame = 0;
    let n = 0;
    const step = () => {
      frame += 1;
      if (frame % FRAMES_PER_STEP === 0) n = Math.min(words.length, n + WORDS_PER_FRAME * 2);
      setCount(n);
      if (n < words.length) raf = requestAnimationFrame(step);
      else shown.add(text);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, done]);
  return (
    <p className={cn('hm-typed', className)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden>{words.slice(0, count).join('')}</span>
    </p>
  );
}
