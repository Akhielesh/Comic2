// Watch the plan (docs/features/comic-studio-v4.md § Watch the plan): the Pages tab while the Director writes.
//
// One row per page from the first moment, in page order. A row starts as an empty page shape, takes its one-sentence beat
// once the story is paced, and its panel wireframe replaces the empty shape in the same place when that page is written.
// Rows never move, so nothing jumps under the eye. Everything here is a preview folded from the stream: it asks the
// server for nothing, and the clock is this device's own. The comic itself changes once, when the whole plan lands.
//
// Over an existing plan it is a strip: the pages on the board stay in use until the new plan replaces them.

import React from 'react';
import { planProgressLabel, type PlanPreviewPage } from '../../../shared/comic/events';
import type { PlanPreview } from '../types';
import { cn } from '../../../lib/utils';
import { LiveDot } from '../../ds/LiveDot';
import { Progress } from '../../ds/Progress';
import { PageWireframe } from '../breakdown/PageWireframe';
import { cssAspect, formatElapsed, plural } from './boardModel';
import { Surface, useNow } from './ui';

/** The clock shows once the wait is long enough to wonder about. */
export const PLAN_CLOCK_AFTER_MS = 10_000;

type RowState = 'written' | 'writing' | 'waiting';

/** Every page of the plan in order, with what is known about it so far. The first unwritten page is the one being written. */
export const planRows = (preview: Pick<PlanPreview, 'phase' | 'total' | 'outline' | 'pages'>): { n: number; state: RowState; summary: string; page?: PlanPreviewPage }[] => {
  const beats = new Map(preview.outline.map((o) => [o.n, o.summary]));
  let current = preview.phase === 'pages';
  return Array.from({ length: preview.total }, (_, i) => {
    const n = i + 1;
    const page = preview.pages[n];
    if (page) return { n, state: 'written' as const, summary: page.summary || beats.get(n) || '', page };
    const state: RowState = current ? 'writing' : 'waiting';
    current = false;
    return { n, state, summary: beats.get(n) || '' };
  });
};

const pageFacts = (page: PlanPreviewPage): string => {
  const lines = page.panels.reduce((sum, p) => sum + p.speech + p.captions, 0);
  return `${plural(page.panels.length, 'panel')}, ${lines ? plural(lines, 'line') : 'no words'}`;
};

/** The page's own shape: empty until it is written, then its wireframe fades in over the same box. */
const PageSlot: React.FC<{ n: number; state: RowState; page?: PlanPreviewPage; aspect: string; className?: string }> = ({ n, state, page, aspect, className }) => (
  <div className={cn('relative shrink-0 overflow-hidden rounded-[var(--ds-radius-sm)]', className)} style={{ aspectRatio: cssAspect(aspect) }} data-plan-slot={state}>
    <div
      className={cn(
        'absolute inset-0 grid place-items-center rounded-[var(--ds-radius-sm)] border border-dashed border-[var(--ds-hairline)] bg-[var(--ds-well)]',
        'transition-opacity duration-[var(--ds-motion-medium)] motion-reduce:transition-none',
        page && 'opacity-0'
      )}
      aria-hidden
    >
      <span className={cn('text-[17px] font-semibold tabular-nums', state === 'writing' ? 'text-[var(--ds-ink)]' : 'text-[var(--ds-muted)]')}>{n}</span>
    </div>
    {page && (
      <div className="ds-fade-in absolute inset-0 overflow-hidden rounded-[var(--ds-radius-sm)] border border-[var(--ds-hairline)] [animation-duration:var(--ds-motion-medium)]">
        <PageWireframe panels={page.panels} aspect={aspect} />
      </div>
    )}
  </div>
);

export interface PlanProgressProps {
  preview: PlanPreview;
  /** The comic's page shape, "2:3". */
  aspect: string;
  /** Pages already on the board: the progress is a strip above them. */
  replacing?: number;
  className?: string;
}

export const PlanProgress: React.FC<PlanProgressProps> = ({ preview, aspect, replacing = 0, className }) => {
  const now = useNow(true);
  const elapsed = now - preview.startedAt;
  const rows = planRows(preview);
  const label = planProgressLabel(preview);
  // While the story is being paced no page is done: the bar says "under way", not 0 %.
  const pacing = preview.phase === 'outline';
  return (
    <section aria-label="The page plan as it is written" data-plan-progress={preview.phase} className={cn('min-w-0', className)}>
      <Surface as="div" className="p-4">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <p role="status" aria-live="polite" className="flex min-w-0 items-center gap-2.5 text-[15px] font-semibold text-[var(--ds-ink)]">
            <LiveDot className="shrink-0 text-[var(--ds-ink)]" />
            <span className="min-w-0">{label}</span>
          </p>
          {elapsed >= PLAN_CLOCK_AFTER_MS && (
            <span className="shrink-0 text-[12.5px] tabular-nums text-[var(--ds-muted)]" data-plan-clock aria-hidden>
              {formatElapsed(elapsed)}
            </span>
          )}
        </div>
        <Progress
          className="mt-3"
          size="sm"
          label="Pages written"
          value={pacing ? null : preview.done}
          max={preview.total}
          valueText={pacing ? 'Pacing the story' : `${preview.done} of ${plural(preview.total, 'page')}`}
        />
        <p className="mt-2.5 text-[12.5px] leading-relaxed text-[var(--ds-muted)]">
          {replacing
            ? 'The pages below stay as they are until the new plan is finished.'
            : 'You can keep changing the story, the cast and the look. Your changes are kept, and nothing is drawn until you approve.'}
        </p>
        {replacing > 0 && (
          <ol className="mt-3 flex min-w-0 gap-2 overflow-x-auto pb-1" aria-label="Pages of the new plan">
            {rows.map((row) => (
              <li key={row.n} className="relative shrink-0">
                <PageSlot {...row} aspect={aspect} className="w-14" />
                <span className="sr-only">{`Page ${row.n}, ${row.page ? pageFacts(row.page) : row.state === 'writing' ? 'being written' : 'not written yet'}`}</span>
              </li>
            ))}
          </ol>
        )}
      </Surface>
      {!replacing && (
        <ol className="mt-3 grid min-w-0 gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,18rem),1fr))]" aria-label="Pages of the plan">
          {rows.map((row) => (
            <Surface as="div" key={row.n} className="min-w-0" data-plan-row={row.n} data-state={row.state}>
              <li className="flex min-w-0 list-none items-start gap-3.5 p-3">
                <PageSlot {...row} aspect={aspect} className="w-20 sm:w-24" />
                <div className="min-w-0 flex-1 pt-0.5">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-[13.5px] font-semibold text-[var(--ds-ink)]">
                    Page {row.n}
                    <span className="text-[12px] font-normal text-[var(--ds-muted)]">
                      {row.page ? pageFacts(row.page) : row.state === 'writing' ? 'Writing now' : <span className="sr-only">Not written yet</span>}
                    </span>
                  </p>
                  {row.summary ? (
                    <p className="mt-1 line-clamp-5 text-[12.5px] leading-relaxed text-[var(--ds-ink)] [overflow-wrap:anywhere]">{row.summary}</p>
                  ) : (
                    <div className="mt-2 space-y-1.5" aria-hidden>
                      <span className={cn('block h-2 w-11/12 rounded-full bg-[var(--ds-skeleton)]', row.state === 'writing' && 'ds-skeleton')} />
                      <span className={cn('block h-2 w-3/4 rounded-full bg-[var(--ds-skeleton)]', row.state === 'writing' && 'ds-skeleton')} />
                    </div>
                  )}
                </div>
              </li>
            </Surface>
          ))}
        </ol>
      )}
    </section>
  );
};

export default PlanProgress;
