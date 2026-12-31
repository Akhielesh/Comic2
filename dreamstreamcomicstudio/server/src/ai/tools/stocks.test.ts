import { describe, it, expect } from 'vitest';
import { currencyPair, marketSymbol, previousCloseOf, resolveMarketSymbol } from './stocks.js';
import { exchangeDay, type YahooChart } from './yahoo.js';

describe('resolveMarketSymbol', () => {
  it('maps commodity / index / fx names to Yahoo symbols', () => {
    expect(resolveMarketSymbol('gold')).toBe('GC=F');
    expect(resolveMarketSymbol('Crude Oil')).toBe('CL=F');
    expect(resolveMarketSymbol('brent')).toBe('BZ=F');
    expect(resolveMarketSymbol('the S&P 500')).toBe('^GSPC');
    expect(resolveMarketSymbol('EURUSD')).toBe('EURUSD=X');
  });
  it('strips filler words like "price of"', () => {
    expect(resolveMarketSymbol('price of gold')).toBe('GC=F');
    expect(resolveMarketSymbol('oil price')).toBe('CL=F');
  });
  it('passes through real tickers unchanged', () => {
    expect(resolveMarketSymbol('AAPL')).toBe('AAPL');
    expect(resolveMarketSymbol('^GSPC')).toBe('^GSPC');
  });
});

describe('marketSymbol', () => {
  it('writes a symbol the way the market does', () => {
    expect(marketSymbol(' aapl ')).toBe('AAPL');
    expect(marketSymbol('tsla.us')).toBe('TSLA');
    expect(marketSymbol('gold')).toBe('GC=F');
    expect(() => marketSymbol('  ')).toThrow();
  });
  it('reads a currency symbol as its two sides, dollars first when only one is written', () => {
    expect(currencyPair('EURUSD=X')).toEqual({ base: 'EUR', quote: 'USD' });
    expect(currencyPair('JPY=X')).toEqual({ base: 'USD', quote: 'JPY' });
    expect(currencyPair('AAPL')).toBeNull();
  });
});

describe('the close a change is measured from', () => {
  const chart = (meta: Record<string, unknown>, closes: [string, number][] = []): YahooChart => ({ meta, readAt: Date.now(), points: closes.map(([date, close]) => ({ date, close })), candles: [] });
  // Tuesday 29 December 2026, 15:00 in New York.
  const at = Date.UTC(2026, 11, 29, 20, 0) / 1000;
  const days: [string, number][] = [['2021-12-29', 40], ['2026-12-24', 98], ['2026-12-28', 100], ['2026-12-29', 103]];

  it('takes the day window at its word', () => {
    expect(previousCloseOf({ intraday: chart({ chartPreviousClose: 100 }), daily: chart({ chartPreviousClose: 40 }, days) })).toBe(100);
  });
  it('without the day window, takes the last close before today, never the one from before the whole chart', () => {
    const meta = { chartPreviousClose: 39, regularMarketTime: at, exchangeTimezoneName: 'America/New_York' };
    expect(previousCloseOf({ daily: chart(meta, days) })).toBe(100);
    expect(previousCloseOf({ month: chart(meta, days.slice(1)) })).toBe(100);
  });
  it('says nothing when it does not know', () => {
    expect(previousCloseOf({})).toBeUndefined();
    expect(previousCloseOf({ daily: chart({ chartPreviousClose: 39, regularMarketTime: at }, [['2026-12-29', 103]]) })).toBeUndefined();
  });
  it('counts days where the exchange is', () => {
    // 23:30 UTC is already the next morning in Sydney.
    expect(exchangeDay(Date.UTC(2026, 11, 28, 23, 30) / 1000, 'Australia/Sydney')).toBe('2026-12-29');
    expect(exchangeDay(Date.UTC(2026, 11, 28, 23, 30) / 1000, 'America/New_York')).toBe('2026-12-28');
  });
});
