import React, { useMemo } from 'react';
import type { SportsSeasonStep, SportsTableRow } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, RADIUS_CONTROL, STATUS_DOT, WIDGET_CAPTION } from '../studioDesign';
import { useMeasure, useScrub } from './kit';
import { useDescribed, useLinkPointer } from './kit/link';

// A season on one line: a match won stands up, one lost hangs down, as far as the goals between the two sides, a draw
// is a dash, and what is still to be played is a dot. In full, the place in the table runs above it on the same line.

const MOST_GOALS = 4;
type Went = NonNullable<SportsTableRow['form']>[number];
export const wentOf = (s: Pick<SportsSeasonStep, 'score'>): Went => (s.score[0] > s.score[1] ? 'won' : s.score[0] < s.score[1] ? 'lost' : 'drawn');
export const WENT: Record<Went, { say: string; dot: string }> = {
  won: { say: 'won', dot: STATUS_DOT.healthy },
  drawn: { say: 'drew', dot: 'bg-[var(--ds-muted)]' },
  lost: { say: 'lost', dot: STATUS_DOT.error }
};

/** How many in a row at the end of the season so far have the same thing true of them: "unbeaten in 6". */
export const streakOf = (run: readonly SportsSeasonStep[]): string | null => {
  const back = [...run].reverse().map(wentOf);
  const count = (fits: (w: Went) => boolean) => {
    const at = back.findIndex((w) => !fits(w));
    return at < 0 ? back.length : at;
  };
  const [won, lost, unbeaten, winless] = [count((w) => w === 'won'), count((w) => w === 'lost'), count((w) => w !== 'lost'), count((w) => w !== 'won')];
  if (won >= 3) return `Won the last ${won}`;
  if (lost >= 3) return `Lost the last ${lost}`;
  if (unbeaten >= 4) return `Unbeaten in ${unbeaten}`;
  if (winless >= 4) return `No win in ${winless}`;
  return null;
};

export const SeasonStrip: React.FC<{ run: readonly SportsSeasonStep[]; left: number; clubs?: number; tall?: boolean; words: (s: SportsSeasonStep) => string; label: string }> = ({ run, left, clubs, tall = false, words, label }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const point = useLinkPointer();
  const slots = run.length + left;
  const said = useMemo(() => run.map((s) => ({ id: `run:${s.date}:${s.other}`, words: words(s) })), [run, words]);
  useDescribed(said);
  const { index, bind } = useScrub({
    count: run.length,
    width: size.width,
    padL: 0,
    padR: size.width * (left / Math.max(1, slots)),
    mode: 'band',
    label,
    valueText: (i) => said[i]?.words ?? '',
    onChange: (s) => point?.(s.index === null ? null : said[s.index].id)
  });
  const half = tall ? 26 : 20;
  const placed = tall && run.length > 1 && run.every((s) => s.place) && (clubs ?? 0) > 1;
  const worst = clubs ?? 1;
  const high = 72;
  const y = (place: number) => 4 + ((high - 8) * (place - 1)) / Math.max(1, worst - 1);
  const x = (i: number) => (100 * (i + 0.5)) / slots;
  const last = run[run.length - 1];
  return (
    <div dir="ltr" className="min-w-0">
      <div {...bind} ref={attach} data-season-strip="" className={cn('relative cursor-default select-none', RADIUS_CONTROL, FOCUS_RING, 'focus-visible:outline-offset-4')}>
        {placed ? (
          <div className="relative mb-2" style={{ height: high }}>
            <svg aria-hidden="true" viewBox={`0 0 100 ${high}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
              {[1, worst].map((p) => <line key={p} x1="0" x2="100" y1={y(p)} y2={y(p)} stroke="var(--ds-hairline)" vectorEffect="non-scaling-stroke" />)}
              <path d={run.map((s, i) => `${i ? 'L' : 'M'}${x(i)} ${y(s.place!)}`).join('')} fill="none" stroke="var(--ds-ink)" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </svg>
            <span aria-hidden="true" className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--ds-ink)]" style={{ left: `${x(index ?? run.length - 1)}%`, top: y((index === null ? last : run[index]).place!) }} />
            <span aria-hidden="true" className={cn('absolute right-0 -translate-y-1/2 bg-[var(--ds-surface)] pl-1.5', WIDGET_CAPTION)} style={{ top: y(1) }}>1st</span>
            <span aria-hidden="true" className={cn('absolute right-0 -translate-y-1/2 bg-[var(--ds-surface)] pl-1.5', WIDGET_CAPTION)} style={{ top: y(worst) }}>last</span>
          </div>
        ) : null}
        <div className="relative" style={{ height: half * 2 }}>
          <span aria-hidden="true" className="absolute inset-x-0 top-1/2 h-px bg-[var(--ds-hairline)]" />
          {Array.from({ length: slots }, (_, i) => {
            const s = run[i];
            const width = `${100 / slots}%`;
            if (!s) return <span key={i} aria-hidden="true" className="absolute top-1/2 flex -translate-y-1/2 justify-center" style={{ left: `${(100 * i) / slots}%`, width }}><span className="size-1 rounded-full bg-[var(--ds-faint)]" /></span>;
            const margin = Math.max(-MOST_GOALS, Math.min(MOST_GOALS, s.score[0] - s.score[1]));
            const tallness = margin ? Math.max(5, (Math.abs(margin) / MOST_GOALS) * (half - 1)) : 3;
            return (
              <span key={i} aria-hidden="true" className={cn('absolute inset-y-0 transition-opacity duration-[var(--ds-motion-fast)] motion-reduce:transition-none', index !== null && index !== i && 'opacity-40')} style={{ left: `${(100 * i) / slots}%`, width }}>
                <span
                  data-went={wentOf(s)}
                  className={cn('absolute left-1/2 w-3/5 max-w-3 -translate-x-1/2 rounded-[2px]', WENT[wentOf(s)].dot)}
                  style={{ height: tallness, ...(margin > 0 ? { bottom: '50%' } : margin < 0 ? { top: '50%' } : { top: `calc(50% - ${tallness / 2}px)` }) }}
                />
              </span>
            );
          })}
        </div>
      </div>
      <div aria-hidden="true" className={cn('flex justify-between gap-3 tabular-nums', WIDGET_CAPTION)}>
        <span>{run.length} played, as tall as the goal difference</span>
        {left ? <span>{left} to come</span> : null}
      </div>
    </div>
  );
};

/** The last five of a club, oldest first. The words are read; the marks are only seen. */
export const FormDots: React.FC<{ form: readonly Went[] }> = ({ form }) => (
  <span className="inline-flex items-center gap-1 align-middle">
    <span className="sr-only">{form.map((w) => WENT[w].say).join(', ')}</span>
    {form.map((w, i) => <span key={i} aria-hidden="true" className={cn('w-1.5 rounded-[2px]', WENT[w].dot, w === 'drawn' ? 'h-0.5' : 'h-2', w === 'won' ? '-translate-y-1' : w === 'lost' ? 'translate-y-1' : '')} />)}
  </span>
);
