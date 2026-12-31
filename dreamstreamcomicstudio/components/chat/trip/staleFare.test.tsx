// A fare a service returned for one exact day is for that day and that length of trip. On every other choice of dates
// the board may still show it, but never as the live price of those dates, in any of the places that name it.
import React from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import type { TripBoardData, TripWhen } from '../../../shared/trip/types';
import { tripView } from '../../../shared/trip/when';
import { NO_EDITS } from './contract';
import { PriceSection } from './PriceSection';
import { SlimRail } from './SlimRail';
import { TimeRail } from './TimeRail';
import { TripBoardView } from './TripBoardView';
import { TripDigest } from './TripDigest';

/** One live fare for June, asked for Jun 28 and 6 nights. */
const board = (): TripBoardData => {
  const b = sampleTripBoard();
  b.monthPrices = b.monthPrices.map((p) => (p.month === '2027-06' ? { ...p, low: 890, high: undefined, when: '2027-06-28', basis: 'live', covers: 'round trip, economy; for these exact dates only' } : p));
  b.legs = [];
  return b;
};
const ASKED: TripWhen = { start: '2027-06-28', nights: 6 };
const OTHER: TripWhen = { start: '2027-06-03', nights: 9 };
const PLACES: [string, React.FC<{ when: TripWhen }>][] = [
  ['the slider', ({ when }) => <TimeRail board={board()} view={tripView(board(), when)} onWhen={vi.fn()} compare={null} mode="page" />],
  ['the slim bar', ({ when }) => <SlimRail board={board()} view={tripView(board(), when)} shown onWhen={vi.fn()} />],
  ['the prices', ({ when }) => <PriceSection board={board()} view={tripView(board(), when)} edits={NO_EDITS} mode="page" />],
  ['the card', ({ when }) => <TripDigest board={board()} when={when} onWhen={vi.fn()} edits={NO_EDITS} />],
  ['the page', ({ when }) => <TripBoardView board={board()} when={when} onWhen={vi.fn()} edits={NO_EDITS} mode="page" />]
];

describe.each(PLACES)('a fare seen for one day, in %s', (_where, Show) => {
  it('is not called a live price for other dates', () => {
    const { container, unmount } = render(<Show when={OTHER} />);
    const text = container.textContent!;
    expect(text).toMatch(/seen for Jun 28, 6 nights, not for your dates|not for your dates|for other dates|other dates/i);
    expect(text).not.toMatch(/live price(?!s, each)/i);
    expect(text).not.toContain('for these exact dates only');
    unmount();
  });
});

it('is a live price on the very day and length it was asked for', () => {
  const { container } = render(<PriceSection board={board()} view={tripView(board(), ASKED)} edits={NO_EDITS} mode="page" />);
  expect(container.textContent).toMatch(/live price/i);
  expect(container.textContent).not.toContain('not for your dates');
});
