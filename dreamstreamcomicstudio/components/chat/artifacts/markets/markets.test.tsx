// The market cards by what they say and do: the sum behind each sentence, the glance in its full, partial and empty
// state, and one thing a reader can do with each.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as demo from '../../gallery/marketDemo';
import { ComparisonChart } from '../ComparisonChart';
import { FinanceTerminal } from '../FinanceTerminal';
import { HeatmapCard } from '../HeatmapCard';
import { MarketCard } from '../MarketCard';
import { CentralBankWatch } from '../CentralBankWatch';
import { CompanyFilingsCard } from '../CompanyFilingsCard';
import { DebtClock } from '../DebtClock';
import { EconCalendar } from '../EconCalendar';
import { MacroTiles } from '../MacroTiles';
import { EarningsCountdown } from '../EarningsCountdown';
import { PnlCalendar } from '../PnlCalendar';
import { PortfolioCard } from '../PortfolioCard';
import { MarketSentiment } from '../MarketSentiment';
import { TickerTape, whenOf } from '../TickerTape';
import { YieldCurveCard, gapSentence } from '../YieldCurveCard';
import { DensityProvider } from '../kit';
import { alignByDay, correlation, percentFrom, placeOf, plainName, stretches, togetherWords, usualMove } from './model';
import { groupMoves, layOut, mapSentence, reachOf, towards } from './mapWords';
import { byWeekday, daysOf, monthsOf, recordSentence, runOf, runningOf, weeksOf } from './days';
import { figures, lastTime, salesWords } from './reportWords';
import { TrailChart } from './TrailChart';
import { meaningOf, numberIn, releaseDue, resultWords, standsWords, valueParts } from './economyWords';
import { banksSentence, fromPeak, ratesTogether } from './bankWords';
import { debtNow, grewInYear, halfOf, perYear } from './debt';
import { daySentence, holdingsOf, kindOf, leanOf, leanSentence } from './holdings';
import { bandOf, bandShares, fromWhere } from './moodWords';
import { againstWords, nextResults, paidLately, resultsWords, yearWords } from './quoteWords';

const NOW = new Date(2026, 11, 30, 15, 0);
const compact = (card: React.ReactElement) => render(<DensityProvider value="compact">{card}</DensityProvider>).container;
const full = (card: React.ReactElement) => render(<DensityProvider value="detailed">{card}</DensityProvider>).container;
const textOf = (root: Element) => root.textContent ?? '';
/** What a press on a next step or a row writes into the message field. */
const written = (press: () => void): string => {
  let text = '';
  const hear = (e: Event) => { text = (e as CustomEvent<{ text: string }>).detail.text; };
  window.addEventListener('dreamstream:compose', hear);
  press();
  window.removeEventListener('dreamstream:compose', hear);
  return text;
};

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(640);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('sums on daily prices', () => {
  const days = ['2026-01-01', '2026-01-02', '2026-01-05', '2026-01-06'];
  it('sets lines side by side by their day, from the first day all of them have', () => {
    const { dates, values } = alignByDay([
      { id: 'a', points: days.map((date, i) => ({ date, close: 100 + i })) },
      { id: 'b', points: days.slice(1).map((date, i) => ({ date, close: 50 - i })) }
    ]);
    expect(dates).toEqual(days.slice(1));
    expect(values[1]).toEqual([50, 49, 48]);
    expect(percentFrom(values[1]).map((n) => Math.round(n * 10) / 10)).toEqual([0, -2, -4]);
  });

  it('finds the best and the worst stretch, and a day in a row of days', () => {
    const { best, worst } = stretches([100, 90, 99, 120, 108, 96])!;
    expect([best.from, best.to, Math.round(best.percent)]).toEqual([1, 3, 33]);
    expect([worst.from, worst.to, Math.round(worst.percent)]).toEqual([3, 5, -20]);
    expect(placeOf(days, '2026-01-03')).toBeGreaterThanOrEqual(1);
    expect(placeOf(days, '2025-01-03')).toBe(-1);
    const hours = ['2026-01-05T14:30:00Z', '2026-01-05T15:30:00Z', '2026-01-05T16:30:00Z'];
    expect(placeOf(hours, '2026-01-05T15:00:00.000Z')).toBe(1);
  });

  it('shortens a company to what people call it, and only at its end', () => {
    expect(['Apple Inc.', 'Acme Holdings, Inc.', 'A company with a long name', 'Alphabet Inc (Class A)', 'Gold'].map(plainName)).toEqual(['Apple', 'Acme', 'A company with a long name', 'Alphabet', 'Gold']);
    expect(['JPMorgan Chase & Co.', 'The Coca-Cola Company', 'The Trade Desk, Inc.'].map(plainName)).toEqual(['JPMorgan Chase', 'Coca-Cola', 'The Trade Desk']);
  });

  it('says how two moved together only when there are enough days', () => {
    const a = Array.from({ length: 30 }, (_, i) => 100 + Math.sin(i) * 5);
    expect(correlation(a, a)).toBeCloseTo(1);
    expect(correlation(a, a.map((v) => 200 - v))!).toBeLessThan(-0.9);
    expect(correlation(a.slice(0, 6), a.slice(0, 6))).toBeUndefined();
    expect(togetherWords(0.9)).not.toBe(togetherWords(-0.9));
    expect(usualMove(a)).toBeGreaterThan(0);
  });
});

describe('a quote in words', () => {
  const against = [
    { symbol: '^GSPC', name: 'S&P 500', kind: 'market' as const, changePercent: 0.57, moves: { '1Y': 12 } },
    { symbol: 'XLK', name: 'US technology shares', kind: 'sector' as const, changePercent: 1.12 }
  ];
  it('sets the move beside the market and the sector, and says nothing about what it does not have', () => {
    expect(againstWords(1.39, against)).toBe('Better than the S&P 500 (+0.57%) and US technology shares (+1.12%).');
    expect(againstWords(0.8, against)).toBe('Better than the S&P 500 (+0.57%), worse than US technology shares (+1.12%).');
    expect(againstWords(0.6, against.slice(0, 1))).toBe('About the same as the S&P 500 (+0.57%).');
    expect(againstWords(-3, against, '1Y')).toBe('Worse than the S&P 500 (+12.00%).');
    expect(againstWords(undefined, against)).toBeUndefined();
    expect(againstWords(1, undefined)).toBeUndefined();
  });
  it('places the price in its year', () => {
    expect(yearWords(212, { low: 150, high: 265 })).toBe('20% under its 52-week high');
    expect(yearWords(264.5, { low: 150, high: 265 })).toBe('Close to its 52-week high');
    expect(yearWords(265, { low: 150, high: 265 })).toBe('At the top of its 52-week range');
    expect(yearWords(150, { low: 150, high: 265 })).toBe('At the bottom of its 52-week range');
  });
  it('counts only quarters with both figures, and calls an estimated day not confirmed', () => {
    const q = (actual?: number, expected?: number) => ({ end: '2026-09-30', actual, expected });
    expect(resultsWords([q(1.5, 1.4), q(1.3, 1.4), q(2), q(1.6, 1.5)])).toBe('Earned more than expected in 2 of the last 3 quarters.');
    expect(resultsWords([q(1.5, 1.6)])).toBe('Earned less than expected last quarter.');
    expect(resultsWords([q(undefined, 1)])).toBeUndefined();
    expect(nextResults({ date: '2027-01-28', to: '2027-02-02', estimated: true }, NOW.getTime())).toMatch(/^Next results between Jan 28.* and Feb 2.*, not confirmed yet\.$/);
  });
  it('adds up one year of dividends and leaves out the ones before it', () => {
    const paid = (date: string, amount: number) => ({ date, kind: 'dividend' as const, amount });
    expect(paidLately([paid('2025-06-01', 9), paid('2026-02-01', 0.25), paid('2026-05-01', 0.25)], '2026-12-29')).toEqual({ sum: 0.5, times: 2 });
    expect(paidLately([], '2026-12-29')).toBeUndefined();
  });
});

describe('the quote card', () => {
  it('answers at a glance: the price, the day against the market, the month', () => {
    const text = textOf(compact(<MarketCard data={demo.appleQuote()} />));
    expect(text).toContain('$204.20');
    expect(text).toContain('Better than the S&P 500 (+0.57%) and US technology shares (+1.12%).');
    expect(text).toContain('Past month');
    expect(text).not.toMatch(/Show more/i);
  });

  it('follows the chosen range in the figure, the sentence and the rows, and brings in the market’s own line', () => {
    const root = full(<MarketCard data={demo.appleQuote()} />);
    const year = screen.getByRole('radio', { name: /past year/i });
    fireEvent.click(year);
    expect(year.getAttribute('aria-checked')).toBe('true');
    expect(textOf(root)).toContain('Past year: ');
    expect(textOf(root)).toContain('The same time elsewhere');
    const lines = () => root.querySelectorAll('.mk-lines > g').length;
    const before = lines();
    fireEvent.click(screen.getByRole('button', { name: 'Add S&P 500' }));
    expect(lines()).toBe(before + 1);
    expect(screen.getByRole('button', { name: 'Hide S&P 500' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('reads a day from the keyboard, with what happened on it', () => {
    const root = full(<MarketCard data={demo.appleQuote()} />);
    fireEvent.click(screen.getByRole('radio', { name: /past year/i }));
    const chart = root.querySelector('[data-trail-chart]')!;
    fireEvent.focus(chart);
    fireEvent.keyDown(chart, { key: 'Home' });
    expect(textOf(root)).toContain('since the start');
    expect(chart.getAttribute('aria-valuetext') ?? '').toMatch(/\$/);
  });

  it('still draws a bare price, and a card with no price is not drawn', () => {
    expect(textOf(compact(<MarketCard data={{ symbol: 'ACME', price: 10 }} />))).toContain('$10.00');
    expect(textOf(compact(<MarketCard data={{ symbol: 'ACME' } as never} />))).toBe('');
  });

  it('writes a question for what to do next and never sends it', () => {
    full(<MarketCard data={demo.appleQuote()} />);
    expect(written(() => fireEvent.click(screen.getByRole('button', { name: 'What it reported' })))).toContain('AAPL');
  });
});

describe('the comparison', () => {
  it('says at a glance which did best and worst, with every line named and its move beside it', () => {
    const root = compact(<ComparisonChart data={demo.comparison()} />);
    expect(textOf(root)).toMatch(/did best over the past year, [+-][\d.]+%\. .+ did worst, [+-][\d.]+%\./);
    expect(textOf(root)).toMatch(/AAPL[+-]/);
    expect(textOf(root)).toMatch(/Gold[+-]/);
    expect(textOf(root)).toContain('Change since');
  });
  it('names what is missing and says the currencies, in both views', () => {
    for (const view of [compact, full]) {
      const text = textOf(view(<ComparisonChart data={demo.shortComparison()} />));
      expect(text).toContain('No price history was found for NOPE.');
      expect(text).toMatch(/[Ee]ach in its own currency/);
      cleanup();
    }
  });
  it('looks at one of them: its row is pressed and its best stretch is shaded on the line', () => {
    const root = full(<ComparisonChart data={demo.comparison()} />);
    const tesla = screen.getByRole('button', { name: /^Tesla/ });
    fireEvent.click(tesla);
    expect(tesla.getAttribute('aria-pressed')).toBe('true');
    expect(textOf(root)).toContain('Tesla on its own');
    const shaded = () => root.querySelectorAll('[data-shade]').length;
    expect(shaded()).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: /^Best stretch/ }));
    expect(shaded()).toBe(1);
  });
  it('has no empty line at its foot when nothing is known of where the prices came from, as in a card from before', () => {
    const endsWithItsBody = (data: React.ComponentProps<typeof ComparisonChart>['data']) => {
      const last = full(<ComparisonChart data={data} />).querySelector('[data-surface]')!.lastElementChild!;
      cleanup();
      return last.hasAttribute('data-surface-body');
    };
    expect(endsWithItsBody({ ...demo.comparison(), stamp: undefined, missing: undefined })).toBe(true);
    expect(endsWithItsBody({ ...demo.comparison(), stamp: undefined, missing: ['NOPE'] })).toBe(false);
  });
  it('has words for a set with nothing in common', () => {
    const at = (date: string) => ({ symbol: date, series: [{ date, close: 1 }] });
    expect(textOf(compact(<ComparisonChart data={{ series: [at('2026-01-02'), at('2026-02-02')], missing: ['NOPE'] }} />))).toContain('nothing to compare yet');
  });
});

describe('the market map', () => {
  const groups = [{ name: 'Tools', cells: [{ label: 'A', value: 2, weight: 3 }, { label: 'B', value: -2, weight: 1 }] }, { name: 'Food', cells: [{ label: 'C', value: -1, weight: 2 }] }, { name: 'Power', cells: [{ label: 'D', value: 0.4, weight: 2 }, { label: 'E' }] }];
  it('counts what rose and averages a group by size', () => {
    expect(groupMoves(groups, true)[0].value).toBe(1);
    expect(groupMoves(groups, false)[0].value).toBe(0);
    expect(mapSentence(groups, '%', true)).toBe('2 of 4 rose. Tools did best, +1.00%. Food did worst, -1.00%.');
    expect(mapSentence([{ cells: [{ label: 'A', value: 3 }, { label: 'B', value: 1 }] }], '%', false)).toBe('All 2 rose. A moved the most, +3.00%.');
    expect(mapSentence([{ cells: [{ label: 'A', value: 30 }, { label: 'B', value: 10 }] }], ' jobs', false)).toBe('Highest is A at 30 jobs, lowest B at 10 jobs.');
    expect(mapSentence([{ cells: [{ label: 'A' }] }], '%', false)).toBe('No values were found for these.');
  });
  it('gives every tile its share of the area, keeps one without a weight, and ends the tints at a round figure', () => {
    const { tiles } = layOut(groups, true, 400, 200, null);
    expect(tiles).toHaveLength(5);
    expect(tiles.every((t) => t.rect.w > 0 && t.rect.h > 0)).toBe(true);
    expect(tiles[0].share).toBeCloseTo(3 / 9);
    expect(reachOf([{ label: 'A', value: 2.7 }, { label: 'B', value: -0.2 }, { label: 'C', value: 2.9 }])).toBe(3);
    const right = towards(tiles, tiles[0].key, 'ArrowRight');
    expect(right === null || tiles.find((t) => t.key === right)!.rect.x > tiles[0].rect.x).toBe(true);
  });
  it('says the day, the groups and what size means at a glance', () => {
    const text = textOf(compact(<HeatmapCard data={demo.sectorMap()} />));
    expect(text).toMatch(/\d+ of \d+ rose\. .+ did best, \+[\d.]+%\. .+ did worst, -[\d.]+%\./);
    expect(text).toContain('The larger the tile, the higher the market value');
    expect(text).toContain('Sample prices');
  });
  it('says in plain words what a tile’s size and a group’s move stand for', () => {
    const text = textOf(full(<HeatmapCard data={demo.sectorMap()} />));
    expect(text).toContain('The larger the tile, the higher the market value');
    expect(text).toContain('A group’s move is the average of the ones shown. Those with a higher market value count more.');
    expect(text).not.toMatch(/market cap|∝|weight|proportional/i);
    const unsaid = { groups, unit: '%' };
    expect(textOf(compact(<HeatmapCard data={unsaid} />))).toContain('No source is given for the tile sizes');
    expect(textOf(full(<HeatmapCard data={unsaid} />))).toContain('Those with a larger tile count more.');
  });
  it('keeps every tile on the map and every label in its tile on a phone', () => {
    const maps = { sectors: demo.sectorMap(), terminal: demo.marketTerminal().heatmap!, plain: demo.plainMap() };
    for (const width of [280, 327, 360]) {
      const wide = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(width);
      for (const [name, data] of Object.entries(maps)) for (const draw of [compact, full]) {
        const root = draw(<HeatmapCard data={data} />);
        const tiles = [...root.querySelectorAll<HTMLElement>('[data-tile]')];
        const height = parseFloat(tiles[0].parentElement!.style.height);
        expect(tiles.length, name).toBeGreaterThan(2);
        for (const tile of tiles) {
          const [x, y, w, h] = [tile.style.left, tile.style.top, tile.style.width, tile.style.height].map(parseFloat);
          const at = `${name} at ${width}: ${tile.getAttribute('aria-label')}`;
          expect(x >= 0 && y >= 0 && x + w <= width && y + h <= height, at).toBe(true);
          // The name starts 4 px down, the figure right under it, and each is cut at the tile's own edge.
          for (const words of [...tile.querySelectorAll<HTMLElement>('.truncate')]) {
            const size = parseFloat(words.style.fontSize);
            expect(size, at).toBeGreaterThanOrEqual(12);
            expect((parseFloat(words.style.top) || 4) + size * parseFloat(words.style.lineHeight), at).toBeLessThanOrEqual(h);
            expect(words.className, at).toContain('inset-x-1.5');
          }
          // Whatever is left out of the tile is still said, and rise and fall are never told by colour alone.
          expect(tile.getAttribute('aria-label')).toMatch(/[+\d-]|not known/);
        }
        cleanup();
      }
      wide.mockRestore();
    }
  });
  it('opens a group over the whole map and goes back', () => {
    const root = full(<HeatmapCard data={demo.sectorMap()} />);
    const tiles = () => root.querySelectorAll('[data-tile]').length;
    const all = tiles();
    fireEvent.click(screen.getByRole('button', { name: 'Open Technology' }));
    expect(tiles()).toBeLessThan(all);
    expect(textOf(root)).toContain('Technology: ');
    fireEvent.click(screen.getByRole('button', { name: 'All groups' }));
    expect(tiles()).toBe(all);
  });
  it('reads a tile that is pressed and offers to ask about it', () => {
    const root = full(<HeatmapCard data={demo.plainMap()} />);
    fireEvent.click(screen.getByRole('button', { name: /^Apple \(AAPL\)/ }));
    expect(textOf(root)).toContain('Apple (AAPL), +1.39%');
    expect(written(() => fireEvent.click(screen.getByRole('button', { name: 'Ask about it' })))).toBe('How is Apple (AAPL) doing?');
    expect(textOf(root)).toContain('No price was found for NOPE.');
  });
  it('draws nothing at all for an empty map', () => {
    expect(textOf(compact(<HeatmapCard data={{ cells: [] }} />))).toBe('');
  });
});

describe('the market tape', () => {
  it('puts each quote on one line with its price and move, and says what is not known', () => {
    const text = textOf(compact(<TickerTape data={demo.oddTape()} />));
    expect(text).toContain('$204.20+1.39%');
    expect(text).toContain('change not known');
    expect(text).toContain('No price was found for NOPE and NADA.');
  });
  it('orders by the day, opens one month at a time and asks what moved it', () => {
    const root = full(<TickerTape data={demo.morningTape()} />);
    const names = () => [...root.querySelectorAll('li > button')].map((b) => textOf(b));
    const first = names()[0];
    fireEvent.click(screen.getByRole('radio', { name: 'Fell most' }));
    expect(names()[0]).not.toBe(first);
    expect(names()[0]).toMatch(/-[\d.]+%/);
    const gold = screen.getByRole('button', { name: /Gold/ });
    fireEvent.click(gold);
    expect(gold.getAttribute('aria-expanded')).toBe('true');
    expect(textOf(root)).toMatch(/Past month [+-][\d.]+%, \$/);
    expect(written(() => fireEvent.click(screen.getByRole('button', { name: 'What moved it' })))).toBe('What is moving Gold (GC=F)?');
  });
  it('sets them on one scale and names the yield it leaves out', () => {
    const text = textOf(full(<TickerTape data={demo.morningTape()} />));
    expect(text).toContain('The past month on one scale');
    expect(text).toMatch(/Not drawn here: .*Treasury yield/);
  });
});

describe('the dashboard', () => {
  it('names a day only when every price is from it', () => {
    const at = (day: number) => ({ symbol: 'A', price: 1, stamp: { source: 'Sample prices', at: new Date(2026, 11, day, 16).toISOString(), timing: 'close' as const } });
    expect(whenOf([at(29), at(29)])).toBe(' on Dec 29');
    expect(whenOf([at(24), at(29)])).toBe('');
  });
  it('puts the asset and the markets on the same rows at a glance, with the day in words', () => {
    const text = textOf(compact(<FinanceTerminal data={demo.marketTerminal()} />));
    expect(text).toContain('Apple: better than the S&P 500');
    expect(text).toContain('Apple$204.20+1.39%');
    expect(text).toMatch(/S&P 5006,712\.40\+0\.57%/);
  });
  it('opens a watched name in its row and offers to compare them', () => {
    const root = full(<FinanceTerminal data={demo.marketTerminal()} />);
    fireEvent.click(screen.getAllByRole('button', { name: /JPMorgan Chase/ })[0]);
    expect(textOf(root)).toMatch(/Past month [+-][\d.]+%/);
    expect(written(() => fireEvent.click(screen.getByRole('button', { name: 'Compare the watched ones' })))).toBe('Compare NVDA, MSFT, AMZN, TSLA, JPM over the past year');
  });
});

describe('the mood of a market', () => {
  it('knows the bands, where it came from, and weighs a thinned day by the time it stands for', () => {
    expect([24, 25, 45, 56, 76, 100].map((n) => bandOf(n).name)).toEqual(['Extreme fear', 'Fear', 'Neutral', 'Greed', 'Extreme greed', 'Extreme greed']);
    expect(fromWhere({ market: 'crypto', score: 64, rating: 'Greed', previous: [{ label: '1 day before', score: 60 }, { label: '1 month before', score: 41 }] })).toBe('Up from 41 a month before.');
    expect(fromWhere({ market: 'crypto', score: 42, rating: 'Fear', previous: [{ label: '1 month ago', score: 41 }] })).toBe('About where it was a month ago, 41.');
    expect(fromWhere({ market: 'crypto', score: 42, rating: 'Fear' })).toBe('');
    const shares = bandShares([{ date: '2026-01-01', score: 10 }, { date: '2026-01-08', score: 60 }, { date: '2026-01-09', score: 61 }]);
    expect(shares.map((s) => s.share)).toEqual([7 / 8, 0, 0, 1 / 8, 0]);
  });
  it('says the figure, its word and the day at a glance, and draws each market it has', () => {
    const one = textOf(compact(<MarketSentiment data={demo.coinMood()} />));
    expect(one).toContain('64Greed');
    expect(one).toMatch(/from \d+ a month before\./);
    cleanup();
    const two = compact(<MarketSentiment data={demo.oldMood()} />);
    expect(two.querySelectorAll('.mk-mood')).toHaveLength(2);
    expect(textOf(two)).toContain('Extreme fear');
  });
  it('reads a day of the year and moves the scale to it', () => {
    const root = full(<MarketSentiment data={demo.coinMood()} />);
    const chart = root.querySelector('[data-trail-chart]')!;
    fireEvent.focus(chart);
    fireEvent.keyDown(chart, { key: 'Home' });
    expect(root.querySelector('.mk-mood')!.getAttribute('aria-label')).not.toMatch(/^64 /);
    expect(textOf(root)).toContain('How the past year was spent');
    expect(textOf(root)).toContain('does not say what prices do next');
  });
});

describe('the curve over time', () => {
  it('says since when the gap is on its side of zero', () => {
    const g = (values: number[]) => values.map((value, i) => ({ date: `2026-0${i + 1}-01`, value }));
    expect(gapSentence(g([-0.2, -0.1, 0.1, 0.3]))).toBe('Above zero since Mar 1. Before that it was below, which is called inverted.');
    expect(gapSentence(g([-0.2, -0.1]))).toBe('Below zero on every day since Jan 1.');
    expect(gapSentence(g([0.2]))).toBe('');
  });
  it('writes no figure over the lengths at the foot of the chart, where a month ago the curve ran a little higher', () => {
    const texts = [...compact(<YieldCurveCard data={demo.treasuryCurve()} />).querySelectorAll('svg text')];
    const foot = Number(texts.find((t) => t.textContent === '1M')!.getAttribute('y'));
    const figures = texts.filter((t) => t.hasAttribute('data-strong')).map((t) => Number(t.getAttribute('y')));
    expect(figures.length).toBeGreaterThanOrEqual(3);
    expect(foot - Math.max(...figures)).toBeGreaterThanOrEqual(12);
  });
  it('names the line to stand against where the chart leaves it room, not across the line itself', () => {
    // High on the left, and on the right it goes up and down through the space just under the middle.
    const values = [...Array.from({ length: 30 }, (_, i) => 92 - i), ...Array.from({ length: 30 }, (_, i) => (i % 2 ? 49 : 38))];
    const dates = values.map((_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
    const { container } = render(<TrailChart name="Mood" dates={dates} lines={[{ id: 'mood', name: 'Mood', color: 'currentColor', values }]} baseline={50} baselineName="50, in the middle" format={String} />);
    const label = container.querySelector('text[data-baseline]')!;
    const [x, y, room] = [Number(label.getAttribute('x')), Number(label.getAttribute('y')), 110];
    const [from, to] = label.getAttribute('text-anchor') === 'end' ? [x - room, x] : [x, x + room];
    const points = [...container.querySelector('.mk-lines path:not([fill^="url"])')!.getAttribute('d')!.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    const near = points.filter(([px]) => px >= from && px <= to).map(([, py]) => py);
    expect(near.length).toBeGreaterThan(3);
    expect(Math.max(...near) < y - 11 || Math.min(...near) > y + 2).toBe(true);
    // Drawn after the lines, so the ground around its letters covers what passes behind them.
    expect(label.compareDocumentPosition(container.querySelector('.mk-lines')!) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });
  it('writes the quoted figures on the line and every length in the full card', () => {
    const glance = compact(<YieldCurveCard data={demo.bentCurve()} />);
    expect(textOf(glance)).toContain('the curve is inverted');
    expect(glance.querySelectorAll('svg text[data-strong]').length).toBeGreaterThanOrEqual(4);
    cleanup();
    const root = full(<YieldCurveCard data={demo.treasuryCurve()} />);
    expect(root.querySelectorAll('tbody tr')).toHaveLength(11);
    expect(textOf(root)).toContain('Ten years less two');
  });
});

describe('what somebody holds', () => {
  const signed = (n: number) => `${n > 0 ? '+' : '-'}$${Math.abs(Math.round(n))}`;
  it('adds up in one currency, keeps what has no rate out, and splits the whole', () => {
    const { list, total } = holdingsOf({ currency: 'USD', rates: [{ from: 'JPY', rate: 0.01 }], positions: [
      { symbol: 'ACME', name: 'Acme, Inc.', shares: 3, price: 100, change: 2, sector: 'Technology' },
      { symbol: '7203.T', name: 'Sample Motors', shares: 100, price: 100, change: -5, currency: 'JPY', sector: 'Cars' },
      { symbol: 'FOO.XY', name: 'Foo', shares: 9, price: 100, currency: 'XYZ' }
    ] });
    // A currency without a rate leaves no honest sum of our own.
    expect(total).toBeUndefined();
    expect(list.map((h) => h.home)).toEqual([300, 100, undefined]);
    expect(daySentence(list, signed)).toBe('Acme added the most, +$6. Sample Motors took the most, -$5.');
  });
  it('says where it leans and names a coin as one', () => {
    const { list } = holdingsOf({ currency: 'USD', rates: [{ from: 'JPY', rate: 0.01 }], positions: [
      { symbol: 'ACME', name: 'Acme', shares: 3, price: 100, sector: 'Technology' }, { symbol: '7203.T', name: 'Sample Motors', shares: 100, price: 100, currency: 'JPY', sector: 'Cars' }
    ] });
    expect(leanSentence(list, 'USD')).toBe('Acme is 75% of the whole. 25% is not in USD, so exchange rates move it too.');
    expect(leanOf(list, (h) => h.currency).map((l) => [l.name, l.share])).toEqual([['USD', 75], ['JPY', 25]]);
    expect(kindOf({ symbol: 'BTC-USD', price: 1 })).toBe('Coins');
  });
  it('says the total, the day and who made it at a glance', () => {
    const text = textOf(compact(<PortfolioCard data={demo.savings()} />));
    expect(text).toMatch(/on the day/);
    expect(text).toMatch(/added the most, \+\$/);
    expect(text).toContain('took the most, -$');
    cleanup();
    const hard = textOf(compact(<PortfolioCard data={demo.patchySavings()} />));
    expect(hard).toContain('No price was found for NOPE.');
    expect(hard).toContain('Holdings in XYZ are not in the total');
  });
  it('says more about a row that is pointed at, in the sentence at a glance and under the rows in full', () => {
    const glance = compact(<PortfolioCard data={demo.savings()} />);
    fireEvent.focus(within(glance).getByRole('button', { name: /Toyota/ }));
    expect(glance.querySelector('[data-peek-line]')!.textContent).toContain('900 at ¥2,841');
    cleanup();
    const root = full(<PortfolioCard data={demo.savings()} />);
    fireEvent.focus(within(root).getAllByRole('button', { name: /^Bitcoin/ })[0]);
    expect(textOf(root)).toMatch(/\+1\.90% on \d+% of the whole/);
  });
  it('opens a holding on what it cost and paid, and keeps exchange rates out of the day', () => {
    const root = full(<PortfolioCard data={demo.savings()} />);
    expect(textOf(root)).toContain('Exchange rates come on top: +$41.20 from JPY.');
    expect(textOf(root)).toContain('not your own history');
    const row = within(root).getAllByRole('button', { expanded: false }).find((b) => b.textContent?.includes('Toyota'))!;
    act(() => { fireEvent.click(row); });
    expect(textOf(root)).toContain('Bought at');
    expect(textOf(root)).toContain('¥76,500');
  });
});

describe('a record of days', () => {
  const given = [{ date: '2026-03-03', value: -5 }, { date: '2026-03-02', value: 10 }, { date: '2026-04-01', value: 3 }, { date: '2026-04-02T09:00:00Z', value: 4 }, { date: 'soon', value: 9 }, { date: '2026-04-03', value: NaN }];
  it('puts the days in order, leaves out what cannot be read, and adds up', () => {
    const days = daysOf(given);
    expect(days.map((d) => d.date)).toEqual(['2026-03-02', '2026-03-03', '2026-04-01', '2026-04-02']);
    expect(days.map((d) => d.weekday)).toEqual([0, 1, 2, 3]);
    expect(runningOf(days)).toEqual([10, 5, 8, 12]);
    expect(monthsOf(days).map((m) => [m.id, m.total])).toEqual([['2026-03', 5], ['2026-04', 7]]);
    expect(runOf(days)).toEqual({ side: 'up', days: 2 });
    expect(byWeekday(days)[0]).toEqual({ weekday: 0, mean: 10, count: 1 });
    expect(recordSentence(days, (n) => `$${n.toFixed(2)}`)).toBe('Up on 3 of 4 days. An up day made $5.67 on average, a down day cost $5.00.');
  });
  it('lays a month out from Monday', () => {
    const weeks = weeksOf('2026-02');
    expect(weeks[0].slice(5)).toEqual([null, '2026-02-01']);
    expect(weeks).toHaveLength(5);
  });
  it('tells a day that lost from one that made money without colour', () => {
    const root = compact(<PnlCalendar data={demo.tradingDays()} />);
    expect(root.querySelectorAll('.mk-year [data-up]').length).toBeGreaterThan(20);
    expect(root.querySelectorAll('.mk-year [data-down]').length).toBeGreaterThan(20);
    expect(textOf(root)).toContain('Figures from this chat');
    cleanup();
    expect(textOf(compact(<PnlCalendar data={demo.fewDays()} />))).toContain('Up on 1 of 3 days');
    cleanup();
    expect(compact(<PnlCalendar data={{ days: [] }} />).textContent).toBe('');
  });
  it('tints a day no deeper than the figure on it can be read against, in the dark theme too', () => {
    const cells = [...full(<PnlCalendar data={demo.tradingDays()} />).querySelectorAll<HTMLElement>('[data-day]')];
    const depths = cells.map((c) => parseFloat(c.style.getPropertyValue('--much')));
    expect(depths.length).toBeGreaterThan(10);
    // At 28% the green figure stood at 4.4 to 1 on its own green.
    expect(Math.max(...depths)).toBeLessThanOrEqual(22);
    expect(new Set(depths).size).toBeGreaterThan(4);
  });
  it('goes to the month of a large day and reads the day out', () => {
    const root = full(<PnlCalendar data={demo.tradingDays()} />);
    const worst = within(root).getAllByRole('button').find((b) => /1,\d{3}/.test(b.textContent ?? '') && b.closest('.mk-moves'))!;
    act(() => { fireEvent.click(worst); });
    expect(root.querySelector('[aria-live="polite"]')!.textContent).toContain('Held on for too long');
    expect(root.querySelectorAll('.mk-month [aria-pressed="true"]')).toHaveLength(1);
  });
});

describe('company results', () => {
  it('says what came in against what was expected, and nothing that is not known', () => {
    expect(figures({ symbol: 'A', date: '2026-01-01', epsActual: 1, epsEstimate: 1.2 }).text).toBe('$1.00 per share, less than the $1.20 expected');
    expect(figures({ symbol: 'A', date: '2026-01-01' }).text).toBe('');
    expect(salesWords({ symbol: 'A', date: '2026-01-01', revenueActual: 12.4e9, revenueEstimate: 12.1e9 })).toBe('Sales of $12.4 billion, $12.1 billion expected');
    expect(lastTime({ symbol: 'A', date: '2026-01-01', history: [{ end: '2025-09-30', actual: 1.3, expected: 1.25 }] })).toBe('The quarter before it earned $1.30, more than the $1.25 expected.');
  });
  it('leads with the next one and keeps what is out in a line', () => {
    const text = textOf(compact(<EarningsCountdown data={demo.reportingSoon()} />));
    expect(text).toMatch(/In \d days/);
    expect(text).toContain('$1.52 per share expected');
    expect(text).toMatch(/Out .*\$0\.71 per share, more than the \$0\.62 expected/);
    cleanup();
    expect(textOf(compact(<EarningsCountdown data={demo.oneReport()} />))).toContain('No estimate yet.');
  });
  it('opens the next report on its past quarters, and another one when it is pressed', () => {
    const root = full(<EarningsCountdown data={demo.reportingSoon()} />);
    expect(textOf(root)).toContain('Earned more than expected in 4 of the last 4 quarters.');
    act(() => { fireEvent.click(within(root).getAllByRole('button', { expanded: false }).find((b) => b.textContent?.includes('Coca-Cola'))!); });
    expect(textOf(root)).toContain('The quarters before are not known here.');
    expect(within(root).getAllByRole('button', { expanded: true })).toHaveLength(1);
  });
});

describe('readings of the economy', () => {
  const months = (values: number[]) => values.map((value, i) => ({ date: `${2025 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-01`, value }));
  it('says how a reading stands in its own past, by month', () => {
    expect(standsWords({ label: 'x', unit: '%', history: months([4, 3, 3, 2, 2, 2, 2, 2, 2.5]) })).toBe('The highest since Mar 2025.');
    expect(standsWords({ label: 'x', unit: '%', history: months([4, 3, 3, 3.2, 3.1, 3.4, 3.3, 3.2]) })).toBe('Between 3% and 4% since Jan 2025.');
    expect(standsWords({ label: 'x', unit: '%', history: months([4, 3, 3, 3, 3, 3, 3, 2]) })).toBe('The lowest since these readings begin in Jan 2025.');
    expect(standsWords({ label: 'x', history: months([1, 2]) })).toBe('');
    expect(valueParts({ label: 'x', value: 2.7, unit: '% over a year' })).toEqual(['2.7%', 'over a year']);
    expect(meaningOf('Something else', 'UNRATE')).toContain('want to work');
  });
  it('opens another reading in place when its row is pressed', () => {
    const root = full(<MacroTiles data={demo.indicators()} />);
    const before = root.querySelector('h4')!.textContent;
    act(() => { fireEvent.click(within(root).getAllByRole('button', { pressed: false })[0]); });
    expect(root.querySelector('h4')!.textContent).not.toBe(before);
    expect(textOf(root)).toContain('What comes next');
    cleanup();
    expect(textOf(compact(<MacroTiles data={demo.oneIndicator()} />))).toContain('No reading was found for House prices.');
  });
});

describe('economic releases', () => {
  it('compares what came with what was expected, in thousands too', () => {
    expect(numberIn('142K')).toBe(142000);
    expect(numberIn('-0.5%')).toBe(-0.5);
    expect(resultWords({ time: '2026-01-01', title: 'x', actual: '142K', forecast: '165K', previous: '151K' })).toBe('142K, less than the 165K expected. 151K the time before');
    expect(resultWords({ time: '2026-01-01', title: 'x', forecast: '2.6%', previous: '2.7%' })).toBe('2.6% expected, 2.7% last time');
    expect(releaseDue('2027-01-28', new Date(2026, 11, 30).getTime())).toBe('on Jan 28');
  });
  it('leads with the next one that moves markets and says what came before it', () => {
    const text = textOf(compact(<EconCalendar data={demo.releases()} />));
    expect(text).toContain('Inflation (CPI)');
    expect(text).toContain('2.6% expected, 2.7% last time');
    expect(text).toMatch(/Out .*: Jobs report, 142K, less than the 165K expected\./);
    cleanup();
    expect(textOf(compact(<EconCalendar data={demo.releaseDays()} />))).not.toMatch(/ at \d/);
  });
  it('narrows to the releases that move markets', () => {
    const root = full(<EconCalendar data={demo.releases()} />);
    expect(textOf(root)).toContain('Retail sales');
    act(() => { fireEvent.click(within(root).getByRole('radio', { name: 'Market movers' })); });
    expect(textOf(root)).not.toContain('Retail sales');
    act(() => { fireEvent.click(within(root).getAllByRole('button', { expanded: false })[0]); });
    expect(textOf(root)).toContain('Often moves markets.');
  });
});

describe('what central banks charge', () => {
  const bank = (name: string, steps: [string, number][]) => ({ name, ratePct: steps[steps.length - 1][1], history: steps.map(([date, ratePct]) => ({ date, ratePct })) });
  it('puts the rates on the same days and holds each until it changes', () => {
    const { dates, rows } = ratesTogether([bank('One', [['2026-01-10', 4], ['2026-03-05', 3.5], ['2026-04-01', 3.5]]), bank('Two', [['2026-01-10', 2], ['2026-04-01', 2]])]);
    expect(dates).toEqual(['2026-01-10', '2026-02-01', '2026-03-01', '2026-03-05', '2026-04-01']);
    expect(rows[0].values).toEqual([4, 4, 4, 3.5, 3.5]);
    expect(rows[1].values).toEqual([2, 2, 2, 2, 2]);
  });
  it('says how far a rate is from its highest', () => {
    expect(fromPeak(bank('One', [['2026-01-10', 5.375], ['2026-03-05', 3.625]]))).toBe('1.75 points under its highest, 5.375%');
    expect(fromPeak(bank('One', [['2026-01-10', 1], ['2026-03-05', 1]]))).toBe('Unchanged since Jan 2026');
    expect(fromPeak(bank('One', [['2026-01-10', 1]]))).toBe('');
    expect(banksSentence([{ name: 'One', ratePct: 0 }])).toBe('');
  });
  it('lights one bank of the picture when its row is pressed', () => {
    const root = full(<CentralBankWatch data={demo.rateSetters()} />);
    const row = within(root).getByRole('button', { name: /Bank of Japan/ });
    act(() => { fireEvent.click(row); });
    expect(row.getAttribute('aria-pressed')).toBe('true');
    expect(textOf(root)).toContain('Moved since Jan 2024');
    cleanup();
    expect(textOf(compact(<CentralBankWatch data={demo.oneBank()} />))).toContain('0.00%');
  });
});

describe('what a company reported', () => {
  it('draws the years with the profit in them, and says where a pressed year is from', () => {
    const glance = compact(<CompanyFilingsCard data={demo.companyReports()} />);
    expect(glance.querySelector('.mk-years')!.getAttribute('aria-label')).toContain('Revenue by year');
    expect(textOf(glance)).toContain('the lower part is profit');
    cleanup();
    const root = full(<CompanyFilingsCard data={demo.companyReports()} />);
    act(() => { fireEvent.click(within(root).getAllByRole('button', { pressed: false }).find((b) => b.textContent?.startsWith('Net income'))!); });
    expect(textOf(root)).toMatch(/\d+% of sales/);
    act(() => { fireEvent.click(within(root.querySelector('.mk-years') as HTMLElement).getAllByRole('button')[0]); });
    expect(root.querySelectorAll('.mk-table [data-on]')).toHaveLength(1);
    cleanup();
    expect(textOf(compact(<CompanyFilingsCard data={demo.onlyFilings()} />))).toContain('Latest filing: Plan to sell shares to the public');
  });
});

describe('the national debt', () => {
  it('counts on from the end of the published day and never backwards', () => {
    const end = new Date(2026, 11, 28).getTime();
    expect(debtNow(1000, 10, '2026-12-27', end + 5_000)).toBe(1050);
    expect(debtNow(1000, 10, '2026-12-27', end - 60_000)).toBe(1000);
  });
  it('says what a year added only when a year is known', () => {
    expect(grewInYear([{ date: '2025-12-27', amount: 100 }, { date: '2026-12-27', amount: 130 }])).toEqual({ by: 30, from: '2025-12-27' });
    expect(grewInYear([{ date: '2026-09-27', amount: 100 }, { date: '2026-12-27', amount: 130 }])).toBeUndefined();
    const years = [{ date: '2008-09-30', amount: 10 }, { date: '2009-09-30', amount: 12 }, { date: '2010-09-30', amount: 15 }];
    expect(perYear(years)).toEqual([{ year: '2009', by: 2 }, { year: '2010', by: 3 }]);
    expect(halfOf(years, 25)).toBe('2009-09-30');
  });
  it('says that the count is an estimate and which figure was published', () => {
    const text = textOf(compact(<DebtClock data={demo.nationalDebt()} />));
    expect(text).toContain('Counting on is an estimate');
    expect(text).toMatch(/last published figure is \$38\.4 trillion/);
    cleanup();
    const plain = textOf(compact(<DebtClock data={demo.debtDay()} />));
    expect(plain).toContain('$38,412,905,117,442');
    expect(plain).not.toContain('estimate');
  });
  it('shows the past decades when they are asked for', () => {
    const root = full(<DebtClock data={demo.nationalDebt()} />);
    act(() => { fireEvent.click(within(root).getByRole('radio', { name: /^Since \d{4}$/ })); });
    expect(textOf(root)).toContain('At the end of each fiscal year');
  });
});
