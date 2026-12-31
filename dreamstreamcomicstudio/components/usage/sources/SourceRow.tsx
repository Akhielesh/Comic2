// One source in the list, always the same shape: who it is, its last characters, what is left, a plain ink bar when
// there is a limit, what was used and when it was read. A press opens what can be done with it. Money is ink on paper:
// no colour says "low" here, the words do.

import React, { useId } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { SourceView } from '../../../services/sourceView';
import { cn } from '../../../lib/utils';
import { DENSITY, FOCUS_RING_FLUSH, INK, MUTED, RADIUS_CONTROL, RADIUS_PILL, TRANSITION, WRAP_TEXT } from '../../chat/studioDesign';

/** How much of a limit is left, in ink. */
export const InkBar: React.FC<{ share: number; label: string }> = ({ share, label }) => {
  const pct = Math.round(Math.max(0, Math.min(1, share)) * 100);
  return (
    <div role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={label} className={cn('h-1.5 w-full overflow-hidden bg-[var(--ds-well-strong)] forced-colors:border', RADIUS_PILL)}>
      <div className={cn('h-full bg-[var(--ds-ink)] forced-colors:bg-[Highlight]', RADIUS_PILL, TRANSITION, 'motion-reduce:transition-none')} style={{ width: `${pct > 0 ? Math.max(2, pct) : 0}%` }} />
    </div>
  );
};

/** "•••• 7f2c", said as "ending in 7f2c". */
export const KeyTail: React.FC<{ tail: string }> = ({ tail }) =>
  tail ? (
    <span className={cn('shrink-0 text-xs tabular-nums', MUTED)}>
      <span aria-hidden>••{tail}</span>
      <span className="sr-only">ending in {tail}</span>
    </span>
  ) : null;

export interface SourceRowProps {
  icon: React.ReactNode;
  name: string;
  tail?: string;
  /** The person's own name for the key. */
  title?: string;
  view: SourceView;
  /** This is what answers the open chat. */
  current?: boolean;
  busy?: boolean;
  open: boolean;
  onToggle: () => void;
  /** What can be done with it, shown when the row is open. */
  children?: React.ReactNode;
}

export const SourceRow: React.FC<SourceRowProps> = ({ icon, name, tail, title, view, current = false, busy = false, open, onToggle, children }) => {
  const id = useId();
  const line = [view.limit?.text, view.used, busy ? 'Reading…' : view.read].filter(Boolean).join(' · ');
  return (
    <li className="border-t border-[var(--ds-hairline-soft)] first:border-t-0" data-source-row={current ? 'current' : ''}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={id}
        className={cn('flex w-full items-start gap-3 px-2 py-3 text-left hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, TRANSITION, DENSITY.coarse, FOCUS_RING_FLUSH)}
      >
        <span aria-hidden className={cn('mt-0.5 grid size-5 shrink-0 place-items-center [&_svg]:size-4', INK)}>{icon}</span>
        <span className="grid min-w-0 flex-1 gap-1.5">
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className={cn(WRAP_TEXT, 'text-sm font-medium', INK)}>{name}</span>
            {tail ? <KeyTail tail={tail} /> : null}
            <span className="ml-auto flex shrink-0 items-baseline gap-1 text-right" aria-live="polite">
              {view.left ? (
                <>
                  {view.about ? <span className={cn('text-xs', MUTED)}>about</span> : null}
                  <span className={cn('text-sm font-semibold tabular-nums', INK)}>{view.left}</span>
                  {view.leftWord ? <span className={cn('text-xs', MUTED)}>{view.leftWord}</span> : null}
                </>
              ) : view.instead && !busy ? <span className={cn('text-xs', view.trouble ? cn('font-medium', INK) : MUTED)}>{view.instead}</span> : null}
            </span>
          </span>
          {view.limit ? <InkBar share={view.limit.share} label={`${name}: how much is left`} /> : null}
          {line ? <span className={cn('text-xs leading-5 tabular-nums', WRAP_TEXT, MUTED)}>{line}</span> : null}
          {current || title ? (
            <span className={cn('flex min-w-0 flex-wrap items-center gap-x-2 text-xs leading-5', MUTED)}>
              {current ? <span className={cn('inline-flex items-center gap-1 font-medium', INK)}><Check aria-hidden className="size-3.5" />Answers this chat</span> : null}
              {title ? <span className={WRAP_TEXT}>{title}</span> : null}
            </span>
          ) : null}
        </span>
        <ChevronDown aria-hidden className={cn('mt-0.5 size-4 shrink-0', MUTED, TRANSITION, open && 'rotate-180', 'motion-reduce:transition-none')} />
      </button>
      {open ? (
        <div id={id} className="grid gap-2 pb-4 pl-10 pr-2">
          {view.note ? <p className={cn('m-0 text-[length:var(--ds-text-sm)] leading-5', view.trouble ? INK : MUTED)}>{view.note}</p> : null}
          {view.facts.map((fact) => <p key={fact} className={cn('m-0 text-xs leading-5 tabular-nums', MUTED)}>{fact}</p>)}
          {children}
        </div>
      ) : null}
    </li>
  );
};
