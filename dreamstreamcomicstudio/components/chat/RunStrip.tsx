import React from 'react';
import { cn } from '../../lib/utils';
import { LiveDot } from '../ds/LiveDot';

// A run at a glance: one mark per step, in the order they happened. A whole mark worked, a broken one did not, dots were
// never reached. RunStrip stands beside words (the line above an answer, a page's test drive); RunLine is the rule under
// an answer that is not finished, and trails off where the answer did. Both take the ink of the text they stand with, and
// that text always says what the marks say.

export type RunStep = 'done' | 'failed' | 'running';

/** More than this and the bars stop being countable: the words beside them carry the number. */
const MOST = 14;

const BAR = 'block w-[3px] rounded-[var(--ds-radius-chip)] bg-current';

const Mark: React.FC<{ step: RunStep }> = ({ step }) => {
  if (step === 'running') return <LiveDot className="mb-1 ml-0.5" />;
  if (step === 'failed') {
    return (
      <span data-step={step} className="flex h-3.5 flex-col justify-between">
        <span className={BAR} style={{ height: 5 }} />
        <span className={BAR} style={{ height: 5 }} />
      </span>
    );
  }
  return <span data-step={step} className={cn(BAR, 'h-3.5')} />;
};

/** What went wrong and what is still running stay in view when a long run is cut down to size. */
const shown = (steps: readonly RunStep[]): readonly RunStep[] => {
  if (steps.length <= MOST) return steps;
  let extra = steps.length - MOST;
  return steps.filter((s) => !(s === 'done' && extra > 0 && extra--));
};

export const RunStrip: React.FC<{ steps: readonly RunStep[]; className?: string }> = ({ steps, className }) => (
  <span aria-hidden="true" data-slot="run-strip" className={cn('ds-stagger inline-flex h-3.5 shrink-0 items-end', className)} style={{ gap: 3 }}>
    {shown(steps).slice(0, MOST).map((step, i) => <Mark key={i} step={step} />)}
  </span>
);

const PIECE = 'block h-[3px] rounded-[var(--ds-radius-chip)] bg-current';

/** Dots that fade out. One place in the app draws them, so they are not in the stylesheet every page loads first. */
const STILL_TO_COME: React.CSSProperties = {
  background: 'radial-gradient(circle, currentColor 1.2px, transparent 1.7px) 0 0 / 9px 3px repeat-x',
  WebkitMaskImage: 'linear-gradient(to right, currentColor, transparent)',
  maskImage: 'linear-gradient(to right, currentColor, transparent)'
};

export const RunLine: React.FC<{ steps: readonly RunStep[]; className?: string }> = ({ steps, className }) => (
  <span aria-hidden="true" data-slot="run-line" className={cn('ds-stagger flex h-[3px] w-full items-center gap-1.5', className)}>
    {shown(steps).slice(0, MOST).map((step, i) =>
      step === 'failed' ? (
        <span key={i} data-step={step} className="flex flex-1 justify-between">
          <span className={cn(PIECE, 'w-[28%]')} />
          <span className={cn(PIECE, 'w-[28%]')} />
        </span>
      ) : (
        <span key={i} data-step={step} className={cn(PIECE, 'flex-1')} />
      )
    )}
    <span
      data-step="left"
      className="h-[3px] w-[38%] shrink-0"
      style={STILL_TO_COME}
    />
  </span>
);
