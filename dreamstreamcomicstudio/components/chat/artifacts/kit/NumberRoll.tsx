import React, { useLayoutEffect, useRef } from 'react';
import { BEAR, BULL } from './theme';
import { easeOutCubic } from './scale';
import { prefersReducedMotion } from './measure';

// A headline number that moves to its new value from the one before it, never from zero. The frames are written straight
// into the text, so the card around it does not render again. While someone is reading a chart the number must keep up
// with the finger, so rolling is off then.

const ROLL_MS = 320;
const TINT_MS = 900;

export const NumberRoll: React.FC<{
  value: number;
  format: (n: number) => string;
  /** False writes each value as it comes. */
  roll?: boolean;
  /** The quoted value behind the number. When it moves, the number takes the up or down ink for a moment. */
  live?: number;
  /** What is quoted. Another name is another thing: its price did not move, so nothing is tinted. */
  of?: string;
  className?: string;
}> = ({ value, format, roll = true, live, of, className }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(value);
  const frame = useRef(0);
  const formatRef = useRef(format);
  formatRef.current = format;
  const quoted = useRef({ live, of });

  useLayoutEffect(() => {
    const from = shown.current;
    const text = ref.current?.firstChild;
    if (!roll || from === value || !text || prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
      shown.current = value;
      // A roll that was cut short left its own text behind, and React does not know about it.
      const final = formatRef.current(value);
      if (text && text.nodeValue !== final) text.nodeValue = final;
      return;
    }
    let started = 0;
    text.nodeValue = formatRef.current(from);
    const step = (now: number) => {
      started ||= now;
      const t = Math.min(1, (now - started) / ROLL_MS);
      shown.current = t < 1 ? from + (value - from) * easeOutCubic(t) : value;
      text.nodeValue = formatRef.current(shown.current);
      if (t < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame.current);
  }, [value, roll]);

  useLayoutEffect(() => {
    const before = quoted.current;
    quoted.current = { live, of };
    if (before.of !== of || before.live === undefined || live === undefined || before.live === live) return;
    const ink = live > before.live ? BULL : BEAR;
    ref.current?.animate?.([{ color: ink, backgroundColor: `color-mix(in srgb, ${ink} 12%, transparent)` }, {}], { duration: TINT_MS, easing: 'ease-out' });
  }, [live, of]);

  return (
    <span ref={ref} className={className} style={{ borderRadius: 'var(--ds-radius-sm)' }}>
      {format(value)}
    </span>
  );
};
