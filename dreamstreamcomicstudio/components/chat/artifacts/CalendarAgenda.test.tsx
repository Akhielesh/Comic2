// What the calendar says at a glance (what is next, when to leave, a clash, free time, nothing at all), and what a press
// does: a plan opens in its place, the way there is set by the person, and a question to the chat carries no private words.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { CalendarAgendaArtifact, CalendarEventView } from '../../../apiTypes';

const calendar = vi.hoisted(() => ({ fetchAgenda: vi.fn(), mutateEvent: vi.fn() }));
vi.mock('../../../services/calendarApi', () => calendar);

import { CalendarAgenda } from './CalendarAgenda';
import { setWay } from './calendar/useWays';
import { DensityProvider } from './kit';

const at = (h: number, m = 0, day = 14) => new Date(2027, 0, day, h, m).toISOString();
const ev = (id: string, title: string, start: string, end: string, more: Partial<CalendarEventView> = {}): CalendarEventView => ({ id, title, start, end, responseStatus: 'accepted', ...more });
const base = (events: CalendarEventView[], more: Partial<CalendarAgendaArtifact> = {}): CalendarAgendaArtifact => ({
  account: 'sam@example.org', connectionId: 'c1', canWrite: true, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, window: { timeMin: at(0), timeMax: at(0, 0, 28) }, events, ...more
});
const glance = (data: CalendarAgendaArtifact) => render(<DensityProvider value="compact"><CalendarAgenda data={data} /></DensityProvider>).container;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 0, 14, 11, 20));
  calendar.fetchAgenda.mockReset().mockResolvedValue({ events: [] });
  calendar.mutateEvent.mockReset().mockResolvedValue({});
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the calendar at a glance', () => {
  const review = ev('a', 'Review', at(12), at(13), { location: 'Harbour Street 5', attendees: [{ email: 'sam@example.org', self: true }, { name: 'Dana Petrov', email: 'dana@example.org', responseStatus: 'accepted' }] });

  it('says what is next, in how long, where and with whom', () => {
    const text = glance(base([review, ev('b', 'Call', at(15), at(15, 30))])).textContent!;
    expect(text).toMatch(/Review at 12/);
    expect(text).toMatch(/in 40 min/);
    expect(text).toMatch(/Harbour Street 5/);
    expect(text).toMatch(/with Dana/);
    expect(text).toMatch(/Then Call at 3|Then Call at 15/);
  });

  it('says that a plan starts now, not in zero minutes', () => {
    vi.setSystemTime(new Date(2027, 0, 14, 11, 59, 45));
    const text = glance(base([review])).textContent!;
    expect(text).toMatch(/starting now/);
    expect(text).not.toMatch(/in 0 min/);
  });

  it('says when to leave once the way is known, and asks for it before', () => {
    expect(glance(base([review])).textContent).not.toMatch(/Leave by/);
    cleanup();
    act(() => setWay('Harbour Street 5', 25));
    expect(glance(base([review])).textContent).toMatch(/Leave by 11:35/);
    act(() => setWay('Harbour Street 5', null));
  });

  it('names a clash, a plan that is on, and a day with nothing left', () => {
    expect(glance(base([review, ev('b', 'Call', at(12, 30), at(13, 30))])).textContent).toMatch(/Review and Call overlap by 30 min/);
    cleanup();
    expect(glance(base([ev('a', 'Standup', at(11), at(11, 30))])).textContent).toMatch(/Standup, until 11:30/);
    cleanup();
    expect(glance(base([])).textContent).toMatch(/Nothing is planned.*Read up to/);
    cleanup();
    expect(glance(base([ev('a', 'Standup', at(9), at(9, 30)), ev('b', 'Lunch', at(12, 0, 16), at(13, 0, 16))])).textContent).toMatch(/Lunch on Saturday at 12/);
  });

  it('answers with the free time when that was the question', () => {
    const text = glance(base([review], { freeSlots: [{ start: at(13), end: at(18) }, { start: at(9, 0, 15), end: at(18, 0, 15) }] })).textContent!;
    expect(text).toMatch(/Free today, /);
    expect(text).toMatch(/1 more on one other day/);
    cleanup();
    expect(glance(base([review], { freeSlots: [] })).textContent).toMatch(/No free time of that length was found/);
  });
});

describe('the calendar in full', () => {
  const plan = ev('a', 'Secret project', at(14), at(15), {
    description: 'Read <a href="https://files.example.org/x">the plan</a> first.', location: 'Room 4',
    attendees: [{ email: 'sam@example.org', self: true, responseStatus: 'needsAction' }, { name: 'Dana Petrov', email: 'dana@example.org', organizer: true, responseStatus: 'accepted' }], responseStatus: 'needsAction'
  });

  it('opens a plan in its place, and asks the chat without the words of the plan', () => {
    const heard: string[] = [];
    const listen = (e: Event) => heard.push((e as CustomEvent<{ text: string }>).detail.text);
    window.addEventListener('dreamstream:send', listen);
    render(<CalendarAgenda data={base([plan])} />);
    fireEvent.click(screen.getByRole('button', { name: /Secret project/ }));
    expect(screen.getByText('Dana Petrov comes.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'the plan' }).getAttribute('href')).toBe('https://files.example.org/x');
    fireEvent.click(screen.getByRole('button', { name: 'Help me get ready' }));
    expect(heard[0]).toMatch(/Thursday/);
    expect(heard[0]).not.toMatch(/Secret|Room 4|Dana/);
    window.removeEventListener('dreamstream:send', listen);
  });

  it('sends an answer only on a press that says to whom', async () => {
    render(<CalendarAgenda data={base([plan])} />);
    fireEvent.click(screen.getByRole('button', { name: /Secret project/ }));
    const answer = screen.getByRole('group', { name: 'Your answer, sent to Dana Petrov' });
    expect(calendar.mutateEvent).not.toHaveBeenCalled();
    fireEvent.click(within(answer).getByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(calendar.mutateEvent).toHaveBeenCalledWith('c1', 'rsvp', { eventId: 'a', response: 'accepted' }));
  });

  it('asks once more before it deletes, and says who is told', async () => {
    render(<CalendarAgenda data={base([plan])} />);
    fireEvent.click(screen.getByRole('button', { name: /Secret project/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(calendar.mutateEvent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete it and tell Dana' }));
    await waitFor(() => expect(calendar.mutateEvent).toHaveBeenCalledWith('c1', 'delete', { eventId: 'a' }));
  });

  it('reads the days it was not given, and says so when they do not come', async () => {
    calendar.fetchAgenda.mockRejectedValue(new Error('no'));
    render(<CalendarAgenda data={base([plan])} />);
    expect(calendar.fetchAgenda).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Seven days on' }));
    expect(calendar.fetchAgenda).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Seven days on' }));
    await screen.findByText(/did not answer for these days/);
    expect(screen.getByText('This day was not read')).toBeTruthy();
  });

  it('draws a week and a month from the same plans', () => {
    render(<CalendarAgenda data={base([plan, ev('b', 'Trip', '2027-01-16', '2027-01-18', { allDay: true })])} initialView="week" />);
    expect(screen.getByText(/1 hour planned in these seven days/)).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Month' }));
    expect(screen.getByRole('button', { name: /January 17.*1 plan$|17 January.*1 plan$/ })).toBeTruthy();
    // Before today nothing was read, and that is not the same as nothing planned.
    expect(screen.getAllByRole('button', { name: /not read$/ }).length).toBeGreaterThan(5);
  });
});
