// Towns that have no night of their own on the chosen dates: said in words, with no dates, sums or dated links made up
// for them, and one press to the length of trip that gives them one.
import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import type { TripBoardData, TripWhen } from '../../../shared/trip/types';
import { addDays, endOf, stopWhen, tripView } from '../../../shared/trip/when';
import { NO_EDITS, type TripSectionProps } from './contract';
import { routeOf } from './boardFacts';
import { ClimateSection } from './ClimateSection';
import { DatesSection } from './DatesSection';
import { FoodSection } from './FoodSection';
import { formatDay } from './format';
import { LegSection } from './LegSection';
import { datedLinks, daysAt, legLinks } from './listModel';
import { noNightWords, TripTooShort } from './NoNight';
import { SightSection } from './SightSection';
import { StaySection } from './StaySection';
import { StopStrip } from './StopStrip';
import { TripHero } from './TripHero';
import { tripMapModel, tripScene } from './tripMap.model';

/** Lisbon for three nights, Coimbra for one, Porto for two, with a place to stay in each. No night on the way. */
const three = (): TripBoardData => {
  const b = sampleTripBoard();
  const [lisbon, porto] = b.brief.stops;
  b.brief.stops = [{ ...lisbon, nights: 3 }, { ...lisbon, key: 'coimbra', name: 'Coimbra', lat: 40.2, lng: -8.41, nights: 1 }, { ...porto, nights: 2 }];
  b.stays = b.brief.stops.map((s, i) => ({ ...b.stays[0], key: `stay-${i}`, name: `Rooms in ${s.name}`, placeKey: s.key, pros: [], cons: [] }));
  b.food = [{ ...b.food[0], key: 'food-c', placeKey: 'coimbra', name: 'Coimbra kitchen' }];
  b.sights = [{ ...b.sights[0], key: 'sight-c', placeKey: 'coimbra', name: 'The old library' }];
  b.legs = [{ ...b.legs[1], key: 'to-coimbra', from: lisbon.key, to: 'coimbra', fromName: 'Lisbon', toName: 'Coimbra', kind: 'between' }];
  return b;
};
const DAY = '2027-05-10';
const show = (Part: React.FC<TripSectionProps>, b: TripBoardData, when: TripWhen, onWhen = vi.fn()) => {
  const view = { ...tripView(b, when), when };
  render(<Part board={b} view={view} edits={NO_EDITS} mode="page" onWhen={onWhen} />);
  return onWhen;
};
const row = (name: string): HTMLElement => screen.getByRole('heading', { name }).closest('li')!;
const dated = (el: HTMLElement): string[] => within(el).queryAllByRole('link').map((a) => a.getAttribute('href')!).filter((h) => /\d{4}-\d{2}-\d{2}/.test(h));

afterEach(() => vi.restoreAllMocks());

describe('a trip with fewer nights than towns', () => {
  const when = { start: DAY, nights: 2 };

  it('says which town has no night left, and one press makes the trip long enough', () => {
    const b = three();
    const onWhen = vi.fn();
    render(<TripTooShort brief={b.brief} view={{ when }} onWhen={onWhen} />);
    expect(screen.getByText('2 nights are too few for 3 towns. There is no night left for Coimbra.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Make it 3 nights' }));
    expect(onWhen).toHaveBeenCalledWith({ start: DAY, nights: 3 });
    expect(b.brief.stops.every((s) => stopWhen(b.brief, s.key, { start: DAY, nights: 3 }).nights === 1)).toBe(true);
  });

  it('gives a town without a night no sum, no dates and no dated link', () => {
    show(StaySection, three(), when);
    const li = row('Rooms in Coimbra');
    expect(li).not.toHaveTextContent(/for \d nights/);
    expect(dated(li)).toEqual([]);
    expect(dated(row('Rooms in Lisbon')).length).toBeGreaterThan(0);
    expect(screen.getByText('no night on this trip')).toBeInTheDocument();
    expect(screen.getByText('The trip is too short for Coimbra.')).toBeInTheDocument();
  });

  it('gives it no day in the lists of food and sights, no weather and no column of days', () => {
    const b = three();
    const { unmount } = render(<><FoodSection board={b} view={{ ...tripView(b, when), when }} edits={NO_EDITS} mode="page" /><SightSection board={b} view={{ ...tripView(b, when), when }} edits={NO_EDITS} mode="page" /></>);
    expect(dated(row('Coimbra kitchen'))).toEqual([]);
    expect(dated(row('The old library'))).toEqual([]);
    unmount();
    show(ClimateSection, b, when);
    expect(screen.queryByText('Coimbra')).toBeNull();
  });

  it('puts no day on a journey that is not made', () => {
    const b = three();
    show(LegSection, b, when);
    expect(screen.getByText('The trip is too short for Coimbra, so you do not go this way.')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(formatDay(stopWhen(b.brief, 'coimbra', when).start, 'weekday'));
    expect(b.legs[0].options.flatMap((o) => legLinks(o, b.legs[0], when, b.brief)).filter((l) => /\d{4}-?\d{2}-?\d{2}/.test(l.href))).toEqual([]);
  });

  it('says it over the pictures, in the way and on the map, never as "0 nights"', () => {
    const b = three();
    const image = { url: 'https://example.com/a.jpg', alt: 'A square', credit: 'Somebody', pageUrl: 'https://example.com' };
    b.photos = b.brief.stops.map((s) => ({ ...image, alt: s.name }));
    const view = { ...tripView(b, when), when };
    render(<><TripHero board={b} when={when} mode="card" /><StopStrip board={b} view={view} /><DatesSection board={b} view={view} edits={NO_EDITS} mode="page" /></>);
    expect(within(screen.getByRole('list', { name: 'The way' })).getByText('Coimbra').parentElement).toHaveTextContent('Coimbra no night');
    expect(within(screen.getByRole('list', { name: 'The stops' })).getByText('No night on this trip')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\b0 nights/);
    const map = tripMapModel(b, view, NO_EDITS);
    expect(map.journeys).toEqual([]);
    expect(tripMapModel(b, { ...tripView(b, { start: DAY, nights: 6 }) }, NO_EDITS).journeys.map((j) => j.key)).toEqual(['to-coimbra']);
  });
});

describe('landing the day after leaving, with one night planned at the first stop', () => {
  const board = (): TripBoardData => {
    const b = three();
    b.brief.stops = b.brief.stops.map((s, i) => ({ ...s, nights: i ? 3 : 1 }));
    b.brief.nights = 7;
    return b;
  };
  const when = { start: DAY, nights: 7, lands: 1 };

  it('says so where the rooms are, and the press gives the town a night', () => {
    const b = board();
    const onWhen = show(StaySection, b, when);
    expect(noNightWords(b.brief, 'lisbon', when)).toBe(`You land in Lisbon on ${formatDay(addDays(DAY, 1), 'weekday')} and move on that day, so there is no night there.`);
    expect(screen.getByText(noNightWords(b.brief, 'lisbon', when)!)).toBeInTheDocument();
    const li = row('Rooms in Lisbon');
    expect(dated(li)).toEqual([]);
    expect(li).not.toHaveTextContent(/for \d nights?/);
    fireEvent.click(screen.getByRole('button', { name: /^Make it \d nights$/ }));
    const to = onWhen.mock.calls[0][0] as TripWhen;
    expect(to.start).toBe(DAY);
    expect(stopWhen(b.brief, 'lisbon', { ...to, lands: 1 }).nights).toBe(1);
  });

  it('is a night in a bed when they land before dawn, and every place on the board counts it', () => {
    const b = board();
    const dawn = { ...when, early: true as const };
    const image = { url: 'https://example.com/a.jpg', alt: 'A square', credit: 'Somebody', pageUrl: 'https://example.com' };
    b.photos = b.brief.stops.map((s) => ({ ...image, alt: s.name }));
    const view = { ...tripView(b, dawn), when: dawn };
    expect(noNightWords(b.brief, 'lisbon', dawn)).toBeNull();
    const { container } = render(<TripTooShort brief={b.brief} view={{ when: dawn }} onWhen={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
    render(<><TripHero board={b} when={dawn} mode="card" /><StopStrip board={b} view={view} /><StaySection board={b} view={view} edits={NO_EDITS} mode="page" /></>);
    expect(routeOf(b.brief, dawn).map((s) => s.nights)).toEqual([undefined, 1, 3, 3]);
    expect(within(screen.getByRole('list', { name: 'The way' })).getByText('Lisbon').parentElement).toHaveTextContent('Lisbon 1 night');
    expect(within(screen.getByRole('list', { name: 'The stops' })).getByText(/^1 night, /)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/no night/i);
    const scene = tripScene(tripMapModel(b, view, NO_EDITS), b.brief, 'stays', 0, '', new Set());
    expect(scene.pins.find((p) => p.key === 'town:lisbon')?.note).toBe('1 night');
  });

  it('is a day they do have there: food and sights keep it', () => {
    const b = board();
    expect(daysAt(b.brief, 'lisbon', when)).toMatchObject({ start: addDays(DAY, 1), nights: 0 });
    expect(datedLinks([{ provider: 'X', label: 'Room', template: 'https://x.example/?in={depart}&out={return}' }], daysAt(b.brief, 'lisbon', when), b.brief, when)).toEqual([]);
    expect(datedLinks([{ provider: 'X', label: 'Table', template: 'https://x.example/?on={depart}' }], daysAt(b.brief, 'lisbon', when), b.brief, when)[0].href).toContain(addDays(DAY, 1));
  });
});

it('says nothing when every town has a night, and offers no length the dates have no room for', () => {
  const b = three();
  const { container, rerender } = render(<TripTooShort brief={b.brief} view={{ when: { start: DAY, nights: 6 } }} onWhen={vi.fn()} />);
  expect(container).toBeEmptyDOMElement();
  b.brief.windowFrom = DAY;
  b.brief.windowTo = addDays(DAY, 2);
  rerender(<TripTooShort brief={b.brief} view={{ when: { start: DAY, nights: 2 } }} onWhen={vi.fn()} />);
  expect(container).toHaveTextContent('There is no night left for Coimbra.');
  expect(screen.queryByRole('button')).toBeNull();
  expect(endOf({ start: DAY, nights: 2 })).toBe(b.brief.windowTo);
});

describe('one night for two towns, and that one in the air', () => {
  it('offers the length that gives every town a night, in one press', () => {
    const b = sampleTripBoard();
    const when = { start: '2027-06-28', nights: 1, lands: 1 };
    const onWhen = vi.fn();
    render(<TripTooShort brief={b.brief} view={{ when }} onWhen={onWhen} />);
    fireEvent.click(screen.getByRole('button', { name: /^Make it/ }));
    const next = { ...onWhen.mock.calls[0][0], lands: 1 };
    expect(b.brief.stops.map((s) => stopWhen(b.brief, s.key, next).nights)).toEqual([1, 1]);
  });
});
