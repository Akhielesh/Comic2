// A series' rhythm (PUB-5; docs/features/series-and-collections.md § Rhythm): how often it comes out ("Every Friday at
// 5 pm"), whether its page shows issues still to come, and "Release one a week": the issues that are drawn but not out
// yet, scheduled one per slot of the rhythm, each checked and published now with its own day (one publish at a time,
// a row per issue saying how it went). Nothing runs later: each issue's link turns from Coming soon into the comic at
// its time by itself. Shown only once scheduling is on. Free: publishing never spends.
//
// Like a collection's "Publish N stories first" (PUB-3), every publish here is a batch one (`fromCollection`): the server
// refuses a handmade book before anything counts, because its own Share sheet asks about the artist's name first. That
// issue's row says so, and the issues after it move up a slot (no empty week).

import React, { useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, CircleAlert } from 'lucide-react';
import type { PublishRequest, PublicationOwnerView } from '../../../shared/comic/publication';
import { RHYTHM_EVERY, rhythmSlots, rhythmWords, safeZone, scheduledLine, timeWords, WEEKDAYS, type RhythmEvery, type SetRhythm } from '../../../shared/comic/release/schedule';
import { cn } from '../../../lib/utils';
import { FIELD, HEADING, TONE_TEXT } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { Toggle } from '../share/PublishPanel';

export interface RhythmIssue {
  projectId: string;
  n: number;
  name: string;
}

export interface SeriesRhythmProps {
  rhythm?: SetRhythm;
  showUpcoming: boolean;
  /** Issues drawn and not published yet, in reading order (the ones "Release one a week" schedules). */
  ready: readonly RhythmIssue[];
  visibility: 'unlisted' | 'public';
  tz: string;
  /** When the studio opened (the slots are worked out from it). */
  now: number;
  disabled?: boolean;
  onRhythm(rhythm: SetRhythm | null): void;
  onShowUpcoming(on: boolean): void;
  /** Publishes one issue (the studio's publishComic). */
  publish(projectId: string, request: PublishRequest): Promise<PublicationOwnerView | null>;
  /** After the run (the studio refreshes its list). */
  onDone?(): void;
}

/** A handmade issue's row: it goes out from its own Share sheet, which asks about the artist's name first. */
export const HANDMADE_WORDS = 'A handmade book: publish it from its own Share sheet, which asks about the artist’s name first.';

const EVERY_WORD: Record<RhythmEvery, string> = { week: 'Every week', fortnight: 'Every two weeks', month: 'Every month' };
const HOURS = Array.from({ length: 24 }, (_, h) => h);

type RowState = { n: number; name: string; at: number; state: 'waiting' | 'done' | 'failed'; why?: string };

export const SeriesRhythm: React.FC<SeriesRhythmProps> = ({ rhythm, showUpcoming, ready, visibility, tz, now, disabled, onRhythm, onShowUpcoming, publish, onDone }) => {
  const zone = safeZone(rhythm?.tz ?? tz);
  const [rows, setRows] = useState<RowState[]>([]);
  const [running, setRunning] = useState(false);
  const slots = useMemo(() => (rhythm ? rhythmSlots(rhythm, ready.length, now, zone) : []), [rhythm, ready.length, now, zone]);
  const set = (patch: Partial<SetRhythm>) => onRhythm({ every: rhythm?.every ?? 'week', weekday: rhythm?.weekday ?? 5, hour: rhythm?.hour ?? 17, tz: zone, ...patch });

  const releaseAll = async () => {
    if (!rhythm || !slots.length) return;
    setRunning(true);
    const plan: RowState[] = ready.slice(0, slots.length).map((issue, i) => ({ n: issue.n, name: issue.name, at: slots[i], state: 'waiting' }));
    setRows(plan);
    // One at a time: each is its own check and publish; one that fails leaves the rest to go on. A handmade book goes out
    // from its own Share sheet instead, and gives its slot to the next issue.
    let slot = 0;
    for (let i = 0; i < plan.length; i += 1) {
      const issue = ready[i];
      const at = slots[slot];
      plan[i] = { ...plan[i], at };
      try {
        await publish(issue.projectId, { visibility, releaseAt: at, releaseTz: zone, fromCollection: true });
        plan[i] = { ...plan[i], state: 'done' };
        slot += 1;
      } catch (err) {
        const handmade = (err as { code?: unknown })?.code === 'HANDMADE';
        plan[i] = { ...plan[i], state: 'failed', why: handmade ? HANDMADE_WORDS : (err as Error)?.message || 'It didn’t publish. Try it from its own Share sheet.' };
        if (!handmade) slot += 1;
      }
      // The issues still waiting move up to the slots left.
      for (let j = i + 1; j < plan.length; j += 1) if (plan[j].state === 'waiting' && slots[slot + j - i - 1] !== undefined) plan[j] = { ...plan[j], at: slots[slot + j - i - 1] };
      setRows([...plan]);
    }
    setRunning(false);
    onDone?.();
  };

  const selectCls = cn(FIELD, 'h-11 min-w-0 flex-1 px-2 text-[16px] sm:text-[13px]');
  return (
    <section aria-labelledby="rhythm-h" className="mt-5 border-t border-[var(--ds-hairline)] pt-4" data-series-rhythm="">
      <h3 id="rhythm-h" className={cn(HEADING, 'flex items-center gap-2 text-[15px]')}>
        <CalendarClock className="h-4 w-4" aria-hidden /> Release rhythm
      </h3>
      <p className="mt-1 text-[12px] text-[var(--ds-muted)]">{rhythm ? `${rhythmWords(rhythm)} · ${zone}` : 'No rhythm: each issue comes out when you publish it.'}</p>
      <div className="mt-2 flex min-w-0 flex-wrap gap-2">
        <label className="sr-only" htmlFor="rhythm-every">
          How often
        </label>
        <select
          id="rhythm-every"
          className={selectCls}
          disabled={disabled || running}
          value={rhythm?.every ?? ''}
          onChange={(e) => (e.target.value ? set({ every: e.target.value as RhythmEvery }) : onRhythm(null))}
        >
          <option value="">No rhythm</option>
          {RHYTHM_EVERY.map((e) => (
            <option key={e} value={e}>
              {EVERY_WORD[e]}
            </option>
          ))}
        </select>
        {rhythm && (
          <>
            <label className="sr-only" htmlFor="rhythm-day">
              Day
            </label>
            <select id="rhythm-day" className={selectCls} disabled={disabled || running} value={rhythm.weekday} onChange={(e) => set({ weekday: Number(e.target.value) })}>
              {WEEKDAYS.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
            <label className="sr-only" htmlFor="rhythm-hour">
              Time
            </label>
            <select id="rhythm-hour" className={selectCls} disabled={disabled || running} value={rhythm.hour} onChange={(e) => set({ hour: Number(e.target.value) })}>
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {timeWords({ h, min: 0 })}
                </option>
              ))}
            </select>
          </>
        )}
      </div>
      <div className="mt-2">
        <Toggle label="Show issues still to come" hint="Readers see “Arrives Fri 18 Dec” on the series page" checked={showUpcoming} disabled={disabled || running} onChange={onShowUpcoming} />
      </div>
      {rhythm && ready.length > 0 && (
        <div className="mt-2">
          <Button type="button" variant="outline" className="w-full" disabled={disabled || running || !slots.length} loading={running} onClick={() => void releaseAll()}>
            {rhythm.every === 'week' ? 'Release one a week' : rhythm.every === 'fortnight' ? 'Release one every two weeks' : 'Release one a month'}
          </Button>
          <p className="mt-1 text-[12px] text-[var(--ds-muted)]">
            {ready.length === 1 ? 'Issue ' + ready[0].n : `Issues ${ready.map((r) => r.n).join(', ')}`} · checked now, each out on its own day.
          </p>
        </div>
      )}
      {rows.length > 0 && (
        <ul className="m-0 mt-2 list-none space-y-1 p-0 text-[13px]" aria-live="polite">
          {rows.map((r) => (
            <li key={r.n} className="flex min-w-0 items-start gap-2">
              {r.state === 'failed' ? (
                <CircleAlert className={cn('mt-0.5 h-4 w-4 shrink-0', TONE_TEXT.warning)} aria-label="Didn’t publish" />
              ) : (
                <CheckCircle2 className={cn('mt-0.5 h-4 w-4 shrink-0', r.state === 'done' ? TONE_TEXT.success : 'text-[var(--ds-muted)]')} aria-label={r.state === 'done' ? 'Scheduled' : 'Waiting'} />
              )}
              <span className="min-w-0 [overflow-wrap:anywhere]">
                Issue {r.n} · {r.state === 'failed' ? r.why : `${scheduledLine(r.at, zone, now)}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

export default SeriesRhythm;
