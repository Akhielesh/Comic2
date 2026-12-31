// @vitest-environment jsdom
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import type { TripBoardData, TripWhen } from '../../../shared/trip/types';
import { addDays, tripView } from '../../../shared/trip/when';
import { TimeRail } from './TimeRail';

vi.setConfig({ testTimeout: 20_000 });

// Without layout the rail draws itself 720 px wide: 216 of names, 36 for the scales, 468 for the 244 days of the window.
const PER_DAY = 468 / 244;
const atDay = (n: number) => n * PER_DAY;
const START: TripWhen = { start: '2027-05-10', nights: 6 };
const START_DAY = 70;

const moves: TripWhen[] = [];
let kept: TripWhen | null = null;
const Board: React.FC<{ board: TripBoardData; compare?: boolean }> = ({ board, compare }) => {
  const [when, setWhen] = useState(START);
  const [pinned, setPinned] = useState<TripWhen | null>(null);
  kept = pinned;
  return (
    <TimeRail
      board={board}
      view={tripView(board, when)}
      onWhen={(w) => {
        moves.push(w);
        setWhen(w);
      }}
      compare={pinned}
      onCompare={compare ? setPinned : undefined}
      mode="page"
    />
  );
};
const show = (change?: (b: TripBoardData) => void, compare = true) => {
  const board = sampleTripBoard();
  change?.(board);
  return render(<Board board={board} compare={compare} />);
};
const last = () => moves[moves.length - 1];
const mover = () => screen.getByRole('slider', { name: 'Dates of the trip' });
const end = () => screen.getByRole('slider', { name: 'Length of the stay' });
const surface = () => document.querySelector('[data-rail=""]') as HTMLElement;
const fire = (type: 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel', x: number, over: { y?: number; on?: Element; pointerType?: string } = {}) =>
  fireEvent[type](over.on ?? surface(), { pointerType: over.pointerType ?? 'mouse', pointerId: 1, clientX: x, clientY: over.y ?? 0, button: 0, buttons: 1 });
const frame = () => act(() => void vi.advanceTimersByTime(20));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'performance'] });
  moves.length = 0;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => '' } as DOMRect);
  (HTMLElement.prototype as unknown as { setPointerCapture: unknown }).setPointerCapture = vi.fn();
  if (typeof window.PointerEvent === 'undefined') {
    class PE extends MouseEvent {
      pointerType: string;
      pointerId: number;
      constructor(type: string, init: PointerEventInit) {
        super(type, init);
        this.pointerType = init.pointerType ?? '';
        this.pointerId = init.pointerId ?? 0;
      }
    }
    vi.stubGlobal('PointerEvent', PE);
  }
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('what the slider says', () => {
  it('writes the dates large and says the stay, the weather and the fare to a screen reader', () => {
    show();
    expect(screen.getByText('May 10 to 16, 2027')).toBeInTheDocument();
    expect(screen.getByText('Monday to Sunday')).toBeInTheDocument();
    expect(mover()).toHaveAttribute('aria-valuetext', 'May 10 to 16, 2027, 6 nights, usually 74 degrees, flights from $680, reported');
    expect(end()).toHaveAttribute('aria-valuetext', '6 nights, home on May 16, 2027');
    expect(end()).toHaveAttribute('aria-valuemax', '60');
  });

  it('looks for no fare, and says none is missing, when they said no flights', () => {
    show((b) => {
      b.brief.refuse = ['flight'];
      b.monthPrices = [];
    });
    expect(mover().getAttribute('aria-valuetext')).toContain('no flights, as you asked');
    expect(document.body.textContent).not.toMatch(/no fare/i);
    expect(document.querySelector('[data-fare-gap]')).toBeNull();
  });

  it('writes a suggestion as a sentence for every way a fare can be known', () => {
    show((b) => { b.monthPrices = b.monthPrices.map((p) => ({ ...p, basis: 'estimate' as const })); });
    expect(document.body.textContent).toContain('months with an estimated fare');
  });

  it('says that a month has no fare and never borrows one', () => {
    show((b) => {
      b.monthPrices = b.monthPrices.filter((p) => !['2027-05', '2027-06'].includes(p.month));
    });
    expect(mover().getAttribute('aria-valuetext')).toContain('no fare known');
    expect(screen.getAllByText('no fare known').length).toBeGreaterThan(0);
    // Two months in a row are one gap, and no bar stands in it.
    expect(document.querySelectorAll('[data-fare-gap]')).toHaveLength(1);
    expect(document.querySelector('[data-fare="2027-05"]')).toBeNull();
    expect(document.querySelectorAll('[data-fare]')).toHaveLength(6);
    // On a wide rail the box says it itself.
    expect(document.body.textContent).not.toContain('A dashed box is');
  });

  it('says that there are no weather records instead of drawing an empty lane', () => {
    show((b) => {
      b.climate = [];
    });
    expect(screen.getAllByText('not known').length).toBeGreaterThan(0);
    expect(document.querySelector('[data-lane="day"]')).toBeNull();
    expect(mover().getAttribute('aria-valuetext')).not.toContain('degrees');
  });

  it('keeps colour out of the lane that shows fares', () => {
    show();
    const lane = document.querySelector('[data-fare]')!.closest('svg')!;
    expect(lane.outerHTML).not.toMatch(/--ds-hue|--ds-chart-seq|--ds-accent/);
  });

  it('holds the same window as a table for someone who cannot see it', () => {
    show();
    const row = within(screen.getByRole('table', { name: 'The window month by month' })).getByRole('row', { name: /^June 2027/ });
    expect(row.textContent).toContain('$890, reported');
  });
});

describe('moving it by hand', () => {
  it('goes to the day that is pressed', () => {
    show();
    fire('pointerDown', atDay(150));
    frame();
    fire('pointerUp', atDay(150));
    expect(last()).toEqual({ start: addDays('2027-03-01', 150), nights: 6 });
  });

  it('keeps the grip under the pointer, one call a frame, and writes the last place at the end', () => {
    show();
    fire('pointerDown', atDay(START_DAY + 2));
    expect(moves).toHaveLength(0);
    for (let d = 3; d <= 12; d += 1) fire('pointerMove', atDay(START_DAY + d));
    expect(moves).toHaveLength(0);
    frame();
    expect(moves).toEqual([{ start: addDays(START.start, 10), nights: 6 }]);
    fire('pointerMove', atDay(START_DAY + 32));
    fire('pointerUp', atDay(START_DAY + 32));
    expect(last()).toEqual({ start: addDays(START.start, 30), nights: 6 });
  });

  it('is longer or shorter by its end, and never shorter than a night', () => {
    show();
    const from = atDay(START_DAY + 6);
    fire('pointerDown', from, { on: end() });
    fire('pointerMove', from + atDay(4));
    frame();
    expect(last()).toEqual({ start: START.start, nights: 10 });
    fire('pointerMove', 0);
    fire('pointerUp', 0);
    expect(last()).toEqual({ start: START.start, nights: 1 });
  });

  it('stops at the ends of the window', () => {
    show();
    fire('pointerDown', atDay(START_DAY + 2));
    fire('pointerMove', 5_000);
    fire('pointerUp', 5_000);
    expect(last()).toEqual({ start: '2027-10-25', nights: 6 });
  });

  it('leaves an up and down swipe to the page and takes a sideways one', () => {
    show();
    const touch = { pointerType: 'touch' };
    expect(surface().style.touchAction).toBe('pan-y');
    fire('pointerDown', atDay(START_DAY + 2), touch);
    fire('pointerMove', atDay(START_DAY + 2) + 6, { ...touch, y: 60 });
    fire('pointerCancel', atDay(START_DAY + 2) + 6, touch);
    frame();
    expect(moves).toHaveLength(0);
    fire('pointerDown', atDay(START_DAY + 2), touch);
    fire('pointerMove', atDay(START_DAY + 22), touch);
    fire('pointerUp', atDay(START_DAY + 22), touch);
    // No finger can place one day here, so a drag goes by weeks and keeps the weekday.
    expect(last()).toEqual({ start: addDays(START.start, 21), nights: 6 });
  });

  it('jumps on a tap', () => {
    show();
    fire('pointerDown', atDay(30), { pointerType: 'touch' });
    expect(moves).toHaveLength(0);
    fire('pointerUp', atDay(30), { pointerType: 'touch' });
    expect(last()).toEqual({ start: '2027-03-31', nights: 6 });
  });
});

describe('moving it by key', () => {
  it.each([
    ['ArrowRight', false, '2027-05-11'], ['ArrowLeft', false, '2027-05-09'], ['ArrowRight', true, '2027-05-17'], ['ArrowLeft', true, '2027-05-03'],
    ['PageUp', false, '2027-06-10'], ['PageDown', false, '2027-04-10'], ['Home', false, '2027-03-01'], ['End', false, '2027-10-25']
  ])('%s (shift %s) goes to %s', (key, shiftKey, start) => {
    show();
    fireEvent.keyDown(mover(), { key, shiftKey });
    expect(last()).toEqual({ start, nights: 6 });
  });

  it('changes the nights on the end of the stay', () => {
    show();
    fireEvent.keyDown(end(), { key: 'ArrowRight' });
    expect(last()).toEqual({ start: START.start, nights: 7 });
    fireEvent.keyDown(end(), { key: 'Home' });
    expect(last()).toEqual({ start: START.start, nights: 1 });
  });

  it('keeps to the last day of a shorter month', () => {
    show((b) => {
      b.brief.windowTo = '2027-12-31';
    });
    fireEvent.keyDown(mover(), { key: 'ArrowRight', shiftKey: true });
    for (let i = 0; i < 2; i += 1) fireEvent.keyDown(mover(), { key: 'ArrowRight', shiftKey: true });
    // May 31 and a month on.
    expect(last().start).toBe('2027-05-31');
    fireEvent.keyDown(mover(), { key: 'PageUp' });
    expect(last().start).toBe('2027-06-30');
  });
});

describe('moving it by word', () => {
  it('names a month of 30 days as it names one of 31', () => {
    // 468 px for 475 days: 30.5 px for May and 29.6 px for April.
    show((b) => Object.assign(b.brief, { windowFrom: '2027-02-05', windowTo: '2028-05-25' }));
    const names = within(screen.getByRole('group', { name: 'Go to a month' })).getAllByRole('button').map((b) => b.textContent);
    expect(names).toEqual(['', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', '']);
  });

  it('goes to a month and keeps the day', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'September 2027' }));
    expect(last()).toEqual({ start: '2027-09-10', nights: 6 });
    expect(screen.getByRole('button', { name: 'September 2027' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('adds and takes away a night, and nudges a day', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'One night more' }));
    expect(last()).toEqual({ start: START.start, nights: 7 });
    fireEvent.click(screen.getByRole('button', { name: 'A day later' }));
    expect(last()).toEqual({ start: '2027-05-11', nights: 7 });
  });

  it('takes exact dates and refuses a day outside the board', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Exact dates' }));
    const leave = screen.getByLabelText('First day away');
    fireEvent.change(leave, { target: { value: '2027-07-03' } });
    expect(last()).toEqual({ start: '2027-07-03', nights: 6 });
    fireEvent.change(screen.getByLabelText('Day you come home'), { target: { value: '2027-07-13' } });
    expect(last()).toEqual({ start: '2027-07-03', nights: 10 });
    const count = moves.length;
    fireEvent.change(leave, { target: { value: '2028-02-01' } });
    expect(moves).toHaveLength(count);
    expect(screen.getByText('Choose a day from Mar 1, 2027 to Oct 30, 2027')).toBeInTheDocument();
  });

  it.each([['2027-03', 'March', 'The lowest month is March'], ['2027-05', 'May', 'May is the lowest month too']])('does not call %s the cheapest when the fare found for their own days is lower', (month, _name, says) => {
    show((board) => {
      board.monthPrices.filter((m) => m.what === 'flight').forEach((m) => { m.low = m.month === month ? 520 : 900; if (m.high) m.high = 950; });
      const flight = board.legs.find((l) => l.kind === 'main' && l.from === board.brief.origin!.key)!.options.find((o) => o.mode === 'flight')!;
      flight.price = { low: 480, currency: 'USD', per: 'person', basis: 'live', covers: 'round trip', when: '2027-05-10', src: flight.src };
    });
    const list = screen.getByRole('list', { name: 'Dates worth looking at' });
    expect(within(list).queryByRole('button', { name: /Cheapest month/ })).toBeNull();
    expect(within(list).getByText('Your dates have the lowest fare, from $480')).toBeInTheDocument();
    expect(within(list).getByText(`${says}, from $520, reported`)).toBeInTheDocument();
  });

  it('says what each suggestion is based on, and goes there', () => {
    show();
    const list = screen.getByRole('list', { name: 'Dates worth looking at' });
    const cheap = within(list).getByRole('button', { name: /Cheapest month: March, from \$520/ });
    expect(cheap.textContent).toContain('The lowest of 8 months with a reported fare');
    expect(within(list).getByRole('button', { name: /^Better weather/ }).textContent).toMatch(/Rain on 1 day in \d+, not 1 day in \d+\. Highs of \d+ to \d+°, not \d+ to \d+°/);
    expect(within(list).getByRole('button', { name: /^Quietest: March/ }).textContent).toContain('says Wikivoyage');
    // Resting on it shows where it is.
    fireEvent.focus(cheap);
    expect(document.querySelector('[data-slice="ghost"]')).not.toBeNull();
    fireEvent.click(cheap);
    expect(last()).toEqual({ start: '2027-03-10', nights: 6 });
    expect(document.querySelector('[data-slice="ghost"]')).toBeNull();
  });

  it('says that a better week is weighed by past years when their own days have a forecast', () => {
    show((b) => { b.forecast = Array.from({ length: 7 }, (_, i) => ({ placeKey: 'lisbon', date: `2027-05-${10 + i}`, highC: 30, lowC: 20, rainChance: 5, src: [b.sources[0].key] })); });
    expect(screen.getByRole('button', { name: /^Better weather/ }).textContent).toMatch(/In past years: rain on 1 day in \d+, not 1 day in \d+, highs of/);
  });

  it('never calls their dates among the best when only no week is clearly better', () => {
    // Every week of the year rains as often as the wettest one, which the weather section says of their dates too.
    show((b) => b.climate.forEach((c) => { c.weeks = c.weeks.map(() => c.weeks[0]).map((w, i) => ({ ...w, week: c.weeks[i].week })); }));
    const row = screen.getByText('No week of these months has clearly better weather').closest('li')!;
    expect(row.textContent).toMatch(/Your dates: highs of \d+ to \d+°, rain on/);
  });

  it('is said with one full stop, also when the page it was read on wrote its own', () => {
    show((b) => (b.events[0].effect = 'Many shops and museums close.'));
    expect(screen.getByRole('button', { name: 'Freedom Day, Apr 25. Many shops and museums close. Go to these dates' })).toBeInTheDocument();
  });

  it('goes to a date on the calendar, and the arrows walk along it', () => {
    show();
    const first = screen.getByRole('button', { name: 'Freedom Day, Apr 25. Many shops and museums close. Go to these dates' });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Festas de Lisboa, Jun 1 to 30/ }));
    fireEvent.click(first);
    expect(last()).toEqual({ start: '2027-04-25', nights: 6 });
  });
});

describe('keeping dates to compare', () => {
  it('pins the current dates, shows them, and goes back to them', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Keep to compare' }));
    expect(kept).toEqual(START);
    fireEvent.keyDown(mover(), { key: 'PageUp' });
    expect(document.querySelector('[data-slice="kept"]')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Go back to May 10 to 16' }));
    expect(last()).toEqual(START);
    fireEvent.click(screen.getByRole('button', { name: 'Stop comparing' }));
    expect(kept).toBeNull();
  });

  it('has no pin where nothing can be compared', () => {
    show(undefined, false);
    expect(screen.queryByRole('button', { name: 'Keep to compare' })).toBeNull();
  });
});
