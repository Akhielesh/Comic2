import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CalendarEventDraftArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { mutateEvent, type CalendarAction } from '../../../services/calendarApi';
import { beginArtifactWrite, endArtifactWrite, isArtifactWriteInFlight } from '../../../services/chatStreams';
import type { ChatArtifactState } from '../../../services/chatStorage';
import { Button, IconButton } from '../../ds';
import { Icon, type IconName } from '../../icons';
import { FOCUS_RING, MUTED, STATUS_INK, TONE_TEXT, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_LEAD, WIDGET_TITLE, WIDGET_VALUE, WRAP_TEXT } from '../studioDesign';
import { useAskChat } from '../trip/askChat';
import { CalendarLine } from './calendar/CalendarLine';
import { aroundPlan, barsWith, changesOf, draftPlan, fitsAt, type Around } from './calendar/draft';
import { clock, dayName, guestWords, guestsOf, hoursFor, leavingFor, minuteOn, named, nameList, onDay, placeOf, plansOn, readPlans, span, startOfDay, timesOf, type Plan } from './calendar/model';
import { Line, Place, TheWay } from './calendar/PlanDetails';
import { useWays } from './calendar/useWays';
import { whyNot } from './calendar/why';
import type { ArtifactTurn } from './ChatArtifacts';
import { batchEvents, isBatch } from './cardOutcomes';
import { useMinute } from './clocks/useMinute';
import { Glance, GlanceMeta, LinkGroup, Surface, SurfaceBody, SurfaceTitle, useCompact } from './kit';

// The confirmation card a calendar WRITE tool emits. The model prepared an action;
// nothing changes until the user clicks confirm here, which calls the scoped mutate
// route. Honest states for not-connected / read-only / done so it never silently no-ops.
//
// The draft is shown in the day it would stand in, among what is there already, so a clash is seen before the yes. The
// button says what happens and who hears of it.
//
// NEVER TWICE (CHAT-0, bug B5). What the card did is recorded on its chat turn (`turn.settle`,
// ChatTurn.artifactState), not in component state: before the write a `pending` mark, after it the
// outcome. So a reload, a remounted chat or another device shows the outcome instead of Confirm /
// Add all again. A write whose answer never came back (the page went away mid-request) is shown as
// "may already be in your calendar", never offered again. The record belongs to the event, not to the
// card's place (cardOutcomes.ts): a card that moved, or another answer that proposes the same event,
// shows it too. Once the conversation moves on, an untouched card settles as well (lead decision D3):
// one line, no controls.

type RowStatus = 'idle' | 'busy' | 'pending' | 'done' | 'error';

// --- Settled: one line, no controls (D3) ----------------------------------------------------------

// Focus on settle (settle §5.8): a card that settles from its own action (Confirm, Send answers)
// removes the button that had focus. Its settled line then takes focus, so keyboard and screen-reader
// users keep their place instead of landing on <body>. Asked for by key (the artifact's writeKey) just
// before the card settles; the line that mounts for that key takes it once. Page memory only.
const settleFocus = new Set<string>();

/** The next settled line mounted for `key` takes focus (unless focus has moved somewhere else). */
export const requestSettleFocus = (key: string): void => {
  settleFocus.add(key);
};

/**
 * One quiet line for a card the conversation has moved past or whose action finished: what happened,
 * and at most a plain link to where it lives. No buttons, no inputs. The text wraps (never an
 * ellipsis): a warning such as "may already be in your calendar — check it" must be read whole, on a
 * 320 px phone too.
 */
export const SettledArtifactLine: React.FC<{
  type: string;
  tone: 'success' | 'neutral' | 'warning';
  text: string;
  detail?: string;
  link?: { href: string; label: string };
  /** Take focus on mount when this key asked for it (requestSettleFocus). */
  focusKey?: string;
}> = ({ type, tone, text, detail, link, focusKey }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusKey || !settleFocus.delete(focusKey)) return;
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    // Only when focus was lost with the button: a user who moved on (the composer) keeps their place.
    if (active && active !== document.body) return;
    ref.current?.focus({ preventScroll: true });
  }, [focusKey]);
  return (
    <div
      ref={ref}
      tabIndex={-1}
      data-settled={type}
      role="group"
      aria-label={detail ? `${text} · ${detail}` : text}
      aria-live="off"
      className={cn('my-1 flex min-h-7 min-w-0 items-start gap-2 rounded-[2px] py-1 coarse:min-h-11', WIDGET_BODY, FOCUS_RING)}
    >
      <Icon name={tone === 'success' ? 'check' : tone === 'warning' ? 'warning' : 'info'} size={16} className={cn('mt-0.5', tone === 'success' ? TONE_TEXT.success : tone === 'warning' ? TONE_TEXT.warning : MUTED)} />
      <span className={cn('min-w-0 flex-1 break-words', tone === 'neutral' && MUTED)}>
        {text}
        {detail && <span className={MUTED}> · {detail}</span>}
      </span>
      {link && (
        <a
          href={link.href}
          target="_blank"
          rel="noopener noreferrer"
          className={cn('-my-1 inline-flex min-h-7 shrink-0 items-center gap-1 rounded-[2px] underline decoration-[var(--ds-hairline)] underline-offset-2 can-hover:hover:decoration-current coarse:min-h-11 coarse:px-2', WIDGET_LABEL_SIZE, MUTED, FOCUS_RING)}
        >
          <Icon name="open-out" size={16} /> {link.label}
        </a>
      )}
    </div>
  );
};

/** Each listed row's recorded outcome (`busy` never survives: an unanswered write reads `pending`). */
const storedRows = (data: CalendarEventDraftArtifact, state?: ChatArtifactState): RowStatus[] =>
  batchEvents(data).map((_, i) => state?.result?.rows?.[i] ?? 'idle');

const storedRemoved = (state?: ChatArtifactState): Set<number> => new Set(state?.result?.removed ?? []);

/**
 * True when the card shows its settled line: its action finished (or may have: a `pending` mark whose
 * write is no longer in flight), or the conversation moved on. Never while a write is in flight.
 */
export const calendarDraftSettled = (data: CalendarEventDraftArtifact, turn?: ArtifactTurn): boolean => {
  if (!turn || turn.writing) return false;
  const st = turn.state;
  if (isBatch(data)) {
    if (st?.status === 'done' || turn.passed) return true;
    // Nothing left that is safe to add (every row added, or may already be): finished.
    if (!st) return false;
    const removed = storedRemoved(st);
    return storedRows(data, st).every((r, i) => removed.has(i) || r === 'done' || r === 'pending');
  }
  if (st?.status === 'done' || st?.status === 'pending') return true;
  return turn.passed;
};

const PASSED_TEXT: Record<CalendarAction, string> = {
  create: 'Not added, you moved on',
  update: 'Not changed, you moved on',
  delete: 'Not deleted, you moved on',
  rsvp: 'No answer sent, you moved on'
};

const DONE_TEXT = (data: CalendarEventDraftArtifact): string =>
  data.action === 'delete' ? 'Event deleted' : data.action === 'rsvp' ? data.response === 'declined' ? 'You said no' : data.response === 'tentative' ? 'You said maybe' : 'You said yes' : data.action === 'update' ? 'Event updated' : 'Added to your calendar';

const PENDING_TEXT: Record<CalendarAction, string> = {
  create: 'This may already be in your calendar. Look there before you ask again',
  update: 'This change may already be saved. Look in your calendar',
  delete: 'This may already be deleted. Look in your calendar',
  rsvp: 'Your answer may already be sent. Look in your calendar'
};

const CalendarSettled: React.FC<{ data: CalendarEventDraftArtifact; turn: ArtifactTurn }> = ({ data, turn }) => {
  const st = turn.state;
  const focusKey = turn.writeKey;
  if (isBatch(data)) {
    const removed = storedRemoved(st);
    const rows = storedRows(data, st).filter((_, i) => !removed.has(i));
    const added = rows.filter((r) => r === 'done').length;
    const unsure = rows.filter((r) => r === 'pending').length;
    const total = rows.length;
    const unsureText = unsure ? `${unsure} may already be in your calendar` : undefined;
    if (st?.status === 'done' || (total > 0 && added === total)) {
      return <SettledArtifactLine focusKey={focusKey} type="calendar_event_draft" tone="success" text={`Added ${added} event${added === 1 ? '' : 's'} to your calendar`} />;
    }
    if (added > 0) {
      const rest = rows.some((r) => r === 'idle' || r === 'error');
      return <SettledArtifactLine focusKey={focusKey} type="calendar_event_draft" tone="success" text={`Added ${added} of ${total} events${rest ? ', you moved on' : ''}`} detail={unsureText} />;
    }
    if (unsure > 0) return <SettledArtifactLine focusKey={focusKey} type="calendar_event_draft" tone="warning" text={`${unsure === 1 ? 'An event' : `${unsure} events`} may already be in your calendar. Look there before you ask again`} />;
    return <SettledArtifactLine focusKey={focusKey} type="calendar_event_draft" tone="neutral" text={PASSED_TEXT.create} />;
  }
  const title = data.event?.title || undefined;
  if (st?.status === 'done') {
    const link = st.result?.htmlLink;
    return (
      <SettledArtifactLine
        focusKey={focusKey}
        type="calendar_event_draft"
        tone="success"
        text={DONE_TEXT(data)}
        detail={title}
        link={link && /^https:\/\//i.test(link) ? { href: link, label: 'Open' } : undefined}
      />
    );
  }
  if (st?.status === 'pending') return <SettledArtifactLine focusKey={focusKey} type="calendar_event_draft" tone="warning" text={PENDING_TEXT[data.action] || PENDING_TEXT.create} detail={title} />;
  return <SettledArtifactLine focusKey={focusKey} type="calendar_event_draft" tone="neutral" text={PASSED_TEXT[data.action] || PASSED_TEXT.create} detail={title} />;
};

// --- The day the draft would stand in -------------------------------------------------------------

/** What is in the calendar around the draft; null when it was not read, or not as far as this day. */
const useOthers = (data: CalendarEventDraftArtifact): { others: Plan[]; reads(day: number): boolean } => {
  const others = useMemo(() => readPlans(data.day?.events).filter((p) => !data.event?.eventId || p.id !== data.event.eventId), [data.day, data.event?.eventId]);
  const from = Date.parse(data.day?.from ?? '');
  const to = Date.parse(data.day?.to ?? '');
  return { others, reads: useCallback((day: number) => from <= day + 12 * 3_600_000 && to >= day + 12 * 3_600_000, [from, to]) };
};
const wordsOfPlan = (plans: readonly Plan[]) => (id: string): string => {
  const p = plans.find((x) => x.id === id);
  if (!p) return '';
  const where = placeOf(p.ev);
  return `${p.title}, ${timesOf(p)}${where ? `, ${where}` : ''}`;
};

/** "It overlaps with Dentist by 15 min.", or what is before and after it. */
const fitWords = (plan: Plan, around: Around): string => {
  if (around.clashes.length) {
    const with_ = around.clashes.map((c) => (c.a.id === plan.id ? c.b : c.a));
    return `It overlaps with ${nameList(with_.map((p) => named(p.title)))}${around.clashes.length === 1 ? ` by ${span(around.clashes[0].minutes)}` : ''}.`;
  }
  if (plan.allDay) return '';
  const { before, after } = around;
  if (!before && !after) return 'Nothing else is planned that day.';
  const gap = (from: number, to: number) => (to - from < 60_000 ? 'right ' : `${span((to - from) / 60_000)} `);
  return `It fits: ${[before ? `${gap(before.end, plan.start)}after ${named(before.title)}` : '', after ? `${gap(plan.end, after.start)}before ${named(after.title)}` : ''].filter(Boolean).join(', ')}.`;
};
const Fit: React.FC<{ warn: boolean; children: React.ReactNode; small?: boolean }> = ({ warn, children, small }) => (
  <p className={cn('m-0 flex min-w-0 items-start gap-1.5', small ? WIDGET_LABEL : WIDGET_BODY, warn && STATUS_INK.attention)}>
    <Icon name={warn ? 'warning' : 'check'} size={small ? 16 : 20} className={warn ? undefined : MUTED} />
    <span className="min-w-0">{children}</span>
  </p>
);

/** Why the button does nothing, and where to change that. */
const Blocked: React.FC<{ why: 'not_connected' | 'read_only' | null }> = ({ why }) =>
  why ? (
    <p className={cn('m-0 flex min-w-0 items-start gap-1.5', WIDGET_BODY)}>
      <Icon name="info" size={20} className={MUTED} />
      <span className="min-w-0">{why === 'not_connected' ? 'Google Calendar is not connected. Connect it in Settings under Connectors, then ask again.' : 'DreamStream can only read this calendar. Connect it again in Settings under Connectors and allow changes.'}</span>
    </p>
  ) : null;

const Problem: React.FC<{ children?: string }> = ({ children }) => (children ? <p role="alert" className={cn('m-0', WIDGET_LABEL_SIZE, STATUS_INK.error)}>{children}</p> : null);
const Source: React.FC<{ data: CalendarEventDraftArtifact; now: number; children: React.ReactNode }> = ({ data, now, children }) => {
  const read = Date.parse(data.day?.readAt ?? '');
  return (
    <p className={cn('m-0', WIDGET_CAPTION)}>
      {children} {data.account ? `The calendar is ${data.account}` : 'The calendar is your Google Calendar'}{Number.isFinite(read) ? `, read ${startOfDay(read) === startOfDay(now) ? '' : `${onDay(read, now)} `}at ${clock(read)}. Times are in your time zone.` : '. What else is in it that day could not be read, so a clash would not show here.'}
    </p>
  );
};

// BATCH create: one card listing several events with an "Add all" action. Each row gets
// its own live status as they're created sequentially; rows can be removed before adding.
// Every row's outcome is recorded on the turn as it lands (`pending` just before its write), so
// nothing is ever added twice: a reload restores the rows and offers only the ones still to add.
//
// Inside a chat the TURN is the truth whenever this card is not adding rows itself. A view of this
// chat that has since unmounted may still be adding them (its loop outlives it) and records each row
// on the turn as it lands; a card mounted meanwhile shows that progress and never offers a row the
// other loop added, may have added or is adding (CHAT-0 review: the remount double write).
const BatchEventDraft: React.FC<{ data: CalendarEventDraftArtifact; turn?: ArtifactTurn }> = ({ data, turn }) => {
  const events = batchEvents(data);
  // This card's own run (and, outside a chat, its only record).
  const [statuses, setStatuses] = useState<RowStatus[]>(() => storedRows(data, turn?.state));
  const [localRemoved, setRemoved] = useState<Set<number>>(() => storedRemoved(turn?.state));
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const blocked = !data.connectionId ? 'not_connected' : !data.canWrite ? 'read_only' : null;
  const rowsNow: RowStatus[] = turn && !running ? storedRows(data, turn.state) : statuses;
  // Removal only grows: rows removed here before a run (not recorded yet) plus the recorded ones.
  const removed = turn ? new Set([...localRemoved, ...storedRemoved(turn.state)]) : localRemoved;
  // A write for this card that this card did not start is in flight: an earlier view's Add all, or another card of
  // the answer adding one of these events.
  const elsewhere = !running && !!turn?.writing;
  const adding = running || elsewhere;
  const shown = events.map((e, i) => ({ e, i })).filter(({ i }) => !removed.has(i));
  const doneCount = shown.filter(({ i }) => rowsNow[i] === 'done').length;
  const failCount = shown.filter(({ i }) => rowsNow[i] === 'error').length;
  const unsureCount = shown.filter(({ i }) => rowsNow[i] === 'pending').length;
  // Rows that may still be added: never one that is added, or may already be.
  const toAdd = shown.filter(({ i }) => rowsNow[i] === 'idle' || rowsNow[i] === 'error');
  const started = shown.some(({ i }) => rowsNow[i] !== 'idle');

  /** One save of every row's state on the turn (`busy` is saved as `pending`: it may land). */
  const record = (rows: RowStatus[], removedRows: Set<number>) => {
    if (!turn) return;
    const persisted = rows.map((r) => (r === 'busy' ? 'pending' : r));
    const live = persisted.filter((_, i) => !removedRows.has(i));
    const allDone = live.length > 0 && live.every((r) => r === 'done');
    turn.settle({
      status: allDone ? 'done' : 'pending',
      at: Date.now(),
      result: { rows: persisted as Array<'idle' | 'pending' | 'done' | 'error'>, removed: Array.from(removedRows) }
    });
  };

  const addAll = async () => {
    if (!data.connectionId || blocked || adding) return;
    // The registry, not this render: a write started a moment ago elsewhere counts too.
    if (turn && [turn.writeKey, ...(turn.rowKeys ?? [])].some(isArtifactWriteInFlight)) return;
    const queue = toAdd;
    if (!queue.length) return;
    setRunning(true); setError(undefined);
    if (turn) beginArtifactWrite(turn.writeKey);
    // Every event of this run is taken from the start, not when its turn comes: until then another card that proposes
    // it would still offer to add it.
    const held = new Set(queue.flatMap(({ i }) => turn?.rowKeys?.[i] ?? []));
    held.forEach(beginArtifactWrite);
    // Local copy of what is shown (inside a chat: the turn's record), since React state lags in this loop.
    const rows = [...rowsNow];
    const gone = removed;
    try {
      // N+1 saves for N rows: each save records the row that just landed AND marks the next one
      // pending just before its write, so a page that dies mid-batch never offers a written row again.
      rows[queue[0].i] = 'busy';
      setStatuses([...rows]);
      record(rows, gone);
      for (let k = 0; k < queue.length; k++) {
        const { e, i } = queue[k];
        try {
          await mutateEvent(data.connectionId, 'create', {
            title: e.title,
            ...(e.start ? { start: e.start } : {}),
            ...(e.end ? { end: e.end } : {}),
            ...(e.allDay !== undefined ? { allDay: e.allDay } : {}),
            ...(e.location ? { location: e.location } : {}),
            ...(e.description ? { description: e.description } : {}),
            ...(e.attendees ? { attendees: e.attendees } : {}),
            ...(e.timeZone ? { timeZone: e.timeZone } : {})
          });
          rows[i] = 'done';
        } catch (err) {
          rows[i] = 'error';
          if (mounted.current) setError(whyNot(err));
        }
        const next = queue[k + 1];
        if (next) rows[next.i] = 'busy';
        setStatuses([...rows]);
        record(rows, gone);
        const key = turn?.rowKeys?.[i];
        if (key && held.delete(key)) endArtifactWrite(key);
      }
      // The card settles from its own action when nothing is left to add: its line takes focus.
      const live = rows.filter((_, i) => !gone.has(i));
      if (turn && mounted.current && live.every((r) => r === 'done' || r === 'pending')) requestSettleFocus(turn.writeKey);
    } finally {
      held.forEach(endArtifactWrite);
      if (turn) endArtifactWrite(turn.writeKey);
      setRunning(false);
    }
  };

  const removeRow = (i: number) => {
    if (adding || rowsNow[i] !== 'idle') return;
    const next = new Set(removed).add(i);
    setRemoved(next);
    if (started) record(rowsNow, next);
  };

  const compact = useCompact();
  const now = useMinute();
  const ways = useWays();
  const { others, reads } = useOthers(data);
  const rowsShown = useMemo(() => events.map((e, i) => ({ i, title: e.title ?? 'Event', plan: draftPlan(e, `new-${i}`) })), [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const listed = rowsShown.filter(({ i }) => !removed.has(i));
  const dated = listed.flatMap(({ plan }) => (plan ? [plan] : []));
  const days = [...new Set(dated.map((p) => startOfDay(p.start)))].sort((a, b) => a - b);
  const undated = listed.filter(({ plan }) => !plan);
  const everything = useMemo(() => [...others, ...dated], [others, dated]);
  const words = useCallback((id: string) => wordsOfPlan(everything)(id), [everything]);
  const clashOf = (plan: Plan): string | null => {
    const on = aroundPlan(plan, [...others, ...dated.filter((d) => d.id !== plan.id)]).clashes.map((c) => named((c.a.id === plan.id ? c.b : c.a).title));
    return on.length ? `Overlaps with ${nameList(on)}` : null;
  };
  const clashing = dated.filter((p) => clashOf(p)).length;
  const reach = days.length ? (days.length === 1 ? dayName(days[0], now, true) : `${onDay(days[0], now).replace(/^on /, '')} to ${onDay(days[days.length - 1], now).replace(/^on /, '')}`) : null;

  const does = adding ? `Adding ${doneCount}/${shown.length}…` : started ? `Add the ${toAdd.length} left` : `Add all ${shown.length}`;
  const invited = new Set(shown.filter(({ i }) => rowsNow[i] === 'idle' || rowsNow[i] === 'error').flatMap(({ e }) => e.attendees ?? [])).size;
  const press = toAdd.length > 0 || adding ? (
    <Button onClick={() => void addAll()} loading={adding} disabled={adding || !!blocked}>{adding ? null : <Icon name="calendar-add" size={16} />}{does}{invited && !adding ? ` and invite ${invited === 1 ? '1 person' : `${invited} people`}` : ''}</Button>
  ) : null;
  const unsure = !adding && unsureCount > 0 ? <Fit warn>{unsureCount === 1 ? 'One event' : `${unsureCount} events`} may already be in your calendar and will not be added again.</Fit> : null;

  if (!shown.length) {
    return (
      <Surface tone="plain"><SurfaceBody><Glance>
        <p className={cn('m-0', WIDGET_BODY)}>{doneCount ? `Added ${doneCount} event${doneCount === 1 ? '' : 's'} to your calendar.` : 'Nothing is left to add.'}</p>
      </Glance></SurfaceBody></Surface>
    );
  }

  // While another view's Add all runs, its in-flight row is recorded as `pending`: show it working.
  const stateOf = (s: RowStatus): { icon: IconName; ink: string; said: string } | null =>
    s === 'busy' || (s === 'pending' && elsewhere) ? { icon: 'loading', ink: MUTED, said: 'Being added' }
      : s === 'done' ? { icon: 'check', ink: TONE_TEXT.success, said: 'Added' }
        : s === 'error' ? { icon: 'warning', ink: STATUS_INK.error, said: 'Not added' }
          : s === 'pending' ? { icon: 'clock', ink: STATUS_INK.attention, said: 'May already be in your calendar' } : null;
  const row = ({ i, title, plan }: (typeof listed)[number], small?: boolean) => {
    const s = stateOf(rowsNow[i]);
    const place = plan ? placeOf(plan.ev) : data.events?.[i]?.location;
    const clash = plan && rowsNow[i] === 'idle' ? clashOf(plan) : null;
    return (
      <li key={i} className="flex min-w-0 items-start gap-2 py-1.5">
        <div className="min-w-0 flex-1">
          <p className={cn('m-0', WIDGET_VALUE, WRAP_TEXT)} dir="auto">{title}</p>
          {/* When · where wraps to two lines (CHAT-0 #8): at 320 px a one-line cut lost the place. */}
          <p className={cn('m-0 line-clamp-2 break-words tabular-nums', WIDGET_LABEL)} dir="auto">
            {s && s.said.startsWith('May') ? s.said : `${plan ? timesOf(plan) : 'No date yet'}${place ? ` · ${place}` : ''}${plan && guestWords(plan.ev) ? ` · ${guestWords(plan.ev)}` : ''}`}
          </p>
          {clash && !small ? <p className={cn('m-0', WIDGET_LABEL_SIZE, STATUS_INK.attention)}>{clash}</p> : null}
        </div>
        {s ? <span className="flex h-5 items-center"><Icon name={s.icon} size={16} motion={s.icon === 'loading' ? 'working' : 'none'} className={s.ink} /><span className="sr-only">{s.said}</span></span> : null}
        {!adding && !small && rowsNow[i] === 'idle' ? <IconButton size="sm" className="tap-target -my-1" label={`Remove ${title}`} onClick={() => removeRow(i)}><Icon name="close" size={16} /></IconButton> : null}
      </li>
    );
  };
  const range = hoursFor(days.flatMap((d) => barsWith(others, dated, d, ways)));
  const line = (d: number, small?: boolean) => {
    const bars = barsWith(reads(d) ? others : [], dated, d, ways);
    return bars.length ? <CalendarLine bars={bars} range={range} words={words} label={`${dayName(d, now, true)}, plan by plan`} names={small ? 1 : 0} axis thin={!small} /> : null;
  };

  if (compact) {
    return (
      <Surface tone="plain"><SurfaceBody><Glance>
        <LinkGroup className="grid min-w-0 gap-1">
          <h3 className={WIDGET_TITLE}>{shown.length} events for your calendar</h3>
          <GlanceMeta items={[reach, started ? `${doneCount} added` : null, failCount ? `${failCount} not added` : null]} />
          {days.length === 1 ? <div className="mb-0.5 mt-1.5">{line(days[0], true)}</div> : (
            <ul className="cal-list mt-0.5">
              {[...days.slice(0, GLANCE_DAYS).map((d) => ({ key: d, day: dayName(d, now), of: listed.filter((x) => x.plan && startOfDay(x.plan.start) === d) })), ...(undated.length ? [{ key: -1, day: 'No date', of: undated }] : [])].map(({ key, day, of }) => (
                <li key={key} className={cn('cal-draft-day', WIDGET_BODY)}>
                  <span className={MUTED}>{day}</span>
                  <span className="min-w-0 truncate" dir="auto">{of.map((x) => `${x.title}${x.plan && !x.plan.allDay ? ` ${clock(x.plan.start)}` : ''}`).join(', ')}</span>
                </li>
              ))}
            </ul>
          )}
          {days.length > GLANCE_DAYS ? <p className={cn('m-0', WIDGET_LABEL)}>and {days.length - GLANCE_DAYS} more days</p> : null}
          {clashing ? <Fit warn small>{clashing === 1 ? 'One of them overlaps' : `${clashing} of them overlap`} with something else</Fit> : null}
          {unsure}
          <Blocked why={blocked} />
          <Problem>{error}</Problem>
          {press ? <div className="mt-1.5 flex">{press}</div> : null}
        </LinkGroup>
      </Glance></SurfaceBody></Surface>
    );
  }

  return (
    <Surface tone="plain"><SurfaceBody><Glance>
      <LinkGroup className="grid min-w-0 gap-4">
        <div className="grid min-w-0 gap-1">
          <SurfaceTitle>{shown.length} events for your calendar</SurfaceTitle>
          <GlanceMeta items={[reach, started && !adding ? `${doneCount} added` : null, failCount ? `${failCount} not added` : null]} />
        </div>
        {clashing ? <Fit warn>{clashing === 1 ? 'One of them overlaps' : `${clashing} of them overlap`} with something else. You can take out what you do not want.</Fit> : null}
        {days.map((d) => (
          <section key={d} className="min-w-0">
            <h3 className={cn(WIDGET_TITLE, 'mb-1')}>{dayName(d, now, true)}</h3>
            {line(d)}
            <ul className="cal-list">{listed.filter((x) => x.plan && startOfDay(x.plan.start) === d).map((x) => row(x))}</ul>
          </section>
        ))}
        {undated.length ? <ul className="cal-list" aria-label="Without a date">{undated.map((x) => row(x))}</ul> : null}
        {unsure}
        <Blocked why={blocked} />
        <Problem>{error}</Problem>
        {press ? <div className="flex flex-wrap items-center gap-2">{press}</div> : null}
        <Source data={data} now={now}>Nothing is added before you press.</Source>
      </LinkGroup>
    </Glance></SurfaceBody></Surface>
  );
};

/** So many days stand in the answer. */
const GLANCE_DAYS = 4;

/** The single-event card (create, edit, delete, RSVP). */
const SingleEventDraft: React.FC<{ data: CalendarEventDraftArtifact; turn?: ArtifactTurn }> = ({ data, turn }) => {
  const [status, setStatus] = useState<'idle' | 'busy' | 'error'>('idle');
  const [error, setError] = useState<string | undefined>();
  // Outside a chat (the Gallery) there is no turn to record on: the done line is local.
  const [done, setDone] = useState<string | null>(null);
  const localKey = useId();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const ev = data.event || {};
  const blocked = !data.connectionId ? 'not_connected' : !data.canWrite ? 'read_only' : null;
  const busy = status === 'busy' || !!turn?.writing;

  const confirm = async () => {
    if (!data.connectionId || blocked || busy) return;
    if (turn && isArtifactWriteInFlight(turn.writeKey)) return;
    setStatus('busy'); setError(undefined);
    // Recorded BEFORE the write: if the answer never comes back here, the card must not offer the
    // write again. The registry tells a remounted card the write is still in flight.
    if (turn) {
      beginArtifactWrite(turn.writeKey);
      turn.settle({ status: 'pending', at: Date.now() });
    }
    try {
      const params: Record<string, unknown> =
        data.action === 'rsvp'
          ? { eventId: ev.eventId, response: data.response || 'accepted' }
          : data.action === 'delete'
            ? { eventId: ev.eventId }
            : {
                ...(ev.eventId ? { eventId: ev.eventId } : {}),
                ...(ev.title !== undefined ? { title: ev.title } : {}),
                ...(ev.start ? { start: ev.start } : {}),
                ...(ev.end ? { end: ev.end } : {}),
                ...(ev.allDay !== undefined ? { allDay: ev.allDay } : {}),
                ...(ev.location !== undefined ? { location: ev.location } : {}),
                ...(ev.description !== undefined ? { description: ev.description } : {}),
                ...(ev.attendees ? { attendees: ev.attendees } : {}),
                ...(ev.timeZone ? { timeZone: ev.timeZone } : {})
              };
      const res = await mutateEvent(data.connectionId, data.action, params);
      const htmlLink = res?.event?.htmlLink;
      // Settled by its own action while on screen: the done line takes the focus the button had.
      if (mounted.current) requestSettleFocus(turn ? turn.writeKey : localKey);
      if (turn) turn.settle({ status: 'done', at: Date.now(), ...(htmlLink ? { result: { htmlLink } } : {}) });
      else setDone(htmlLink ?? '');
      setStatus('idle');
    } catch (e) {
      // Nothing was written: the card stays live (unless the chat moved on) and Confirm can be tried again.
      if (turn) turn.settle(null);
      setError(whyNot(e));
      setStatus('error');
    } finally {
      if (turn) endArtifactWrite(turn.writeKey);
    }
  };

  if (done !== null) {
    return (
      <SettledArtifactLine
        focusKey={localKey}
        type="calendar_event_draft"
        tone="success"
        text={DONE_TEXT(data)}
        detail={ev.title || undefined}
        link={done && /^https:\/\//i.test(done) ? { href: done, label: 'Open' } : undefined}
      />
    );
  }

  return <SingleView data={data} busy={busy} blocked={blocked} error={error} onConfirm={() => void confirm()} />;
};

/** What the button does, and who hears of it. */
const doesWords = (data: CalendarEventDraftArtifact): string => {
  const { action, event = {}, before, response } = data;
  const there = before ? guestsOf(before) : [];
  const all = new Set([...(event.attendees ?? []), ...there.flatMap((g) => (g.email ? [g.email] : []))].map((a) => a.toLowerCase())).size;
  const people = (n: number) => (n === 1 ? '1 person' : `${n} people`);
  if (action === 'rsvp') {
    const host = before?.organizer?.name || there.find((g) => g.host)?.name;
    const said = response === 'declined' ? 'no' : response === 'tentative' ? 'maybe' : 'yes';
    return host ? `Tell ${host.split(/\s+/)[0]} ${said}` : `Answer with ${said}`;
  }
  if (action === 'delete') return all ? `Delete it and tell ${people(all)}` : 'Delete it';
  if (action === 'update') return all ? `Save changes and tell ${people(all)}` : 'Save changes';
  return event.attendees?.length ? `Create event and invite ${people(event.attendees.length)}` : 'Create event';
};
const ICONS: Record<CalendarAction, IconName> = { create: 'calendar-add', update: 'pencil', delete: 'trash', rsvp: 'calendar-check' };

const SingleView: React.FC<{ data: CalendarEventDraftArtifact; busy: boolean; blocked: 'not_connected' | 'read_only' | null; error?: string; onConfirm(): void }> = ({ data, busy, blocked, error, onConfirm }) => {
  const compact = useCompact();
  const now = useMinute();
  const ways = useWays();
  const { ask, said } = useAskChat();
  const { others, reads } = useOthers(data);
  const { action, before } = data;
  const ev = data.event || {};
  const plan = useMemo(() => draftPlan(action === 'delete' || action === 'rsvp' ? { title: before?.title || ev.title, start: before ? undefined : ev.start, end: before ? undefined : ev.end } : ev, 'draft', before), [action, before, ev]);
  const day = plan ? startOfDay(plan.start) : 0;
  const read = plan ? reads(day) : false;
  const near = useMemo(() => (read ? others : []), [read, others]);
  const all = useMemo(() => (plan ? [...near, plan] : near), [near, plan]);
  const words = useCallback((id: string) => wordsOfPlan(all)(id), [all]);
  const bars = plan && !plan.allDay ? barsWith(near, [plan], day, ways).map((b) => (b.fresh && action === 'delete' ? { ...b, tone: 'no' as const } : b)) : [];
  const around = plan && read ? aroundPlan(plan, near) : null;
  const clash = Boolean(around?.clashes.length) && action !== 'delete' && !(action === 'rsvp' && data.response === 'declined');
  const fit = plan && around ? (action === 'delete' ? (plan.allDay ? '' : `That frees ${timesOf(plan)}.`) : action === 'rsvp' && data.response === 'declined' ? '' : fitWords(plan, around)) : '';
  const minute = plan && day === startOfDay(now) ? minuteOn(now, day) : null;
  const leave = plan ? leavingFor(plan, all, ways) : null;
  const title = plan?.title ?? (ev.title || before?.title || 'This event');
  const when = plan ? `${dayName(plan.start, now, true)}, ${plan.allDay ? 'all day' : timesOf(plan)}` : ev.start || (action === 'create' ? 'No date yet' : null);
  const changes = action === 'update' ? changesOf(ev, before) : [];
  const guests = action === 'create' ? ev.attendees ?? [] : [];
  const press = (
    <Button onClick={onConfirm} loading={busy} disabled={busy || !!blocked} variant={action === 'delete' ? 'destructive' : 'default'}>{busy ? null : <Icon name={ICONS[action] ?? ICONS.create} size={16} />}{doesWords(data)}</Button>
  );
  const line = bars.length && plan ? <CalendarLine bars={bars} range={hoursFor(bars, minute)} minute={minute} words={words} label={`${dayName(day, now, true)}, plan by plan`} names={compact && !clash ? 1 : 2} /> : null;
  const past = plan && plan.end < now && (action === 'create' || (action === 'update' && ev.start)) ? 'This time is already over.' : null;

  if (compact) {
    const change = changes.map((c) => (c.was && c.what === 'Where' ? `${c.was} becomes ${c.now}` : c.what === 'When' ? null : c.what === 'Notes' ? 'New notes' : c.what === 'Name' ? `Now called ${c.now}` : c.now));
    return (
      <Surface tone="plain"><SurfaceBody><Glance>
        <LinkGroup className="grid min-w-0 gap-1">
          <h3 className={cn(WIDGET_TITLE, action === 'delete' && 'line-through decoration-1')} dir="auto">{title}</h3>
          <GlanceMeta items={[when ? <span className="text-[var(--ds-ink)]">{when}</span> : null, changes.some((c) => c.what === 'Where') ? null : plan ? placeOf(plan.ev) : ev.location, leave ? `Leave by ${clock(leave.at)}` : null, guests.length ? `${nameList(guests, 1)} ${guests.length === 1 ? 'is' : 'are'} invited` : null, ...change]} />
          {line ? <div className="mb-0.5 mt-1.5">{line}</div> : null}
          {past ? <Fit warn small>{past}</Fit> : fit ? <Fit warn={clash} small>{fit}</Fit> : null}
          <Blocked why={blocked} />
          <Problem>{error}</Problem>
          <div className="mt-1.5 flex">{press}</div>
        </LinkGroup>
      </Glance></SurfaceBody></Surface>
    );
  }

  const others2 = plan && clash && action !== 'rsvp' ? fitsAt(plan, near, now) : [];
  const dayWords = plan ? new Date(plan.start).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
  return (
    <Surface tone="plain"><SurfaceBody><Glance>
      <LinkGroup className="grid min-w-0 gap-4">
        <div className="grid min-w-0 gap-1">
          <SurfaceTitle><span className={cn(WRAP_TEXT, action === 'delete' && 'line-through decoration-1')} dir="auto">{title}</span></SurfaceTitle>
          <p className={cn('m-0', WIDGET_LEAD)}>{when}{plan && !plan.allDay ? <span className={MUTED}>, {span((plan.end - plan.start) / 60_000)}</span> : null}</p>
        </div>
        {changes.length ? (
          <dl className="cal-changes">
            {changes.map((c) => (
              <div key={c.what} className="cal-change">
                <dt className={WIDGET_LABEL}>{c.what}</dt>
                <dd className={cn('m-0 min-w-0', WIDGET_BODY, WRAP_TEXT)}>
                  {c.was ? <><del className={MUTED} dir="auto">{c.was}</del><br /></> : null}<ins className="font-semibold no-underline" dir="auto">{c.now}</ins>
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
        {line || fit || past ? (
          <div className="grid min-w-0 gap-2">
            {line}
            {past ? <Fit warn>{past}</Fit> : null}
            {fit ? <Fit warn={clash}>{fit}</Fit> : null}
            {others2.length ? (
              <div role="group" aria-label="Free at another time that day" className="flex min-w-0 flex-wrap items-center gap-2">
                <span className={WIDGET_LABEL}>Free that day</span>
                {others2.map((t) => <Button key={t} size="sm" variant="outline" onClick={() => ask(`Put it at ${clock(t)} on ${dayWords} instead.`)}>At {clock(t)} instead</Button>)}
                <span aria-live="polite" className={WIDGET_LABEL}>{said ?? ''}</span>
              </div>
            ) : null}
          </div>
        ) : null}
        {plan && action !== 'delete' ? (
          <div className="grid min-w-0 gap-2 empty:hidden">
            <Place plan={plan} />
            <TheWay plan={plan} plans={all} ways={ways} />
            {guests.length ? <Line icon="people">{nameList(guests, 6)} {guests.length === 1 ? 'gets' : 'get'} an invitation by mail.</Line> : null}
            {action === 'rsvp' && guestsOf(plan.ev).length ? <Line icon="people">{guestWords(plan.ev)}</Line> : null}
            {action === 'create' && ev.description ? <p className={cn('m-0 max-w-[70ch] whitespace-pre-wrap', WIDGET_BODY, WRAP_TEXT)} dir="auto">{ev.description}</p> : null}
          </div>
        ) : null}
        {action === 'delete' && plan?.ev.recurring ? <Fit warn>This plan repeats. Only this one day is deleted.</Fit> : null}
        <Blocked why={blocked} />
        <Problem>{error}</Problem>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {press}
          {action === 'create' && plan ? <Button variant="ghost" onClick={() => ask(`Find another free time near ${dayWords} for that event.`)}>Find another time</Button> : null}
        </div>
        <Source data={data} now={now}>{action === 'delete' ? 'Nothing is deleted before you press.' : action === 'rsvp' ? 'Nothing is sent before you press.' : action === 'update' ? 'Nothing is changed before you press.' : 'Nothing is added before you press.'}</Source>
      </LinkGroup>
    </Glance></SurfaceBody></Surface>
  );
};

export const CalendarEventDraft: React.FC<{ data: CalendarEventDraftArtifact; turn?: ArtifactTurn }> = ({ data, turn }) => {
  if (turn && calendarDraftSettled(data, turn)) return <CalendarSettled data={data} turn={turn} />;
  // Batch create (an itinerary / multiple parsed events) → the "Add all" card.
  if (isBatch(data)) return <BatchEventDraft data={data} turn={turn} />;
  return <SingleEventDraft data={data} turn={turn} />;
};
