// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DashboardArtifact, DashboardWidget } from '../../../apiTypes';
import { tellDashboard, untilWords } from './data/dashboardModel';
import { onGlobe } from './data/Globe';
import { DensityProvider } from './kit';
import { DashboardCard } from './DashboardCard';

const NOW = Date.parse('2026-03-02T09:00:00Z');
const HOUR = 3_600_000;
beforeEach(() => window.localStorage.clear());
afterEach(cleanup);
const tell = (...widgets: DashboardWidget[]) => tellDashboard(widgets, {}, NOW);

describe('what a dashboard says first', () => {
  it('names the date that is coming and what is next, and does not repeat them below', () => {
    const { say, facts } = tell(
      { id: 'a', kind: 'countdown', title: 'The flight leaves', target: new Date(NOW + 53 * HOUR).toISOString() },
      { id: 'b', kind: 'list', title: 'To do', items: [{ text: 'Renew the passport', done: true }, { text: 'Book the train.', meta: 'by Friday' }] },
      { id: 'c', kind: 'progress', title: 'Lessons', progress: { value: 34, max: 50 } }
    );
    expect(say).toBe('The flight leaves in 2 days and 5 hours. Next: book the train, by Friday.');
    expect(facts.map((f) => [f.label, f.value, f.note])).toEqual([['To do', '1 of 2 done', undefined], ['Lessons', '68%', '34 of 50']]);
  });

  it('falls back to the numbers that moved, then to a chart, then to what is on it', () => {
    expect(tell({ id: 'a', kind: 'stat', title: 'Sales', value: 10, deltaPercent: 8 }, { id: 'b', kind: 'stat', title: 'Waste', value: 3, deltaPercent: -22 }).say).toBe('Waste down 22% and sales up 8%.');
    expect(tell({ id: 'a', kind: 'chart', title: 'Sold', chartVariant: 'bar', points: [{ x: 'Rolls', y: 20 }, { x: 'Cakes', y: 5 }] }).say).toMatch(/^Sold\. Highest: Rolls, 20/);
    expect(tell({ id: 'a', kind: 'note', title: 'A thought', text: 'x' }, { id: 'b', kind: 'links', title: 'Open these', links: [] }).say).toBe('A thought and open these.');
  });

  it('counts the parts that came empty and invents nothing for them', () => {
    const { say, facts, empty } = tell({ id: 'a', kind: 'countdown', target: 'soon' }, { id: 'b', kind: 'stat', title: 'Visits', value: '—' }, { id: 'c', kind: 'list', items: [{ text: 'Call', done: true }] });
    expect([say, empty]).toEqual(['Everything on the list is done.', 2]);
    expect(facts.map((f) => f.id)).toEqual(['c']);
  });

  it('writes a span with its two largest parts', () => {
    expect([90_000, HOUR, 25 * HOUR, 40 * 24 * HOUR].map(untilWords)).toEqual(['2 minutes', '1 hour', '1 day and 1 hour', '40 days']);
  });

  it('puts the far side of the globe behind', () => {
    expect(onGlobe({ lat: 0, lng: 0 }, { lat: 0, lng: 0 })).toEqual({ x: 110, y: 110, front: true });
    expect(onGlobe({ lat: 0, lng: 180 }, { lat: 0, lng: 0 }).front).toBe(false);
  });
});

describe('DashboardCard', () => {
  const board: DashboardArtifact = {
    title: 'Trip',
    widgets: [
      { id: 'todo', kind: 'list', title: 'Before you fly', items: [{ text: 'Passport' }, { text: 'Insurance' }] },
      { id: 'money', kind: 'stat', title: 'Left to spend', value: '$1,840' }
    ]
  };

  it('answers in a glance, with its source or the lack of one', () => {
    render(<DensityProvider value="compact"><DashboardCard data={board} /></DensityProvider>);
    expect(screen.getByText('Next: passport.')).toBeTruthy();
    expect(screen.getByText('$1,840')).toBeTruthy();
    expect(screen.getByText(/No source was named/)).toBeTruthy();
  });

  it('ticks an item, says what is next, and keeps the tick', () => {
    const { unmount } = render(<DashboardCard data={board} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Passport' }));
    expect(screen.getByText('Next: insurance.')).toBeTruthy();
    expect(screen.getByText('1 of 2 done')).toBeTruthy();
    unmount();
    render(<DashboardCard data={board} />);
    expect((screen.getByRole('checkbox', { name: 'Passport' }) as HTMLInputElement).checked).toBe(true);
  });

  it('can be put in another order from the keyboard, and back', () => {
    render(<DashboardCard data={board} />);
    const order = () => screen.getAllByRole('region').map((s) => s.getAttribute('aria-label'));
    expect(screen.queryByRole('button', { name: /^Move/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Arrange' }));
    fireEvent.click(within(screen.getAllByRole('region')[1]).getByRole('button', { name: 'Move Left to spend earlier' }));
    expect(order()).toEqual(['Left to spend', 'Before you fly']);
    fireEvent.click(screen.getByRole('button', { name: 'First order' }));
    expect(order()).toEqual(['Before you fly', 'Left to spend']);
  });
});
