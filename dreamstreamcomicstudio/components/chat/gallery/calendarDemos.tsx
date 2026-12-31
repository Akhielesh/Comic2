// A made-up calendar for the gallery, always on the days around the one it is looked at. Nobody in it exists, the
// addresses end in example.org, and nothing here can be written to a calendar.
import React from 'react';
import type { CalendarAgendaArtifact, CalendarEventDraftArtifact, CalendarEventView } from '../../../apiTypes';
import { CalendarAgenda } from '../artifacts/CalendarAgenda';
import { CalendarEventDraft } from '../artifacts/CalendarEventDraft';
import type { ArtifactTurn } from '../artifacts/ChatArtifacts';
import { DensityProvider } from '../artifacts/kit';
import type { GalleryDemo } from '../ComponentGallery';
import { agoIso } from './demoDates';

const ME = 'sam@example.org';
const zone = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return 'UTC';
  }
})();
const calAt = (days: number, hour: number, minute = 0): string => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
};
const calDay = (days: number): string => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** Whole hours from now, so that something is always about to begin. Late in the day the sample is of tomorrow. */
const hour = new Date().getHours();
const day0 = hour >= 17 ? 1 : 0;
const h0 = day0 ? 8 : Math.max(8, hour - 1);
const people = (...names: [string, string?][]) => [
  { email: ME, self: true, responseStatus: 'accepted' },
  ...names.map(([name, answer], i) => ({ name, email: `${name.split(' ')[0].toLowerCase()}@example.org`, responseStatus: answer ?? 'accepted', organizer: i === 0 }))
];
const ev = (id: string, title: string, days: number, from: [number, number?], to: [number, number?], more: Partial<CalendarEventView> = {}): CalendarEventView => ({
  id, title, start: calAt(days, from[0], from[1]), end: calAt(days, to[0], to[1]), responseStatus: 'accepted', ...more
});

const calendarEvents: CalendarEventView[] = [
  ev('c1', 'Morning round', day0, [h0, 15], [h0, 30], { hangoutLink: 'https://meet.google.com/aaa-bbbb-ccc', attendees: people(['Lee Ortiz'], ['Dana Petrov']), recurring: true }),
  ev('c2', 'Cover of the winter issue', day0, [h0 + 2], [h0 + 3], {
    location: 'Room 4', attendees: people(['Dana Petrov'], ['Marcus Hale', 'needsAction'], ['Ines Carvalho', 'tentative']),
    description: 'We choose between the pier and the greenhouse, and say what goes on the back.<br><br>The dates are in <a href="https://docs.example.org/plan">the print plan</a>.',
    files: [{ title: 'Two covers.pdf', url: 'https://files.example.org/covers', mime: 'application/pdf' }]
  }),
  ev('c3', 'Call with the printer', day0, [h0 + 2, 45], [h0 + 3, 15], { hangoutLink: 'https://meet.google.com/ddd-eeee-fff', attendees: people(['Priya Nair']) }),
  ev('c4', 'Dentist', day0, [h0 + 6], [h0 + 6, 45], { location: 'Harbour Street 5' }),
  ev('c5', 'Lunch with Ines', day0 + 1, [12, 30], [13, 30], { location: 'The Long Table, Quay 3', responseStatus: 'needsAction', attendees: [{ email: ME, self: true, responseStatus: 'needsAction' }, { name: 'Ines Carvalho', email: 'ines@example.org', organizer: true, responseStatus: 'accepted' }] }),
  ev('c6', 'Shelves go up', day0 + 1, [9], [11], { location: 'Studio' }),
  { id: 'c7', title: 'Winter issue goes to print', start: calDay(day0 + 3), end: calDay(day0 + 4), allDay: true, responseStatus: 'accepted' },
  ev('c8', 'Plan for the spring', day0 + 4, [10], [12, 30], { location: 'Room 4', attendees: people(['Dana Petrov'], ['Lee Ortiz'], ['Marcus Hale']) }),
  ev('c9', 'Reading group', day0 + 5, [18, 30], [20], { location: 'Quayside Library', responseStatus: 'tentative', attendees: people(['Anton Weiss']) }),
  ev('c10', 'Studio open to visitors', day0 + 6, [10], [16], { free: true }),
  ev('c11', 'Morning round', day0 + 4, [9, 15], [9, 30], { recurring: true }),
  ev('c12', 'Visit from the paper maker', day0 + 9, [14], [15, 30], { location: 'Studio' })
];
const base: CalendarAgendaArtifact = {
  account: ME, canWrite: false, timezone: zone, fetchedAt: agoIso(3),
  window: { timeMin: calAt(-40, 0), timeMax: calAt(60, 0) }, events: calendarEvents
};
/** Long names, other scripts, plans that lie on each other, one over midnight, one turned down, and very many of them. */
const hard: CalendarAgendaArtifact = {
  ...base, timezone: 'Asia/Tokyo', window: { timeMin: calAt(0, 0), timeMax: calAt(30, 0) },
  events: [
    ev('x1', 'Donaudampfschifffahrtsgesellschaftskapitänsbesprechung mit allen Abteilungen', day0, [h0 + 1], [h0 + 4], { location: 'Maximiliane-Oberhuber-Schreckenbach-Straße 114, Hinterhaus, 3. Stock links' }),
    ev('x2', 'اجتماع الأسبوع', day0, [h0 + 1, 30], [h0 + 2, 30], { responseStatus: 'needsAction', attendees: people(['ليلى حداد']) }),
    ev('x3', '来週の打ち合わせ', day0, [h0 + 2], [h0 + 3], { location: '会議室' }),
    ev('x4', 'Not this one', day0, [h0 + 3], [h0 + 5], { responseStatus: 'declined' }),
    { ...ev('x5', 'Night train', day0, [22, 40], [23, 59], { location: 'Main station' }), end: calAt(day0 + 1, 6, 50) },
    ...Array.from({ length: 44 }, (_, i) => ev(`y${i}`, ['Standup', 'Review', 'Call', 'Focus'][i % 4], day0 + 1 + Math.floor(i / 2), [9 + (i % 2) * 4], [10 + (i % 2) * 5]))
  ]
};
const emptyDays: CalendarAgendaArtifact = { ...base, window: { timeMin: calAt(0, 0), timeMax: calAt(14, 0) }, events: [] };
const freeSlots = [[1, 9, 0, 11, 0], [1, 14, 0, 18, 0], [4, 13, 0, 18, 0], [5, 9, 0, 18, 0]].map(([d, a, b, c, e]) => ({ start: calAt(day0 + d, a, b), end: calAt(day0 + d, c, e) }));
const freeDemo: CalendarAgendaArtifact = { ...base, freeSlots, view: 'week' };

// ── Drafts ──
const day = { events: calendarEvents, from: calAt(-2, 0), to: calAt(14, 0), readAt: agoIso(1) };
const target = { connectionId: 'sample', account: ME, canWrite: true, day } as const;
const createDemo: CalendarEventDraftArtifact = {
  ...target, action: 'create',
  event: { title: 'Coffee with Priya', start: calAt(day0 + 1, 15), end: calAt(day0 + 1, 15, 45), location: 'The Long Table, Quay 3', attendees: ['priya@example.org'], timeZone: zone }
};
const clashDemo: CalendarEventDraftArtifact = {
  ...target, action: 'create',
  event: { title: 'Paper samples with Lee', start: calAt(day0 + 1, 12), end: calAt(day0 + 1, 13), location: 'Studio', description: 'Bring the three greys and the blue.', attendees: ['lee@example.org', 'dana@example.org'], timeZone: zone }
};
const review = calendarEvents[1];
const moveDemo: CalendarEventDraftArtifact = { ...target, action: 'update', before: review, event: { eventId: review.id, start: calAt(day0, h0 + 4), end: calAt(day0, h0 + 5), location: 'Room 2', attendees: ['dana@example.org', 'marcus@example.org', 'priya@example.org'], timeZone: zone } };
const deleteDemo: CalendarEventDraftArtifact = { ...target, action: 'delete', before: calendarEvents[2], event: { eventId: calendarEvents[2].id, title: calendarEvents[2].title } };
const answerDemo: CalendarEventDraftArtifact = { ...target, action: 'rsvp', response: 'accepted', before: calendarEvents[4], event: { eventId: calendarEvents[4].id, title: calendarEvents[4].title } };
const trip: CalendarEventDraftArtifact['event'][] = [
  { title: 'Train to the coast', start: calAt(day0 + 7, 9, 10), end: calAt(day0 + 7, 12, 40), location: 'Main station, platform 4', timeZone: zone },
  { title: 'Print works, first look', start: calAt(day0 + 7, 14), end: calAt(day0 + 7, 16), location: 'Harbour Street 40', attendees: ['priya@example.org'], timeZone: zone },
  { title: 'Paper maker in the studio', start: calAt(day0 + 9, 15), end: calAt(day0 + 9, 16), timeZone: zone },
  { title: 'Hotel, two nights', start: calDay(day0 + 7), end: calDay(day0 + 9), allDay: true, location: 'Pier House' }
];
const batchDemo: CalendarEventDraftArtifact = { ...target, action: 'create', event: trip[0], events: trip };

/** The chat turn a card would stand on. It keeps nothing. */
const demoTurn = (over: Partial<ArtifactTurn>): ArtifactTurn => ({ passed: true, busy: false, writing: false, settle: () => {}, writeKey: 'gallery-demo', ...over });

export const CALENDAR_DEMOS: GalleryDemo[] = [
  { title: 'Your calendar (the day on one line · clashes and when to leave · a plan opens in its place · week and month · free time)', type: 'calendar_agenda', category: 'News & knowledge', node: <CalendarAgenda data={base} /> },
  { title: 'Your calendar, at a glance', type: 'calendar_agenda', category: 'News & knowledge', node: <DensityProvider value="compact"><CalendarAgenda data={base} /></DensityProvider> },
  { title: 'Free time in the calendar, seven days on one scale', type: 'calendar_agenda', category: 'News & knowledge', label: 'When you are free', line: 'The open hours of your week, on one scale with what is planned.', prompt: 'When do I have two free hours this week?', needs: ['work'], node: <CalendarAgenda data={freeDemo} /> },
  { title: 'A calendar with long names, other languages, clashes, a night train and fifty plans', type: 'calendar_agenda', category: 'News & knowledge', state: true, node: <CalendarAgenda data={hard} /> },
  { title: 'A calendar with nothing in it', type: 'calendar_agenda', category: 'News & knowledge', state: true, node: <CalendarAgenda data={emptyDays} /> },

  { title: 'New event (how it sits in the day · what is around it · who is invited · nothing is added before you press)', type: 'calendar_event_draft', category: 'News & knowledge', node: <CalendarEventDraft data={createDemo} /> },
  { title: 'New event, at a glance', type: 'calendar_event_draft', category: 'News & knowledge', node: <DensityProvider value="compact"><CalendarEventDraft data={createDemo} /></DensityProvider> },
  { title: 'Several events at once, day by day (take out what you do not want · add all)', type: 'calendar_event_draft', category: 'News & knowledge', label: 'A trip on your calendar', line: 'Several events filled in at once. Take out any you do not want.', prompt: 'Put my trip to the coast on my calendar', needs: ['work', 'travel'], node: <CalendarEventDraft data={batchDemo} /> },
  { title: 'New event that overlaps, with free times of that day', type: 'calendar_event_draft', category: 'News & knowledge', state: true, node: <CalendarEventDraft data={clashDemo} /> },
  { title: 'A change: what was and what will be', type: 'calendar_event_draft', category: 'News & knowledge', state: true, node: <CalendarEventDraft data={moveDemo} /> },
  { title: 'An event to delete', type: 'calendar_event_draft', category: 'News & knowledge', state: true, node: <CalendarEventDraft data={deleteDemo} /> },
  { title: 'An answer to an invitation', type: 'calendar_event_draft', category: 'News & knowledge', state: true, node: <CalendarEventDraft data={answerDemo} /> },
  { title: 'A draft without a calendar', type: 'calendar_event_draft', category: 'News & knowledge', state: true, node: <CalendarEventDraft data={{ action: 'create', event: createDemo.event }} /> },
  { title: 'Event draft, settled: added (never offered again after a reload)', type: 'calendar_event_draft', category: 'News & knowledge', state: true, node: <CalendarEventDraft data={createDemo} turn={demoTurn({ passed: false, state: { status: 'done', at: 0, result: { htmlLink: 'https://calendar.google.com/' } } })} /> },
  { title: 'Event draft, settled: the chat moved on', type: 'calendar_event_draft', category: 'News & knowledge', state: true, node: <CalendarEventDraft data={createDemo} turn={demoTurn({})} /> },
  { title: 'Event draft, settled: the answer never came back', type: 'calendar_event_draft', category: 'News & knowledge', state: true, node: <CalendarEventDraft data={createDemo} turn={demoTurn({ passed: false, state: { status: 'pending', at: 0 } })} /> },
  { title: 'Several events, some added, after a reload', type: 'calendar_event_draft', category: 'News & knowledge', state: true, node: <CalendarEventDraft data={batchDemo} turn={demoTurn({ passed: false, state: { status: 'pending', at: 0, result: { rows: ['done', 'done', 'idle', 'error'] } } })} /> },
  { title: 'Several events, still being added from an earlier view', type: 'calendar_event_draft', category: 'News & knowledge', state: true, node: <CalendarEventDraft data={batchDemo} turn={demoTurn({ passed: false, writing: true, state: { status: 'pending', at: 0, result: { rows: ['done', 'pending', 'idle', 'idle'] } } })} /> },
  { title: 'Several events, settled: the chat moved on after three of four', type: 'calendar_event_draft', category: 'News & knowledge', state: true, node: <CalendarEventDraft data={batchDemo} turn={demoTurn({ state: { status: 'pending', at: 0, result: { rows: ['done', 'done', 'done', 'idle'] } } })} /> }
];
