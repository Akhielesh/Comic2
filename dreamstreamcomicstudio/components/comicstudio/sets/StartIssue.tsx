// "Start issue 2" (PUB-2; docs/features/series-and-collections.md): the one free tap, wherever it is offered (the
// published moment, the live Share sheet, the owner's End card, My comics, the side panel, the series studio and the
// Director's card). It shows "Setting up Issue 2" with the cast's faces while the server copies the cast and look (1-4 s,
// two honest steps: copying, then opening), then opens the new issue in the studio. Nothing here spends; ink only, no
// colour and no spark.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BookPlus } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { HEADING, OVERLAY, RADIUS_PANEL, SCRIM, TONE_TEXT, Z } from '../../chat/studioDesign';
import { Button, type ButtonVariant } from '../../ds/Button';
import { startIssueLabel } from '../../../shared/comic/release/set';
import { requestOpenComic } from './openComic';
import { seriesErrorWords, startNextIssue as startNextIssueApi, type StartedIssue } from './seriesApi';

export interface IssueFace {
  name: string;
  url?: string;
}

type Phase =
  | { kind: 'idle' }
  | { kind: 'copying' }
  | { kind: 'opening'; started: StartedIssue }
  /** Made, but nothing here opens it (no studio shell mounted): where to find it. */
  | { kind: 'ready'; message: string }
  | { kind: 'error'; message: string };

// The server makes the new issue before it writes a new series, so a failure leaves the comic as it was; the one case
// where the issue exists but its series could not be saved comes back in the server's own words.
const errorWords = (err: unknown): string => seriesErrorWords(err, 'The next issue couldn’t be set up just now. Your comic is unchanged — try again.');

/** The start itself, for any button: the request, the two honest steps, and the open. */
export function useStartNextIssue(opts: { onOpened?: (started: StartedIssue) => void; api?: typeof startNextIssueApi; open?: (id: string) => boolean } = {}) {
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const running = useRef(false);
  const api = opts.api ?? startNextIssueApi;
  const open = opts.open ?? requestOpenComic;
  const onOpened = opts.onOpened;
  const start = useCallback(
    async (projectId: string) => {
      if (running.current) return;
      running.current = true;
      setPhase({ kind: 'copying' });
      try {
        const started = await api(projectId);
        setPhase({ kind: 'opening', started });
        onOpened?.(started);
        // The studio opens the new issue (the shell answers; without one, My comics lists it already).
        if (!open(started.projectId)) setPhase({ kind: 'ready', message: `Issue ${started.n} is ready in My comics.` });
      } catch (err) {
        setPhase({ kind: 'error', message: errorWords(err) });
      } finally {
        running.current = false;
      }
    },
    [api, onOpened, open]
  );
  const reset = useCallback(() => setPhase({ kind: 'idle' }), []);
  return { phase, start, reset, busy: phase.kind === 'copying' || phase.kind === 'opening' };
}

/** "Setting up Issue 2": the cast arriving, and what is happening right now. */
export const NextIssueTransition: React.FC<{ n: number; seriesTitle?: string; faces: IssueFace[]; step: 'copying' | 'opening'; kids?: boolean }> = ({ n, seriesTitle, faces, step, kids }) => {
  const book = kids ? 'Book' : 'Issue';
  const shown = faces.slice(0, 4);
  return (
    <div className={cn('fixed inset-0 grid place-items-center p-4', Z.dialog, SCRIM)} data-part="next-issue-transition">
      <div role="status" aria-live="polite" className={cn('w-full max-w-sm p-6 text-center', OVERLAY, RADIUS_PANEL)}>
        <div className="mb-4 flex justify-center -space-x-3 ds-stagger" aria-hidden>
          {shown.map((f, i) =>
            f.url ? (
              <img key={`${f.name}-${i}`} src={f.url} alt="" className="ds-rise-in h-14 w-14 rounded-full border-2 border-[var(--ds-raised)] bg-[var(--ds-well)] object-cover object-top" />
            ) : (
              <span key={`${f.name}-${i}`} className="ds-rise-in grid h-14 w-14 place-items-center rounded-full border-2 border-[var(--ds-raised)] bg-[var(--ds-well)] text-[18px] font-semibold text-[var(--ds-ink)]">
                {f.name.slice(0, 1).toUpperCase()}
              </span>
            )
          )}
        </div>
        <p className={cn(HEADING, 'text-[17px]')}>Setting up {book} {n}</p>
        {seriesTitle && <p className="mt-1 text-[13px] text-[var(--ds-muted)] [overflow-wrap:anywhere]">{seriesTitle}</p>}
        <p className="mt-3 text-[13px] text-[var(--ds-ink)]">
          {step === 'copying'
            ? shown.length
              ? `Bringing ${shown.map((f) => f.name).join(', ')} and the look along…`
              : 'Bringing the look and lettering along…'
            : `Opening ${book} ${n}…`}
        </p>
      </div>
    </div>
  );
};

export interface StartIssueButtonProps {
  projectId: string;
  /** The new issue's number when known (2 for a comic in no series); "the next issue" otherwise. */
  n?: number;
  seriesTitle?: string;
  kids?: boolean;
  faces?: IssueFace[];
  variant?: ButtonVariant;
  size?: 'sm' | 'default';
  className?: string;
  /** The words, when the place needs its own ("+ Issue 4"). */
  label?: string;
  disabled?: boolean;
  onOpened?: (started: StartedIssue) => void;
  /** Tests and the Gallery: the start request, and what opens the new issue (true when something did). */
  api?: typeof startNextIssueApi;
  open?: (id: string) => boolean;
}

/** The button every entry point uses: one free tap, then "Setting up Issue N", then the new issue opens. */
export const StartIssueButton: React.FC<StartIssueButtonProps> = ({ projectId, n, seriesTitle, kids, faces = [], variant = 'outline', size = 'default', className, label, disabled, onOpened, api, open }) => {
  const { phase, start, busy } = useStartNextIssue({ onOpened, api, open });
  const words = label ?? (n ? startIssueLabel(n, kids) : kids ? 'Make the next book' : 'Start the next issue');
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (phase.kind === 'error') errorRef.current?.focus();
  }, [phase.kind]);
  const shownN = phase.kind === 'opening' ? phase.started.n : n ?? 2;
  return (
    <>
      <Button type="button" variant={variant} size={size} className={className} disabled={disabled || busy} loading={busy} onClick={() => void start(projectId)} data-part="start-issue">
        <BookPlus className="h-4 w-4" aria-hidden /> {words}
      </Button>
      {(phase.kind === 'copying' || phase.kind === 'opening') && (
        <NextIssueTransition n={shownN} seriesTitle={seriesTitle} faces={faces} step={phase.kind} kids={kids} />
      )}
      {phase.kind === 'error' && (
        <p ref={errorRef} tabIndex={-1} role="alert" className={cn('mt-2 text-[13px]', TONE_TEXT.danger)}>
          {phase.message}
        </p>
      )}
      {phase.kind === 'ready' && (
        <p role="status" className="mt-2 text-[13px] text-[var(--ds-muted)]">
          {phase.message}
        </p>
      )}
    </>
  );
};

export default StartIssueButton;
