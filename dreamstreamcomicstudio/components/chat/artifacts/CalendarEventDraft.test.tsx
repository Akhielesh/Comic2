// What a proposed event says before anything is written: whether it fits, what it lies on, what a change does and who
// hears of a deletion. (That nothing is ever written twice is CalendarEventDraft.persist.test.tsx.)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { CalendarEventDraftArtifact, CalendarEventView } from '../../../apiTypes';

const calendar = vi.hoisted(() => ({ mutateEvent: vi.fn() }));
vi.mock('../../../services/calendarApi', () => calendar);
const chat = vi.hoisted(() => ({ ask: vi.fn() }));
vi.mock('../trip/askChat', () => ({ useAskChat: () => ({ ask: chat.ask, said: null }) }));

import { CalendarEventDraft } from './CalendarEventDraft';
import { DensityProvider } from './kit';

const at = (h: number, m = 0) => new Date(2027, 0, 14, h, m).toISOString();
const plan = (id: string, start: string, end: string): CalendarEventView => ({ id, title: id, start, end, responseStatus: 'accepted' });
const base = { connectionId: 'conn-1', canWrite: true, day: { readAt: at(7), from: new Date(2027, 0, 14).toISOString(), to: new Date(2027, 0, 15).toISOString(), events: [plan('Stand-up', at(9), at(10)), plan('Lunch with Dana', at(13), at(14))] } };
const draft = (start: string, end: string): CalendarEventDraftArtifact => ({ ...base, action: 'create', event: { title: 'Dentist visit', start, end } }) as CalendarEventDraftArtifact;

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2027, 0, 14, 7)); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); });
const words = () => document.body.textContent ?? '';

describe('a proposed event', () => {
  it('says at a glance what it lies on, and nothing about a clash when there is none', () => {
    const { unmount } = render(<DensityProvider value="compact"><CalendarEventDraft data={draft(at(13, 30), at(14, 30))} /></DensityProvider>);
    expect(words()).toContain('Dentist visit');
    expect(words()).toMatch(/Lunch with Dana/);
    unmount();
    render(<DensityProvider value="compact"><CalendarEventDraft data={draft(at(11), at(12))} /></DensityProvider>);
    expect(words()).not.toMatch(/overlap/i);
  });

  it('offers another free time by asking in the chat, without the event’s name', () => {
    render(<CalendarEventDraft data={draft(at(13, 30), at(14, 30))} />);
    fireEvent.click(screen.getAllByRole('button', { name: /^At .* instead$/ })[0]);
    expect(chat.ask).toHaveBeenCalledTimes(1);
    expect(chat.ask.mock.calls[0][0]).toMatch(/^Put it at .* instead\.$/);
    expect(chat.ask.mock.calls[0][0]).not.toMatch(/Dentist|Dana/);
    expect(calendar.mutateEvent).not.toHaveBeenCalled();
  });
});
