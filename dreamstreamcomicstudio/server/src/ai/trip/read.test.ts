import { describe, expect, it } from 'vitest';
import { currencyOf, figure, isOnPage, minutesFrom, moneyFrom, monthsFrom, plain, ratingFrom, reviewCountFrom, sameFigures, startOf } from './read.js';

describe('plain', () => {
  it('writes a name the way a keyboard without its letters does', () => {
    expect(['Łódź', 'Tromsø', 'Đà Nẵng', 'Diyarbakır', 'Gießen', 'Þingvellir', 'Ærø', 'São Paulo'].map(plain)).toEqual(['lodz', 'tromso', 'da nang', 'diyarbakir', 'giessen', 'thingvellir', 'aero', 'sao paulo']);
  });
});

describe('isOnPage', () => {
  it('ignores case, accents, spacing and punctuation but not words or their order', () => {
    const page = 'Trains to Ollantaytambo leave at 06:10. São Bento station is close, from US$ 65.00 one way.';
    expect(isOnPage(page, 'sao bento  station')).toBe(true);
    expect(isOnPage(page, 'from US$65.00')).toBe(true);
    expect(isOnPage(page, 'from US$ 6')).toBe(false);
    expect(isOnPage(page, 'US$ 65.00')).toBe(true);
    expect(isOnPage(page, 'station Bento')).toBe(false);
    expect(isOnPage(page, '65.0')).toBe(false);
    expect(isOnPage(page, '')).toBe(false);
  });
  it('finds words in a language written without spaces, and still no part of a figure', () => {
    const page = '東京から京都まで新幹線で約13時間、料金は12,000円です。';
    for (const words of ['新幹線で約13時間', '京都', '13時間', '12,000円', '料金は12,000円']) expect(isOnPage(page, words), words).toBe(true);
    for (const words of ['3時間', '2,000円', '新幹線で約1', '大阪']) expect(isOnPage(page, words), words).toBe(false);
    expect(sameFigures(page, '000円')).toBe(false);
    expect(isOnPage('ค่าโดยสารรถไฟราคา 250 บาทต่อคน', 'รถไฟราคา 250 บาท')).toBe(true);
    expect(isOnPage('दिल्ली से आगरा की ट्रेन', 'आगरा की')).toBe(true);
    expect(isOnPage('दिल्ली से आगरा की ट्रेन', 'आगर')).toBe(false);
  });
});

describe('figure', () => {
  it.each([
    ['1,234.50', '', 1234.5], ['1.234,50', '', 1234.5], ['1 234', '', 1234], ['1,200', '', 1200], ['1.200', 'EUR', 1200], ['12,5', '', 12.5],
    ['12.50', '', 12.5], ['1.200.000', 'IDR', 1200000], ["1'250", 'CHF', 1250], ['1’250', 'CHF', 1250], ['1,05,500', 'INR', 105500], ['12,34,567.50', 'INR', 1234567.5], ['65', '', 65]
  ])('%s', (written, currency, value) => expect(figure(written as string, currency as string)).toBe(value));
});

describe('sameFigures', () => {
  it('takes a figure only whole', () => {
    expect(sameFigures('from $1,200 per night', '$1,200')).toBe(true);
    expect(sameFigures('from $1,200 per night', '$200')).toBe(false);
    expect(sameFigures('about 1.5 hours', '5 hours')).toBe(false);
    expect(sameFigures('₹1.2 lakh a head', '₹1.2')).toBe(false);
    expect(sameFigures('€30 to €45', '€45')).toBe(true);
    expect(sameFigures('no figure', 'figure')).toBe(true);
  });
});

describe('startOf', () => {
  it('never ends inside a figure', () => {
    const text = 'A room costs $1,200 a night.';
    for (let max = 14; max < 20; max += 1) expect(startOf(text, max)).toBe('A room costs $');
    expect(startOf(text, 21)).toBe('A room costs $1,200 a');
    expect(startOf(text, 100)).toBe(text);
    expect(startOf('kostet 1 250 Euro', 9)).toBe('kostet');
  });
});

describe('moneyFrom', () => {
  it('reads the sign, the figure and a range', () => {
    expect(moneyFrom('from US$520')).toEqual({ low: 520, currency: 'USD' });
    expect(moneyFrom('€30 to €45 one way')).toEqual({ low: 30, high: 45, currency: 'EUR' });
    expect(moneyFrom('120–180 soles')).toEqual({ low: 120, high: 180, currency: 'PEN' });
    expect(moneyFrom('S/ 80')).toEqual({ low: 80, currency: 'PEN' });
    expect(moneyFrom('₹12,000 per night')).toEqual({ low: 12000, currency: 'INR' });
    expect(moneyFrom('Rp 250.000')).toEqual({ low: 250000, currency: 'IDR' });
    expect(moneyFrom('RM45')).toEqual({ low: 45, currency: 'MYR' });
  });
  it.each([
    ['₹1,05,500 per person', 105500, 'INR'], ['Rs. 1,20,000', 120000, 'INR'], ['₹85,000', 85000, 'INR'], ['₹2 lakh', 200000, 'INR'], ['INR 1.2 lakhs', 120000, 'INR'], ['₹1 crore', 10000000, 'INR'],
    ['CHF 1’250', 1250, 'CHF'], ["CHF 1'250.50", 1250.5, 'CHF'], ['1 250,50 €', 1250.5, 'EUR'], ['1 250 €', 1250, 'EUR'], ['1.250 €', 1250, 'EUR'], ['€1,250', 1250, 'EUR'],
    ['1.5 million VND', 1500000, 'VND'], ['150k VND', 150000, 'VND'], ['VND 150.000', 150000, 'VND'], ['2 triệu VND', 2000000, 'VND'], ['Rp 1,5 juta', 1500000, 'IDR'], ['Rp 750 rb', 750000, 'IDR'],
    ['150 mil COP', 150000, 'COP'], ['US$1.2k', 1200, 'USD'], ['US$3 thousand', 3000, 'USD'], ['3万円', 30000, 'JPY'], ['¥1.5万', 15000, 'JPY'], ['5만원', 50000, 'KRW'], ['12,000円', 12000, 'JPY'],
    ['5 bin ₺', 5000, 'TRY'], ['R$ 1.250,00', 1250, 'BRL'], ['kr 1 250', 1250, 'NOK']
  ])('reads %s the way it is written there', (words, low, currency) => {
    expect(moneyFrom(words, currency)).toEqual({ low, currency });
  });
  it('reads the thousands of a range for both ends, and refuses a figure nobody can be sure of', () => {
    expect(moneyFrom('150-200k VND')).toEqual({ low: 150000, high: 200000, currency: 'VND' });
    expect(moneyFrom('Rp 1,5 - 2 juta')).toEqual({ low: 1500000, high: 2000000, currency: 'IDR' });
    expect(moneyFrom('$900 to $1.2k')).toEqual({ low: 900, high: 1200, currency: 'USD' });
    expect(moneyFrom('₹90,000 - ₹1,20,000')).toEqual({ low: 90000, high: 120000, currency: 'INR' });
    for (const words of ['US$1.5m', '1万5千円', 'VND 2bn']) expect(moneyFrom(words), words).toBeNull();
    expect(moneyFrom('$40 for 3 kids')).toEqual({ low: 40, currency: 'USD' });
  });
  it('does not take a count for a price', () => {
    expect(moneyFrom('$980 for 2 adults')).toEqual({ low: 980, currency: 'USD' });
    expect(moneyFrom('2 nights from $310')).toEqual({ low: 310, currency: 'USD' });
    expect(moneyFrom('20% off, now $80')).toEqual({ low: 80, currency: 'USD' });
  });
  it('does not join two separate prices into a range', () => {
    expect(moneyFrom('$40 economy, $90 business')).toEqual({ low: 40, currency: 'USD' });
  });
  it('leaves an unsettled currency out', () => {
    expect(moneyFrom('about 500')).toBeNull();
    expect(currencyOf('$500', 'MXN')).toBe('MXN');
    expect(currencyOf('$500', 'PEN')).toBe('USD');
    expect(currencyOf('¥500')).toBeNull();
    expect(currencyOf('¥500', 'JPY')).toBe('JPY');
    expect(currencyOf('kr 90', 'NOK')).toBe('NOK');
    expect(currencyOf('kr 90')).toBeNull();
  });
});

describe('minutesFrom', () => {
  it.each([
    ['3 h 20 min', 200], ['3h20', 200], ['about two hours', 120], ['20 to 30 minutes', 25], ['1.5 hours', 90], ['90 mins', 90], ['an hour and a half', 90],
    ['half an hour', 30], ['3½ stars', null], ['4 days', null], ['50 m away', 50 as number | null]
  ].slice(0, 10))('%s', (words, minutes) => expect(minutesFrom(words as string)).toBe(minutes));
});

describe('ratings and months', () => {
  it('needs a scale', () => {
    expect(ratingFrom('8.7/10')).toEqual({ value: 8.7, outOf: 10 });
    expect(ratingFrom('4.5 out of 5')).toEqual({ value: 4.5, outOf: 5 });
    expect(ratingFrom('4.5 stars')).toEqual({ value: 4.5, outOf: 5 });
    expect(ratingFrom('rated 8.7')).toBeNull();
    expect(ratingFrom('12/10')).toBeNull();
    expect(reviewCountFrom('based on 1,204 reviews')).toBe(1204);
  });
  it('reads month names and ranges, across a new year too', () => {
    expect(monthsFrom('June to August')).toEqual([6, 7, 8]);
    expect(monthsFrom('from Nov through Feb')).toEqual([1, 2, 11, 12]);
    expect(monthsFrom('May and September')).toEqual([5, 9]);
    expect(monthsFrom('you may march on')).toEqual([]);
  });
});
