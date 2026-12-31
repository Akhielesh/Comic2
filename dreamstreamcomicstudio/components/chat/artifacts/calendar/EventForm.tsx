// A new event, or a change to one. The button says who hears of it: the calendar writes to every guest.
import React, { useMemo, useState } from 'react';
import type { CalendarEventView } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { addressesOf, isAddress } from '../../../../shared/mail/draft';
import { Button, Checkbox, Field, Input } from '../../../ds';
import { STATUS_INK, WIDGET_LABEL_SIZE } from '../../studioDesign';

const two = (n: number): string => String(n).padStart(2, '0');
const dateInput = (d: Date): string => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const timeInput = (d: Date): string => `${two(d.getHours())}:${two(d.getMinutes())}`;
const read = (iso: string | null | undefined, allDay?: boolean): Date | null => {
  if (allDay && iso) return new Date(`${iso.slice(0, 10)}T12:00:00`);
  const t = Date.parse(iso ?? '');
  return Number.isFinite(t) ? new Date(t) : null;
};
const plus = (d: Date, days: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 12);
const zone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return 'UTC';
  }
};

export const EventForm: React.FC<{ initial?: Partial<CalendarEventView>; edit?: boolean; busy: boolean; error?: string; onCancel(): void; onSubmit(params: Record<string, unknown>): void }> = ({ initial, edit, busy, error, onCancel, onSubmit }) => {
  const start0 = useMemo(() => read(initial?.start, initial?.allDay) ?? new Date(Math.ceil((Date.now() + 1) / 3_600_000) * 3_600_000), [initial]);
  const end0 = useMemo(() => read(initial?.end) ?? new Date(start0.getTime() + 3_600_000), [initial, start0]);
  const guests0 = (initial?.attendees ?? []).filter((a) => !a.self && a.email).map((a) => a.email!);
  const own = (initial?.attendees ?? []).filter((a) => a.self && a.email).map((a) => a.email!);
  // A plan over several days keeps its length when only its time changes.
  const nights = Math.max(0, Math.round((new Date(dateInput(end0)).getTime() - new Date(dateInput(start0)).getTime()) / 86_400_000));
  const longer = initial?.allDay ? 0 : Math.max(0, timeInput(end0) > timeInput(start0) ? nights : nights - 1);
  const [title, setTitle] = useState(initial?.title && initial.title !== '(busy)' ? initial.title : '');
  const [allDay, setAllDay] = useState(Boolean(initial?.allDay));
  const [date, setDate] = useState(dateInput(start0));
  const [last, setLast] = useState(initial?.allDay && nights > 1 ? dateInput(plus(end0, -1)) : dateInput(start0));
  const [from, setFrom] = useState(timeInput(start0));
  const [to, setTo] = useState(timeInput(end0));
  const [place, setPlace] = useState(initial?.location ?? '');
  const [guests, setGuests] = useState(guests0.join(', '));
  const people = addressesOf(guests);
  const bad = people.find((p) => !isAddress(p));
  // Until after midnight is the next day, not a mistake.
  const over = !allDay && to <= from;
  const later = longer + (over ? 1 : 0);
  const dayOf = (s: string) => new Date(`${s}T12:00:00`);
  const count = people.length;
  const does = edit ? `Save changes${count ? ` and tell ${count === 1 ? '1 guest' : `${count} guests`}` : ''}` : `Create event${count ? ` and invite ${count === 1 ? '1 person' : `${count} people`}` : ''}`;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || bad || busy || !date) return;
    onSubmit({
      title: title.trim(),
      start: allDay ? date : `${date}T${from}:00`,
      // The calendar takes the day after the last one as the end of a whole day.
      end: allDay ? dateInput(plus(dayOf(last > date ? last : date), 1)) : `${dateInput(plus(dayOf(date), later))}T${to}:00`,
      allDay,
      location: place.trim() || (edit ? '' : undefined),
      // The guest list goes along only when it was changed, so nobody's answer is asked for again.
      ...(edit && guests.trim() === guests0.join(', ') ? {} : { attendees: [...(edit ? own : []), ...people] }),
      timeZone: zone()
    });
  };

  return (
    <form onSubmit={submit} className="grid min-w-0 max-w-xl gap-3 py-1">
      <Field label="What" hideLabel><Input placeholder="Event title" value={title} autoFocus maxLength={200} onChange={(e) => setTitle(e.target.value)} /></Field>
      <div className="flex min-w-0 flex-wrap items-end gap-x-3 gap-y-2">
        <Field label={allDay ? 'First day' : 'Day'} className="min-w-36 flex-1"><Input type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        {allDay ? (
          <Field label="Last day" className="min-w-36 flex-1"><Input type="date" min={date} value={last > date ? last : date} onChange={(e) => setLast(e.target.value)} /></Field>
        ) : (
          <>
            <Field label="From" className="min-w-28 flex-1"><Input type="time" required value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field label={later === 0 ? 'To' : later === 1 ? 'To, the next day' : `To, ${later} days later`} className="min-w-28 flex-1"><Input type="time" required value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          </>
        )}
      </div>
      <Checkbox checked={allDay} onCheckedChange={(v) => setAllDay(v === true)} label="All day" />
      <Field label="Where"><Input value={place} maxLength={300} onChange={(e) => setPlace(e.target.value)} /></Field>
      <Field label="Guests" description="Mail addresses, with commas between them. The calendar writes to each of them." error={bad ? `“${bad.slice(0, 60)}” is not a whole address.` : undefined}>
        <Input value={guests} inputMode="email" onChange={(e) => setGuests(e.target.value)} />
      </Field>
      {error ? <p role="alert" className={cn('m-0', WIDGET_LABEL_SIZE, STATUS_INK.error)}>{error}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" loading={busy} disabled={!title.trim() || Boolean(bad)}>{does}</Button>
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
};
