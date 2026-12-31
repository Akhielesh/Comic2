import { afterEach, describe, expect, it, vi } from 'vitest';
import { dayMove, namesText, quoteText, staleAt, stampWords, whenText } from './marketWords';

const NOW = new Date(2026, 11, 30, 15, 0).getTime();
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
afterEach(() => void vi.useRealTimers());

describe('the words of a stamp', () => {
  it('calls a price live for five minutes, and after that a price and its time', () => {
    const stamp = { source: 'Exchange', at: ago(1), timing: 'live' as const };
    expect(stampWords(stamp, NOW)).toBe('Live, 2:59 PM');
    expect(stampWords(stamp, NOW + 10 * 60_000)).toBe('Price at 2:59 PM');
    expect(staleAt(stamp)).toBe(NOW + 4 * 60_000);
  });

  it('says how late a delayed price is, that a market is closed, and when a figure is the last one known', () => {
    expect(stampWords({ source: 'x', at: ago(15), timing: 'delayed', delayMin: 15 }, NOW)).toBe('Delayed 15 min, 2:45 PM');
    expect(stampWords({ source: 'x', at: new Date(2026, 11, 29, 16, 0).toISOString(), timing: 'close' }, NOW)).toBe('Market closed, last price Dec 29, 4:00 PM');
    expect(stampWords({ source: 'x', at: '2026-12-29', timing: 'daily' }, NOW)).toBe('Daily figure, Dec 29');
    expect(stampWords({ source: 'x', at: ago(200), timing: 'kept' }, NOW)).toBe('Last known, 11:40 AM');
    expect(stampWords(undefined, NOW)).toBe('');
  });

  it('does not call a list of dates a price', () => {
    expect(stampWords({ source: 'x', at: ago(4) }, NOW)).toBe('As of 2:56 PM');
  });

  it('keeps a day a day in every time zone', () => {
    expect(whenText('2026-12-29', NOW)).toBe('Dec 29');
    expect(whenText('2025-03-03', NOW)).toBe('Mar 3, 2025');
  });
});

describe('a price as people write it', () => {
  it('gives an index points, a pair a rate, a Treasury symbol a percentage and a tiny coin its digits', () => {
    expect(quoteText(6712.4, 'USD', '^GSPC')).toBe('6,712.40');
    expect(quoteText(1.1042, 'USD', 'EURUSD=X')).toBe('1.1042');
    expect(quoteText(4.19, 'USD', '^TNX')).toBe('4.19%');
    expect(quoteText(0.00001234, 'USD', 'PEPE-USD')).toBe('$0.00001234');
    expect(quoteText(2841, 'JPY')).toBe('¥2,841');
    expect(quoteText(118240, 'USD', 'BTC-USD')).toBe('$118,240');
  });

  it('says a move in percent, and a yield’s in points', () => {
    expect(dayMove('AAPL', 2.8, 1.39)).toBe('+1.39%');
    expect(dayMove('^TNX', 0.03, 0.72)).toBe('+0.03 points');
    expect(dayMove('AAPL', undefined, undefined)).toBe('');
  });

  it('lists names', () => {
    expect(namesText(['A', 'B', 'C'])).toBe('A, B and C');
  });
});
