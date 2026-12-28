// Calendar files, and plain text with dates in it: a syllabus into deadlines, an itinerary into stops.
import { addDays, dayOf, daysBetween, findDate, findTime, shortDay, without } from '../data/dates.js';
import { matchCourse } from '../data/study.js';
import { bySchedule, findRef, isOutdoors, stopKind } from '../data/trip.js';
import type { Deadline, StudyData, TripData, TripStop } from '../data/types.js';
import { hashId, type ImportResult, type PreviewRow, type ReadContext, type Skipped } from './types.js';

export interface CalendarEvent { title: string; date: string; time?: string; endDate?: string; endTime?: string; place?: string; text: string; line: number }

const pad = (n: number) => String(n).padStart(2, '0');
const unescape = (s: string) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();

/** Every event of an .ics file. UTC times land in the device's time; times with a zone keep their wall clock. */
export const readIcs = (raw: string): CalendarEvent[] => {
  const lines = raw.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const out: CalendarEvent[] = [];
  let ev: Record<string, { value: string; params: string }> | null = null;
  let start = 0;
  let depth = 0;
  const when = (p?: { value: string; params: string }): { date: string; time?: string } | null => {
    const m = p && /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(p.value.trim());
    if (!m) return null;
    if (!m[4]) return { date: `${m[1]}-${m[2]}-${m[3]}` };
    if (!m[7]) return { date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}` };
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
    return { date: dayOf(d), time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
  };
  lines.forEach((l, i) => {
    if (/^BEGIN:VEVENT/i.test(l)) {
      ev = {};
      start = i + 1;
      depth = 0;
      return;
    }
    if (!ev) return;
    if (/^BEGIN:/i.test(l)) depth++;
    else if (/^END:VEVENT/i.test(l)) {
      const from = when(ev.DTSTART);
      const to = when(ev.DTEND);
      const title = unescape(ev.SUMMARY?.value ?? '');
      if (from && title) {
        // An all-day event ends the day after its last day.
        const end = to && !to.time && to.date > from.date ? { date: addDays(to.date, -1) } : to;
        out.push({
          title, date: from.date, line: start,
          ...(from.time ? { time: from.time } : {}),
          ...(end && end.date > from.date ? { endDate: end.date } : {}),
          ...(end && 'time' in end && end.time && end.time !== from.time ? { endTime: end.time } : {}),
          ...(ev.LOCATION?.value ? { place: unescape(ev.LOCATION.value).split('\n')[0].slice(0, 120) } : {}),
          text: `${title} ${unescape(ev.DESCRIPTION?.value ?? '')}`
        });
      }
      ev = null;
    } else if (/^END:/i.test(l)) depth--;
    else if (!depth) {
      const m = /^([A-Z-]+)((?:;[^:"]*(?:"[^"]*")?)*):(.*)$/i.exec(l);
      if (m) ev[m[1].toUpperCase()] ??= { value: m[3], params: m[2] };
    }
  });
  return out;
};

const DUE_WORDS = /\b(due|exam|examination|quiz|quizzes|midterm|mid-term|final|essay|assignment|problem set|p-?set|homework|hw\s?\d*|paper|project|presentation|lab report|report|test|submission|submit|coursework|portfolio|deadline|draft|proposal)\b/i;
export const dueWords = (text: string): number => (text.match(new RegExp(DUE_WORDS.source, 'gi')) ?? []).length;

/** The one year a document names, for its dates that carry none. */
const yearIn = (text: string, today: string): number | undefined => {
  const years = new Set([...text.matchAll(/\b(20\d{2})\b/g)].map((m) => Number(m[1])).filter((y) => Math.abs(y - Number(today.slice(0, 4))) <= 2));
  return years.size === 1 ? [...years][0] : undefined;
};
const orderIn = (text: string): 'mdy' | 'dmy' | 'ask' | 'none' => {
  const all = [...text.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?\b/g)];
  if (!all.length) return 'none';
  if (all.some((m) => +m[1] > 12)) return 'dmy';
  if (all.some((m) => +m[2] > 12)) return 'mdy';
  return 'ask';
};

type StudyDraft = Omit<Deadline, 'id' | 'done'>;
export const studyResult = (drafts: { item: StudyDraft; off: boolean; check?: boolean }[], skipped: Skipped[], ctx: ReadContext, extra: Partial<ImportResult<'study'>>): ImportResult<'study'> => {
  const items = drafts.map(({ item, off, check }) => ({ ...item, off, check, id: hashId('d', `${item.due}|${item.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ')}`) }));
  const unique = items.filter((x, i) => items.findIndex((y) => y.id === x.id) === i).sort((a, b) => a.due.localeCompare(b.due));
  const rows: PreviewRow[] = unique.map((d) => ({ id: d.id, cells: [shortDay(d.due), d.title, d.weight ? `${d.weight}%` : ''], ...(d.off ? { off: true } : {}), ...(d.check ? { check: true } : {}) }));
  const on = unique.filter((d) => !d.off);
  return {
    kind: 'study', format: 'dated', count: `${on.length} ${on.length === 1 ? 'deadline' : 'deadlines'}`, headings: ['Due', 'What', 'Worth'], rows, skipped,
    from: unique[0]?.due, to: unique[unique.length - 1]?.due, choices: {}, ask: {}, ...extra,
    apply: (data, leaveOut) => {
      const have = new Set(data.deadlines.map((d) => d.id));
      const wanted = unique.filter((d) => !leaveOut?.has(d.id));
      const fresh = wanted.filter((d) => !have.has(d.id));
      const past = (d: StudyDraft) => d.due < ctx.today;
      return { data: { ...data, deadlines: [...data.deadlines, ...fresh.map(({ off: _off, check: _check, ...d }) => ({ ...d, done: past(d) }))] }, added: fresh.length, already: wanted.length - fresh.length };
    }
  };
};

/** Every dated line. Lines that name something due are ticked; the rest are read and left for the person to tick. */
export const readSyllabus = (text: string, ctx: ReadContext): ImportResult<'study'> | null => {
  const courses = ((ctx.current ?? null) as StudyData | null)?.courses ?? [];
  const found = orderIn(text);
  const order = ctx.choices?.order ?? (found === 'dmy' ? 'dmy' : 'mdy');
  const o = { today: ctx.today, lean: 'near' as const, order, year: yearIn(text, ctx.today) };
  const drafts: { item: StudyDraft; off: boolean }[] = [];
  const skipped: Skipped[] = [];
  text.replace(/\r\n?/g, '\n').split('\n').forEach((raw, i) => {
    const line = raw.replace(/\t+|\s*\|\s*/g, ', ').replace(/\s+/g, ' ').trim();
    if (!line) return;
    const date = findDate(line, o);
    if (!date) {
      if (DUE_WORDS.test(line) && line.length < 160) skipped.push({ line: i + 1, text: line.slice(0, 120), why: 'No date on this line' });
      return;
    }
    const rest = `${line.slice(0, date.start)}, ${line.slice(date.end)}`;
    const time = findTime(rest);
    const w = /\(?\b(\d{1,3}(?:\.\d+)?)\s?%(?: of (?:the )?(?:final )?grade)?\)?/i.exec(rest);
    let title = without(rest, [time, w && { start: w.index, end: w.index + w[0].length }]);
    title = title.replace(/^(?:week\s+\d+|w\d+|class\s+\d+|lecture\s+\d+)\b[\s,:.-]*/i, '').replace(/[\s,]*\b(?:is )?due(?: (?:by|on|at))?[\s,:.]*$/i, '').replace(/^due[\s,:.-]+/i, '').replace(/\s*,\s*(?:,\s*)+/g, ', ').replace(/^[,\s]+|[,\s]+$/g, '');
    if (!title || title.length < 2) {
      skipped.push({ line: i + 1, text: line.slice(0, 120), why: 'A date with nothing beside it' });
      return;
    }
    const weight = w ? Number(w[1]) : undefined;
    const course = matchCourse(line, courses);
    drafts.push({
      off: !DUE_WORDS.test(line),
      item: { title: title[0].toUpperCase() + title.slice(1, 140), due: date.day, ...(time ? { time: time.time } : {}), ...(weight && weight <= 100 ? { weight } : {}), ...(course ? { courseId: course.id } : {}) }
    });
  });
  if (!drafts.length) return null;
  // Nothing says "due" anywhere: then every dated line is what they meant.
  const anyOn = drafts.some((d) => !d.off);
  const list = anyOn ? drafts : drafts.map((d) => ({ ...d, off: false }));
  const offCount = list.filter((d) => d.off).length;
  return studyResult(list, skipped, ctx, {
    choices: { order }, ask: { order: found === 'ask' },
    ...(offCount ? { note: `${offCount} dated ${offCount === 1 ? 'line does' : 'lines do'} not say anything is due. Tick any you want.` } : {})
  });
};

export const studyFromIcs = (events: readonly CalendarEvent[], ctx: ReadContext): ImportResult<'study'> => {
  const courses = ((ctx.current ?? null) as StudyData | null)?.courses ?? [];
  const some = events.some((e) => DUE_WORDS.test(e.title));
  return studyResult(events.map((e) => {
    const course = matchCourse(e.text, courses);
    return { off: some && !DUE_WORDS.test(e.title), item: { title: e.title.slice(0, 140), due: e.date, ...(e.time ? { time: e.time } : {}), ...(course ? { courseId: course.id } : {}) } };
  }), [], ctx, { format: 'calendar' });
};

type StopDraft = Omit<TripStop, 'id'>;
export const tripResult = (stops: (StopDraft & { check?: true })[], skipped: Skipped[], ctx: ReadContext, extra: Partial<ImportResult<'trip'>> & { destination?: string }): ImportResult<'trip'> => {
  const items = stops.map((s) => ({ ...s, id: hashId('s', `${s.date}|${s.time ?? ''}|${s.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ')}`) }));
  const unique = items.filter((x, i) => items.findIndex((y) => y.id === x.id) === i).sort(bySchedule);
  const last = unique.reduce((m, s) => ((s.endDate ?? s.date) > m ? (s.endDate ?? s.date) : m), unique[0]?.date ?? '');
  const from = unique[0]?.date;
  const { destination, ...rest } = extra;
  return {
    kind: 'trip', format: 'dated', count: `${unique.length} ${unique.length === 1 ? 'stop' : 'stops'}`, headings: ['When', 'What', 'Code'],
    rows: unique.map((s) => ({ id: s.id, cells: [`${shortDay(s.date)}${s.time ? `, ${s.time}` : ''}`, s.title, s.ref ?? ''], ...(s.check ? { check: true, off: true } : {}) })), skipped, from, to: last || undefined,
    choices: {}, ask: {}, ...(destination ? { title: destination } : {}), ...rest,
    apply: (data, leaveOut) => {
      const have = new Set(data.stops.map((s) => s.id));
      const wanted = unique.filter((s) => !leaveOut?.has(s.id));
      const fresh = wanted.filter((s) => !have.has(s.id));
      const days = fresh.flatMap((s) => [s.date, s.endDate ?? s.date]).sort();
      const next: TripData = { ...data, stops: [...data.stops, ...fresh.map(({ check: _check, ...s }) => s)].sort(bySchedule) };
      if (days.length) {
        next.start = !data.start || days[0] < data.start ? days[0] : data.start;
        next.end = !data.end || days[days.length - 1] > data.end ? days[days.length - 1] : data.end;
      }
      if (destination && !data.destination) next.destination = destination;
      return { data: next, added: fresh.length, already: wanted.length - fresh.length };
    }
  };
};

const PLACE = "[A-Z\\u00c0-\\u024f][\\w\\u00c0-\\u024f'.-]+(?:[ ](?:de|do|da|del|la|of|and|&|[A-Z\\u00c0-\\u024f][\\w\\u00c0-\\u024f'.-]+)){0,3}";
/** Where the trip goes, only when the text says so. */
const destinationIn = (text: string): string | undefined => {
  const head = text.split('\n').filter((l) => l.trim()).slice(0, 6).join('\n');
  const titled = new RegExp(`^[^\\w]*(${PLACE}) (?:[Tt]rip|[Ii]tinerary|[Hh]oliday|[Vv]acation|[Gg]etaway|[Ww]eekend)\\b`, 'm');
  const toward = new RegExp(`(?<![Dd]ay )\\b[Tt](?:rip|ravel|our|ravelling|raveling) (?:to|in|around) (${PLACE})`);
  // "Your trip to Lisbon" is about Lisbon, not Your.
  return [titled, toward].map((re) => re.exec(head)?.[1]?.replace(/\s(?:and|of|de|la)$/i, '').trim())
    .find((name) => name && !/^(?:My|Our|The|Your|Day|Flight|Hotel|Family|Summer|Winter|Spring|Autumn|Fall)$/i.test(name));
};

/** Booking emails and day-by-day plans: dates set the day, times and codes attach to what they belong to. */
export const readItinerary = (text: string, ctx: ReadContext): ImportResult<'trip'> | null => {
  const trip = (ctx.current ?? null) as TripData | null;
  const found = orderIn(text);
  const order = ctx.choices?.order ?? (found === 'dmy' ? 'dmy' : 'mdy');
  const o = { today: ctx.today, lean: 'future' as const, order, year: yearIn(text, ctx.today) };
  const stops: StopDraft[] = [];
  const skipped: Skipped[] = [];
  let day: string | null = null;
  let first: string | null = trip?.start || null;
  /** An undated line that names what comes next: a hotel, a flight number. */
  let heading: { text: string; line: number; used: boolean } | null = null;
  let last: StopDraft | null = null;
  /** A code at the top of an email, before the booking it belongs to. */
  let early: { ref: string; line: number; text: string } | null = null;
  const drop = (h: typeof heading) => {
    if (h && !h.used && h.text.length < 140) skipped.push({ line: h.line, text: h.text.slice(0, 120), why: 'No date for this line' });
  };
  const destination = destinationIn(text);
  const all = text.replace(/\r\n?/g, '\n').split('\n').map((raw) => raw.replace(/\t+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\u2022\u25aa\u25e6*>-]+/, '').trim());
  /** "Hotel Bairro Alto" is a name when a check-in or a departure follows within a few lines. */
  const namesNext = (i: number) => all.slice(i + 1).filter(Boolean).slice(0, 3).some((l) => /^(?:check[\s-]?in|depart(?:s|ure|ing)?|from)\b/i.test(l));
  all.forEach((line, i) => {
    if (!line || /^[-=_*]{3,}$/.test(line)) return;
    if (i < 6 && destination && line.includes(destination) && /\b(?:trip|itinerary|travel|tour|holiday|vacation|getaway|weekend)\b/i.test(line) && !findDate(line, o)) return;
    const seat = /^(?:seat|gate|terminal|coach|car|platform|room)\b[\s:#]*([\w-]{1,8})$/i.exec(line);
    if (seat && last) {
      last.ref = [last.ref, line[0].toLowerCase() + line.slice(1).replace(/:\s*/, ' ')].filter(Boolean).join(', ');
      return;
    }
    const nth = /^day\s+(\d{1,2})\b[\s:.,\u2013\u2014-]*/i.exec(line);
    const date = findDate(line, { ...o, today: day ?? first ?? o.today });
    const ref = findRef(line);
    let body = nth ? line.slice(nth[0].length) : line;
    let when: string | null = date?.day ?? null;
    if (nth && !when && first) when = addDays(first, Number(nth[1]) - 1);
    if (nth && !when) {
      skipped.push({ line: i + 1, text: line.slice(0, 120), why: `Day ${nth[1]} has no date, and the trip has no start yet` });
      return;
    }
    const inBody = date ? findDate(body, { ...o, today: day ?? first ?? o.today }) : null;
    if (inBody) body = `${body.slice(0, inBody.start)} ${body.slice(inBody.end)}`;
    const time = findTime(body);
    const bodyRef = findRef(body);
    const title = without(body, [time, bodyRef]).replace(/^(?:at|from|time)\b[\s:]*/i, '');
    if (when) {
      day = when;
      first ??= nth ? addDays(when, 1 - Number(nth[1])) : when;
    }
    // Check-in and check-out are two ends of one stay.
    const inOut = /^\W*(check[\s-]?in|check[\s-]?out|arrival|departure|depart(?:s|ing)?|arrive?s?|arriving|return)\b[\s:]*/i.exec(title);
    const word = inOut?.[1].toLowerCase().replace(/[\s-]/g, '') ?? '';
    const tail = inOut ? title.slice(inOut[0].length).trim() : '';
    if (word === 'checkout' && last?.kind === 'stay' && (when || day)) {
      last.endDate = when ?? day!;
      if (time) last.endTime = time.time;
      return;
    }
    if ((word.startsWith('arriv') || word === 'arrival') && last && (last.kind === 'flight' || last.kind === 'train') && !/\d{2,}/.test(tail)) {
      if (time) last.endTime = time.time;
      if (when && when > last.date) last.endDate = when;
      if (tail && last.title.length < 60 && !last.title.includes(tail)) last.title = `${last.title} to ${tail.replace(/^(?:at|in)\s/i, '')}`.slice(0, 120);
      return;
    }
    const onlyRef = ref && !when && !time && title.replace(/\W/g, '').length < 3;
    if (onlyRef) {
      if (last && (!last.ref || /^(?:seat|gate|terminal|coach|car|platform|room)/.test(last.ref))) last.ref = [ref.ref, last.ref].filter(Boolean).join(', ');
      else if (heading) heading.text = `${heading.text} ref ${ref.ref}`;
      else if (!last) early = { ref: ref.ref, line: i + 1, text: line };
      return;
    }
    const address = /^(?:address|location|where|venue|place)\s*:\s*(.+)$/i.exec(line);
    if (address && last) {
      last.place = address[1].slice(0, 120);
      return;
    }
    const named = title.replace(/[^\p{L}\d]/gu, '').length > 1;
    if (when && !time && !named) return drop(null); // a day heading on its own line
    if (!when && !time && named && (!day || namesNext(i))) {
      // An airline on one line and its route on the next are one flight.
      const joined = heading && !heading.used && heading.line === i && ['flight', 'train', 'stay'].includes(stopKind(heading.text));
      if (!joined) drop(heading);
      heading = { text: joined ? `${heading!.text}, ${line}` : line, line: i + 1, used: false };
      return;
    }
    if (!when && !day) return;
    const generic = !!inOut && !tail;
    let name = generic || (inOut && word !== 'return') ? '' : title;
    if (!name && heading && !heading.used) {
      const headRef = findRef(heading.text);
      name = without(heading.text, [headRef]);
      if (tail && (word.startsWith('depart') || word === 'checkin') && !name.includes(tail)) name = word === 'checkin' ? name : `${name}, ${tail.replace(/^from\s/i, 'from ')}`;
      heading.used = true;
    } else if (!name) name = word === 'checkin' ? `Check in${tail ? ` at ${tail}` : ''}` : title;
    const isItem = when || time || (day && line.length < 100 && !/[:.]$/.test(line) && !/^(?:notes?|total|price|paid|phone|tel|email|www|https?|terms|thank|dear|hi|hello|regards)\b/i.test(line));
    if (!isItem || !name) {
      if (named && line.length < 140) heading = { text: line, line: i + 1, used: true };
      return;
    }
    const kind = word === 'checkin' ? 'stay' : stopKind(`${name} ${line}`);
    // An undated name before a time belongs with it ("Hotel Bairro Alto" then "Check-in Fri 3 Oct").
    const place = /\s(?:at|@)\s(.{3,60})$/.exec(name);
    const stop: StopDraft = {
      date: when ?? day!, title: (name[0].toUpperCase() + name.slice(1)).slice(0, 120), kind,
      ...(time ? { time: time.time } : {}), ...(time?.endTime ? { endTime: time.endTime } : {}),
      ...(place ? { place: place[1] } : {}), ...(isOutdoors(line) ? { outdoors: true } : {}),
      ...(ref ? { ref: ref.ref } : heading?.used && findRef(heading.text) && stops.every((s) => s.ref !== findRef(heading!.text)!.ref) ? { ref: findRef(heading.text)!.ref } : {})
    };
    if (early && !stop.ref && ['flight', 'train', 'stay'].includes(kind)) {
      stop.ref = early.ref;
      early = null;
    }
    stops.push(stop);
    last = stop;
  });
  if (heading && !(heading as { used: boolean }).used) drop(heading);
  const loose = early as { line: number; text: string } | null;
  if (loose) skipped.push({ line: loose.line, text: loose.text.slice(0, 120), why: 'No booking beside this code' });
  if (!stops.length) return null;
  return tripResult(stops, skipped, ctx, { choices: { order }, ask: { order: found === 'ask' }, destination });
};

export const tripFromIcs = (events: readonly CalendarEvent[], ctx: ReadContext): ImportResult<'trip'> =>
  tripResult(events.map((e) => {
    const ref = findRef(e.text);
    const kind = stopKind(e.title);
    return {
      date: e.date, title: e.title.slice(0, 120), kind,
      ...(e.time ? { time: e.time } : {}), ...(e.endDate ? { endDate: kind === 'stay' && !e.time ? addDays(e.endDate, 1) : e.endDate } : {}), ...(e.endTime ? { endTime: e.endTime } : {}),
      ...(e.place ? { place: e.place } : {}), ...(isOutdoors(e.title) ? { outdoors: true } : {}), ...(ref ? { ref: ref.ref } : {})
    };
  }), [], ctx, { format: 'calendar', destination: destinationIn(events.map((e) => e.title).join('\n')) });

/** Dates in the text, and how they are spread: a few close days read as a trip, months of them as a term. */
export const datesIn = (text: string, today: string): { count: number; spread: number } => {
  const days = text.split('\n').map((l) => findDate(l, { today, lean: 'near' })?.day).filter((d): d is string => !!d).sort();
  return { count: days.length, spread: days.length ? daysBetween(days[0], days[days.length - 1]) : 0 };
};
export const eventSpread = (events: readonly CalendarEvent[]): number => {
  const days = events.map((e) => e.date).sort();
  return days.length ? daysBetween(days[0], days[days.length - 1]) : 0;
};
