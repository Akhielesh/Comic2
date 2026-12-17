// The Coming soon page (PUB-5; docs/features/publishing-releases.md § Out on Friday): what a scheduled link shows until
// it comes out. A centred card (at most 720 px): the cover, "Coming soon", the title, the blurb, and when it comes out in
// the reader's own zone ("Out Friday 18 December, 6:00 pm"), with Add to calendar (an .ics file made on this device),
// Follow the series (an issue of one), and Share. No pages were sent: the edge answered a teaser.
//
// One timer, never a request: it waits for the release in steps (a minute while it is under a day and a half away, an
// hour before that, capped at the longest delay a browser keeps), refreshing the "in 5 hours" words at each step, and at
// the time only changes the words to "It's out · Read now". The timer stops while the page is hidden (a sleeping phone
// fires timers late) and the clock is read again on return (visibilitychange, pageshow), so coming back after the time
// shows "Read now" at once. Reading is the person's tap, which asks for the comic once.
// Chrome is English (owner decision 24); the title and blurb keep their own language (dir="auto").

import React, { useEffect, useMemo, useState } from 'react';
import { BellPlus, BellRing, BookOpen, CalendarPlus, Home, Library, Share2 } from 'lucide-react';
import { deviceZone, icsFileName, icsFor, outLine, spokenWhen, untilWords } from '../../../../shared/comic/release/schedule';
import { comicShareUrl } from '../../../../services/productHost';
import { cn } from '../../../../lib/utils';
import { FOCUS_RING, HEADING, OVERLINE, RADIUS_CONTROL, RADIUS_PANEL } from '../../../chat/studioDesign';
import { IconButton } from '../../../ds/IconButton';
import { RatingBadge } from '../../safety/RatingBadge';
import { LIBRARY_HREF } from '../../share/shareModel';
import { followedSeries, setFollowed } from './seriesReader';
import type { ContentRating } from '../../../../shared/comic/safety';

/** The longest delay a browser timer keeps (about 24.8 days); a later release sets the timer again when it fires. */
export const MAX_TIMER_MS = 2 ** 31 - 1;

export interface ScheduledCoverProps {
  slug: string;
  title: string;
  description?: string;
  coverUrl?: string;
  kindLabel?: string;
  rating?: ContentRating;
  releaseAt: number;
  /** The series an issue belongs to (Follow, and "Issue 3 of Moon Pirates"). */
  issueOf?: { slug: string; title: string; n: number };
  embed?: boolean;
  /** The person's tap once it is out: ask for the comic (once). */
  onReadNow(): void;
  onClose?: () => void;
  /** Tests: the clock and the zone. */
  now?: () => number;
  tz?: string;
}

/** How long the timer waits before it looks again: a minute in the last day and a half (the words count hours, then minutes), else an hour. */
const stepFor = (left: number): number => Math.min(left, left < 36 * 3_600_000 ? 60_000 : 3_600_000, MAX_TIMER_MS);

/**
 * The clock the Coming soon page reads: `at` (the last time it looked) and `out` (the release has passed). One local timer
 * at a time, stopped while the page is hidden and set again (with a fresh look at the clock) when it is shown; never a
 * request.
 */
export function useReleaseClock(releaseAt: number, now: () => number = Date.now): { out: boolean; at: number } {
  const [at, setAt] = useState(now);
  const out = at >= releaseAt;
  useEffect(() => {
    if (out) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    };
    const arm = () => {
      stop();
      const t = now();
      setAt(t);
      const left = releaseAt - t;
      if (left <= 0) return;
      timer = setTimeout(arm, stepFor(left));
    };
    const onVisibility = () => (typeof document !== 'undefined' && document.visibilityState === 'hidden' ? stop() : arm());
    timer = setTimeout(arm, stepFor(releaseAt - now()));
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pageshow', arm);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pageshow', arm);
    };
  }, [releaseAt, out, now]);
  return { out, at };
}

/** True once `releaseAt` has passed (useReleaseClock's `out`). */
export function useReleased(releaseAt: number, now: () => number = Date.now): boolean {
  return useReleaseClock(releaseAt, now).out;
}

const BTN = 'inline-flex min-h-11 items-center gap-2 border border-[var(--ds-hairline)] px-4 text-[14px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] touch-manipulation';

export const ScheduledCover: React.FC<ScheduledCoverProps> = ({ slug, title, description, coverUrl, kindLabel, rating, releaseAt, issueOf, embed = false, onReadNow, onClose, now = Date.now, tz }) => {
  const zone = useMemo(() => tz ?? deviceZone(), [tz]);
  const { out, at: clock } = useReleaseClock(releaseAt, now);
  const [followed, setFollowedState] = useState(() => (issueOf ? followedSeries().includes(issueOf.slug) : false));
  const [shareNote, setShareNote] = useState<string | null>(null);
  const url = comicShareUrl(slug);

  const addToCalendar = () => {
    const ics = icsFor({ uid: `${slug}@comics.dreamstreamstudio.ai`, title: `${title} comes out`, url, at: releaseAt, now: now(), description: description ? `${description}\n${url}` : url });
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = icsFileName(title);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  };

  const share = async () => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShareNote('Link copied.');
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') setShareNote(`Copy this link: ${url}`);
    }
  };

  return (
    <main className="flex min-h-full flex-col bg-[var(--ds-canvas)] text-[var(--ds-ink)]" data-part="scheduled-cover" lang="en">
      {!embed && (
        <header
          className="flex items-center gap-1 border-b border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] py-1.5"
          style={{ paddingTop: 'max(6px, var(--sa-top))', paddingLeft: 'max(10px, var(--sa-left))', paddingRight: 'max(10px, var(--sa-right))' }}
        >
          {onClose ? (
            <IconButton label="Close" onClick={onClose}>
              <Home className="h-4 w-4" />
            </IconButton>
          ) : (
            <a href="/" className={cn('inline-flex min-h-11 items-center gap-1.5 px-2 text-[13px] font-medium hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, FOCUS_RING)}>
              <Home className="h-4 w-4" aria-hidden /> DreamStream
            </a>
          )}
          <span className="flex-1" />
          <a href={LIBRARY_HREF} className={cn('inline-flex min-h-11 items-center gap-1.5 px-2 text-[13px] font-medium hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, FOCUS_RING)}>
            <Library className="h-4 w-4" aria-hidden /> Library
          </a>
        </header>
      )}
      <div className="flex flex-1 items-center justify-center px-4 py-8" style={{ paddingBottom: 'max(32px, var(--sa-bottom))' }}>
        <article className={cn('w-full max-w-[720px] border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-5 shadow-[shadow:var(--ds-shadow-soft)] sm:p-8', RADIUS_PANEL)} aria-labelledby="scheduled-title">
          <div className="grid gap-6 sm:grid-cols-[minmax(0,200px)_1fr] sm:items-center">
            <div className={cn('relative mx-auto w-40 overflow-hidden bg-[var(--ds-well)] sm:w-full', RADIUS_CONTROL)}>
              <span className="block aspect-[2/3]">{coverUrl && <img src={coverUrl} alt={`Cover of ${title}`} className="h-full w-full object-cover" />}</span>
              {rating && (
                <span className="absolute left-1.5 top-1.5">
                  <RatingBadge rating={rating} onArt />
                </span>
              )}
            </div>
            <div className="min-w-0 text-center sm:text-start">
              <p className={OVERLINE}>{out ? 'Out now' : 'Coming soon'}{issueOf ? ` · Issue ${issueOf.n} of ${issueOf.title}` : kindLabel ? ` · ${kindLabel}` : ''}</p>
              <h1 id="scheduled-title" className={cn(HEADING, 'mt-2 text-[28px] leading-tight [overflow-wrap:anywhere] sm:text-[36px]')} dir="auto">
                {title}
              </h1>
              {description && (
                <p className="mt-2 text-[15px] text-[var(--ds-muted)] [overflow-wrap:anywhere]" dir="auto">
                  {description}
                </p>
              )}
              <p className="mt-4 text-[18px] font-semibold tabular-nums" aria-live="polite">
                {out ? 'It’s out.' : outLine(releaseAt, zone)}
                <span className="sr-only">{out ? '' : ` (${spokenWhen(releaseAt, zone)})`}</span>
              </p>
              {!out && <p className="m-0 text-[13px] text-[var(--ds-muted)]">{untilWords(releaseAt, clock)} · your time</p>}
              <div className="mt-5 flex flex-wrap justify-center gap-2 sm:justify-start">
                {out ? (
                  <button type="button" onClick={onReadNow} data-primary="" className={cn('inline-flex min-h-11 items-center gap-2 bg-[var(--ds-ink)] px-5 text-[15px] font-semibold text-[var(--ds-canvas)]', RADIUS_CONTROL, FOCUS_RING)}>
                    <BookOpen className="h-4 w-4" aria-hidden /> Read now
                  </button>
                ) : (
                  <button type="button" onClick={addToCalendar} className={cn(BTN, RADIUS_CONTROL, FOCUS_RING)}>
                    <CalendarPlus className="h-4 w-4" aria-hidden /> Add to calendar
                  </button>
                )}
                {issueOf && (
                  <button
                    type="button"
                    aria-pressed={followed}
                    onClick={() => setFollowedState(setFollowed(issueOf.slug, !followed))}
                    className={cn(BTN, RADIUS_CONTROL, FOCUS_RING)}
                  >
                    {followed ? <BellRing className="h-4 w-4" aria-hidden /> : <BellPlus className="h-4 w-4" aria-hidden />}
                    {followed ? 'Following on this device' : 'Follow the series'}
                  </button>
                )}
                <button type="button" onClick={() => void share()} className={cn(BTN, RADIUS_CONTROL, FOCUS_RING)}>
                  <Share2 className="h-4 w-4" aria-hidden /> Share
                </button>
              </div>
              {shareNote && (
                <p role="status" className="mt-2 text-[13px] text-[var(--ds-muted)] [overflow-wrap:anywhere]">
                  {shareNote}
                </p>
              )}
              {issueOf && (
                <a href={`/c/${issueOf.slug}`} className={cn('mt-3 inline-flex min-h-11 items-center px-1 text-[13px] font-medium underline underline-offset-4', RADIUS_CONTROL, FOCUS_RING)}>
                  See the series
                </a>
              )}
            </div>
          </div>
        </article>
      </div>
    </main>
  );
};

export default ScheduledCover;
