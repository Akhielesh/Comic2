// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalendarAgendaArtifact } from '../../../apiTypes';

const calendar = vi.hoisted(() => ({ mutateEvent: vi.fn(), fetchAgenda: vi.fn() }));
vi.mock('../../../services/calendarApi', () => calendar);

import { CalendarAgenda } from './CalendarAgenda';

// Two free hours tomorrow: booking the first must leave only what comes after it.
const at = (hour: number): Date => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(hour, 0, 0, 0);
  return d;
};
const agenda = (over: Partial<CalendarAgendaArtifact> = {}): CalendarAgendaArtifact =>
  ({
    connectionId: 'c1',
    canWrite: true,
    account: 'me',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    events: [],
    freeSlots: [{ start: at(9).toISOString(), end: at(10).toISOString() }, { start: at(14).toISOString(), end: at(15).toISOString() }],
    ...over
  }) as CalendarAgendaArtifact;

/** The plan in the list (its name also stands over the line of the day). */
const plan = (name: string) => screen.queryAllByRole('button', { name: new RegExp(name) });
const offers = () => screen.queryAllByTitle('Book something in this free time');

const bookFirst = async () => {
  fireEvent.click(offers()[0]);
  fireEvent.change(await screen.findByPlaceholderText('Event title'), { target: { value: 'Dentist' } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /create event|save changes/i }));
  });
};

beforeEach(() => {
  calendar.mutateEvent.mockReset().mockResolvedValue({ action: 'create', event: { id: 'new', title: 'Dentist', start: at(9).toISOString(), end: at(10).toISOString() } });
  calendar.fetchAgenda.mockReset();
});
afterEach(cleanup);

describe('CalendarAgenda free time after a booking', () => {
  it('stops offering the booked time when the read after it fails', async () => {
    calendar.fetchAgenda.mockRejectedValue(new Error('offline'));
    render(<CalendarAgenda data={agenda()} />);
    expect(offers()).toHaveLength(2);
    await bookFirst();
    await waitFor(() => expect(offers()).toHaveLength(1));
    expect(plan('Dentist')).toHaveLength(1);
  });

  it('stops offering it when the read is a moment behind, and shows the event once when it catches up', async () => {
    calendar.fetchAgenda.mockResolvedValueOnce({ events: [], timezone: null });
    const { rerender } = render(<CalendarAgenda data={agenda()} />);
    await bookFirst();
    await waitFor(() => expect(offers()).toHaveLength(1));
    rerender(<CalendarAgenda data={agenda({ events: [{ id: 'new', title: 'Dentist', start: at(9).toISOString(), end: at(10).toISOString() }] as CalendarAgendaArtifact['events'] })} />);
    await waitFor(() => expect(plan('Dentist')).toHaveLength(1));
    expect(offers()).toHaveLength(1);
  });

  it('works from what was sent when the calendar answers with nothing about the event', async () => {
    calendar.mutateEvent.mockResolvedValue({ action: 'create' });
    calendar.fetchAgenda.mockRejectedValue(new Error('offline'));
    render(<CalendarAgenda data={agenda()} />);
    await bookFirst();
    await waitFor(() => expect(offers()).toHaveLength(1));
  });

  it('shows the events of a refreshed answer', async () => {
    const { rerender } = render(<CalendarAgenda data={agenda()} />);
    rerender(<CalendarAgenda data={agenda({ events: [{ id: 'x', title: 'Standup', start: at(14).toISOString(), end: at(15).toISOString() }] as CalendarAgendaArtifact['events'] })} />);
    await waitFor(() => expect(plan('Standup')).toHaveLength(1));
    expect(offers()).toHaveLength(1);
  });
});

describe('CalendarAgenda free time in the week', () => {
  it('can be booked from the week the answer opens on, with its day beside the hours', async () => {
    render(<CalendarAgenda data={agenda({ view: 'week' })} />);
    expect(offers()).toHaveLength(2);
    expect(offers()[0].textContent).toMatch(/^Tomorrow /);
    fireEvent.click(offers()[0]);
    expect(await screen.findByPlaceholderText('Event title')).toBeTruthy();
  });

  it('shows six of many, and says how many more there are', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ start: at(9 + i).toISOString(), end: new Date(at(9 + i).getTime() + 30 * 60_000).toISOString() }));
    render(<CalendarAgenda data={agenda({ view: 'week', freeSlots: many })} />);
    expect(offers()).toHaveLength(6);
    expect(screen.getByText('2 more: open a day')).toBeTruthy();
  });

  it('shows the times without a button in a calendar that is only read', () => {
    render(<CalendarAgenda data={agenda({ view: 'week', canWrite: false })} />);
    expect(offers()).toHaveLength(0);
    expect(screen.getByRole('group', { name: 'Free time' }).textContent).toContain('Tomorrow');
  });
});
