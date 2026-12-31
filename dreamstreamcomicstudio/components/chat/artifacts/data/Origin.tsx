import React from 'react';
import type { DataOrigin } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { FOCUS_RING, WIDGET_CAPTION, WRAP_TEXT } from '../../studioDesign';
import { safeHref } from '../kit/format';

const whenOf = (asOf: string | undefined): string => {
  if (!asOf) return '';
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(asOf);
  const d = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : /^\d{4}-\d{2}-\d{2}T/.test(asOf) ? new Date(asOf) : null;
  // "Q4 2025" and "May" are dates in words already.
  if (!d || Number.isNaN(d.getTime())) return asOf;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};

/** Where the figures come from and when, as words. It never guesses: with no source it says that none was named. */
export const originWords = (origin: DataOrigin | undefined, caption?: string): string => {
  const when = whenOf(origin?.asOf);
  const from = origin?.name ? `Source: ${origin.name}${when ? `, ${when}` : ''}` : when ? `As of ${when}` : '';
  return [caption?.trim(), from].filter(Boolean).join('. ') || 'No source was named for these figures';
};

const LINK = `underline decoration-[var(--ds-hairline)] underline-offset-2 can-hover:hover:text-[var(--ds-ink)] can-hover:hover:decoration-current rounded-[2px] ${FOCUS_RING}`;

/** The last line of a card with figures in it: what is missing, what it leaves out, then the source and its date. */
export const OriginLine: React.FC<{ origin?: DataOrigin; caption?: string; notes?: readonly (string | false | null | undefined)[]; className?: string; /** Part of a card that names its source once for all of it. */ bare?: boolean }> = ({ origin, caption, notes = [], className, bare }) => {
  const said = [...notes.filter(Boolean), caption?.trim()].filter(Boolean) as string[];
  const when = whenOf(origin?.asOf);
  const href = safeHref(origin?.url);
  return (
    <p className={cn('m-0', WIDGET_CAPTION, WRAP_TEXT, className)}>
      {said.map((s) => `${s.replace(/[.\s]+$/, '')}. `).join('')}
      {origin?.name ? (
        <>
          Source: {href ? <a href={href} target="_blank" rel="noopener noreferrer" className={LINK}>{origin.name}</a> : origin.name}
          {when ? `, ${when}` : ''}
        </>
      ) : when ? (
        `As of ${when}`
      ) : caption?.trim() || bare ? null : (
        'No source was named for these figures'
      )}
    </p>
  );
};
