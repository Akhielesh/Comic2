// A trip from the person's own bookings and plans: what is next, day by day, what to pack, what is left to spend.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BedDouble, Camera, Circle, Copy, Luggage, Plane, Settings2, TrainFront, Utensils } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { Button } from '../../../ds';
import { CLIP_TEXT, HEADING, INK, MUTED, TRANSITION, WRAP_TEXT } from '../../studioDesign';
import { STOP_KINDS, type PackItem, type StopKind, type TripData, type TripStop } from '../../../../shared/board/data/types';
import { clock, dayWords, daysBetween, isDay, relativeDay, shortDay, weekdayName } from '../../../../shared/board/data/dates';
import { money, parseAmount } from '../../../../shared/board/data/money';
import { EXPENSE_KINDS, bySchedule, expenseKind, nextBooking, nextStop, packGroup, packingStarter, parseQuickExpense, parseQuickStop, parseQuickTrip, stayOn, stopsOn, tripDay, tripDays, tripGaps, tripLength, tripMoney, tripPhase } from '../../../../shared/board/data/trip';
import { newRowId } from '../../../../services/board/datasets';
import { BASIS_WORDS } from '../../trip/format';
import { toast } from '../accountToast';
import type { PersonalTileProps } from '../slots';
import { AddBar, EditableRow, Figure, FormButton, HeadWithAdd, MONEY_MARKS, Meter, Quiet, RowForm, Swatch, TickRow, TileCard, TileEmpty, TileHead, TileLoading, TileScroll, TileSmall, hhmm, isTall, markOf, usePersonalData, type AddSpec, type FormField, type FormValues, type PersonalData } from './parts';

type Trip = PersonalData<'trip'> & { data: TripData };

const ICON: Record<StopKind, React.FC<{ className?: string }>> = { flight: Plane, train: TrainFront, stay: BedDouble, food: Utensils, see: Camera, other: Circle };
const KIND_WORDS: Record<StopKind, string> = { flight: 'Flight', train: 'Train, tram or bus', stay: 'Place to stay', food: 'Food', see: 'Something to see', other: 'Other' };
const StopIcon: React.FC<{ kind: StopKind; className?: string }> = ({ kind, className }) => {
  const I = ICON[kind];
  return <I aria-hidden="true" className={cn('size-3.5 shrink-0', MUTED, className)} />;
};

// ------------------------------------------------------------------- adds ------

const stopAdd = (t: PersonalData<'trip'>, day?: string): AddSpec => ({
  label: 'Add a stop', placeholder: t.data?.start ? 'Fri 14:00 castle tour' : '14 Mar 14:00 castle tour', hint: 'Add a name, and a day and time if you have them', onMany: t.openImport,
  preview: (text) => {
    const s = t.data && parseQuickStop(text, { today: t.today, trip: t.data, day });
    return s && `${relativeDay(s.date, t.today)}${s.time ? `, ${clock(s.time)}` : ''}`;
  },
  add: (text) => {
    const s = t.data && parseQuickStop(text, { today: t.today, trip: t.data, day });
    if (s) t.edit((d) => ({ ...d, stops: [...d.stops, { id: newRowId('s'), ...s }].sort(bySchedule) }), `Added ${s.title}`, { say: `Added ${s.title}, ${dayWords(s.date, t.today)}` });
  }
});
const spendAdd = (t: Trip): AddSpec => ({
  label: 'Add spending', placeholder: '18.50 dinner', hint: 'Start with an amount, like 18.50 dinner',
  preview: (text) => { const e = parseQuickExpense(text, t.today); return e && `${e.kind} ${money(e.amount, t.data.homeCurrency)}`; },
  add: (text) => {
    const e = parseQuickExpense(text, t.today);
    if (e) t.edit((d) => ({ ...d, expenses: [{ id: newRowId('e'), ...e }, ...d.expenses] }), `Added ${e.label}`, { say: `Added ${e.label}` });
  }
});
const packAdd = (t: Trip): AddSpec => ({
  label: 'Add something to pack', placeholder: 'Rain jacket', hint: 'Type what to pack', onMany: t.openImport,
  preview: (text) => packGroup(text),
  add: (text) => t.edit((d) => ({ ...d, packing: [...d.packing, { id: newRowId('p'), text: text.trim().slice(0, 120), group: packGroup(text), done: false }] }), `Added ${text.trim()}`)
});
const tripAdd = (t: PersonalData<'trip'>): AddSpec => ({
  label: 'Start a trip', placeholder: 'Lisbon 9 to 14 Jan', hint: 'Say where and when, like Lisbon 9 to 14 Jan', onMany: t.openImport,
  preview: (text) => { const p = parseQuickTrip(text, t.today); return p && `${shortDay(p.start)} to ${shortDay(p.end)}`; },
  add: (text) => { const p = parseQuickTrip(text, t.today); if (p) t.edit((d) => ({ ...d, ...p }), `Started ${p.destination}`, { title: p.destination }); }
});

// ------------------------------------------------------------------ forms ------

const STOP_FIELDS: readonly FormField[] = [
  { key: 'title', label: 'What' }, { key: 'date', label: 'Day', type: 'date', half: true }, { key: 'time', label: 'Time', type: 'time', half: true, optional: true },
  { key: 'kind', label: 'Kind', type: 'select', options: STOP_KINDS.map((k) => ({ value: k, label: KIND_WORDS[k] })), half: true }, { key: 'endDate', label: 'Until', type: 'date', half: true, optional: true },
  { key: 'place', label: 'Where', optional: true, half: true }, { key: 'ref', label: 'Booking code', optional: true, half: true }, { key: 'cost', label: 'Cost', type: 'money', optional: true }
];
const StopForm: React.FC<{ t: Trip; stop: TripStop; close: () => void }> = ({ t, stop, close }) => {
  const save = (v: FormValues) => t.edit((d) => ({
    ...d, stops: d.stops.map((s): TripStop => {
      if (s.id !== stop.id) return s;
      const cost = parseAmount(v.cost);
      return { ...s, title: v.title.trim(), date: v.date, kind: v.kind as StopKind, time: v.time || undefined, endDate: v.endDate && v.endDate > v.date ? v.endDate : undefined, place: v.place.trim() || undefined, ref: v.ref.trim() || undefined, ...(s.toBook && v.ref.trim() ? { toBook: false } : {}), cost: cost ?? undefined, currency: cost === null ? undefined : (s.currency ?? d.homeCurrency) };
    }).sort(bySchedule)
  }), `Changed ${stop.title}`, { say: 'Saved' });
  return (
    <RowForm fields={STOP_FIELDS} onDone={close} onSave={save}
      check={(v) => (v.endDate && v.endDate < v.date ? 'It ends before it starts' : null)}
      values={{ title: stop.title, date: stop.date, time: stop.time ?? '', kind: stop.kind, endDate: stop.endDate ?? '', place: stop.place ?? '', ref: stop.ref ?? '', cost: stop.cost === undefined ? '' : String(stop.cost) }}
      onRemove={() => t.edit((d) => ({ ...d, stops: d.stops.filter((s) => s.id !== stop.id) }), `Removed ${stop.title}`, { say: `Removed ${stop.title}` })} />
  );
};
const TripSettings: React.FC<{ t: Trip }> = ({ t }) => (
  <FormButton label="Trip details" icon={<Settings2 />} form={(close) => (
    <RowForm onDone={close} check={(v) => (v.end < v.start ? 'The trip ends before it starts' : null)}
      fields={[{ key: 'destination', label: 'Where' }, { key: 'start', label: 'From', type: 'date', half: true }, { key: 'end', label: 'To', type: 'date', half: true }, { key: 'budget', label: `Budget in ${t.data.homeCurrency}`, type: 'money', optional: true, half: true }, { key: 'homeCurrency', label: 'Currency', half: true }]}
      values={{ destination: t.data.destination, start: t.data.start, end: t.data.end, budget: t.data.budget === undefined ? '' : String(t.data.budget), homeCurrency: t.data.homeCurrency }}
      onSave={(v) => t.edit((d) => ({ ...d, destination: v.destination.trim(), start: v.start, end: v.end, budget: parseAmount(v.budget) ?? undefined, homeCurrency: /^[A-Za-z]{3}$/.test(v.homeCurrency.trim()) ? v.homeCurrency.trim().toUpperCase() : d.homeCurrency }), 'Changed the trip', { say: 'Saved', title: v.destination.trim() })} />
  )} />
);

const copyRef = (ref: string) => {
  const code = ref.split(',')[0].trim();
  void navigator.clipboard?.writeText(code).then(() => toast({ title: `Copied ${code}`, duration: 2500 })).catch(() => toast({ title: `The code is ${code}`, tone: 'attention' }));
};

// ------------------------------------------------------------------- rows ------

/** Chosen on a trip board. It is a booking to make, not one that was made. */
const NOT_BOOKED = 'Not booked yet';

const StopRow: React.FC<{ t: Trip; stop: TripStop; past?: boolean; next?: boolean }> = ({ t, stop, past, next }) => (
  <EditableRow label={`${stop.title}, ${relativeDay(stop.date, t.today)}${stop.time ? ` at ${clock(stop.time)}` : ''}. Edit`} className="flex items-start gap-2 py-1 text-[13px] leading-5" form={(close) => <StopForm t={t} stop={stop} close={close} />}>
    <span className={cn('w-[4.25rem] shrink-0 text-[12px] tabular-nums', next ? cn(INK, 'font-medium') : MUTED)}>{stop.time ? clock(stop.time) : ''}</span>
    <StopIcon kind={stop.kind} className="mt-[3px]" />
    <span className="min-w-0 flex-1">
      <span className={cn(WRAP_TEXT, 'line-clamp-2', past ? MUTED : INK, next && 'font-medium')}>{stop.title}</span>
      {(stop.place && !stop.title.includes(stop.place) || stop.ref || stop.toBook) && <span className={cn(MUTED, 'line-clamp-1 text-[12px] leading-4')}>{[stop.toBook && NOT_BOOKED, !stop.title.includes(stop.place ?? '\u0000') && stop.place, stop.ref].filter(Boolean).join(' \u00b7 ')}</span>}
    </span>
  </EditableRow>
);

// ------------------------------------------------------------------ today ------

const lead = (t: Trip): { big: string; line: string } => {
  const { data: d, today } = t;
  const phase = tripPhase(d, today);
  if (phase === 'before') { const n = daysBetween(today, d.start); return { big: n === 1 ? 'Tomorrow' : `${n} days`, line: `until ${d.destination || 'you leave'}, ${shortDay(d.start)}` }; }
  if (phase === 'during') return { big: `Day ${tripDay(d, today)}`, line: `of ${tripLength(d)} in ${d.destination || 'your trip'}` };
  if (phase === 'after') return { big: 'Home again', line: `${d.destination} ended ${shortDay(d.end)}` };
  return { big: d.destination || 'Your trip', line: 'No dates yet' };
};

const Today: React.FC<{ t: Trip }> = ({ t }) => {
  const { data: d, today } = t;
  const time = hhmm(t.now);
  const { big, line } = lead(t);
  const phase = tripPhase(d, today);
  const next = nextStop(d, today, time);
  const booking = nextBooking(d, today, time);
  const stay = stayOn(d, today);
  const gaps = useMemo(() => tripGaps(d), [d]);
  const [earlier, setEarlier] = useState(false);
  const toPack = d.packing.filter((p) => !p.done).length;
  if (t.size === 's') return <TileSmall unsaved={t.unsaved} label="Trip" over={d.destination} says={phase === 'during' && !!next} figure={big} line={next && phase === 'during' ? `Next: ${next.title}${next.time ? `, ${clock(next.time)}` : ''}` : line} />;
  const upNext = next ?? booking;
  if (!isTall(t.size)) {
    return (
      <TileCard label={`Trip to ${d.destination}`} unsaved={t.unsaved}>
        <HeadWithAdd says={!!d.destination} title={d.destination || 'Your trip'} meta={phase === 'during' ? `Day ${tripDay(d, today)} of ${tripLength(d)}` : `${shortDay(d.start)} to ${shortDay(d.end)}`} add={stopAdd(t)} />
        <div className="flex min-h-0 flex-1 flex-col px-3.5 pb-3">
          {upNext ? (
            <>
              <span className={cn(HEADING, TWO, 'text-lg leading-6')}>{upNext.title}</span>
              <Quiet className="truncate">{[`${relativeDay(upNext.date, today)}${upNext.time ? `, ${clock(upNext.time)}` : ''}`, upNext.place, upNext.ref].filter(Boolean).join(' \u00b7 ')}</Quiet>
            </>
          ) : <><Figure>{big}</Figure><Quiet>{line}</Quiet></>}
        </div>
      </TileCard>
    );
  }
  const list = phase === 'during' ? stopsOn(d, today) : d.stops.filter((s) => s.date >= today).slice(0, 4);
  // What is behind them folds away, so the next thing is always in view.
  const behind = phase === 'during' ? list.filter((s) => s.time && s.time < time && s.id !== next?.id) : [];
  const shown = earlier ? list : list.filter((s) => !behind.includes(s));
  const toBook = d.stops.filter((s) => s.toBook).length;
  const left: string[] = phase === 'before' ? [
    toBook > 0 && `${toBook} still to book`,
    gaps.nights.length > 0 && `No place to stay on ${gaps.nights.slice(0, 2).map((x) => shortDay(x)).join(' and ')}${gaps.nights.length > 2 ? ` and ${gaps.nights.length - 2} more ${gaps.nights.length === 3 ? 'night' : 'nights'}` : ''}`,
    gaps.emptyDays.length > 0 && `${gaps.emptyDays.length} ${gaps.emptyDays.length === 1 ? 'day has' : 'days have'} nothing planned`,
    toPack > 0 && `${toPack} ${toPack === 1 ? 'thing' : 'things'} left to pack`
  ].filter((x): x is string => !!x) : [];
  return (
    <TileCard label={`Trip to ${d.destination}`} unsaved={t.unsaved}>
      <TileHead says={!!d.destination} title={d.destination || 'Your trip'} meta={d.start ? `${shortDay(d.start)} to ${shortDay(d.end)}` : undefined}><TripSettings t={t} /></TileHead>
      <TileScroll className="flex flex-col gap-2.5">
        <div className="flex items-baseline gap-2"><Figure>{big}</Figure><Quiet>{line}</Quiet></div>
        {phase === 'during' && stay && (
          <div className="flex items-center gap-2 text-[13px] leading-5">
            <StopIcon kind="stay" /><span className={cn(INK, CLIP_TEXT)}>Tonight: {stay.title}</span>
            {stay.ref && <button type="button" onClick={() => copyRef(stay.ref!)} className={cn(MUTED, 'ml-auto inline-flex shrink-0 items-center gap-1 text-[12px] hover:text-[var(--ds-ink)] coarse:min-h-11')}><Copy aria-hidden="true" className="size-3" />{stay.ref.split(',')[0]}</button>}
          </div>
        )}
        {list.length > 0 ? (
          <div>
            <div className="flex items-center justify-between gap-2">
              <Quiet>{phase === 'during' ? 'Today' : 'First up'}</Quiet>
              {behind.length > 0 && <button type="button" aria-expanded={earlier} onClick={() => setEarlier(!earlier)} className={cn(MUTED, TRANSITION, 'text-[12px] leading-5 hover:text-[var(--ds-ink)] coarse:min-h-11')}>{earlier ? 'Hide earlier' : `${behind.length} earlier`}</button>}
            </div>
            <ul className="m-0 list-none p-0">
              {shown.map((s) => <li key={s.id}>{phase !== 'during' && <Quiet className="block pt-0.5">{relativeDay(s.date, today)}</Quiet>}<StopRow t={t} stop={s} next={s.id === next?.id && phase === 'during'} past={behind.includes(s)} /></li>)}
              {!shown.length && <li><Quiet className="block py-1">That was the last thing planned for today.</Quiet></li>}
            </ul>
          </div>
        ) : <Quiet>{phase === 'after' ? `${d.stops.length} stops and ${money(tripMoney(d, today).spent, d.homeCurrency)} spent.` : 'Nothing planned for today. Add something below, or enjoy the free day.'}</Quiet>}
        {left.length > 0 && <ul className="m-0 flex list-none flex-col gap-1 p-0">{left.map((x) => <li key={x} className={cn(MUTED, 'flex gap-2 text-[12px] leading-4')}><Circle aria-hidden="true" className="mt-0.5 size-2.5 shrink-0" />{x}</li>)}</ul>}
      </TileScroll>
      <AddBar spec={stopAdd(t, phase === 'during' ? today : undefined)} onImport={() => t.openImport()} importLabel="Paste a booking or a plan" />
    </TileCard>
  );
};
const TWO = 'line-clamp-2 min-w-0 [overflow-wrap:anywhere]';

// --------------------------------------------------------------- timeline ------

const Timeline: React.FC<{ t: Trip }> = ({ t }) => {
  const { data: d, today } = t;
  const days = useMemo(() => tripDays(d), [d]);
  const box = useRef<HTMLDivElement>(null);
  const now = useRef<HTMLLIElement>(null);
  const time = hhmm(t.now);
  const next = nextStop(d, today, time);
  // Open on today, not on the day they left home.
  useEffect(() => { if (box.current && now.current) { box.current.scrollTop = now.current.offsetTop; box.current.scrollLeft = now.current.offsetLeft - 14; } }, [days.length]);
  if (!isTall(t.size)) return <Today t={t} />;
  const wide = t.size === 'xl';
  return (
    <TileCard label={`${d.destination}, day by day`} unsaved={t.unsaved}>
      <TileHead says={!!d.destination} title={d.destination || 'Your trip'} meta={d.start ? `${tripLength(d)} days from ${shortDay(d.start)}` : undefined}><TripSettings t={t} /></TileHead>
      <div ref={box} role="region" aria-label="Days" tabIndex={0} className="relative min-h-0 flex-1 overflow-auto px-3.5 pb-3 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ds-ring)]">
        <ol className={cn('m-0 list-none p-0', wide && '[@container(min-width:44rem)]:grid [@container(min-width:44rem)]:auto-cols-[minmax(15rem,1fr)] [@container(min-width:44rem)]:grid-flow-col [@container(min-width:44rem)]:gap-5')}>
          {days.map((x) => {
            const stops = x.stops.filter((s) => s.kind !== 'stay' || s.date === x.day);
            return (
              <li key={x.day} ref={x.day === today ? now : undefined} className="min-w-0 pt-2 first:pt-0">
                <div className={cn('flex items-baseline gap-2 border-b border-[var(--ds-hairline)] pb-0.5 text-[12px] leading-5')}>
                  <span className={cn(INK, 'font-medium')}>{x.day === today ? 'Today' : `${weekdayName(x.day)} ${shortDay(x.day)}`}</span>
                  {x.inside && <span className={MUTED}>Day {tripDay(d, x.day)}</span>}
                  {x.stay && x.stay.date !== x.day && <span className={cn(MUTED, CLIP_TEXT, 'ml-auto')}>{x.stay.title}</span>}
                </div>
                {stops.length ? <ul className="m-0 list-none p-0">{stops.map((s) => <li key={s.id}><StopRow t={t} stop={s} next={s.id === next?.id} past={x.day < today} /></li>)}</ul> : <Quiet className="block py-1.5">Nothing planned</Quiet>}
              </li>
            );
          })}
        </ol>
      </div>
      <AddBar spec={stopAdd(t)} onImport={() => t.openImport()} importLabel="Paste a booking or a plan" />
    </TileCard>
  );
};

// --------------------------------------------------------------- bookings ------

const Bookings: React.FC<{ t: Trip }> = ({ t }) => {
  const { data: d, today } = t;
  const all = useMemo(() => d.stops.filter((s) => s.ref || s.toBook || s.kind === 'flight' || s.kind === 'stay').sort(bySchedule), [d.stops]);
  const open = all.filter((s) => s.toBook);
  const booked = (s: TripStop) => t.edit((x) => ({ ...x, stops: x.stops.map((i) => (i.id === s.id ? { ...i, toBook: false } : i)) }), `Booked ${s.title}`, { say: `Marked as booked: ${s.title}` });
  const ahead = all.filter((s) => (s.endDate ?? s.date) >= today);
  // On the short tile what still has to be booked comes first: that is the part that can go wrong.
  const list = isTall(t.size) ? all : [...(ahead.length ? ahead : all)].sort((a, b) => Number(!!b.toBook) - Number(!!a.toBook)).slice(0, 3);
  const first = nextBooking(d, today, hhmm(t.now));
  if (t.size === 's' && open.length) return <TileSmall unsaved={t.unsaved} label="Bookings" over="Still to book" figure={String(open.length)} line={open[0].title} />;
  if (t.size === 's') return <TileSmall unsaved={t.unsaved} label="Next booking" over="Next booking" figure={first?.ref?.split(',')[0] ?? first?.title ?? 'None'} line={first ? `${first.ref ? `${first.title}, ` : ''}${first.ref ? dayWords(first.date, today) : relativeDay(first.date, today)}` : 'Paste a booking email to add one'} />;
  return (
    <TileCard label="Bookings" unsaved={t.unsaved}>
      <HeadWithAdd title="Bookings" meta={open.length ? `${open.length} of ${all.length} still to book` : all.length ? `${all.length}` : undefined} add={isTall(t.size) ? undefined : stopAdd(t)} />
      <TileScroll className={isTall(t.size) ? '' : 'pb-1.5'}>
        {!list.length && <Quiet className="block leading-5">Paste a booking email and the dates, times and codes are picked out.</Quiet>}
        <ul className="m-0 list-none p-0">
          {list.map((s) => (
            <li key={s.id} className="flex min-w-0 items-center gap-1">
              <EditableRow label={`${s.title}, ${relativeDay(s.date, today)}. Edit`} className="flex items-center gap-2 py-0.5 text-[13px]" form={(close) => <StopForm t={t} stop={s} close={close} />}>
                <StopIcon kind={s.kind} />
                <span className={cn('min-w-0 flex-1', !isTall(t.size) && 'flex items-baseline gap-2 py-1')}>
                  <span className={cn(INK, 'truncate leading-[18px]', isTall(t.size) && 'block')}>{s.title}</span>
                  <span className={cn(MUTED, 'text-[12px] leading-4', isTall(t.size) ? cn('block', WRAP_TEXT) : 'shrink-0 truncate')}>{relativeDay(s.date, today)}{s.time ? `, ${clock(s.time)}` : ''}{isTall(t.size) && s.endDate && s.kind === 'stay' ? ` to ${shortDay(s.endDate)}` : ''}{s.toBook ? `. ${NOT_BOOKED}` : ''}</span>
                </span>
              </EditableRow>
              {s.toBook && isTall(t.size) && <Button size="sm" variant="ghost" className="shrink-0 px-2 text-[12px]" aria-label={`Mark as booked: ${s.title}`} onClick={() => booked(s)}>Mark as booked</Button>}
              {s.ref && <Button size="sm" variant="ghost" className="shrink-0 px-2 font-mono text-[12px]" aria-label={`Copy ${s.ref.split(',')[0]}`} onClick={() => copyRef(s.ref!)}><Copy />{s.ref.split(',')[0]}</Button>}
            </li>
          ))}
        </ul>
      </TileScroll>
      {isTall(t.size) && <AddBar spec={stopAdd(t)} onImport={() => t.openImport()} importLabel="Paste a booking" />}
    </TileCard>
  );
};

// ---------------------------------------------------------------- packing ------

const Packing: React.FC<{ t: Trip }> = ({ t }) => {
  const { data: d } = t;
  const left = d.packing.filter((p) => !p.done).length;
  const share = d.packing.length ? (d.packing.length - left) / d.packing.length : 0;
  const set = (p: PackItem, done: boolean) => t.edit((x) => ({ ...x, packing: x.packing.map((i) => (i.id === p.id ? { ...i, done } : i)) }), `${done ? 'Packed' : 'Unpacked'} ${p.text}`);
  const drop = (p: PackItem) => t.edit((x) => ({ ...x, packing: x.packing.filter((i) => i.id !== p.id) }), `Removed ${p.text}`, { say: `Removed ${p.text}` });
  const starter = () => t.edit((x) => ({ ...x, packing: [...x.packing, ...packingStarter(x).map((p) => ({ id: newRowId('p'), done: false, ...p }))] }), 'Added a starting list', { say: 'Added a starting list' });
  const count = !d.packing.length ? 'No list yet' : left ? `${left} left` : 'All packed';
  if (t.size === 's') return <TileSmall unsaved={t.unsaved} label="Packing" over="Packing" figure={d.packing.length ? (left ? String(left) : 'Done') : 'No list'} line={left ? 'left to pack' : 'Everything is in the bag'}>{d.packing.length > 0 && <Meter share={share} mark={MONEY_MARKS[1]} label={`${Math.round(share * 100)}% packed`} />}</TileSmall>;
  const groups = [...new Set(d.packing.map((p) => p.group))];
  // The short tile shows what is still out; ticking one brings up the next.
  const short = [...d.packing].sort((a, b) => Number(a.done) - Number(b.done)).slice(0, 6);
  return (
    <TileCard label="Packing" unsaved={t.unsaved}>
      <HeadWithAdd title="Packing" meta={count} add={isTall(t.size) ? undefined : packAdd(t)} />
      <TileScroll className={isTall(t.size) ? '' : 'pb-1'}>
        {!d.packing.length && (
          <div className="flex flex-col items-start gap-2"><Quiet className="leading-5">Start from a short list for {tripLength(d) || 'a few'} days, then make it yours.</Quiet><Button size="sm" variant="outline" onClick={starter}>Add a starting list</Button></div>
        )}
        {isTall(t.size) ? groups.map((g) => (
          <section key={g} aria-label={g} className="pt-1.5 first:pt-0">
            <Quiet className="block font-medium">{g}</Quiet>
            <ul className="m-0 grid list-none gap-x-4 p-0 [@container(min-width:28rem)]:grid-cols-2">{d.packing.filter((p) => p.group === g).map((p) => <TickRow key={p.id} on={p.done} text={p.text} onChange={(on) => set(p, on)} onRemove={() => drop(p)} />)}</ul>
          </section>
        )) : <ul className="m-0 grid list-none grid-cols-2 gap-x-4 p-0">{short.map((p) => <TickRow key={p.id} on={p.done} text={p.text} onChange={(on) => set(p, on)} />)}</ul>}
      </TileScroll>
      {isTall(t.size) && <AddBar spec={packAdd(t)} onImport={() => t.openImport()} importLabel="Paste a packing list" />}
    </TileCard>
  );
};

// ----------------------------------------------------------------- budget ------

const Budget: React.FC<{ t: Trip }> = ({ t }) => {
  const { data: d, today } = t;
  const m = useMemo(() => tripMoney(d, today), [d, today]);
  const cur = d.homeCurrency;
  const used = m.spent + m.booked;
  const head = m.left === undefined ? money(used, cur, { whole: true }) : money(Math.abs(m.left), cur, { whole: true });
  const line = m.left === undefined ? 'spent and booked' : `${m.left < 0 ? 'over' : 'left of'} ${money(d.budget!, cur, { whole: true })}`;
  const meter = d.budget ? <Meter share={used / d.budget} label={`${Math.round((used / d.budget) * 100)}% of the budget used`} /> : null;
  if (t.size === 's') return <TileSmall unsaved={t.unsaved} label="Trip budget" over="Budget" figure={head} line={line}>{meter}</TileSmall>;
  // Estimates from a trip board. They are never counted as spent or booked.
  const planned = d.planned ?? [];
  const inOne = planned.length > 0 && planned.every((p) => p.currency === planned[0].currency);
  const range = (low: number, high: number, currency: string) => (low === high ? money(low, currency, { whole: true }) : `${money(low, currency, { whole: true })} to ${money(high, currency, { whole: true })}`);
  const plan = inOne ? range(planned.reduce((n, p) => n + p.low, 0), planned.reduce((n, p) => n + p.high, 0), planned[0].currency) : '';
  const other = m.other.map((o) => money(o.total, o.currency)).join(' and ');
  const facts = used === 0 && plan ? [`The plan should cost ${plan}`] : [`${money(m.spent, cur, { whole: true })} spent`, `${money(m.booked, cur, { whole: true })} booked`, m.perDayLeft ? `${money(m.perDayLeft, cur, { whole: true })} for each day left` : '', other ? `${other} booked in another currency` : ''].filter(Boolean);
  // The short tile has room for four lines: past that the last one is the sum of the rest, so the lines add up.
  const rest = !isTall(t.size) && m.byKind.length > 4 ? m.byKind.slice(3) : [];
  const kinds = rest.length ? [...m.byKind.slice(0, 3), { kind: 'Everything else', total: rest.reduce((sum, k) => sum + k.total, 0) }] : m.byKind;
  return (
    <TileCard label="Trip budget" unsaved={t.unsaved}>
      <HeadWithAdd title="Budget" add={isTall(t.size) ? undefined : spendAdd(t)}><TripSettings t={t} /></HeadWithAdd>
      <div className={cn('grid min-h-0 flex-1 gap-4 px-3.5 pb-3', isTall(t.size) ? 'grid-rows-[auto_1fr]' : 'grid-cols-2 items-start')}>
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2"><Figure className="truncate">{head}</Figure><Quiet className="truncate">{line}</Quiet></div>
          {meter && <div className="py-1.5">{meter}</div>}
          <Quiet className="line-clamp-2">{(isTall(t.size) ? facts : [facts[facts.length > 2 ? 2 : 0]]).join('. ')}</Quiet>
        </div>
        {isTall(t.size) ? (
          <div className="min-h-0 overflow-y-auto">
            <ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-1 p-0 pb-2">{kinds.map((k) => <Kind key={k.kind} name={k.kind} total={money(k.total, cur, { whole: true })} />)}</ul>
            <ul className="m-0 list-none p-0">
              {d.expenses.map((e) => (
                <li key={e.id}>
                  <EditableRow label={`${e.label}, ${money(e.amount, cur)}. Edit`} className="flex items-baseline gap-2 py-1 text-[13px] leading-5" form={(close) => (
                    <RowForm onDone={close} fields={[{ key: 'label', label: 'What' }, { key: 'amount', label: 'Amount', type: 'money', half: true }, { key: 'date', label: 'Day', type: 'date', half: true }, { key: 'kind', label: 'Kind', type: 'select', options: [...EXPENSE_KINDS] }]} values={{ label: e.label, amount: String(e.amount), date: e.date, kind: e.kind }}
                      onSave={(v) => t.edit((x) => ({ ...x, expenses: x.expenses.map((i) => (i.id === e.id ? { ...i, label: v.label.trim(), amount: Math.abs(parseAmount(v.amount) ?? i.amount), date: isDay(v.date) ? v.date : i.date, kind: v.kind || expenseKind(v.label) } : i)) }), `Changed ${e.label}`, { say: 'Saved' })}
                      onRemove={() => t.edit((x) => ({ ...x, expenses: x.expenses.filter((i) => i.id !== e.id) }), `Removed ${e.label}`, { say: `Removed ${e.label}` })} />
                  )}>
                    <span className={cn(INK, CLIP_TEXT)}>{e.label}</span><Quiet className="shrink-0">{relativeDay(e.date, today)}</Quiet><span className={cn(INK, 'ml-auto shrink-0 tabular-nums')}>{money(e.amount, cur)}</span>
                  </EditableRow>
                </li>
              ))}
            </ul>
            {planned.length > 0 && (
              <section aria-label="What the plan should cost" className="pt-2">
                <div className="flex items-baseline justify-between gap-2 border-b border-[var(--ds-hairline)] pb-0.5 text-[12px] leading-5"><span className={cn(INK, 'font-medium')}>What the plan should cost</span>{plan && <span className={cn(INK, 'shrink-0 tabular-nums')}>{plan}</span>}</div>
                <ul className="m-0 list-none p-0">
                  {planned.map((p) => (
                    <li key={p.id} title={p.how} className="flex min-w-0 items-baseline gap-2 py-1 text-[13px] leading-5">
                      <span className={cn(INK, 'min-w-0', WRAP_TEXT)}>{p.label}</span>
                      <Quiet className="shrink-0">{BASIS_WORDS[p.basis]}</Quiet>
                      <span className={cn(INK, 'ms-auto shrink-0 tabular-nums')}>{range(p.low, p.high, p.currency)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        ) : <ul className="m-0 flex list-none flex-col gap-1.5 p-0">{kinds.map((k) => <Kind key={k.kind} name={k.kind} total={money(k.total, cur, { whole: true })} />)}</ul>}
      </div>
      {isTall(t.size) && <AddBar spec={spendAdd(t)} />}
    </TileCard>
  );
};
const Kind: React.FC<{ name: string; total: string }> = ({ name, total }) => (
  <li className="flex min-w-0 items-center gap-1.5 text-[12px] leading-4"><Swatch mark={markOf(name)} /><span className={cn(INK, CLIP_TEXT)}>{name}</span><span className={cn(MUTED, 'ml-auto shrink-0 tabular-nums')}>{total}</span></li>
);

// ------------------------------------------------------------------- tile ------

export const TripTile: React.FC<PersonalTileProps & { view: string }> = (props) => {
  const t = usePersonalData('trip', props);
  if (t.status === 'loading') return <TileLoading size={t.size} label="Trip" />;
  if (t.empty || !t.data) {
    return <TileEmpty size={t.size} label="Trip" icon={<Luggage />} waiting={t.waiting} unsaved={t.unsaved} title="Where are you going?" line="Type the place and the dates, or paste a booking email. Times and codes are picked out for you." add={tripAdd(t)} onImport={() => t.openImport()} importLabel="Paste a booking or a plan" />;
  }
  const trip = t as Trip;
  if (props.view === 'timeline') return <Timeline t={trip} />;
  if (props.view === 'bookings') return <Bookings t={trip} />;
  if (props.view === 'packing') return <Packing t={trip} />;
  if (props.view === 'budget') return <Budget t={trip} />;
  if (props.view === 'countdown') { const { big, line } = lead(trip); return t.size === 's' ? <TileSmall unsaved={trip.unsaved} label="Days to go" over={trip.data.destination} figure={big} line={line} /> : <Today t={trip} />; }
  return <Today t={trip} />;
};
