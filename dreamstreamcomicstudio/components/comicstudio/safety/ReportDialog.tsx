// Reader report (safety.md §3.4, sharing.md §8; owner P1-SAFETY). Reason chips, the current page
// (optional), a short note and Turnstile, then POST /api/comic/public/s/:slug/report. The server
// always answers 202, so the thank-you is the same whatever happens next. Hidden for the owner
// (the reader chrome decides; P2-READER-PUBLIC mounts it). In the studio the same form reports a creator's own picture
// (ReportPicture.tsx).

import React, { useEffect, useId, useState } from 'react';
import { Check } from 'lucide-react';
import { Turnstile, resetTurnstile } from '../../Turnstile';
import { turnstileEnabled } from '../../../services/clientConfig';
import { AdaptiveSheet } from '../mobile/sheets/AdaptiveSheet';
import { StudioApiError, reportPublicComic, type ReportReason } from '../studioApi';

import { cn } from '../../../lib/utils';
import { FIELD, FOCUS_RING, WRAP_TEXT } from '../../chat/studioDesign';
import { Checkbox } from '../../ds/Checkbox';
import { FILTER_CHIP, FILTER_CHIP_ON } from '../../ds/FilterChips';

/**
 * A reason chip: the kit's filter chip, 44 px tall at every pointer (the reader is mostly touch) and free to wrap a long
 * reason; the native radio inside is hidden, so the focus ring sits on the chip.
 */
export const REASON_CHIP = cn(
  FILTER_CHIP,
  'h-auto min-h-[var(--ds-density-touch)] gap-1.5 whitespace-normal py-1.5 text-start select-none',
  'transition-colors duration-[var(--ds-motion-fast)] ease-[var(--ds-ease)] motion-reduce:transition-none',
  'has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[color:var(--ds-focus)]'
);
/**
 * Not chosen: ink words on the page, a control border, the hover tint. Its sides each hold half the room the chosen
 * chip's check takes (px-3 + the 0.875rem check + the 0.375rem gap = 2 × 1.375rem), so choosing a reason never
 * changes its chip's width and the row never re-wraps under the finger.
 */
export const REASON_CHIP_OFF = 'px-[1.375rem] border-[var(--ds-control-border)] bg-[var(--ds-canvas)] text-[var(--ds-ink)] hover:border-[var(--ds-control-border-hover)] hover:bg-[var(--ds-hover)]';
/** Chosen: the ink chip (FILTER_CHIP_ON) with a check, so the choice shows in shape as well as fill. */
export const REASON_CHIP_ON = FILTER_CHIP_ON;

export const REPORT_REASON_OPTIONS: { value: ReportReason; label: string }[] = [
  { value: 'sexual', label: 'Sexual content or nudity' },
  { value: 'violent', label: 'Graphic violence or gore' },
  { value: 'hateful', label: 'Hate or harassment' },
  { value: 'self_harm', label: 'Self-harm' },
  { value: 'real_person', label: 'Shows a real person badly' },
  { value: 'copyright', label: "Copies someone else's work" },
  { value: 'other', label: 'Something else' }
];
export const REPORT_NOTE_MAX = 300;

export interface ReportBody {
  reason: ReportReason;
  pageN?: number;
  note?: string;
  turnstileToken?: string;
}

export interface ReportDialogProps {
  slug: string;
  open: boolean;
  onClose(): void;
  /** The page the reader is on (1-based); offered as "About page N". */
  page?: number;
  /** Override the network call (tests, previews). */
  submit?(slug: string, body: ReportBody): Promise<void>;
  /** Positioning anchor for the popover presentation. */
  anchorRef?: React.RefObject<HTMLElement | null>;
  /**
   * The sheet's title (the words of the menu item that opened it); default "Report this comic". Like every reader's
   * words it is English; the form says so (lang, dir) wherever it is mounted.
   */
  title?: string;
  /** A creator reports a picture in their own comic (ReportPicture): signed in, so without the quick check. */
  own?: boolean;
}

const errorText = (err: unknown): string => {
  if (err instanceof StudioApiError) {
    if (err.kind === 'rate_limit' || err.status === 429) return "You've sent a few reports already — please try again in a little while.";
    if (err.kind === 'bad_request' && /check/i.test(err.message)) return 'Please complete the quick check and send it again.';
    if (err.kind === 'bad_request') return err.message || "That report couldn't be sent.";
  }
  return "Couldn't send the report — check your connection and try again.";
};

export const ReportDialog: React.FC<ReportDialogProps> = ({ slug, open, onClose, page, submit, anchorRef, title = 'Report this comic', own = false }) => {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [aboutPage, setAboutPage] = useState(true);
  const [note, setNote] = useState('');
  const [token, setToken] = useState<string | undefined>();
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const legendId = useId();
  const noteId = useId();
  const counterId = useId();

  useEffect(() => {
    if (!open) return;
    setReason(null);
    setAboutPage(true);
    setNote('');
    setToken(undefined);
    setState('idle');
    setError(null);
  }, [open]);

  const needsToken = !own && turnstileEnabled();
  const canSend = !!reason && state !== 'sending' && (!needsToken || !!token);

  const send = async () => {
    if (!reason || !canSend) return;
    setState('sending');
    setError(null);
    const body: ReportBody = {
      reason,
      ...(page && aboutPage ? { pageN: page } : {}),
      ...(note.trim() ? { note: note.trim().slice(0, REPORT_NOTE_MAX) } : {}),
      ...(token ? { turnstileToken: token } : {})
    };
    try {
      await (submit || reportPublicComic)(slug, body);
      setState('sent');
    } catch (err) {
      setState('idle');
      setError(errorText(err));
      setToken(undefined);
      if (needsToken) resetTurnstile();
    }
  };

  return (
    <AdaptiveSheet open={open} onClose={onClose} label={title} title={title} presentation="auto" modal anchorRef={anchorRef}>
      <div className="max-h-[80vh] w-full min-w-0 max-w-md overflow-y-auto p-4 text-[var(--ds-ink)]" lang="en" dir="ltr">
        {state === 'sent' ? (
          <div role="status" aria-live="polite" className="py-4 text-center">
            <p className="text-[15px] font-semibold">Thanks — we&apos;ll take a look.</p>
            <p className="mt-1 text-[13px] text-[var(--ds-muted)]">
              {own ? 'Your comic stays as it is, and you can keep working on it.' : <>Reports are private. The creator isn&apos;t told who sent them.</>}
            </p>
            <button
              type="button"
              onClick={onClose}
              className={`mt-4 inline-flex min-h-[44px] items-center justify-center rounded-full bg-[var(--ds-accent-fill)] px-5 text-[14px] font-medium text-[var(--ds-on-accent)] hover:bg-[var(--ds-accent-fill-hover)] ${FOCUS_RING}`}
            >
              Done
            </button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            {/* The sheet's header carries the title; the form opens on the question. */}
            <p className="text-[13px] text-[var(--ds-muted)]">What&apos;s wrong with it?</p>
            <fieldset className="mt-3 min-w-0" aria-labelledby={legendId}>
              <legend id={legendId} className="sr-only">
                Reason
              </legend>
              <div className="flex flex-wrap gap-1.5">
                {REPORT_REASON_OPTIONS.map((o) => {
                  const checked = reason === o.value;
                  return (
                    <label key={o.value} data-state={checked ? 'on' : 'off'} className={cn(REASON_CHIP, checked ? REASON_CHIP_ON : REASON_CHIP_OFF)}>
                      <input type="radio" name="report-reason" value={o.value} checked={checked} onChange={() => setReason(o.value)} className="sr-only" />
                      {checked ? <Check aria-hidden data-mark="on" strokeWidth={2.5} className="size-3.5 shrink-0" /> : null}
                      <span className="min-w-0 [overflow-wrap:anywhere]">{o.label}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {page ? (
              <div className="mt-3 flex min-h-[var(--ds-density-touch)] items-center">
                <Checkbox label={`About page ${page}`} checked={aboutPage} onCheckedChange={setAboutPage} />
              </div>
            ) : null}

            <label htmlFor={noteId} className="mt-3 block text-[13px] font-medium">
              Anything else? <span className="font-normal text-[var(--ds-muted)]">(optional)</span>
            </label>
            <textarea
              id={noteId}
              value={note}
              maxLength={REPORT_NOTE_MAX}
              aria-describedby={counterId}
              onChange={(e) => setNote(e.target.value.slice(0, REPORT_NOTE_MAX))}
              rows={3}
              className={`mt-1 block w-full min-w-0 resize-none px-3 py-2 text-[14px] ${FIELD}`}
              placeholder="A few words help us find it faster"
            />
            <div id={counterId} className="mt-0.5 text-right text-[11px] tabular-nums text-[var(--ds-muted)]">
              {note.length}/{REPORT_NOTE_MAX}
            </div>

            {needsToken && (
              <div className="mt-2 max-w-full overflow-hidden">
                <Turnstile action="comic_report" onToken={setToken} onExpire={() => setToken(undefined)} />
              </div>
            )}

            {error && (
              <p role="alert" className={cn('mt-2 text-[13px] text-[var(--ds-ink)]', WRAP_TEXT)}>
                {error}
              </p>
            )}

            <div className="mt-3 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className={`inline-flex min-h-[44px] items-center justify-center rounded-full border border-[var(--ds-hairline)] px-4 text-[14px] hover:bg-[var(--ds-hover)] ${FOCUS_RING}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!canSend}
                className={`inline-flex min-h-[44px] items-center justify-center rounded-full bg-[var(--ds-accent-fill)] px-5 text-[14px] font-medium text-[var(--ds-on-accent)] hover:bg-[var(--ds-accent-fill-hover)] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
              >
                {state === 'sending' ? 'Sending…' : 'Send report'}
              </button>
            </div>
          </form>
        )}
      </div>
    </AdaptiveSheet>
  );
};

export default ReportDialog;
