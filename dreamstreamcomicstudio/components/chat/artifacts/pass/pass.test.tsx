// The boarding pass: what it counts to and from which clock, the airline's own code against the card, what the glance and
// the gate view show, and a card with next to nothing on it.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BoardingPassArtifact } from '../../../../apiTypes';
import { deviceStore } from '../../../../services/library/deviceStore';
import { libraryOwner } from '../../../../services/library/owner';
import { BoardingPass } from '../BoardingPass';
import { DensityProvider } from '../kit';
import { loadPass, savePass } from './keepPass';
import { clockIn, compareCode, readPassCode, timesOf, whenSaid } from './model';

const NOW = new Date('2026-10-15T14:00:00Z'); // 7 in the morning in San Francisco
const PASS: BoardingPassArtifact = {
  airline: 'United', flightNumber: 'UA 2402', from: { code: 'SFO', city: 'San Francisco', time: '09:15', date: '2026-10-15', tz: 'America/Los_Angeles', terminal: 'I' }, to: { code: 'HND', city: 'Tokyo', time: '13:05', tz: 'Asia/Tokyo' },
  gate: 'G92', seat: '21A', boardingGroup: '2', boardingTime: '8:35 AM', status: 'on-time', confirmation: 'K8X2QF', passenger: 'A. Traveler'
};
const CODE = `M1${'TRAVELER/A'.padEnd(20)}EK8X2QF SFOHNDUA 2402 288Y021A0034 100`;
const show = (data: BoardingPassArtifact, density: 'compact' | 'detailed') => render(<DensityProvider value={density}><BoardingPass data={data} /></DensityProvider>).container;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  URL.createObjectURL = vi.fn(() => 'blob:pass');
  URL.revokeObjectURL = vi.fn();
});
afterEach(async () => {
  cleanup();
  await deviceStore.dropFile(libraryOwner(), 'boarding-pass:ua2402-2026-10-15');
  vi.useRealTimers();
});

describe('the times', () => {
  it('reads clocks as people write them', () => {
    expect([clockIn('9:15 AM'), clockIn('12.05 am'), clockIn('1:05 pm'), clockIn('13:05 +1'), clockIn('soon'), clockIn('29:10')]).toEqual(['09:15', '00:05', '13:05', '13:05', null, null]);
  });
  it('makes moments from the day, the clock and the zone; the landing is the next such clock there', () => {
    const t = timesOf(PASS);
    expect(new Date(t.boards!).toISOString()).toBe('2026-10-15T15:35:00.000Z');
    expect(new Date(t.leaves!).toISOString()).toBe('2026-10-15T16:15:00.000Z');
    expect(new Date(t.lands!).toISOString()).toBe('2026-10-16T04:05:00.000Z');
    expect(timesOf({ ...PASS, from: { ...PASS.from, date: 'Thu 15 Oct' } })).toEqual({ boards: null, leaves: null, lands: null });
    // Boarding before midnight for a flight after it.
    const late = timesOf({ ...PASS, boardingTime: '23:40', from: { ...PASS.from, time: '00:15' } });
    expect(late.leaves! - late.boards!).toBe(35 * 60_000);
  });
  it('counts to boarding, and claims nothing about what really happened after it', () => {
    const t = timesOf(PASS);
    expect(whenSaid(PASS, t, NOW.getTime())).toBe('Boards in 1 h 35 min');
    expect(whenSaid(PASS, t, t.boards! - 26 * 3_600_000)).toBe('Tomorrow, boards in 1 day 2 h');
    expect(whenSaid(PASS, t, t.boards! + 5 * 60_000)).toBe('Boarding was planned to start 5 min ago');
    expect(whenSaid(PASS, t, t.leaves! + 60_000)).toBe('Its planned departure was 1 min ago');
  });
  it('reads the airline’s own code and says when it is for something else', () => {
    const code = readPassCode(CODE)!;
    expect(code).toEqual({ from: 'SFO', to: 'HND', flight: 'UA2402', seat: '21A' });
    expect(compareCode(code, PASS)).toEqual({ right: true, words: 'The airline\'s code is for UA2402, seat 21A.' });
    expect(compareCode(code, { ...PASS, seat: '3C' })).toMatchObject({ right: false, words: expect.stringContaining('seat 21A, this card says 3C') });
    expect(compareCode(code, { ...PASS, flightNumber: 'UA 82' }).words).toContain('not for UA 82');
    expect(readPassCode('https://example.com/checkin')).toBeNull();
  });
});

describe('the card', () => {
  it('a glance gives the four things somebody is asked for, and keeps the name and the booking code to the full card', () => {
    const text = show(PASS, 'compact').textContent!;
    expect(text).toMatch(/UA 2402 to TokyoOn time\. Boards in 1 h 35 min\.Boards(8:35|8:35\sAM)GateG92Seat21AGroup2/);
    expect(text).not.toMatch(/Traveler|K8X2QF/);
  });
  it('says what is missing, and draws no code of its own when there is no booking code', () => {
    const text = show({ airline: 'Sample Air', flightNumber: 'SA 1', from: { code: 'AAA', time: '18:40' }, to: { code: 'BBB' } }, 'detailed').textContent!;
    expect(text).toContain('Not known yet: gate, seat, boarding time.');
    expect(screen.queryByRole('img', { name: /QR code/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show at the gate' })).toBeNull();
  });
  it('the gate view shows the figures, and the airline’s own pass once a picture of it is kept', async () => {
    show(PASS, 'compact');
    fireEvent.click(screen.getByRole('button', { name: 'Show at the gate' }));
    const gate = screen.getByRole('dialog', { name: 'UA 2402 to Tokyo' });
    expect(gate.textContent).toContain('GateG92Seat21A');
    expect(gate.querySelector('img')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    cleanup();
    await act(() => savePass('ua2402-2026-10-15', new Blob(['x'], { type: 'image/png' })));
    show(PASS, 'compact');
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'Show at the gate' }));
    expect(screen.getByRole('img', { name: "Your airline's boarding pass" })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Turn it' }));
    expect(screen.getByRole('img', { name: "Your airline's boarding pass" }).hasAttribute('data-turned')).toBe(true);
  });
  it('a kept picture can be removed', async () => {
    await act(() => savePass('ua2402-2026-10-15', new Blob(['x'], { type: 'image/png' })));
    show(PASS, 'detailed');
    fireEvent.click(await screen.findByRole('button', { name: 'Remove it' }));
    expect(screen.getByRole('button', { name: 'Add a picture of the pass' })).toBeTruthy();
    await waitFor(async () => expect(await loadPass('ua2402-2026-10-15')).toBeNull());
  });
  it('checking it live asks the chat', () => {
    const asked = vi.fn();
    window.addEventListener('dreamstream:send', asked);
    show(PASS, 'detailed');
    fireEvent.click(screen.getByRole('button', { name: 'Check it live' }));
    expect((asked.mock.calls[0][0] as CustomEvent).detail.text).toBe('What is the live status of flight UA 2402?');
    window.removeEventListener('dreamstream:send', asked);
  });
});
