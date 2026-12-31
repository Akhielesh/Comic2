// What a map service only lends is asked for the journey somebody is looking at, and the way from the airport for the
// hour they land.
import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.hoisted(() => vi.fn());
vi.mock('../../../services/apiClient', async (real) => ({ ...(await real<object>()), post }));
import { NO_LATE_WORDS } from '../../../shared/trip/landing';
import { withoutLent, type LentAsk } from '../../../shared/trip/lent';
import { sampleTripBoard } from '../../../shared/trip/sample';
import type { TripBoardData, TripLeg, TripOption } from '../../../shared/trip/types';
import { tripView } from '../../../shared/trip/when';
import { resetLentFactsForTests, useLentFacts } from '../../../services/board/lentFacts';
import { NO_EDITS } from './contract';
import { LegSection } from './LegSection';

vi.setConfig({ testTimeout: 30_000 });

class FakeObserver {
  static all: FakeObserver[] = [];
  targets: Element[] = [];
  constructor(readonly fire: (e: unknown[]) => void) { FakeObserver.all.push(this); }
  observe(el: Element) { this.targets.push(el); }
  unobserve(el: Element) { this.targets = this.targets.filter((t) => t !== el); }
  disconnect() { this.targets = []; }
}
beforeEach(() => {
  FakeObserver.all = [];
  vi.stubGlobal('IntersectionObserver', FakeObserver);
  resetLentFactsForTests();
  post.mockReset().mockImplementation(async (_url: string, body: { legs: (string | LentAsk)[] }) => ({ legs: body.legs.map((l) => ({ key: typeof l === 'string' ? l : l.key, ways: [{ mode: 'train', name: 'Sample line', minutes: 95, basis: 'live' }] })) }));
});
afterEach(() => vi.unstubAllGlobals());

const MAPS = { key: 'maps', url: 'https://www.google.com/maps/dir/?api=1&travelmode=transit', title: 'Google Maps: Sample Airport (LIS) to Lisbon', site: 'google.com', credit: 'Google Maps', readAt: '2026-12-01T00:00:00Z' };
const train = (key: string): TripOption => ({ key, mode: 'train', name: 'Sample line', minutes: 180, minutesBasis: 'live', pros: [], cons: [], links: [], src: ['maps'] });
const Page: React.FC<{ board: TripBoardData; picked?: string[]; start?: string }> = ({ board, picked = [], start = '2027-05-10' }) => {
  const when = { start, nights: board.brief.nights };
  const edits = { ...NO_EDITS, picked: new Set(picked) };
  const shown = useLentFacts(board, when, true);
  return <LegSection board={shown} view={tripView(shown, when, edits.picked)} edits={edits} mode="page" onWhen={() => undefined} />;
};
/** Which journeys are on screen now, as the browser tells it. */
const look = async (...keys: string[]) => {
  await act(async () => {
    for (const o of FakeObserver.all) {
      const legs = o.targets.filter((t) => t.hasAttribute('data-leg'));
      if (legs.length) o.fire(legs.map((target) => ({ target, isIntersecting: keys.includes(target.getAttribute('data-leg')!) })));
    }
  });
};
const words = (el: Element | null): string => (el?.textContent ?? '').replace(/\s+/g, ' ');
const legEl = (key: string) => document.querySelector(`[data-leg="${key}"]`)!;

describe('a saved board of five stops', () => {
  const five = (): TripBoardData => {
    const b = sampleTripBoard();
    const names = ['Aveiro', 'Braga', 'Coimbra', 'Douro', 'Evora'];
    const stops = names.map((name, i) => ({ ...b.brief.stops[0], key: name.toLowerCase(), name, lat: 38 + i / 2, nights: 2 }));
    const legs = [...stops.slice(1).map((s, i) => [stops[i], s]), [stops[4], stops[0]]].map(([from, to], i): TripLeg => ({ key: `ground-${i}`, kind: 'between', from: from.key, to: to.key, fromName: from.name, toName: to.name, options: [train(`t${i}`)] }));
    return withoutLent({ ...b, runId: 'five', brief: { ...b.brief, nights: 10, stops }, sources: [...b.sources, MAPS], legs, stays: [], food: [], sights: [], days: [], gaps: [] });
  };
  const askedFor = () => post.mock.calls.map((c) => c[1].legs);

  it('asks one question when it opens, for the journey on screen, and not five', async () => {
    render(<Page board={five()} />);
    expect(post).not.toHaveBeenCalled();
    await look('ground-0');
    await waitFor(() => expect(words(legEl('ground-0'))).toContain('1 h 35 min'));
    expect(askedFor()).toEqual([['ground-0']]);
    expect(words(legEl('ground-3'))).not.toContain('1 h 35 min');
    // Further down: only what has come into sight, and nothing again on the way back.
    await look('ground-1', 'ground-2');
    await waitFor(() => expect(words(legEl('ground-2'))).toContain('1 h 35 min'));
    await look('ground-0');
    expect(askedFor()).toEqual([['ground-0'], ['ground-1', 'ground-2']]);
  });
});

describe('landing', () => {
  const WAY_IN = 'ground-lis-lisbon';
  const landing = (over: { arrives?: string; ways?: TripOption[]; refuse?: TripBoardData['brief']['refuse']; maps?: boolean; days?: number } = {}): TripBoardData => {
    const b = sampleTripBoard();
    const fly = b.legs.find((l) => l.from === b.brief.origin!.key)!;
    const flight = fly.options.find((o) => o.mode === 'flight')!;
    const a = { ...flight, key: 'fly-a', name: 'Sample Air', departs: '2027-05-10T10:00', arrives: over.arrives ?? '2027-05-10T23:40' };
    return {
      ...b, runId: 'land', sources: over.maps === false ? b.sources : [...b.sources, MAPS], days: [],
      brief: { ...b.brief, ...(over.refuse ? { refuse: over.refuse } : {}) },
      legs: [
        { ...fly, options: [a, { ...a, key: 'fly-b', name: 'Morning Air', departs: '2027-05-10T21:00', arrives: '2027-05-11T09:20' }] },
        { key: WAY_IN, kind: 'local', from: 'Sample Airport (LIS)', to: 'lisbon', fromName: 'Sample Airport (LIS)', toName: 'Lisbon', options: over.ways ?? [{ ...train('metro'), mode: 'metro', name: 'Red Line', runs: 'Every 6 minutes in the morning', src: over.maps === false ? [b.sources[0].key] : ['maps'] }] }
      ],
      gaps: [{ key: `${WAY_IN}-gap`, section: 'ground', placeKey: 'lisbon', text: `No published taxi fare was found from Sample Airport (LIS) to Lisbon. ${NO_LATE_WORDS}`, links: [] }]
    };
  };
  const said = () => words(document.querySelector('[data-landing]'));
  const answers = (hour: string, ways: object[]) => post.mockImplementation(async (_url: string, body: { legs: LentAsk[] }) => ({ legs: body.legs.map(({ key, at }) => ({ key, at, hour, ways })) }));
  const red = { mode: 'metro', name: 'Red Line', minutes: 32, stops: 0, runs: 'Every 20 minutes at that hour', basis: 'live' };

  it('asks for the hour the flight lands, and says what leaves then with where it is from', async () => {
    answers('read', [{ ...red, leaves: '2027-05-11T00:12' }]);
    render(<Page board={landing()} picked={['fly-a']} />);
    await look(WAY_IN);
    await waitFor(() => expect(said()).toContain('Red Line: leaves at 12:12 AM, 32 min, no changes, every 20 minutes at that hour'));
    expect(post.mock.calls.map((c) => c[1].legs)).toEqual([[{ key: WAY_IN, at: '2027-05-10T23:40', figures: false }]]);
    expect(said()).toContain('You land at 11:40 PM on Mon, May 10. At that hour the timetable gives:');
    expect(said()).toContain('From Google Maps. Count in the time to get off and to fetch your bags.');
    expect(within(document.querySelector<HTMLElement>('[data-landing]')!).getByRole('link', { name: /Open the route/ })).toHaveAttribute('href', MAPS.url);
    // The general word about landing late has nothing to add, and the rest of that line stays.
    expect(words(document.querySelector(`[data-gap="${WAY_IN}-gap"]`))).toBe('No published taxi fare was found from Sample Airport (LIS) to Lisbon.');
  });

  it('says how long nothing runs, and that nothing does', async () => {
    answers('read', [{ ...red, leaves: '2027-05-11T05:12' }]);
    const { rerender } = render(<Page board={landing()} />);
    await look(WAY_IN);
    await waitFor(() => expect(said()).toContain('The first ride in the timetable leaves at 5:12 AM. Until then, plan on a taxi or a ride.'));
    // Nobody picked a flight: the first one is named.
    expect(said()).toContain('You land at 11:40 PM on Mon, May 10 with Sample Air.');
    answers('typical', []);
    rerender(<Page board={landing()} picked={['fly-b']} />);
    await waitFor(() => expect(said()).toContain('You land at 9:20 AM on Tue, May 11. The timetable gives no train or bus at that hour.'));
    expect(said()).toContain('for the same weekday in another week. The timetable of May 11 is not out yet');
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('says that the hour was not checked where there is no timetable, and names what runs at night only from a page', async () => {
    answers('unchecked', []);
    const page = { ...train('n1'), mode: 'bus' as const, name: 'Night bus 1', minutes: 50, runs: 'All night, every 30 minutes', src: ['s-page'] };
    const board = landing({ ways: [{ ...train('metro'), mode: 'metro', name: 'Red Line', runs: 'Every 6 minutes in the morning' }, page] });
    board.sources = [...board.sources, { key: 's-page', url: 'https://airport.example/bus', title: 'Buses', site: 'airport.example', readAt: '2026-12-01T00:00:00Z', snippet: 'All night, every 30 minutes' }];
    render(<Page board={board} picked={['fly-a']} />);
    await look(WAY_IN);
    await waitFor(() => expect(said()).toContain('Whether trains and buses still run at that hour was not checked.'));
    expect(words(screen.getByRole('list', { name: 'What was read about late hours' }))).toContain('Night bus 1: All night, every 30 minutes');
    expect(words(screen.getByRole('list', { name: 'What was read about late hours' }))).not.toContain('Red Line');
    expect(said()).not.toContain('Google Maps');
  });

  it('asks nobody when no map service is on the board, or the flight is one of other dates', async () => {
    const { rerender } = render(<Page board={landing({ maps: false })} />);
    await look(WAY_IN);
    expect(said()).toContain('was not checked');
    rerender(<Page board={{ ...landing(), runId: 'other' }} start="2027-05-20" />);
    await look(WAY_IN);
    expect(document.querySelector('[data-landing]')).toBeNull();
    expect(words(document.querySelector(`[data-gap="${WAY_IN}-gap"]`))).toContain('If you land late, check first');
    expect(post).not.toHaveBeenCalled();
  });
});
