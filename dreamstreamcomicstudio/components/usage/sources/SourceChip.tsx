// What is left on the source that answers this chat, beside the model's name (in the header on a phone): DreamStream
// usage in percent, or the balance of the person's own key. One press opens the list of every source (SourcesSheet).

import React from 'react';
import { Gauge, KeyRound } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { CLIP_TEXT, DENSITY, FOCUS_RING, FOCUS_RING_FLUSH, INK, MUTED, RADIUS_CONTROL, RADIUS_PILL, TRANSITION } from '../../chat/studioDesign';
import { openChatSources, useChatSourceState } from './chatSources';
import { useSourceSummary, type SourceSummary } from './sourceSummary';

/** A ring that empties in ink. Decoration: the percent is always beside it. */
const InkRing: React.FC<{ share: number }> = ({ share }) => (
  <svg viewBox="0 0 16 16" aria-hidden className="size-4 shrink-0 -rotate-90">
    <circle cx="8" cy="8" r="6" fill="none" strokeWidth="2.5" className="stroke-[var(--ds-hairline)]" />
    <circle
      cx="8" cy="8" r="6" fill="none" strokeWidth="2.5" pathLength={100} strokeDasharray={`${Math.max(0, Math.min(1, share)) * 100} 100`}
      className={cn('stroke-[var(--ds-ink)]', TRANSITION, 'motion-reduce:transition-none')}
    />
  </svg>
);

const Mark: React.FC<{ summary: SourceSummary }> = ({ summary }) =>
  summary.share !== null
    ? <InkRing share={summary.share} />
    : summary.kind === 'key' ? <KeyRound aria-hidden className={cn('size-3.5 shrink-0', MUTED)} /> : <Gauge aria-hidden className={cn('size-3.5 shrink-0', MUTED)} />;

const LiveChip: React.FC<{ className?: string }> = ({ className }) => {
  const summary = useSourceSummary();
  if (!summary) return null;
  return (
    <button
      type="button"
      onClick={openChatSources}
      aria-haspopup="dialog"
      title={summary.spoken}
      data-source-chip={summary.kind}
      className={cn('flex h-9 shrink-0 items-center gap-1.5 px-2 text-[length:var(--ds-text-sm)] tabular-nums hover:bg-[var(--ds-hover)]', INK, RADIUS_PILL, TRANSITION, DENSITY.coarseSquare, FOCUS_RING, 'justify-center', className)}
    >
      <Mark summary={summary} />
      {/* Heard as one sentence that has the figure in it; the figure itself is for the eye. */}
      <span className="sr-only">{`${summary.spoken}. See all sources`}</span>
      <span aria-hidden>{summary.about ? <span className={MUTED}>≈</span> : null}{summary.figure}</span>
      {summary.isLeft ? <span aria-hidden className={cn('hidden sm:inline', MUTED)}>left</span> : null}
    </button>
  );
};

/** Nothing until a chat has said who answers it, so the message box can be drawn anywhere without one. */
export const SourceChip: React.FC<{ className?: string }> = ({ className }) =>
  useChatSourceState().provider ? <LiveChip className={className} /> : null;

// "DreamStream usage" and its figure do not fit side by side in the panel: the eye reads "Usage · 62% left" there.
const LiveLine: React.FC = () => {
  const summary = useSourceSummary();
  return (
    <button
      type="button"
      onClick={openChatSources}
      aria-haspopup="dialog"
      className={cn('flex w-full min-w-0 items-center gap-2.5 px-2 py-1.5 text-left text-[length:var(--ds-text-sm)] hover:bg-[var(--ds-hover)]', INK, RADIUS_CONTROL, TRANSITION, DENSITY.coarse, FOCUS_RING_FLUSH)}
    >
      <span className="grid w-7 shrink-0 place-items-center">{summary ? <Mark summary={summary} /> : <Gauge aria-hidden className={cn('size-4', MUTED)} />}</span>
      <span className="sr-only">{summary ? `${summary.spoken}. See all sources` : 'Usage and balances'}</span>
      <span aria-hidden className={cn(CLIP_TEXT, 'flex-1')}>{!summary ? 'Usage and balances' : summary.share !== null ? 'Usage' : summary.name}</span>
      {summary ? (
        <span aria-hidden className="shrink-0 tabular-nums">
          {summary.about ? <span className={MUTED}>≈</span> : null}{summary.figure}{summary.isLeft ? <span className={MUTED}> left</span> : null}
        </span>
      ) : null}
    </button>
  );
};

/** The same, above the account in the side panel. */
export const SourcesLine: React.FC = () => (useChatSourceState().provider ? <LiveLine /> : null);
