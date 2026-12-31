// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RentOrBuyArtifact } from '../../../apiTypes';
import { runHome } from '../../../shared/homes/rentOrBuy';
import { answerWords, money } from '../../../shared/homes/words';
import { setBoardSessionUser } from '../../../services/board/owner';
import { SAMPLE_HOMES } from '../gallery/homeDemos';
import { RentOrBuyCard } from './RentOrBuyCard';
import { partsOf } from './homes/Breakdown';
import { typedFigure } from './homes/Figures';
import { savedPlan } from './homes/usePlan';
import { DensityProvider } from './kit';
import { CardFrameProvider } from './kit/flow';
import { WidgetViewProvider } from './kit/viewState';

let width = 800;
beforeEach(() => {
  window.localStorage.clear();
  width = 800;
  vi.stubGlobal('ResizeObserver', class {
    constructor(private tell: (e: unknown[]) => void) {}
    observe(target: Element) { this.tell([{ target, contentRect: { width, height: 200 }, borderBoxSize: [{ inlineSize: width, blockSize: 200 }], contentBoxSize: [{ inlineSize: width, blockSize: 200 }] }]); }
    unobserve() {}
    disconnect() {}
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = (data: RentOrBuyArtifact, { compact = false, showAll }: { compact?: boolean; showAll?: () => void } = {}) =>
  render(
    <WidgetViewProvider>
      <CardFrameProvider value={{ framed: true, inAnswer: true, edged: false, showAll }}>
        <DensityProvider value={compact ? 'compact' : 'detailed'}><RentOrBuyCard data={data} /></DensityProvider>
      </CardFrameProvider>
    </WidgetViewProvider>
  );
const slider = (name: string | RegExp): HTMLInputElement => screen.getAllByLabelText(name).find((el): el is HTMLInputElement => el instanceof HTMLInputElement && el.type === 'range')!;
const field = (name: string | RegExp): HTMLInputElement => screen.getAllByLabelText(name).find((el): el is HTMLInputElement => el instanceof HTMLInputElement && el.type !== 'range')!;
const title = (): string => screen.getAllByRole('heading', { level: 3 })[0].textContent!;
const type = (name: string, text: string) => {
  const input = field(name);
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: text } });
  fireEvent.blur(input);
};

describe('rent or buy', () => {
  // An answer in the chat, not a made-up card: what is set on it stays in this browser.
  const real = (o: Partial<RentOrBuyArtifact> = {}): RentOrBuyArtifact => ({ ...SAMPLE_HOMES.compare, id: 'home', readAt: '2026-12-01T10:00:00Z', example: undefined, ...o });

  it('leads with the year buying comes out ahead, and the same sums stand in the breakdown', () => {
    const d = SAMPLE_HOMES.compare;
    show(d);
    const run = runHome(d.figures, { compounding: 'month' });
    expect(title()).toBe(answerWords(run));
    const year = run.years[d.figures.stay - 1];
    const sums = screen.getByText('Buying in all').closest('div')!;
    expect(within(sums).getByText(money(year.buy.total, 'USD'))).toBeTruthy();
    expect(screen.getByText(/not advice/)).toBeTruthy();
  });

  it('lays the parts of a year end to end, so they add up to the total', () => {
    const y = runHome(SAMPLE_HOMES.compare.figures).years[7];
    const parts = partsOf(y);
    const steps = parts.filter((p) => !p.sum);
    expect(steps.reduce((n, p) => n + p.amount, 0)).toBeCloseTo(y.buy.total, 6);
    const last = steps[steps.length - 1];
    expect(last.back ? last.from : last.to).toBeCloseTo(parts[parts.length - 1].amount, 6);
  });

  it('moves the answer at once when a figure is typed or dragged, and keeps it for the next time', () => {
    const d = real();
    const { unmount } = show(d);
    const before = title();
    type('Rent a month', '1,200');
    expect(title()).not.toBe(before);
    expect(title()).toBe(answerWords(runHome({ ...d.figures, rent: 1_200 }, { compounding: 'month' })));
    fireEvent.change(slider('You stay'), { target: { value: '20' } });
    expect(screen.getByText('What 20 years cost')).toBeTruthy();
    expect(savedPlan(d).own).toEqual({ rent: 1_200, stay: 20 });
    unmount();
    show(d);
    expect(field('Rent a month').value).toBe('$1,200');
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
    expect(field('Rent a month').value).toBe('$2,600');
  });

  it('opens a new answer on what was just said, not on what was dragged under the one before', () => {
    const first = real();
    const { unmount } = show(first);
    type('Loan rate', '9');
    unmount();
    const next = real({ readAt: '2026-12-01T10:05:00Z', figures: { ...first.figures, rate: 5.5 } });
    show(next);
    expect(field('Loan rate').value).toBe('5.5%');
    expect(title()).toBe(answerWords(runHome(next.figures, { compounding: 'month' })));
    expect(savedPlan(first).own).toEqual({ rate: 9 });
  });

  it('shows what someone set to their own account only', () => {
    const d = real();
    setBoardSessionUser('someone');
    const { unmount } = show(d);
    type('Home price', '777000');
    expect(savedPlan(d).own).toEqual({ price: 777_000 });
    act(() => setBoardSessionUser('someone-else'));
    expect(field('Home price').value).toBe('$480,000');
    expect(savedPlan(d).own).toEqual({});
    unmount();
    act(() => setBoardSessionUser('someone'));
    show(d);
    expect(field('Home price').value).toBe('$777,000');
    act(() => setBoardSessionUser(null));
  });

  it('draws all three views from a saved half year and from figures that are missing', () => {
    for (const stay of [2.5, 0.5, Number.NaN]) for (const asks of ['compare', 'afford', 'loan'] as const) {
      const { rent: _rent, ...figures } = { ...SAMPLE_HOMES.compare.figures, stay };
      const d = real({ asks, figures: figures as RentOrBuyArtifact['figures'], from: {} });
      show(d, { compact: true });
      expect(title()).toBeTruthy();
      cleanup();
      show(d);
      fireEvent.click(screen.getByText('The loan'));
      fireEvent.click(screen.getByText('What I can afford'));
      fireEvent.click(screen.getByText('Rent or buy'));
      fireEvent.click(screen.getByRole('button', { name: 'Keep these to compare' }));
      expect(slider('You stay').value).toBe(stay === 2.5 ? '3' : Number.isNaN(stay) ? '7' : '1');
      cleanup();
      window.localStorage.clear();
    }
  });

  it('names no year outside the United States until there is a loan rate, and says at which rate the answer turns', () => {
    const d = SAMPLE_HOMES.noRate;
    show(d);
    expect(title()).toBe('Your loan rate decides this one.');
    expect(screen.getByText(/For 7 years, buying only costs less if the loan rate is [\d.]+% or less\. The loan rate of 5% is a guess/)).toBeTruthy();
    // The guess is right for them: typing the same figure makes it theirs.
    type('Loan rate', '5');
    expect(title()).toBe(answerWords(runHome(d.figures, { compounding: 'month' })));
    cleanup();
    show({ ...d, id: 'another' }, { compact: true });
    expect(slider('Loan rate')).toBeTruthy();
    expect(title()).toBe('Your loan rate decides this one.');
  });

  it('marks a figure that could not be confirmed as filled in, and asks to check it', () => {
    show({ ...SAMPLE_HOMES.compare, id: 'filled', from: { ...SAMPLE_HOMES.compare.from, price: { from: 'guess', filled: true, note: 'Filled in for you. Check it.' } } });
    expect(screen.getByText(/Check the price: filled in for you\./)).toBeTruthy();
    expect(screen.getByText('Filled in for you, check it')).toBeTruthy();
  });

  it('says that a stay of half years was rounded, where the slider is', () => {
    show({ ...SAMPLE_HOMES.compare, id: 'half', from: { ...SAMPLE_HOMES.compare.from, stay: { from: 'person', note: 'You said 2.5 years. The sums count whole years, so this is 3 years.' } } }, { compact: true });
    expect(screen.getByText(/You said 2\.5 years/)).toBeTruthy();
    fireEvent.change(slider('You stay'), { target: { value: '5' } });
    expect(screen.queryByText(/You said 2\.5 years/)).toBeNull();
  });

  it('takes a typed figure as people write it, and leaves the old one when it is not a figure', () => {
    expect(typedFigure('480k', true)).toBe(480_000);
    expect(typedFigure('$1.2m', true)).toBe(1_200_000);
    expect(typedFigure('480.000', true)).toBe(480_000);
    expect(typedFigure('6,5 %', false)).toBe(6.5);
    expect(typedFigure('6.125', false)).toBe(6.125);
    expect(typedFigure('50 lakh', true)).toBe(5_000_000);
    expect(typedFigure('400 mil', true)).toBe(400_000);
    show(SAMPLE_HOMES.compare);
    type('Home price', 'a lot');
    expect(field('Home price').value).toBe('$480,000');
  });

  it('says where every figure came from', () => {
    show(SAMPLE_HOMES.compare);
    fireEvent.click(screen.getByRole('button', { name: 'Change every figure' }));
    expect(field('Upkeep a year').getAttribute('aria-describedby')).toBeTruthy();
    const from = (name: string) => document.getElementById(field(name).getAttribute('aria-describedby')!)!.textContent;
    expect(from('Home price')).toBe('Yours');
    expect(from('Upkeep a year')).toMatch(/^A guess to change/);
    expect(from('Home prices go up each year')).toMatch(/^Past average, a guess for the years ahead/);
    type('Upkeep a year', '2');
    expect(from('Upkeep a year')).toBe('Yours');
  });

  it('shows the three assumptions that move it most, never one they gave', () => {
    show(SAMPLE_HOMES.compare);
    const decides = screen.getByText('What decides it').parentElement!;
    expect(within(decides).getAllByRole('slider')).toHaveLength(3);
    expect(within(decides).queryByLabelText('Loan rate')).toBeNull();
    expect(within(decides).getByText(/Prices in Sample State rose .* since \d{4}/)).toBeTruthy();
  });

  it('keeps two sets of figures side by side', () => {
    show(SAMPLE_HOMES.compare);
    fireEvent.click(screen.getByRole('button', { name: 'Keep these to compare' }));
    type('Home price', '400000');
    const table = screen.getByRole('region', { name: 'Kept to compare' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    fireEvent.click(within(table).getByRole('button', { name: 'Use' }));
    expect(field('Home price').value).toBe('$480,000');
    fireEvent.click(within(table).getByRole('button', { name: /^Remove/ }));
    expect(screen.queryByRole('region', { name: 'Kept to compare' })).toBeNull();
  });

  it('counts income tax only when asked, and says so', () => {
    show(SAMPLE_HOMES.compare);
    expect(screen.getByText(/Income tax is not counted/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Change every figure' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Count US income tax/ }));
    expect(screen.getByText(/Income tax is counted/)).toBeTruthy();
  });

  it('names the table that did not answer and that the figure is a guess', () => {
    show(SAMPLE_HOMES.noTables);
    expect(screen.getByText(/Past home prices could not be read just now \(no answer in time\)/)).toBeTruthy();
    expect(screen.getByText(/An example so far\. Put in the price and your rent/)).toBeTruthy();
  });

  it('works out what a month pays for, and takes that home into the comparison', () => {
    show(SAMPLE_HOMES.afford);
    expect(title()).toMatch(/^\$3,200 a month pays for a home of about \$\d{3},000\.$/);
    const before = title();
    fireEvent.change(slider('Loan rate'), { target: { value: '9' } });
    expect(title()).not.toBe(before);
    fireEvent.change(slider('You can pay each month'), { target: { value: '0' } });
    expect(title()).toMatch(/do not reach a home/);
    fireEvent.change(slider('You can pay each month'), { target: { value: '3000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Compare this home with renting' }));
    expect(field('Home price').value).toMatch(/^\$\d{3},000$/);
  });

  it('shows a loan on its own with what extra payments do', () => {
    show(SAMPLE_HOMES.loan);
    expect(title()).toBe('The payment is $2,155 a month.');
    expect(screen.queryByText('Rent or buy')).toBeNull();
    fireEvent.change(slider('Extra each month'), { target: { value: '0' } });
    expect(screen.getByText('Drag it to see what a little more each month does.')).toBeTruthy();
    fireEvent.change(slider('You borrow'), { target: { value: '0' } });
    expect(title()).toMatch(/^There is no loan|^The payment/);
  });

  it('answers in a glance, with the stay and the one assumption that matters most to drag', () => {
    const showAll = vi.fn();
    show(SAMPLE_HOMES.compare, { compact: true, showAll });
    const before = screen.getByText(/^If you leave after 8 years/).textContent;
    fireEvent.change(slider('You stay'), { target: { value: '2' } });
    expect(screen.getByText(/^If you leave after 2 years/).textContent).not.toBe(before);
    expect(slider('Home prices go up')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Every year and figure' }));
    expect(showAll).toHaveBeenCalled();
    cleanup();
    show(SAMPLE_HOMES.noTables, { compact: true });
    expect(slider('Home price')).toBeTruthy();
    expect(slider('Rent')).toBeTruthy();
    cleanup();
    // What was tried on a made-up card holds while the page is open: this one is another card.
    show({ ...SAMPLE_HOMES.afford, id: 'afford-glance' }, { compact: true });
    expect(slider('You have saved')).toBeTruthy();
    cleanup();
    show({ ...SAMPLE_HOMES.loan, id: 'loan-glance' }, { compact: true });
    expect(screen.getByText(/of interest on \$350,000/)).toBeTruthy();
  });

  it('leaves out a saved copy in another shape, and one that says for nobody whose it is', () => {
    const d = real();
    const keep = (row: unknown) => window.localStorage.setItem('ds.homes.v1', JSON.stringify(row));
    keep({ [`|home@${d.readAt}`]: { at: 1, owner: 'device', value: { own: { price: 'x', nope: 4, rate: 999 }, view: 'moon', kept: [null, 3] } } });
    expect(savedPlan(d)).toEqual({ own: { rate: expect.any(Number) }, kept: [] });
    keep({ home: { at: 1, plan: { own: { price: 1_000 }, kept: [] } } });
    expect(savedPlan(d)).toEqual({ own: {}, kept: [] });
    window.localStorage.setItem('ds.homes.v1', '{');
    expect(savedPlan(d)).toEqual({ own: {}, kept: [] });
  });

  it('leaves nothing behind for a made-up card', () => {
    show(SAMPLE_HOMES.compare);
    type('Home price', '555000');
    expect(field('Home price').value).toBe('$555,000');
    expect(window.localStorage.getItem('ds.homes.v1') ?? '{}').toBe('{}');
  });
});
