// A tour's card never covers what it points at while the screen has room for both: its height is measured, not guessed.
import React from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GuideHost, startTour } from './Guide';

const screenIs = (w: number, h: number) => {
  Object.defineProperty(window, 'innerWidth', { value: w, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: h, configurable: true });
};
const [W, H] = [window.innerWidth, window.innerHeight];

let cardHeight = 218;
beforeEach(() => {
  // jsdom has no scrollIntoView and lays nothing out.
  Element.prototype.scrollIntoView = () => undefined;
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('tour-card') ? cardHeight : 0;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  screenIs(W, H);
});

/** Open the calls tour on its second step, "Call anyone", which points at `target`. */
const cardFor = (target: { left: number; top: number; width: number; height: number }) => {
  const { container, getByText } = render(<><div data-tour="calls-search" /><GuideHost screenTour={null} /></>);
  const el = container.querySelector('[data-tour]')!;
  el.getBoundingClientRect = () => new DOMRect(target.left, target.top, target.width, target.height);
  act(() => startTour('calls'));
  act(() => getByText('Next').click());
  const { top, left, width } = document.querySelector<HTMLElement>('.tour-card')!.style;
  return { top: parseFloat(top), left: parseFloat(left), right: parseFloat(left) + parseFloat(width), bottom: parseFloat(top) + cardHeight };
};

describe('where the tour card goes', () => {
  it('above a tab at the bottom of a phone, whole, however long its words are', () => {
    screenIs(360, 640);
    for (cardHeight of [157, 218, 260]) {
      const card = cardFor({ left: 60, top: 581, width: 50, height: 53 });
      expect(card.bottom, `${cardHeight}`).toBeLessThanOrEqual(581 - 8);
      expect(card.top).toBeGreaterThanOrEqual(12);
      document.body.innerHTML = '';
    }
  });

  it('below what it points at when there is room, and beside it on a phone held sideways', () => {
    cardHeight = 218;
    screenIs(1280, 800);
    expect(cardFor({ left: 400, top: 100, width: 300, height: 40 }).top).toBeGreaterThanOrEqual(140 + 8);
    document.body.innerHTML = '';
    screenIs(844, 390);
    const card = cardFor({ left: 12, top: 172, width: 200, height: 42 });
    expect(card.left).toBeGreaterThanOrEqual(212 + 8);
    expect([card.top >= 12, card.bottom <= 390, card.right <= 844]).toEqual([true, true, true]);
  });
});
