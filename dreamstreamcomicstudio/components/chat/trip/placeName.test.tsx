import React from 'react';
import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import type { TripBoardData } from '../../../shared/trip/types';
import { NO_EDITS } from './contract';
import { TripBoardView } from './TripBoardView';
import { TripDigest } from './TripDigest';

vi.setConfig({ testTimeout: 60_000 });

const WHEN = { start: '2027-04-23', nights: 6 };
const RTL = /[\u0590-\u06ff]/;

/** The sample trip with its towns, hotels, kitchens, sights and carriers named in Hebrew and Arabic. */
const rightToLeft = (): TripBoardData => {
  const b = JSON.parse(JSON.stringify(sampleTripBoard()).replaceAll('Lisbon', 'ירושלים').replaceAll('Porto', 'تونس').replaceAll('Chicago', 'חיפה')) as TripBoardData;
  [...b.stays, ...b.food, ...b.sights, ...b.events, ...b.legs.flatMap((l) => l.options)].forEach((x, i) => { x.name = i % 2 ? `מלון ${'אבגדה'[i % 5]}` : `فندق ${'ابتثج'[i % 5]}`; });
  return b;
};

/** Every line in which a name would take the number behind it along: the text of a block, without the names set apart. */
const mixedUp = (root: Element): string[] =>
  [...root.querySelectorAll('p, li, dt, dd, th, td, h2, h3, h4, h5, figcaption, span')]
    .filter((el) => !el.closest('bdi, [dir], .sr-only, svg') && !el.querySelector('p, li, dt, dd, th, td, h2, h3, h4, h5, figcaption, div, ul, svg'))
    .map((el) => {
      const copy = el.cloneNode(true) as Element;
      copy.querySelectorAll('bdi, .sr-only').forEach((n) => n.replaceWith('Name'));
      copy.querySelectorAll('.block').forEach((n) => n.before('\n'));
      return (copy.textContent ?? '').replace(/\u2068[^\u2069]*\u2069/g, 'Name');
    })
    .filter((words) => RTL.test(words) && /[\u0590-\u06ff][^A-Za-z\u0590-\u06ff\n]*\d/.test(words));

describe('names that are written from right to left', () => {
  beforeEach(() => vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} }));
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the nights of a town, the time of a flight and the price of a room on their own side, on the whole board', () => {
    const { container } = render(<TripBoardView board={rightToLeft()} when={WHEN} onWhen={() => {}} edits={NO_EDITS} mode="page" />);
    const way = [...container.querySelectorAll('ol[aria-label="The way"] li')];
    expect(way.map((li) => li.querySelector('bdi')?.textContent)).toEqual(['חיפה', 'ירושלים', 'تونس']);
    expect(way[1].textContent).toBe('ירושלים 3 nights');
    expect(mixedUp(container)).toEqual([]);
  });

  it('and in the answer in the chat', () => {
    const board = rightToLeft();
    const { container } = render(<TripDigest board={board} when={WHEN} onWhen={() => {}} edits={NO_EDITS} />);
    expect(RTL.test(container.textContent ?? '')).toBe(true);
    expect(mixedUp(container)).toEqual([]);
  });
});
