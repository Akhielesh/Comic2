// The finance cards, by what they say: the time and the source of every figure, what is missing by name, and nothing
// that did not come from a source.
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CentralBankWatchArtifact, CompanyFilingsArtifact, DataStamp, EarningsCalendarArtifact, EconCalendarArtifact, FinanceTerminalArtifact, MacroTilesArtifact, PortfolioArtifact,
  StockComparisonArtifact, StockQuoteArtifact, TickerTapeArtifact, YieldCurveArtifact
} from '../../../apiTypes';
import { CentralBankWatch } from './CentralBankWatch';
import { yearChange } from '../../../shared/companyFigures';
import { CompanyFilingsCard, factText, reportSentence } from './CompanyFilingsCard';
import { ComparisonChart } from './ComparisonChart';
import { CurrencyConverter, versusMonth } from './CurrencyConverter';
import { EarningsCountdown } from './EarningsCountdown';
import { EconCalendar } from './EconCalendar';
import { FinanceTerminal } from './FinanceTerminal';
import { MacroTiles, periodText } from './MacroTiles';
import { MarketCard } from './MarketCard';
import { PortfolioCard } from './PortfolioCard';
import { TickerTape, marketSentence } from './TickerTape';
import { YieldCurveCard } from './YieldCurveCard';
import { DensityProvider } from './kit';

const NOW = new Date(2026, 11, 30, 15, 0);
const minutesAgo = (n: number) => new Date(NOW.getTime() - n * 60_000).toISOString();
const day = (n: number) => {
  const d = new Date(2026, 11, 30 + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const live: DataStamp = { source: 'Sample exchange', url: 'https://example.com/quote', at: minutesAgo(1), timing: 'live' };

const compact = (card: React.ReactElement) => render(<DensityProvider value="compact">{card}</DensityProvider>).container;
const full = (card: React.ReactElement) => render(<DensityProvider value="detailed">{card}</DensityProvider>).container;
const textOf = (root: Element) => root.textContent ?? '';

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

const month = Array.from({ length: 22 }, (_, i) => ({ date: day(i - 22), close: 190 + i }));
const quote: StockQuoteArtifact = {
  symbol: 'ACME', name: 'Acme Tools', exchange: 'NASDAQ', currency: 'USD', price: 212, change: 2, changePercent: 0.95, previousClose: 210,
  marketState: 'open', series: month, ranges: { '1M': month }, stats: { week52Low: 150, week52High: 265 }, stamp: live
};

describe('a quote at a glance', () => {
  it('says the price, the day, the month with its range, the time and the source', () => {
    const text = textOf(compact(<MarketCard data={quote} />));
    expect(text).toContain('$212.00');
    expect(text).toContain('+2.00 (+0.95%) today');
    expect(text).toContain('Past month');
    expect(text).toContain('$190.00 to $211.00');
    expect(text).toContain('Live, 2:59 PM');
    expect(screen.getByRole('link', { name: 'Sample exchange' }).getAttribute('href')).toBe('https://example.com/quote');
    expect(text).toContain('20% under its 52-week high');
  });

  it('stops saying live once the price is old, without asking anyone', () => {
    const asked = vi.spyOn(globalThis, 'fetch');
    const root = compact(<MarketCard data={quote} />);
    act(() => void vi.advanceTimersByTime(5 * 60_000));
    expect(textOf(root)).toContain('Price at 2:59 PM');
    expect(textOf(root)).not.toContain('Live');
    expect(asked).not.toHaveBeenCalled();
  });

  it('never draws a change nobody gave as zero', () => {
    const root = compact(<MarketCard data={{ ...quote, change: undefined, changePercent: undefined, previousClose: undefined, ranges: undefined, series: undefined }} />);
    expect(textOf(root)).toContain('The change since the previous close is not known.');
    expect(textOf(root)).not.toMatch(/0\.00%/);
  });

  it('says a closed market, with the day of the last price', () => {
    const root = full(<MarketCard data={{ ...quote, marketState: 'closed', stamp: { ...live, at: new Date(2026, 11, 29, 16, 0).toISOString(), timing: 'close' } }} />);
    expect(textOf(root)).toContain('Market closed, last price Dec 29, 4:00 PM');
  });
});

const tape: TickerTapeArtifact = {
  items: [
    { symbol: 'ACME', name: 'Acme Tools', price: 212, change: 2, changePercent: 0.95, currency: 'USD', spark: [200, 205, 212], sparkRange: '1 month', stamp: live },
    { symbol: '^TNX', name: '10-year yield', price: 4.19, change: 0.03, changePercent: 0.72, stamp: live },
    { symbol: 'BOLT', name: 'Bolt', price: 40, change: -1.2, changePercent: -2.91, currency: 'USD', stamp: live },
    { symbol: 'CALM', name: 'Calm', price: 10, currency: 'USD', stamp: live }
  ],
  missing: ['NOPE']
};

describe('several quotes', () => {
  it('says how the set is doing from the moves that are known', () => {
    expect(marketSentence(tape.items, ' today')).toBe('2 of 3 are up today. Bolt moved the most, -2.9%.');
  });

  it('shows each price with its move, the period of the lines, and names what has no price', () => {
    const text = textOf(compact(<TickerTape data={tape} />));
    expect(text).toContain('$212.00');
    expect(text).toContain('4.19%+0.03 points');
    expect(text).toContain('change not known');
    expect(text).toContain('Each line covers 1 month');
    expect(text).toContain('No price was found for NOPE.');
    expect(text).not.toContain('0.00%');
  });

  it('names what a comparison could not show, and when the rest is from', () => {
    const series = ['ACME', 'BOLT'].map((symbol) => ({ symbol, currency: 'USD', ranges: { '1M': month } }));
    const data: StockComparisonArtifact = { series, stamp: live, missing: ['NOPE'] };
    for (const root of [compact(<ComparisonChart data={data} />), full(<ComparisonChart data={data} />)]) {
      expect(textOf(root)).toContain('No price history was found for NOPE.');
      expect(textOf(root)).toContain('Live, 2:59 PM');
    }
  });

  it('puts the time and the source under a market dashboard, and lists a headline once', () => {
    const story = { title: 'Acme opens a workshop', url: 'https://example.com/story', source: 'Sample News' };
    const data: FinanceTerminalArtifact = { title: 'Markets', stamp: live, missing: ['NOPE'], focus: { ...quote, headlines: [story] }, news: [story], metrics: { tiles: [{ label: '10 years', value: 4.28, unit: '%', delta: 0.03, deltaPercent: 0.7 }] } };
    const root = full(<FinanceTerminal data={data} />);
    expect(textOf(root)).toContain('4.28%+0.03 points');
    expect(textOf(root)).toContain('No price was found for NOPE.');
    expect(screen.getAllByText('Acme opens a workshop')).toHaveLength(1);
  });
});

describe('the yield curve', () => {
  const points = (add: number) => [['3M', 0.25, 4.24], ['2Y', 2, 3.84], ['5Y', 5, 3.92], ['10Y', 10, 4.19], ['30Y', 30, 4.61]].map(([label, years, y]) => ({ label: label as string, years: years as number, yieldPct: (y as number) + add }));
  const curve: YieldCurveArtifact = { latest: { date: day(-1), points: points(0) }, monthAgo: { date: day(-31), points: points(0.1) }, spread10y2y: 0.35, missing: ['1 year ago'], stamp: { source: 'US Treasury', at: day(-1), timing: 'daily' } };

  it('leads with ten years, says what the shape means and how far each length moved since a named day', () => {
    const text = textOf(compact(<YieldCurveCard data={curve} />));
    expect(text).toContain('4.19%');
    expect(text).toContain('Ten years pay 0.35 points more than two');
    expect(text).toContain('-0.10 since Nov 29');
    expect(text).toContain('Daily figure, Dec 29');
    expect(text).toContain('1 year ago');
  });
});

describe('figures without a source', () => {
  it('are not drawn on old cards, and the card says how to get real ones', () => {
    const macro: MacroTilesArtifact = { title: 'The economy', tiles: [{ label: 'Inflation', value: 3.37, unit: '%' }] };
    const econ = { events: [{ time: day(2), title: 'Jobs report', forecast: 3.37 }] } as EconCalendarArtifact;
    const earnings = { items: [{ symbol: 'ACME', date: day(2), epsEstimate: 3.37, impliedMovePct: 3.37 }] } as EarningsCalendarArtifact;
    const banks = { banks: [{ name: 'Sample Bank', ratePct: 3.37, nextMeeting: day(9) }] } as CentralBankWatchArtifact;
    for (const mode of [compact, full]) {
      for (const card of [<MacroTiles key="m" data={macro} />, <EconCalendar key="e" data={econ} />, <EarningsCountdown key="r" data={earnings} />, <CentralBankWatch key="b" data={banks} />]) {
        const root = mode(card);
        expect(textOf(root)).toContain('did not come from a source');
        expect(textOf(root)).not.toContain('3.37');
        cleanup();
      }
    }
  });

  it('ask for current ones in one press', () => {
    const heard: string[] = [];
    const onCompose = (e: Event) => heard.push((e as CustomEvent<{ text: string }>).detail.text);
    window.addEventListener('dreamstream:compose', onCompose);
    compact(<MacroTiles data={{ title: 'The economy', tiles: [{ label: 'Inflation', value: 3.37 }] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Get current figures' }));
    window.removeEventListener('dreamstream:compose', onCompose);
    expect(heard).toEqual(['Show me the economy with current figures']);
  });
});

describe('the economy', () => {
  it('gives every reading its period and names the ones that could not be read', () => {
    const data: MacroTilesArtifact = {
      tiles: [
        { label: 'Unemployment', seriesId: 'UNRATE', value: 4.1, unit: '%', delta: 0.1, spark: [4, 4, 4, 4.1], live: true, source: 'FRED', asOf: '2026-11-01' },
        { label: 'Growth', seriesId: 'GDPC1' }
      ]
    };
    const text = textOf(compact(<MacroTiles data={data} />));
    expect(text).toContain('Unemployment: 4.1% for Nov 2026, up 0.1 points on the reading before.');
    expect(text).toContain('No reading was found for Growth.');
    cleanup();
    expect(textOf(full(<MacroTiles data={data} />))).toContain('not endorsed or certified by the Federal Reserve Bank of St. Louis');
    expect(periodText({ label: 'x', seriesId: 'A191RL1Q225SBEA', asOf: '2026-07-01' })).toBe('Jul to Sep 2026');
    expect(periodText({ label: 'x', seriesId: 'DGS10', asOf: '2026-12-01' })).toBe('Dec 1');
  });

  it('shows no clock time for a release that is only known by its day', () => {
    const data: EconCalendarArtifact = { stamp: { source: 'Sample calendar', at: minutesAgo(3) }, events: [{ time: day(1), title: 'Jobs report', country: 'US' }, { time: `${day(2)}T08:30:00`, title: 'Consumer prices' }] };
    for (const mode of [compact, full]) {
      const text = textOf(mode(<EconCalendar data={data} />));
      expect(text).toContain('tomorrow');
      expect(text).not.toMatch(/tomorrow at/);
      expect(text).toContain('8:30 AM');
      expect(text).toContain('As of 2:57 PM');
      cleanup();
    }
  });

  it('shows what companies earned against what was expected, with no expected move from memory', () => {
    const data = { stamp: { source: 'Sample calendar', at: minutesAgo(3) }, items: [{ symbol: 'ACME', name: 'Acme', date: day(-1), epsEstimate: 1.85, epsActual: 1.92 }, { symbol: 'BOLT', name: 'Bolt', date: day(1), session: 'after', epsEstimate: 1.62, impliedMovePct: 7.4 }] } as EarningsCalendarArtifact;
    const text = textOf(full(<EarningsCountdown data={data} />));
    expect(text).toContain('$1.92 per share, more than the $1.85 expected');
    expect(text).not.toContain('7.4');
  });

  it('says which bank moved last and never a meeting date from memory', () => {
    const data: CentralBankWatchArtifact = {
      stamp: { source: 'Sample rates', at: day(-2), timing: 'daily' },
      banks: [
        { name: 'Bank One', ratePct: 3.875, history: [{ date: '2025-01-02', ratePct: 4.125 }, { date: '2026-10-01', ratePct: 3.875 }, { date: day(-2), ratePct: 3.875 }], changed: { date: '2026-10-01', by: -0.25 }, nextMeeting: '2027-01-28', calendarUrl: 'https://example.com/meetings' },
        { name: 'Bank Two', ratePct: 2, changed: { date: '2026-06-11', by: -0.25 } }
      ],
      missing: ['Bank Three']
    };
    const text = textOf(compact(<CentralBankWatch data={data} />));
    expect(text).toContain('Bank One moved last: down 0.25 points to 3.875% on Oct 1.');
    expect(text).toContain('Lines since Jan 2025');
    expect(text).toContain('No published rate was found for Bank Three.');
    fireEvent.click(screen.getByRole('button', { name: /Bank One/ }));
    expect(document.querySelector('[data-peek-line]')?.textContent).toContain('4.125% in Jan 2025, 3.875% now');
    cleanup();
    const detailed = textOf(full(<CentralBankWatch data={data} />));
    expect(detailed).not.toMatch(/Jan 28/);
    expect(screen.getByRole('link', { name: 'Meeting dates of Bank One' }).getAttribute('href')).toBe('https://example.com/meetings');
  });
});

describe('currency and holdings', () => {
  it('says what a rate means against the month, and turns the pair around without asking anyone', () => {
    expect(versusMonth('USD', 'JPY', 1.12)).toBe('1 USD buys 1.1% more JPY than on average over the past month.');
    expect(versusMonth('USD', 'JPY', 0.02)).toContain('about as much');
    const asked = vi.spyOn(globalThis, 'fetch');
    const root = full(<CurrencyConverter data={{ from: 'USD', to: 'JPY', rate: 150, amount: 2, date: day(-1) }} />);
    // The other amount is a field of its own: it can be typed over too.
    expect(screen.getByLabelText<HTMLInputElement>('Amount in JPY').value).toBe('300');
    fireEvent.click(screen.getByRole('button', { name: /swap|other way|turn/i }));
    expect(textOf(root)).toContain('1 JPY = 0.006667 USD');
    expect(asked).not.toHaveBeenCalled();
  });

  it('writes each holding in its own currency and names what is not in the total', () => {
    const data: PortfolioArtifact = {
      currency: 'USD', stamp: live, notInTotals: ['XYZ'], missing: ['NOPE'], rates: [{ from: 'JPY', rate: 0.0068, date: day(-1) }],
      totals: { value: 1068, dayPnl: 8 },
      positions: [
        { symbol: 'ACME', name: 'Acme', shares: 5, price: 200, value: 1000, currency: 'USD', changePercent: 1, weightPct: 93.6 },
        { symbol: '7203.T', name: 'Sample Motors', shares: 10, price: 1000, value: 10000, currency: 'JPY', weightPct: 6.4 }
      ]
    };
    const text = textOf(full(<PortfolioCard data={data} />));
    expect(text).toContain('$1,068');
    expect(text).toContain('¥10,000');
    expect(text).toContain('1 JPY = 0.0068 USD (Dec 29)');
    expect(text).toContain('Holdings in XYZ are not in the total');
    expect(text).toContain('No price was found for NOPE.');
  });
});

describe('company reports', () => {
  const at = (year: number, value: number, url = `https://www.sec.gov/${year}`) => ({ label: `Year to Dec ${year}`, end: `${year}-12-31`, value, form: '10-K', url });
  const data: CompanyFilingsArtifact = {
    name: 'Alder Finch Coffee', symbol: 'AFCX', cik: '0000000000', pageUrl: 'https://www.sec.gov/cgi-bin/browse-edgar', stamp: { source: 'SEC EDGAR', at: day(-3) },
    facts: [
      { key: 'revenue', label: 'Sales', unit: 'USD', annual: [at(2023, 2.5e9), at(2024, 2.79e9), at(2025, 3.12e9)], quarterly: [{ label: 'Quarter to Sep 2025', end: '2025-09-30', value: 781e6, form: '10-Q' }, { label: 'Quarter to Dec 2025', end: '2025-12-31', value: 909e6, form: '10-K', workedOut: true }] },
      { key: 'net_income', label: 'Profit', unit: 'USD', annual: [at(2024, -20e6), at(2025, 262e6)], quarterly: [] }
    ],
    filings: [{ form: '8-K', what: 'News the company must report', filed: day(-3), about: ['Results of the quarter'], url: 'https://www.sec.gov/one' }, { form: '10-Q', what: 'Quarterly report', filed: day(-40), url: 'https://www.sec.gov/two' }]
  };

  it('says sales, how far they moved and what was left, from the filings alone', () => {
    expect(reportSentence(data.facts)).toBe('Sales were $3.12B in the year to Dec 2025, up 11.8%. 8% of that was profit.');
    expect(factText(262e6, 'USD')).toBe('$262M');
    expect(factText(2.71, 'USD/shares')).toBe('$2.71');
    // From a loss to a profit there is no percentage to give.
    expect(yearChange(data.facts[1].annual, 1)).toBeUndefined();
  });

  it('gives the change of a quarter as the answer does: against the same quarter by its date, not four back', () => {
    // Quarters of 12 and 16 weeks, and none for the end of the year before last, as with earnings per share.
    const eps = (end: string, value: number) => ({ label: `Quarter to ${end}`, end, value, form: '10-Q', url: `https://www.sec.gov/${end}` });
    const quarterly = [eps('2024-09-07', 2), eps('2025-02-15', 1), eps('2025-05-10', 1.1), eps('2025-09-06', 2.5), eps('2026-02-14', 1.3)];
    expect(yearChange(quarterly)).toBeCloseTo(30);
    full(<CompanyFilingsCard data={{ ...data, facts: [{ key: 'eps', label: 'Profit per share', unit: 'USD/shares', annual: [at(2024, 9), at(2025, 10)], quarterly }] }} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Quarters' }));
    expect(document.body.textContent).toMatch(/30\.0+%/);
  });

  it('links the latest filing at a glance', () => {
    const text = textOf(compact(<CompanyFilingsCard data={data} />));
    expect(text).toContain('Results of the quarter, Dec 27');
    expect(screen.getByRole('link', { name: 'News the company must report' }).getAttribute('href')).toBe('https://www.sec.gov/one');
  });

  it('links the filing behind each bar, and says when a quarter was worked out', () => {
    full(<CompanyFilingsCard data={data} />);
    expect(screen.getAllByRole('link', { name: 'in the 10-K' }).map((a) => a.getAttribute('href'))).toEqual(['https://www.sec.gov/2025', 'https://www.sec.gov/2024', 'https://www.sec.gov/2023']);
    fireEvent.click(screen.getByRole('radio', { name: 'Quarters' }));
    expect(document.body.textContent).toContain('Worked out: the year less its first nine months');
  });
});
