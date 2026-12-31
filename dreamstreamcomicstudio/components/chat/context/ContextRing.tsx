// How full the chat is for the model that answers it: a small ring that fills, beside the model's name. The words join
// it once they are worth knowing. One press opens the context view. Ink only: it sits beside a balance.

import React, { Suspense, lazy } from 'react';
import { cn } from '../../../lib/utils';
import { percentFull } from '../../../shared/context/budget';
import { DENSITY, FOCUS_RING, INK, MUTED, RADIUS_PILL, TRANSITION } from '../studioDesign';
import { LiveDot } from '../../ds/LiveDot';
import { useContextViewValue } from './useContextView';

const ContextSheet = lazy(() => import('./ContextSheet').then((m) => ({ default: m.ContextSheet })));

/** From here on the figure is written out beside the ring. On a phone the row has room for the ring only. */
const WORTH_SAYING = 50;

/** A disc that fills like a clock face, so it is not read as the ring beside it, which empties. */
const FillMark: React.FC<{ percent: number }> = ({ percent }) => (
  <svg viewBox="0 0 16 16" aria-hidden className="size-4 shrink-0 -rotate-90">
    <circle cx="8" cy="8" r="6.25" fill="none" strokeWidth="1.5" className="stroke-[var(--ds-control-border)]" />
    <circle
      cx="8" cy="8" r="3" fill="none" strokeWidth="6" pathLength={100} strokeDasharray={`${percent} 100`}
      className={cn('stroke-[var(--ds-ink)]', TRANSITION, 'motion-reduce:transition-none')}
    />
  </svg>
);

/** The message box holds one, and the header another for the narrowest phones, where the model's name needs the room. */
export const ContextRing: React.FC<{ className?: string; sheet?: boolean }> = ({ className, sheet = true }) => {
  const view = useContextViewValue();
  if (!view) return null;
  const { reading, state, open, setOpen, modelName } = view;
  const percent = percentFull(reading.budget.fraction);
  const about = reading.room.assumed ? 'about ' : '';
  const spoken = `${state === 'busy' ? 'Summing up earlier messages. ' : ''}This chat fills ${about}${percent}% of what ${modelName || 'the model'} can read. See what fills it`;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={spoken}
        title={`Chat ${about}${percent}% full`}
        data-context-ring={percent}
        className={cn('flex h-9 min-w-9 shrink-0 items-center justify-center gap-1.5 px-2 text-[length:var(--ds-text-sm)] tabular-nums hover:bg-[var(--ds-hover)]', INK, RADIUS_PILL, TRANSITION, DENSITY.coarseSquare, FOCUS_RING, className)}
      >
        {state === 'busy' ? <LiveDot className="mx-1" /> : <FillMark percent={percent} />}
        {percent >= WORTH_SAYING ? <span className="hidden truncate sm:inline">{percent}%<span className={MUTED}> full</span></span> : null}
      </button>
      {open && sheet ? (
        <Suspense fallback={null}>
          <ContextSheet view={view} />
        </Suspense>
      ) : null}
    </>
  );
};
