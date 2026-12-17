// The When step of a publish (PUB-5; docs/features/publishing-releases.md § Out on Friday): Now, or a day and time the
// link comes out. One row of chips (Now, the series' usual day, Tonight 7 pm, Tomorrow 9 am, the next days), then
// "Pick a day and time" for anything else (the device's own date and time pickers), and the zone the times are in
// ("Your time · Europe/London"). A kid's sheet has the day chips only: no times, no pickers.
//
// Shown only while scheduling is on (caps.releaseScheduling: the release column is there), so a time is never offered
// that the server would refuse. Everything here is worked out from the moment the sheet opened; nothing ticks.
//
// From 768 px wide and 480 px tall (852×393 keeps one chip scroller) a small month preview sits beside the chips: today,
// the chosen day and the series' usual day marked, the days outside the five-minutes-to-sixty-days window faded. It only
// shows what the chips and pickers already say (hidden from screen readers, which hear each chip's day, time and zone),
// so a phone loses nothing without it.

import React, { useId, useMemo, useState } from 'react';
import { CalendarClock, ChevronDown } from 'lucide-react';
import {
  checkReleaseAt,
  fromPickers,
  monthGrid,
  outLine,
  pickerValues,
  RELEASE_LIMITS,
  releaseChips,
  safeZone,
  sameDay,
  wallOf,
  WEEKDAYS_SHORT,
  zoneLine,
  type SetRhythm
} from '../../../shared/comic/release/schedule';
import { cn } from '../../../lib/utils';
import { FIELD, FOCUS_RING, OVERLINE, RADIUS_CONTROL, SEGMENTED_ACTIVE, SEGMENTED_TRACK, TONE_TEXT } from '../../chat/studioDesign';
import { Collapse } from '../../ds/Collapse';

export interface WhenPickerProps {
  /** null = Now. */
  value: number | null;
  onChange(at: number | null): void;
  /** The moment the sheet opened (the chips are worked out from it). */
  now: number;
  /** The person's IANA zone (the device's). */
  tz: string;
  /** A kid's sheet: day chips only. */
  kids?: boolean;
  /** The series' rhythm: its usual day comes first after Now. */
  rhythm?: SetRhythm | null;
  disabled?: boolean;
  /** Moving a scheduled release: no Now chip (Release now is its own button), and no time yet until one is picked. */
  later?: boolean;
}

export { deviceZone } from '../../../shared/comic/release/schedule';

/**
 * The small month preview (768 px and wider): the month of the chosen day (else of the first day chip), today ringed, the
 * chosen day filled in ink, the series' usual day underlined, and the days a release can't use faded. Decorative only.
 */
export const MonthPreview: React.FC<{ at: number; now: number; tz: string; chosen: number | null; usual: number | null }> = ({ at, now, tz, chosen, usual }) => {
  const grid = useMemo(() => monthGrid(at, tz), [at, tz]);
  const today = wallOf(now, tz);
  const picked = chosen !== null ? wallOf(chosen, tz) : null;
  const usualDay = usual !== null ? wallOf(usual, tz) : null;
  const first = wallOf(now + RELEASE_LIMITS.minLeadMs, tz);
  const last = wallOf(now + RELEASE_LIMITS.maxLeadMs, tz);
  const key = (w: { y: number; m: number; d: number }) => w.y * 10_000 + w.m * 100 + w.d;
  return (
    <div aria-hidden className="hidden w-[196px] shrink-0 md:block compact-h:hidden" data-month-preview="">
      <p className="m-0 mb-1 text-center text-[12px] font-medium text-[var(--ds-ink)]">{grid.title}</p>
      <div className="grid grid-cols-7 gap-px text-center text-[11px] tabular-nums">
        {WEEKDAYS_SHORT.map((d) => (
          <span key={d} className="py-0.5 text-[var(--ds-muted)]">
            {d.slice(0, 2)}
          </span>
        ))}
        {grid.weeks.flat().map((cell, i) => {
          if (!cell) return <span key={`pad-${i}`} />;
          const usable = key(cell) >= key(first) && key(cell) <= key(last);
          const isPicked = !!picked && sameDay(cell, picked);
          return (
            <span
              key={cell.d}
              data-day={cell.d}
              {...(isPicked ? { 'data-chosen': '' } : {})}
              className={cn(
                'mx-auto flex h-6 w-6 items-center justify-center rounded-full',
                isPicked ? 'bg-[var(--ds-ink)] font-semibold text-[var(--ds-canvas)]' : usable ? 'text-[var(--ds-ink)]' : 'text-[var(--ds-muted)] opacity-50',
                !isPicked && sameDay(cell, today) && 'border border-[var(--ds-hairline)]',
                !!usualDay && sameDay(cell, usualDay) && 'underline decoration-dotted underline-offset-2'
              )}
            >
              {cell.d}
            </span>
          );
        })}
      </div>
    </div>
  );
};

export const WhenPicker: React.FC<WhenPickerProps> = ({ value, onChange, now, tz, kids = false, rhythm, disabled, later = false }) => {
  const zone = safeZone(tz);
  const chips = useMemo(() => releaseChips(now, zone, { kids, rhythm }).filter((c) => !later || c.at !== null), [now, zone, kids, rhythm, later]);
  const chosen = chips.find((c) => c.at === value);
  const [open, setOpen] = useState(value !== null && !chosen && !kids);
  const initial = value !== null ? pickerValues(value, zone) : pickerValues(chips.find((c) => c.at !== null)?.at ?? now + 86_400_000, zone);
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const headingId = useId();
  const pickId = useId();
  const errorId = useId();
  const picked = open ? fromPickers(date, time, zone) : null;
  const problem = open ? (picked === null ? 'Pick a day and a time.' : checkReleaseAt(picked, now)) : null;

  const pickFrom = (d: string, t: string) => {
    setDate(d);
    setTime(t);
    const at = fromPickers(d, t, zone);
    // Only a time the server would take is handed up; otherwise the choice stays where it was and the line says why.
    if (at !== null && !checkReleaseAt(at, now)) onChange(at);
  };

  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-2" data-when-picker="">
      <h3 id={headingId} className={cn(OVERLINE, 'm-0')}>
        When
      </h3>
      <div className="flex min-w-0 items-start gap-4">
        <div className="min-w-0 flex-1 space-y-2">
          <div
            role="radiogroup"
            aria-labelledby={headingId}
            className={cn(SEGMENTED_TRACK, 'flex w-full overflow-x-auto [scrollbar-width:none]')}
            onKeyDown={(e) => {
              // A radio group: the arrows move the choice (and the focus) along the chips; Tab leaves the group.
              const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
              if (!step || disabled) return;
              e.preventDefault();
              const at = Math.max(0, chips.findIndex((c) => c.at === value));
              const next = chips[(at + step + chips.length) % chips.length];
              setOpen(false);
              onChange(next.at);
              (e.currentTarget.querySelector(`[data-chip="${next.id}"]`) as HTMLElement | null)?.focus();
            }}
          >
            {chips.map((c, i) => {
              const on = c.at === value;
              const tabbable = on || (!chips.some((x) => x.at === value) && i === 0);
              return (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  data-chip={c.id}
                  tabIndex={tabbable ? 0 : -1}
                  aria-checked={on}
                  aria-label={c.spoken}
                  disabled={disabled}
                  onClick={() => {
                    setOpen(false);
                    onChange(c.at);
                  }}
                  className={cn(
                    'flex min-h-[44px] min-w-[64px] shrink-0 flex-col items-center justify-center px-3 text-[13px] font-medium leading-4 touch-manipulation disabled:opacity-45',
                    'rounded-[calc(var(--ds-radius-control)-2px)]',
                    FOCUS_RING,
                    // The ink is chosen, never stacked: the chosen chip's (SEGMENTED_ACTIVE) or the quiet one's.
                    on ? SEGMENTED_ACTIVE : 'text-[var(--ds-muted)] hover:text-[var(--ds-ink)]'
                  )}
                >
                  <span>{c.label}</span>
                  {c.sub && <span className="text-[11px] font-normal tabular-nums">{c.sub}</span>}
                </button>
              );
            })}
          </div>
          {!kids && (
            <div className="min-w-0">
              <button
                type="button"
                aria-expanded={open}
                aria-controls={pickId}
                disabled={disabled}
                onClick={() => {
                  const next = !open;
                  setOpen(next);
                  if (next) pickFrom(date, time);
                }}
                className={cn('-mx-1 flex min-h-[44px] items-center gap-1.5 px-1 text-[13px] font-medium text-[var(--ds-ink)] touch-manipulation', RADIUS_CONTROL, FOCUS_RING)}
              >
                <CalendarClock aria-hidden className="h-4 w-4" />
                Pick a day and time
                <ChevronDown aria-hidden className={cn('h-4 w-4 motion-safe:transition-transform', open && 'rotate-180')} />
              </button>
              <Collapse open={open} id={pickId}>
                <div className="flex min-w-0 flex-wrap gap-2 pt-1">
                  <label className="flex min-w-0 flex-1 flex-col gap-1 text-[12px] text-[var(--ds-muted)]">
                    Day
                    <input
                      type="date"
                      value={date}
                      disabled={disabled}
                      aria-invalid={!!problem || undefined}
                      aria-describedby={problem ? errorId : undefined}
                      onChange={(e) => pickFrom(e.target.value, time)}
                      className={cn(FIELD, 'min-h-[44px] w-full min-w-[9rem] px-3 text-[14px] tabular-nums')}
                    />
                  </label>
                  <label className="flex min-w-0 flex-1 flex-col gap-1 text-[12px] text-[var(--ds-muted)]">
                    Time
                    <input
                      type="time"
                      value={time}
                      step={300}
                      disabled={disabled}
                      aria-invalid={!!problem || undefined}
                      aria-describedby={problem ? errorId : undefined}
                      onChange={(e) => pickFrom(date, e.target.value)}
                      className={cn(FIELD, 'min-h-[44px] w-full min-w-[7rem] px-3 text-[14px] tabular-nums')}
                    />
                  </label>
                </div>
                {problem && (
                  <p id={errorId} role="alert" className={cn('m-0 mt-1 text-[12px]', TONE_TEXT.warning)}>
                    {problem}
                  </p>
                )}
              </Collapse>
            </div>
          )}
          <p className="m-0 text-[12px] text-[var(--ds-muted)]" aria-live="polite">
            {value !== null ? `${outLine(value, zone)}. Until then the link shows a Coming soon page.` : later ? 'Pick the new day.' : kids ? 'It goes out as soon as you send it.' : 'It goes out as soon as you publish.'}
            {!kids && <span className="block">{zoneLine(zone)}</span>}
          </p>
        </div>
        <MonthPreview at={value ?? chips.find((c) => c.at !== null)?.at ?? now} now={now} tz={zone} chosen={value} usual={chips.find((c) => c.id === 'usual')?.at ?? null} />
      </div>
    </section>
  );
};

export default WhenPicker;
