/** The person's own trip, once picks from a trip board are in it: what is still to book, and what is only an estimate. */
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDataset, listDatasets, loadDatasets, resetDatasetsForTests } from '../../../../services/board/datasets';
import { blankData } from '../../../../shared/board/data/shapes';
import { addDays, dayOf } from '../../../../shared/board/data/dates';
import type { TripData } from '../../../../shared/board/data/types';
import type { TileSize } from '../../../../shared/board/types';
import { ToastHost } from '../../../ds';
import { PersonalTile } from './PersonalTile';

vi.mock('../../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.setConfig({ testTimeout: 20_000 });

const today = dayOf(new Date());
const start = addDays(today, 40);
const show = (view: string, size: TileSize = 'l') => render(<><PersonalTile tile={{ id: 't1', tool: 'my_trip', args: {}, view, density: 'compact' }} size={size} density="compact" onImport={vi.fn()} /><ToastHost /></>);
const trip = () => listDatasets('trip')[0].data as TripData;
beforeEach(async () => {
  localStorage.clear();
  resetDatasetsForTests();
  await loadDatasets();
  createDataset('trip', {
    data: {
      ...blankData('trip'), destination: 'Lisbon', start, end: addDays(start, 6),
      stops: [
        { id: 'tb|x|stay', date: start, endDate: addDays(start, 3), kind: 'stay', title: 'Harbour house', place: 'Lisbon', toBook: true },
        { id: 'own', date: start, time: '09:30', kind: 'flight', title: 'Flight home', ref: 'QX7PLM' }
      ],
      planned: [
        { id: 'p1', label: 'Flights', low: 900, high: 1200, currency: 'USD', basis: 'live' },
        { id: 'p2', label: 'Food', low: 200, high: 300, currency: 'USD', basis: 'estimate', how: 'Three meals a day' }
      ]
    }
  });
});
afterEach(cleanup);

describe('a trip with picks from a board', () => {
  it('says what is not booked yet, and lets it be marked as booked with Undo', async () => {
    show('bookings');
    const tile = await screen.findByRole('article', { name: 'Bookings' }, { timeout: 8000 }).catch(() => screen.getByText('Harbour house').closest('section, article, div')!);
    await waitFor(() => expect(tile.ownerDocument.body).toHaveTextContent('1 of 2 still to book'));
    expect(screen.getByText(/Not booked yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mark as booked: Harbour house' }));
    expect(trip().stops.find((s) => s.title === 'Harbour house')?.toBook).toBe(false);
    expect(screen.queryByText(/Not booked yet/)).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(trip().stops.find((s) => s.title === 'Harbour house')?.toBook).toBe(true));
  });
  it('counts as booked once a booking code is typed in', async () => {
    show('bookings');
    fireEvent.click((await screen.findByText('Harbour house', {}, { timeout: 8000 })).closest('button')!);
    fireEvent.change(await screen.findByLabelText(/Booking code/), { target: { value: 'HH-20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(trip().stops.find((s) => s.title === 'Harbour house')).toMatchObject({ ref: 'HH-20', toBook: false });
  });
  it('puts the count on the small tile', async () => {
    show('bookings', 's');
    expect(await screen.findByText('Still to book', {}, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.getByText('Harbour house')).toBeInTheDocument();
  });
  it('shows the estimates as estimates, and never counts them as spent', async () => {
    show('budget');
    const plan = await screen.findByRole('region', { name: 'What the plan should cost' }, { timeout: 8000 });
    expect(plan).toHaveTextContent('$1,100 to $1,500');
    expect(within(plan).getByText('live price')).toBeInTheDocument();
    expect(within(plan).getByText('estimate')).toBeInTheDocument();
    expect(screen.getByText('spent and booked').previousSibling).toHaveTextContent('$0');
  });
});
