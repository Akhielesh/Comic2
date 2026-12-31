import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Megaphone, X, Check, ImagePlus } from 'lucide-react';
import { FEEDBACK_CATEGORIES, type FeedbackSentiment } from '../../apiTypes';
import {
  feedbackReportHelp,
  prepareReportScreenshot,
  sendFeedbackReport,
  type PreparedScreenshot
} from '../../services/feedbackReports';
import { FEEDBACK_REPORT_EVENT } from '../../services/openFeedbackReport';
import { REPORT_LIMITS, type ReportKind } from '../../shared/feedbackReports';
import { cn } from '../../lib/utils';
import {
  DENSITY,
  DIALOG_TITLE_FROM_SM,
  FOCUS_RING,
  OVERLAY,
  OVERLINE,
  RADIUS_CONTROL,
  SCALE_IN,
  SCRIM,
  SHADOW_SOFT,
  STATUS_INK,
  WRAP_TEXT,
  Z
} from '../chat/studioDesign';
import { Button } from '../ds/Button';
import { Checkbox } from '../ds/Checkbox';
import { IconButton } from '../ds/IconButton';
import { Segmented } from '../ds/Segmented';
import { Select } from '../ds/Select';
import { Textarea } from '../ds/Input';

// A deliberately low-profile launcher — a slim pill, NOT the big floating chat
// circle that was removed — so platform feedback is always one tap away without
// re-cluttering the corner. Opens a small panel: how it felt (sentiment), what
// about (category), and a free-text note.
const SENTIMENTS: { value: FeedbackSentiment; emoji: string; label: string }[] = [
  { value: 'frustrated', emoji: '😖', label: 'Frustrated' },
  { value: 'negative', emoji: '🙁', label: 'Unhappy' },
  { value: 'neutral', emoji: '😐', label: 'Okay' },
  { value: 'positive', emoji: '🙂', label: 'Happy' }
];

/** The launcher: a quiet raised pill in the corner, above the bottom safe area, 44 px under a coarse pointer. */
export const FEEDBACK_LAUNCHER = `fixed bottom-[calc(1rem+var(--sa-bottom-eff,0px))] right-4 flex items-center gap-1.5 rounded-full border border-[var(--ds-hairline)] bg-[var(--ds-raised)] py-1.5 pl-2.5 pr-3 text-xs font-medium text-[var(--ds-ink)] ${SHADOW_SOFT} transition-colors duration-[var(--ds-motion-fast,120ms)] hover:bg-[var(--ds-hover)] motion-reduce:transition-none ${DENSITY.coarse}`;
/** A sentiment choice: an outlined tile; the chosen one takes the ink edge and the soft accent. */
export const SENTIMENT_TILE = `flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-[var(--ds-radius-control,0.75rem)] border py-2 transition-colors duration-[var(--ds-motion-fast,120ms)] motion-reduce:transition-none ${DENSITY.coarse}`;
export const SENTIMENT_TILE_ON = 'border-[var(--ds-ink)] bg-[var(--ds-accent-soft)]';
export const SENTIMENT_TILE_OFF = 'border-[var(--ds-hairline)] hover:border-[var(--ds-control-border-hover)]';
/** The panel's entrance: the quick overlay scale-in (styles/ds-motion.css), still under reduced motion. */
export const FEEDBACK_PANEL_ENTER = SCALE_IN;
/** The report type, as a radio group: one choice of two, never a second filled primary beside Send. */
export const REPORT_KINDS: readonly { value: ReportKind; label: string }[] = [
  { value: 'feedback', label: 'Feedback' },
  { value: 'bug', label: 'Report a bug' }
];
/**
 * A screenshot's thumbnail: the image on the well, inside a hairline tile (the remove control sits on its corner). The
 * tile never clips: the remove control's focus ring is drawn outside its edge, and an overflow clip here cut it to an L.
 */
export const SCREENSHOT_TILE = `relative min-w-0 ${RADIUS_CONTROL} border border-[var(--ds-hairline)] bg-[var(--ds-well)]`;
/** The picture and its caption, clipped to the tile's inner corners (the radius less the 1 px hairline). */
export const SCREENSHOT_FRAME = 'overflow-hidden rounded-[calc(var(--ds-radius-control)-1px)]';
/**
 * The visible "Screenshot n" under the image, on its own row across the whole tile: at 320 px a tile is about 121 px
 * wide, and a caption sharing its row with the 44 px remove control was cut to "Screensh…".
 */
export const SCREENSHOT_CAPTION = `m-0 truncate border-t border-[var(--ds-hairline)] bg-[var(--ds-surface)] px-2 py-1 text-xs text-[var(--ds-muted)]`;
/**
 * A screenshot's remove control: a 44 × 44 target at every pointer (a thumbnail is a small target to aim at) on the
 * image's top-end corner, drawn as a small raised mark (SCREENSHOT_REMOVE_MARK) so the X reads over any picture.
 */
export const SCREENSHOT_REMOVE = `group/remove absolute end-0 top-0 ${DENSITY.touch} min-w-[var(--ds-density-touch)] hover:bg-transparent`;
export const SCREENSHOT_REMOVE_MARK = `flex size-7 items-center justify-center rounded-full border border-[var(--ds-hairline)] bg-[var(--ds-raised)] text-[var(--ds-ink)] ${SHADOW_SOFT} transition-colors duration-[var(--ds-motion-fast,120ms)] group-hover/remove:border-[var(--ds-control-border-hover)] motion-reduce:transition-none`;
/**
 * The screenshots among a paste: image files only, and only when the clipboard carries no text. Copying from Word,
 * Excel or OneNote puts a rendered picture of the copied cells beside their text; that paste stays a text paste.
 */
export const pastedImages = (data: DataTransfer | null): File[] =>
  data && !data.getData('text/plain') ? Array.from(data.files ?? []).filter((file) => /^image\/(?:png|jpeg|webp)$/.test(file.type)) : [];
const OVER_LIMIT = 'Attach up to 10 screenshots. Remove one before adding more.';

export interface FeedbackWidgetProps {
  showLauncher?: boolean;
  surface?: string;
  ownerId?: string;
  /** It hears openFeedbackReport from here on (FeedbackHost). */
  onReady?: () => void;
}

/**
 * The global "Send feedback" pill and its panel (Atlas: the overlay surface over the scrim, a plain title,
 * the DS fields and the ink primary). Escape, the close button or a click on the scrim closes it, and focus
 * goes back to the pill, so a keyboard or screen-reader user keeps their place.
 */
export const FeedbackWidget: React.FC<FeedbackWidgetProps> = ({ showLauncher = true, surface, ownerId, onReady }) => {
  const [kind, setKind] = useState<ReportKind>('feedback');
  const [images, setImages] = useState<PreparedScreenshot[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [includeArea, setIncludeArea] = useState(false);
  const [failure, setFailure] = useState('');
  const [receipt, setReceipt] = useState('');
  const request = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const preparingRef = useRef(false);
  // Screenshots pasted while others prepare wait here; the batch that is running takes them in when it reaches them.
  const queued = useRef<File[]>([]);
  const attempt = useRef<{ input: string; id: string } | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  useEffect(
    () => () => {
      generation.current++;
      request.current?.abort();
    },
    []
  );
  const [open, setOpen] = useState(false);
  const [sentiment, setSentiment] = useState<FeedbackSentiment | null>(null);
  const [category, setCategory] = useState('');
  const [comment, setComment] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
  const titleId = useId();
  const moodId = useId();
  const topicId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const countId = useId();
  const removeRefs = useRef<(HTMLButtonElement | null)[]>([]);
  // Where focus goes once a removed thumbnail is gone: the remove control at that index, or -1 for Add screenshots.
  const focusAfterRemove = useRef<number | null>(null);
  useLayoutEffect(() => {
    const at = focusAfterRemove.current;
    if (at === null) return;
    focusAfterRemove.current = null;
    (at >= 0 ? removeRefs.current[at] : addRef.current)?.focus();
  }, [images]);
  const receiptRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (status === 'sent') receiptRef.current?.focus();
  }, [status]);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  const reset = () => {
    setSentiment(null);
    setCategory('');
    setComment('');
    setStatus('idle');
    setImages([]);
    setPreparing(false);
    preparingRef.current = false;
    queued.current = [];
    focusAfterRemove.current = null;
    setIncludeArea(false);
    setFailure('');
    setReceipt('');
    attempt.current = null;
  };

  // Every delayed step goes through `later`, so leaving the page cancels it: a timer that fires after the widget is
  // gone must not touch its state.
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = (fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      timers.current = timers.current.filter((t) => t !== id);
      fn();
    }, ms);
    timers.current.push(id);
  };
  useEffect(
    () => () => {
      timers.current.forEach((t) => clearTimeout(t));
      timers.current = [];
    },
    []
  );

  const close = () => {
    generation.current++;
    request.current?.abort();
    request.current = null;
    setOpen(false);
    // Reset shortly after the close animation so a reopened panel is clean.
    later(reset, 200);
  };

  const launch = (newKind: ReportKind, trigger?: HTMLElement, editorialContext?: string) => {
    if (request.current) return;
    generation.current++;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    reset();
    setKind(newKind);
    if (editorialContext) setComment(editorialContext.slice(0, 240));
    returnFocus.current =
      trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setOpen(true);
  };
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      launch(detail?.kind === 'bug' ? 'bug' : 'feedback', undefined,
        typeof detail?.editorialContext === 'string' ? detail.editorialContext : undefined);
    };
    window.addEventListener(FEEDBACK_REPORT_EVENT, handler);
    onReady?.();
    return () => window.removeEventListener(FEEDBACK_REPORT_EVENT, handler);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key === 'Tab' && panelRef.current) {
        // The screenshot picker's own input is hidden (the Add screenshots button opens it): never a Tab stop.
        const controls = panelRef.current.querySelectorAll<HTMLElement>(
          'button:enabled,input:enabled:not([hidden]),textarea:enabled,select:enabled,a[href]'
        );
        const target = e.shiftKey ? controls[0] : controls[controls.length - 1];
        if (
          target &&
          (document.activeElement === target ||
            !Array.from(controls).includes(document.activeElement as HTMLElement))
        ) {
          e.preventDefault();
          (e.shiftKey ? controls[controls.length - 1] : controls[0]).focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // The pill remounts when the panel closes: hand focus back to it (never on the first render).
  useEffect(() => {
    if (open) {
      wasOpen.current = true;
      return;
    }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    if (returnFocus.current?.isConnected && returnFocus.current !== document.body) returnFocus.current.focus();
    else launcherRef.current?.focus();
  }, [open]);

  const canSubmit =
    kind === 'bug' ? Boolean(comment.trim()) : Boolean(sentiment || category || comment.trim() || images.length);
  const full = images.length >= REPORT_LIMITS.images;

  const addFiles = async (list: File[]) => {
    if (request.current || !list.length) return;
    if (preparingRef.current) {
      // Only a paste gets here (the picker is shut while screenshots prepare): it joins the running batch.
      queued.current.push(...list);
      return;
    }
    if (list.length + images.length > REPORT_LIMITS.images) {
      setFailure(OVER_LIMIT);
      return;
    }
    const token = generation.current;
    preparingRef.current = true;
    setPreparing(true);
    setFailure('');
    const accepted: PreparedScreenshot[] = [];
    const errors: string[] = [];
    for (let batch = list; batch.length; batch = queued.current.splice(0)) {
      if (images.length + accepted.length + batch.length > REPORT_LIMITS.images) {
        errors.push(OVER_LIMIT);
        break;
      }
      for (const file of batch) {
        if (generation.current !== token) return;
        try {
          accepted.push(await prepareReportScreenshot(file));
        } catch (error) {
          errors.push(file.name + ': ' + feedbackReportHelp(error, 'Choose another image.'));
        }
      }
    }
    queued.current = [];
    if (generation.current !== token) return;
    setImages((previous) => [...previous, ...accepted]);
    setFailure(errors.join(' '));
    preparingRef.current = false;
    setPreparing(false);
  };

  // The press removes its own tile, so focus moves on, never to the page: to the control that takes this place, else the
  // one before it, else Add screenshots.
  const removeScreenshot = (index: number) => {
    focusAfterRemove.current = Math.min(index, images.length - 2);
    setImages((v) => v.filter((_, i) => i !== index));
  };

  const handleSubmit = async () => {
    if (!canSubmit || preparingRef.current || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setStatus('sending');
    setFailure('');
    const data = {
      kind,
      comment: comment.trim(),
      category: kind === 'bug' ? 'Bug or error' : category || undefined,
      sentiment: kind === 'feedback' ? (sentiment ?? undefined) : undefined,
      surface: includeArea ? surface : undefined,
      images: images.map((img) => img.image)
    };
    const content = JSON.stringify(data);
    try {
      if (attempt.current?.input !== content) attempt.current = { input: content, id: crypto.randomUUID() };
      const result = await sendFeedbackReport(
        { ...data, submissionId: attempt.current.id },
        ownerId,
        controller.signal
      );
      if (controller.signal.aborted) return;
      setReceipt(result.id);
      setStatus('sent');
    } catch (error) {
      if (!controller.signal.aborted) {
        setFailure(feedbackReportHelp(error, 'Your report could not be saved. Please retry.'));
        setStatus('idle');
      }
    } finally {
      if (request.current === controller) request.current = null;
    }
  };

  return (
    <>
      {showLauncher && !open && (
        <button
          ref={launcherRef}
          type="button"
          onClick={(e) => launch('feedback', e.currentTarget)}
          data-slot="feedback-launcher"
          className={`${cn(FEEDBACK_LAUNCHER, Z.chrome)} ${FOCUS_RING}`}
          aria-label="Send feedback"
        >
          <Megaphone aria-hidden="true" className="size-4" />
          Feedback
        </button>
      )}

      {open && (
        <div
          className={cn('fixed inset-0 flex items-end justify-center p-4 sm:items-center', SCRIM, Z.scrim)}
          onClick={close}
        >
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            data-slot="feedback-panel"
            className={cn(
              'w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto',
              OVERLAY,
              FEEDBACK_PANEL_ENTER
            )}
            onClick={(e) => e.stopPropagation()}
            onPaste={(e) => {
              // A screenshot on the clipboard joins the report; a text paste (even one carrying a picture of itself)
              // stays a text paste.
              if (status !== 'idle') return;
              const pasted = pastedImages(e.clipboardData);
              if (!pasted.length) return;
              e.preventDefault();
              void addFiles(pasted);
            }}
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--ds-hairline)] py-2 pl-4 pr-2">
              <div className="flex items-center gap-2">
                <Megaphone aria-hidden="true" className="size-4 text-[var(--ds-muted)]" />
                <h2
                  id={titleId}
                  className={cn('m-0 text-[length:var(--ds-text-base)] font-semibold text-[var(--ds-ink)]', DIALOG_TITLE_FROM_SM)}
                >
                  {kind === 'bug' ? 'Report a bug' : 'Send feedback'}
                </h2>
              </div>
              <IconButton ref={closeRef} label="Close" title={null} onClick={close}>
                <X />
              </IconButton>
            </div>

            {status === 'sent' ? (
              <div ref={receiptRef} tabIndex={-1} role="status" className="space-y-2 p-6 text-center">
                <div className="mx-auto flex size-12 items-center justify-center rounded-full border border-[var(--ds-hairline)] bg-[var(--ds-well)]">
                  <Check aria-hidden="true" className={cn('size-6', STATUS_INK.healthy)} />
                </div>
                <p className="m-0 font-semibold text-[var(--ds-ink)]">Thanks — we hear you.</p>
                <p className="m-0 text-xs text-[var(--ds-muted)]">
                  Report ID <code className="select-all break-all">{receipt}</code>
                </p>
              </div>
            ) : (
              <fieldset disabled={status === 'sending'} className="m-0 min-w-0 space-y-4 border-0 p-4">
                <Segmented<ReportKind>
                  label="Report type"
                  value={kind}
                  options={REPORT_KINDS}
                  onChange={setKind}
                  fullWidth
                />
                {kind === 'feedback' && (
                  <>
                    <div role="group" aria-labelledby={moodId}>
                      <p id={moodId} className={cn('m-0 mb-1.5', OVERLINE)}>
                        How&apos;s it going?
                      </p>
                      <div className="flex items-center gap-2">
                        {SENTIMENTS.map((s) => (
                          <button
                            key={s.value}
                            type="button"
                            onClick={() => setSentiment(s.value)}
                            className={`${cn(SENTIMENT_TILE, sentiment === s.value ? SENTIMENT_TILE_ON : SENTIMENT_TILE_OFF)} ${FOCUS_RING}`}
                            aria-pressed={sentiment === s.value}
                            title={s.label}
                          >
                            <span aria-hidden="true" className="text-xl leading-none">
                              {s.emoji}
                            </span>
                            <span className="text-[11px] font-medium text-[var(--ds-muted)]">{s.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <p id={topicId} className={cn('m-0 mb-1.5', OVERLINE)}>
                        What&apos;s it about?
                      </p>
                      <Select
                        aria-labelledby={topicId}
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                        placeholder="Choose a category…"
                        options={FEEDBACK_CATEGORIES.map((c) => ({ value: c, label: c }))}
                      />
                    </div>
                  </>
                )}
                <Textarea
                  maxLength={REPORT_LIMITS.comment}
                  aria-label={kind === 'bug' ? 'What happened?' : 'Tell us more'}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder={
                    kind === 'bug'
                      ? 'What did you try, what happened, and what did you expect?'
                      : 'Tell us what worked or what you would change.'
                  }
                  rows={4}
                />

                {surface && (
                  <Checkbox
                    label="Include the page you are on"
                    checked={includeArea}
                    onCheckedChange={setIncludeArea}
                  />
                )}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {/* Busy and full never disable it: a disabled button drops the keyboard user's focus to the page.
                        While screenshots prepare it is `loading` (aria-disabled, presses ignored); at the limit it is
                        aria-disabled and the "10 of 10" beside it says why, to a screen reader too (its description).
                        The count is polite live text, so an added or removed screenshot is heard. */}
                    <Button
                      ref={addRef}
                      variant="outline"
                      size="sm"
                      loading={preparing}
                      aria-disabled={full || undefined}
                      aria-describedby={countId}
                      onClick={() => {
                        if (!full) fileRef.current?.click();
                      }}
                    >
                      {preparing ? null : <ImagePlus aria-hidden />}
                      Add screenshots
                    </Button>
                    <span id={countId} aria-live="polite" className="text-xs tabular-nums text-[var(--ds-muted)]">
                      {images.length} of {REPORT_LIMITS.images}
                    </span>
                  </div>
                  <input
                    ref={fileRef}
                    type="file"
                    multiple
                    hidden
                    tabIndex={-1}
                    data-slot="screenshot-input"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={preparing || full}
                    onChange={(event) => {
                      const files = Array.from(event.currentTarget.files ?? []);
                      event.currentTarget.value = '';
                      void addFiles(files);
                    }}
                  />
                  <p className="m-0 text-xs text-[var(--ds-muted)]">
                    You can also paste a screenshot. Only attach what you want support staff to see: crop out personal
                    information and API keys.
                  </p>
                </div>
                {images.length > 0 && (
                  <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-3" aria-label="Screenshots">
                    {images.map((img, index) => (
                      <li key={index} className={SCREENSHOT_TILE}>
                        <div className={SCREENSHOT_FRAME}>
                          {/* The file name is the picture's tooltip, never the remove control's. */}
                          <img
                            className="block h-20 w-full object-contain"
                            src={'data:' + img.mime + ';base64,' + img.image}
                            alt={'Screenshot ' + (index + 1)}
                            title={img.name}
                          />
                          <p aria-hidden="true" className={SCREENSHOT_CAPTION}>
                            Screenshot {index + 1}
                          </p>
                        </div>
                        <IconButton
                          ref={(el) => {
                            removeRefs.current[index] = el;
                          }}
                          label={'Remove screenshot ' + (index + 1)}
                          className={SCREENSHOT_REMOVE}
                          onClick={() => removeScreenshot(index)}
                        >
                          <span className={SCREENSHOT_REMOVE_MARK}>
                            <X className="size-3.5" />
                          </span>
                        </IconButton>
                      </li>
                    ))}
                  </ul>
                )}
                {preparing && (
                  <p role="status" className="m-0 text-sm text-[var(--ds-muted)]">
                    Preparing screenshots…
                  </p>
                )}
                {failure && (
                  <p role="alert" className={cn(WRAP_TEXT, 'text-sm')}>
                    {failure}
                  </p>
                )}
                <Button
                  className="w-full"
                  onClick={() => void handleSubmit()}
                  disabled={!canSubmit || preparing}
                  loading={status === 'sending'}
                >
                  {status === 'sending' ? 'Sending…' : kind === 'bug' ? 'Send bug report' : 'Send feedback'}
                </Button>
              </fieldset>
            )}
          </div>
        </div>
      )}
    </>
  );
};
