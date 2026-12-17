// The calm messages docked above the composer (P2-CONVERSATION):
//
//  - StudioErrorBanner: the last stream error, tailored by its server code (contract §7) — a
//    short safety break reads as a pause ("reading and editing still work"), a content-rules
//    refusal offers a reword hint, a limit says what's full. Never a red wall of text; Resync
//    only where a resync can help.
//  - StudioNoticeToast: studio.notice — "Undid: move a balloon · Redo", "Nothing to undo yet",
//    "That image is still drawing — undo it once the drawing finishes". Dismissible, and it
//    fades on its own after a few seconds (a UI timer only — nothing here calls the server).
//  - ResumeLine (RES-1, reliability.md): coming back, quietly — "Reconnecting…" while a catch-up after a return
//    is still running past its grace, "Offline — showing what you had" while the device is offline, and once, what
//    changed while the person was away ("While you were away: pages 3–5 finished"). Never an error, never a colour.
//  - SavedByEditorNote: after a turn or job in which software did the work, one subtle line:
//    "Free — done by the editor, no AI cost" (decisions-final #6), with the amount it saved in
//    the user's terms (dollars for admins / own key, a share of usage for everyone else).

import { openApiKeysLink } from '../../account/accountNav';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, CircleCheck, Coffee, History, Info, PenLine, RefreshCw, Redo2, ShieldCheck, Undo2, WifiOff, X } from 'lucide-react';
import type { ComicStudioController } from '../useStudio';
import { useElementSize } from '../board/ui';
import { useFormFactor } from '../mobile/useFormFactor';
import { useCostFormat } from './cost';
import { API_KEYS_HREF } from '../../usage/links';
import { ACCENT_SOFT_BG, FOCUS_RING, STATUS_SURFACE, TONE_SURFACE, TONE_TEXT } from '../../chat/studioDesign';
import { cx } from './ui';

/** How long a notice / savings line stays before fading on its own. */
export const NOTICE_MS = 6000;
export const SAVED_NOTE_MS = 8000;

export type ErrorTone = 'pause' | 'care' | 'info' | 'problem';

export interface ErrorPresentation {
  tone: ErrorTone;
  /** A short lead-in shown before the server's message (optional). */
  title?: string;
  /** One helpful next step under the message (optional). */
  hint?: string;
  /** Offer "Resync" (reload the comic) — only when the state may really be out of date. */
  resync: boolean;
  /** The words on that button (default "Resync"). */
  resyncLabel?: string;
  accountAction?: string;
}

/** Tailor the error banner to the server's code (unknown codes fall back to a calm problem line). */
export const errorPresentation = (code: string | null | undefined): ErrorPresentation => {
  switch ((code || '').toUpperCase()) {
    case 'COOLDOWN':
      return { tone: 'pause', title: 'A short break', hint: 'New drawings and uploads pause for a moment. Reading and editing still work.', resync: false };
    case 'CONTENT_POLICY':
    case 'SAFETY_BLOCKED':
      return {
        tone: 'care',
        hint: 'Try rewording it — action, adventure and spooky stories are all fine; comics stay PG-13 at most.',
        resync: false
      };
    case 'BILLING_DENIED':
      return { tone: 'info', accountAction: 'Review usage and API keys', resync: false };
    case 'NO_TEXT_KEY':
    case 'NO_IMAGE_KEY':
      return { tone: 'info', accountAction: 'Add an API key', resync: false };
    case 'LIMIT':
    case 'FORBIDDEN':
    case 'NOT_READY':
    case 'LANG_INCOMPLETE':
      return { tone: 'info', resync: false };
    case 'BUSY':
    case 'RATE_LIMIT':
      return { tone: 'info', hint: 'Give it a moment, then try again.', resync: false };
    case 'CONFLICT':
      return { tone: 'problem', resync: true };
    // The catch-up truly could not read the comic (RES-1): the comic on screen is as the person left it; one way on.
    case 'SYNC_READ':
      return { tone: 'info', resync: true, resyncLabel: 'Try again' };
    default:
      return { tone: 'problem', resync: true };
  }
};

const TONE_CLS: Record<ErrorTone, string> = {
  pause: TONE_SURFACE.info,
  care: `border-[var(--ds-hairline)] ${ACCENT_SOFT_BG}`,
  info: 'border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)]',
  problem: STATUS_SURFACE.attention
};

const TONE_ICON: Record<ErrorTone, React.ReactNode> = {
  pause: <Coffee className={cx('mt-0.5 h-3.5 w-3.5 shrink-0', TONE_TEXT.info)} aria-hidden />,
  care: <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ds-accent)]" aria-hidden />,
  info: <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ds-muted)]" aria-hidden />,
  problem: <Info className={cx('mt-0.5 h-3.5 w-3.5 shrink-0', TONE_TEXT.warning)} aria-hidden />
};

const SMALL_BTN =
  `inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded-full px-2 text-[12px] font-semibold text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] ${FOCUS_RING} coarse:min-h-[44px] coarse:px-3`;
const CLOSE_BTN =
  `grid h-7 w-7 shrink-0 place-items-center rounded-full text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] ${FOCUS_RING} coarse:h-11 coarse:w-11`;

/** Below this banner width a resync banner is one row (its message, Resync, ✕), the rest of the message a tap away. */
export const BANNER_COMPACT_PX = 360;
/**
 * Below this banner width (or on touch, where Resync is a 44 px button) Resync takes its own line under the text; on
 * touch a resync banner this narrow is the one row instead.
 */
export const BANNER_INLINE_PX = 480;

export type BannerLayout = 'inline' | 'stacked' | 'compact';

/**
 * How the error banner lays out, by its own width (the conversation column's, never the viewport's): one row on a wide
 * column with a mouse; the text across the row and Resync under it on a narrow column or on touch (a 44 px Resync beside
 * the text squeezed it into a 110 px column, six lines tall, at 320 px); and a resync banner is one row, its message cut
 * at two lines with the rest behind a disclosure, under 360 px, or under 480 px on touch: there the stacked form (the
 * message, then a 44 px Resync on its own line) was 122 px tall in a 390 px phone's column and left the message list
 * under the 45 % floor (P1-QA phone-content). Width 0 (not measured yet): the pointer decides between inline and stacked.
 */
export const bannerLayout = (width: number, coarse: boolean, resync: boolean): BannerLayout => {
  if (resync && width > 0 && width < (coarse ? BANNER_INLINE_PX : BANNER_COMPACT_PX)) return 'compact';
  if (coarse || (width > 0 && width < BANNER_INLINE_PX)) return 'stacked';
  return 'inline';
};

export const StudioErrorBanner: React.FC<{ studio: Pick<ComicStudioController, 'error' | 'errorCode' | 'clearError' | 'refresh'>; className?: string }> = ({
  studio,
  className
}) => {
  const [sizeRef, size] = useElementSize<HTMLDivElement>();
  const { coarse } = useFormFactor();
  const [open, setOpen] = useState(false);
  // Whether two lines cut the compact row's message (measured: only then is it a disclosure).
  const [cut, setCut] = useState(false);
  const wordsRef = useRef<HTMLSpanElement | null>(null);
  const p = errorPresentation(studio.errorCode);
  const layout = bannerLayout(size.width, coarse, p.resync);
  // A new error starts folded again (before it paints, so it never shows opened for a frame).
  useLayoutEffect(() => setOpen(false), [studio.error]);
  // Measured while folded (the clamp is on then); opened, it stays a disclosure so it can fold again.
  useLayoutEffect(() => {
    if (layout !== 'compact' || open) return;
    const el = wordsRef.current;
    setCut(!!el && el.scrollHeight > el.clientHeight + 1);
  }, [layout, open, size.width, studio.error]);
  if (!studio.error) return null;
  const resync = p.resync && (
    <button
      type="button"
      onClick={() => {
        studio.clearError();
        void studio.refresh();
      }}
      className={SMALL_BTN}
      title="Reload the latest state of this comic"
      data-banner-resync=""
    >
      <RefreshCw className="h-3 w-3" aria-hidden /> {p.resyncLabel ?? 'Resync'}
    </button>
  );
  const dismiss = (
    <button type="button" onClick={studio.clearError} aria-label="Dismiss" className={CLOSE_BTN}>
      <X className="h-3.5 w-3.5" aria-hidden />
    </button>
  );
  const words = (
    <>
      {p.title && <span className="font-semibold">{p.title}: </span>}
      {studio.error}
    </>
  );
  const extras = (p.accountAction || p.hint) && (
    <>
      {p.accountAction && <a href={API_KEYS_HREF} onClick={openApiKeysLink} className={cx(SMALL_BTN, 'mt-1 underline')}>{p.accountAction}</a>}
      {p.hint && (
        <p className="mt-0.5 flex items-start gap-1 text-[11.5px] text-[var(--ds-muted)]">
          {p.tone === 'care' && <PenLine className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />}
          {p.hint}
        </p>
      )}
    </>
  );
  // The compact row trims its side padding so its words keep room beside a 44 px Resync and ✕ in a 296 px column.
  const shell = (padX: 'px-3' | 'px-2.5') => cx('rounded-xl border py-2 text-[12.5px] text-[var(--ds-ink)]', padX, TONE_CLS[p.tone], className);

  if (layout === 'compact') {
    // One row: the message's own words, as many as two lines hold, then Resync and ✕. Never a guess at what happened
    // ("Couldn't save your change. That photo is…", "Page 3 is still drawing — fit it…"). When two lines cut it the
    // words are a disclosure that opens the whole message in place; opened, the row lays out as the stacked banner
    // (✕ in the corner, Resync under the text). Opening and folding change only the clamp and the layout, never the
    // text, so the alert is not read out again, and a screen reader always has the whole message.
    const lead = 'flex min-h-[28px] min-w-0 flex-1 items-center gap-0.5 px-0.5 text-left leading-snug coarse:min-h-[44px]';
    const text = (
      <span ref={wordsRef} data-banner-lead="" className={cx('min-w-0 [overflow-wrap:anywhere]', !open && 'line-clamp-2')}>
        {words}
      </span>
    );
    return (
      <div ref={sizeRef} role="alert" data-tone={p.tone} data-banner-layout={layout} className={shell('px-2.5')}>
        <div className={cx('flex min-w-0 flex-wrap gap-x-1', open ? 'items-start gap-y-1' : 'items-center')}>
          {/* The tone icons carry a top margin for the first of several lines; beside a centred row they sit level. */}
          <span className={cx('flex shrink-0', !open && '[&>svg]:mt-0')}>{TONE_ICON[p.tone]}</span>
          {cut || open ? (
            <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={cx(lead, 'rounded-lg hover:bg-[var(--ds-hover)]', FOCUS_RING)}>
              {text}
              <ChevronDown className={cx('h-3.5 w-3.5 shrink-0 text-[var(--ds-muted)]', open && 'rotate-180')} aria-hidden />
            </button>
          ) : (
            <p className={lead}>{text}</p>
          )}
          {resync && <span className={open ? 'order-last flex basis-full pl-[18px]' : 'flex shrink-0'}>{resync}</span>}
          {dismiss}
        </div>
        {extras && <div className="min-w-0 pl-[18px] [overflow-wrap:anywhere]">{extras}</div>}
      </div>
    );
  }

  return (
    <div ref={sizeRef} role="alert" data-tone={p.tone} data-banner-layout={layout} className={cx('flex items-start gap-2', shell('px-3'))}>
      {TONE_ICON[p.tone]}
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <p>{words}</p>
        {extras}
        {/* Narrow or touch: Resync under the text, so the text keeps the row (✕ stays in the corner). */}
        {layout === 'stacked' && resync && <div className="mt-1 flex">{resync}</div>}
      </div>
      {layout === 'inline' && resync}
      {dismiss}
    </div>
  );
};

/** Fire `onExpire` once `ms` after `key` last changed (UI only). */
const useExpire = (key: string | null, ms: number, onExpire: () => void) => {
  const cb = useRef(onExpire);
  cb.current = onExpire;
  useEffect(() => {
    if (!key) return;
    const t = setTimeout(() => cb.current(), ms);
    return () => clearTimeout(t);
  }, [key, ms]);
};

export const StudioNoticeToast: React.FC<{ studio: Pick<ComicStudioController, 'notice' | 'clearNotice' | 'undo' | 'redo'>; className?: string }> = ({ studio, className }) => {
  const notice = studio.notice || null;
  const [hovered, setHovered] = useState(false);
  // Pauses while the pointer rests on it (time to reach Undo); a new notice restarts the clock.
  useExpire(notice && !hovered ? notice.id : null, NOTICE_MS, () => studio.clearNotice?.());
  if (!notice) return null;
  const follow = notice.action;
  return (
    <div
      role="status"
      aria-live="polite"
      data-notice={notice.kind}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      className={cx(
        'flex min-w-0 items-center gap-2 rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] py-1 pl-3 pr-1 text-[12.5px] text-[var(--ds-ink)] shadow-[0_4px_16px_rgba(0,0,0,0.08)] animate-fade-in motion-reduce:animate-none',
        className
      )}
    >
      {notice.kind === 'undo' ? (
        <Undo2 className="h-3.5 w-3.5 shrink-0 text-[var(--ds-muted)]" aria-hidden />
      ) : notice.kind === 'redo' ? (
        <Redo2 className="h-3.5 w-3.5 shrink-0 text-[var(--ds-muted)]" aria-hidden />
      ) : (
        <Info className="h-3.5 w-3.5 shrink-0 text-[var(--ds-muted)]" aria-hidden />
      )}
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{notice.text}</span>
      {follow && (
        <button
          type="button"
          className={SMALL_BTN}
          onClick={() => {
            studio.clearNotice?.();
            if (follow === 'redo') studio.redo();
            else studio.undo();
          }}
        >
          {follow === 'redo' ? <Redo2 className="h-3 w-3" aria-hidden /> : <Undo2 className="h-3 w-3" aria-hidden />}
          {follow === 'redo' ? 'Redo' : 'Undo'}
        </button>
      )}
      <button type="button" onClick={() => studio.clearNotice?.()} aria-label="Dismiss" className={CLOSE_BTN}>
        <X className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  );
};

/** How long "While you were away: …" stays before fading on its own. */
export const AWAY_LINE_MS = 10_000;

/**
 * Coming back, quietly (RES-1): one muted line above the composer. "Reconnecting…" only while a catch-up is still
 * running after its grace (a quick one says nothing), "Offline — showing what you had" while the device is offline, and
 * otherwise, once, what changed while the person was away. A polite status (read out once, never interrupting), ink on
 * paper with an icon, never a colour and never an error: a real failure is the error banner's, with Try again.
 */
export const ResumeLine: React.FC<{ studio: Pick<ComicStudioController, 'resumeLine'>; className?: string }> = ({ studio, className }) => {
  const line = studio.resumeLine;
  const away = line?.away ?? null;
  const [hovered, setHovered] = useState(false);
  useExpire(away && !hovered && !line?.state ? away.id : null, AWAY_LINE_MS, () => line?.dismissAway());
  if (!line || (!line.state && !away)) return null;
  const text = line.state === 'reconnecting' ? 'Reconnecting…' : line.state === 'offline' ? 'Offline — showing what you had' : away?.text ?? '';
  const icon =
    line.state === 'reconnecting' ? (
      <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden />
    ) : line.state === 'offline' ? (
      <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden />
    ) : (
      <History className="h-3.5 w-3.5 shrink-0" aria-hidden />
    );
  return (
    <div
      role="status"
      aria-live="polite"
      data-resume-line={line.state ?? 'away'}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      className={cx('flex min-w-0 items-center gap-1.5 px-1 text-[11.5px] text-[var(--ds-muted)] animate-fade-in motion-reduce:animate-none', className)}
    >
      {icon}
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{text}</span>
      {!line.state && away && (
        <button type="button" onClick={() => line.dismissAway()} aria-label="Dismiss" className={CLOSE_BTN}>
          <X className="h-3 w-3" aria-hidden />
        </button>
      )}
    </div>
  );
};

/**
 * "Free — done by the editor, no AI cost": shown once after a turn/job that saved something,
 * hidden while the studio is busy again, after a few seconds, or when dismissed.
 */
export const SavedByEditorNote: React.FC<{
  studio: Pick<ComicStudioController, 'lastSavedUsd' | 'busy' | 'byok' | 'caps'>;
  className?: string;
}> = ({ studio, className }) => {
  const cost = useCostFormat(studio);
  const saved = typeof studio.lastSavedUsd === 'number' && Number.isFinite(studio.lastSavedUsd) && studio.lastSavedUsd > 0 ? studio.lastSavedUsd : 0;
  // Each finished turn/job reports a fresh value; key on it so the same amount twice still shows.
  const [shownFor, setShownFor] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const seq = useRef(0);
  const last = useRef<number | null | undefined>(studio.lastSavedUsd);
  useEffect(() => {
    if (Object.is(last.current, studio.lastSavedUsd)) return;
    last.current = studio.lastSavedUsd;
    if (saved > 0) {
      seq.current += 1;
      setShownFor(seq.current);
    }
  }, [studio.lastSavedUsd, saved]);
  const visible = shownFor !== null && dismissed !== shownFor && !studio.busy && saved > 0;
  useExpire(visible ? `saved_${shownFor}` : null, SAVED_NOTE_MS, () => setDismissed(shownFor));
  if (!visible) return null;
  const amount = cost.saved(saved);
  return (
    <div
      role="status"
      className={cx(
        'flex min-w-0 items-center gap-1.5 px-1 text-[11.5px] animate-fade-in motion-reduce:animate-none',
        TONE_TEXT.success,
        className
      )}
    >
      <CircleCheck className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 truncate" title="Free — done by the editor, no AI cost">
        Free — done by the editor, no AI cost{amount !== 'No AI cost' ? ` · ${amount.replace(/^Saved /, 'saved ')}` : ''}
      </span>
      <button type="button" onClick={() => setDismissed(shownFor)} aria-label="Dismiss" className={CLOSE_BTN}>
        <X className="h-3 w-3" aria-hidden />
      </button>
    </div>
  );
};
