import React from 'react';
import type { QuoteQuarter } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { TRANSITION, WIDGET_BODY, WIDGET_CAPTION } from '../../studioDesign';
import { LinkGroup, timeLabel, useLinked } from '../kit';
import { finite } from './parts';
import './markets.css';

const Quarter: React.FC<{ q: QuoteQuarter; at: (v: number) => number; money: (n: number) => string }> = ({ q, at, money }) => {
  const link = useLinked(q.end);
  const more = finite(q.actual) && finite(q.expected) ? q.actual - q.expected : undefined;
  return (
    <li {...link.bind} className={cn('min-w-0', TRANSITION, link.dim && 'opacity-60')}>
      <span aria-hidden="true" className="relative block h-12">
        {finite(q.actual) && finite(q.expected) ? <span className="absolute w-0.5 -translate-x-1/2 bg-[var(--ds-faint)]" style={{ left: 5, bottom: `${Math.min(at(q.actual), at(q.expected))}%`, height: `${Math.abs(at(q.actual) - at(q.expected))}%` }} /> : null}
        {finite(q.expected) ? <span className="absolute size-2.5 -translate-x-1/2 translate-y-1/2 rounded-full border-2 border-[var(--ds-muted)]" style={{ left: 5, bottom: `${at(q.expected)}%` }} /> : null}
        {finite(q.actual) ? <span className="absolute size-2.5 -translate-x-1/2 translate-y-1/2 rounded-full bg-[var(--ds-ink)]" style={{ left: 5, bottom: `${at(q.actual)}%` }} /> : null}
      </span>
      <span className={cn('block tabular-nums', WIDGET_BODY, 'font-semibold')}>{finite(q.actual) ? money(q.actual) : 'Not known'}</span>
      <span className={cn('block tabular-nums', WIDGET_CAPTION)}>{finite(q.expected) ? `${money(q.expected)} expected` : 'No estimate'}</span>
      <span className={cn('block', WIDGET_CAPTION)}>
        {`To ${timeLabel(q.end, 'MAX')}`}
        {finite(more) ? <span className="sr-only">{more > 0 ? ', more than expected' : more < 0 ? ', less than expected' : ', as expected'}</span> : null}
      </span>
    </li>
  );
};

/** What was earned (a full dot) and what was expected (a ring), one scale for all quarters. */
export const Quarters: React.FC<{ quarters: readonly QuoteQuarter[]; money: (n: number) => string }> = ({ quarters, money }) => {
  const shown = quarters.slice(-4);
  const all = shown.flatMap((q) => [q.actual, q.expected]).filter(finite);
  const [lo, hi] = [Math.min(...all), Math.max(...all)];
  const at = (v: number) => (hi > lo ? 12 + ((v - lo) / (hi - lo)) * 76 : 50);
  return <LinkGroup><ul className="mk-quarters m-0 list-none p-0">{shown.map((q) => <Quarter key={q.end} q={q} at={at} money={money} />)}</ul></LinkGroup>;
};
