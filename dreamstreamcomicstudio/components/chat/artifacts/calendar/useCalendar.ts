// The calendar behind the card: what the answer brought, the days read since, and what was just saved here. A save counts
// at once: a read that fails or is a moment behind must not offer the same time again.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CalendarAgendaArtifact, CalendarEventView } from '../../../../apiTypes';
import { fetchAgenda, mutateEvent, type CalendarAction, type MutateResult } from '../../../../services/calendarApi';
import { addDays, startOfDay } from './model';
import { whyNot } from './why';

/** The most events one read returns (the server's cap). */
const PAGE = 50;
const ms = (iso?: string | null): number => Date.parse(iso ?? '');
const inOrder = (events: readonly CalendarEventView[] | undefined): CalendarEventView[] => (events ?? []).filter((e) => e?.id).slice().sort((a, b) => (ms(a.start) || 0) - (ms(b.start) || 0));

/** The event a save left on the calendar, from what the calendar answered and, where it said nothing, what was sent. */
const savedEvent = (params: Record<string, unknown>, result: MutateResult | undefined, before?: CalendarEventView): CalendarEventView => {
  const text = (k: string) => (typeof params[k] === 'string' ? (params[k] as string) : undefined);
  const said = Object.fromEntries(Object.entries(result?.event ?? {}).filter(([, v]) => v !== undefined && v !== null)) as Partial<CalendarEventView>;
  const start = text('start');
  return {
    ...before,
    title: text('title') ?? before?.title ?? 'Event',
    start: start ?? before?.start,
    end: text('end') ?? before?.end,
    allDay: typeof params.allDay === 'boolean' ? params.allDay : before?.allDay,
    location: text('location') ?? before?.location,
    ...said,
    id: said.id ?? result?.eventId ?? before?.id ?? `saved:${start}`
  } as CalendarEventView;
};

type Known = [number, number];
/** The days a read covers. A full page may hide later events, so it only speaks for the days up to its last one. */
const covered = (events: readonly CalendarEventView[], from: number, to: number): Known => [startOfDay(from), events.length >= PAGE ? Math.min(to, startOfDay(ms(events[events.length - 1]?.start) || to)) : to];

export interface CalendarState {
  events: CalendarEventView[];
  /** True when this day was read, so an empty day is a free day. */
  isKnown(day: number): boolean;
  /** The end of what is known without a gap from now (ms). */
  knownTo: number;
  /** Reads these days when they were not read yet. */
  need(from: number, to: number): void;
  reading: 'idle' | 'reading' | 'failed';
  busy: boolean;
  error?: string;
  clearError(): void;
  save(action: CalendarAction, params: Record<string, unknown>): Promise<boolean>;
}

export const useCalendar = (data: CalendarAgendaArtifact, now: number): CalendarState => {
  const [events, setEvents] = useState<CalendarEventView[]>(() => inOrder(data.events));
  const eventsNow = useRef(events);
  eventsNow.current = events;
  const [known, setKnown] = useState<Known[]>(() => {
    const list = inOrder(data.events);
    const from = ms(data.window?.timeMin);
    const to = ms(data.window?.timeMax);
    if (Number.isFinite(from) && Number.isFinite(to)) return [covered(list, from, to)];
    // An older card does not say what was read: today and the two weeks after it, as the tool always did.
    return [[Math.min(startOfDay(now), startOfDay(ms(list[0]?.start) || now)), addDays(startOfDay(now), 14)]];
  });
  const [reading, setReading] = useState<CalendarState['reading']>('idle');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const asked = useRef(new Set<string>());

  const unread = useRef(new Map<string, CalendarEventView>());
  const take = useCallback((list: CalendarEventView[] | undefined) => {
    const read = inOrder(list);
    for (const e of read) unread.current.delete(e.id);
    setEvents(unread.current.size ? inOrder([...read, ...unread.current.values()]) : read);
  }, []);

  // A refresh hands this card a new answer: show it.
  const given = useMemo(() => JSON.stringify(data.events ?? []), [data.events]);
  const shown = useRef(given);
  useEffect(() => {
    if (shown.current === given) return;
    shown.current = given;
    take(data.events);
  }, [given, data.events, take]);

  const need = useCallback((from: number, to: number) => {
    if (!data.connectionId || data.query || known.some(([a, b]) => a <= from && b >= to)) return;
    const key = `${from}:${to}`;
    if (asked.current.has(key)) return;
    asked.current.add(key);
    setReading('reading');
    fetchAgenda(data.connectionId, { max: PAGE, timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString() }).then(
      (r) => {
        const fresh = inOrder(r.events);
        const ids = new Set(fresh.map((e) => e.id));
        setEvents((list) => inOrder([...list.filter((e) => !ids.has(e.id)), ...fresh]));
        setKnown((k) => [...k, covered(fresh, from, to)]);
        setReading('idle');
      },
      () => {
        asked.current.delete(key);
        setReading('failed');
      }
    );
  }, [data.connectionId, data.query, known]);

  const reload = useCallback(async () => {
    if (!data.connectionId) return;
    try {
      const r = await fetchAgenda(data.connectionId, {
        max: PAGE,
        ...(data.window?.timeMin ? { timeMin: data.window.timeMin } : {}),
        ...(data.window?.timeMax ? { timeMax: data.window.timeMax } : { days: 45 })
      });
      take(r.events);
    } catch {
      /* the last good list stays */
    }
  }, [data.connectionId, data.window?.timeMin, data.window?.timeMax, take]);

  const save = useCallback(async (action: CalendarAction, params: Record<string, unknown>): Promise<boolean> => {
    if (!data.connectionId) {
      setError('Your calendar is not connected.');
      return false;
    }
    setBusy(true);
    setError(undefined);
    try {
      const result = await mutateEvent(data.connectionId, action, params);
      if (action === 'delete') {
        unread.current.delete(String(params.eventId));
        setEvents((list) => list.filter((e) => e.id !== params.eventId));
      } else if (action === 'rsvp') {
        setEvents((list) => list.map((e) => (e.id === params.eventId ? { ...e, responseStatus: String(params.response) } : e)));
      } else {
        const saved = savedEvent(params, result, eventsNow.current.find((e) => e.id === params.eventId));
        unread.current.set(saved.id, saved);
        setEvents((list) => inOrder([...list.filter((e) => e.id !== saved.id), saved]));
      }
      await reload();
      return true;
    } catch (e) {
      setError(whyNot(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, [data.connectionId, reload]);

  const isKnown = useCallback((day: number) => known.some(([a, b]) => a <= day && b > day), [known]);
  const knownTo = useMemo(() => [...known].sort((a, b) => a[0] - b[0]).reduce((to, [a, b]) => (a <= to ? Math.max(to, b) : to), startOfDay(now)), [known, now]);
  return { events, isKnown, knownTo, need, reading, busy, error, clearError: () => setError(undefined), save };
};
