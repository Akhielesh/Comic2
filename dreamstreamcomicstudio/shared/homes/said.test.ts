import { describe, expect, it } from 'vitest';
import { allRead, figuresIn, wasSaid } from './said';

describe('figures in someone’s own words', () => {
  it('reads the ways people write money', () => {
    expect(figuresIn('a $480k place, or 1.2 million')).toEqual(expect.arrayContaining([480_000, 1_200_000]));
    expect(figuresIn('Rent is 2,400 and the flat costs 480,000')).toEqual(expect.arrayContaining([2_400, 480_000]));
    expect(figuresIn('Miete 1.450 €, Preis 480.000 €')).toEqual(expect.arrayContaining([1_450, 480_000]));
    expect(figuresIn('75 lakh, 1.5 crore')).toEqual(expect.arrayContaining([7_500_000, 15_000_000]));
    expect(figuresIn('half a million')).toContain(500_000);
    expect(figuresIn('between 400 and 450k')).toEqual(expect.arrayContaining([400_000, 450_000]));
  });
  it('reads rates and years', () => {
    expect(figuresIn('6.5% over thirty years, twenty-five at most')).toEqual(expect.arrayContaining([6.5, 30, 25]));
    expect(figuresIn('6,5 % Zins')).toContain(6.5);
  });
  it('does not take the m of metres for a million', () => {
    expect(figuresIn('90 metres from the sea')).toEqual([90]);
  });
  it('knows a figure nobody said', () => {
    const f = figuresIn('Should I buy at 480k or keep renting for 2400?');
    expect(wasSaid(480_000, f)).toBe(true);
    expect(wasSaid(2_400, f, { month: true })).toBe(true);
    expect(wasSaid(525_000, f, { large: true })).toBe(false);
    expect(wasSaid(6.5, f)).toBe(false);
  });
  it('allows a price said short and a rent said by the week or the year', () => {
    expect(wasSaid(480_000, figuresIn('somewhere around 480'), { large: true })).toBe(true);
    expect(wasSaid(1_950, figuresIn('450 a week'), { month: true })).toBe(true);
    expect(wasSaid(2_000, figuresIn('24,000 a year'), { month: true })).toBe(true);
    expect(wasSaid(480_000, figuresIn('somewhere around 480'))).toBe(false);
  });
  it('reads the units of other languages', () => {
    const said: [string, number][] = [
      ['un piso de 400 mil euros', 400_000], ['1,2 Mio. Euro', 1_200_000], ['1,2 Millionen Euro', 1_200_000], ['1,2 millions d’euros', 1_200_000], ['2 millones de pesos', 2_000_000],
      ['3 milhões de reais', 3_000_000], ['400 Tausend', 400_000], ['50 लाख', 5_000_000], ['५० लाख', 5_000_000], ['2 करोड़', 20_000_000], ['1 crore 20 lakh', 12_000_000], ['₹50,00,000', 5_000_000],
      ['5000万円', 50_000_000], ['1億2000万円', 120_000_000], ['300万', 3_000_000], ['3억 5천만원', 350_000_000], ['１２００万円', 12_000_000], ['квартира за 12 млн', 12_000_000], ['٤٠٠ ألف', 400_000],
      ['4 tỷ', 4_000_000_000], ["CHF 480'000", 480_000], ['480 000 €', 480_000]
    ];
    for (const [text, value] of said) expect({ text, found: figuresIn(text).includes(value) }).toEqual({ text, found: true });
  });
  it('reads figures written out in English', () => {
    const said: [string, number][] = [
      ['a four hundred thousand dollar house', 400_000], ['a hundred and fifty thousand', 150_000], ['two and a half million', 2_500_000], ['a quarter of a million', 250_000], ['six point five percent', 6.5],
      ['twenty two hundred a month', 2_200], ['a year and a half', 1.5], ['two and a half years', 2.5], ['half a year', 0.5], ['2½ years', 2.5]
    ];
    for (const [text, value] of said) expect({ text, found: figuresIn(text).includes(value) }).toEqual({ text, found: true });
    expect(figuresIn('half a million')).toEqual([500_000]);
    expect(figuresIn('one or two rooms')).toEqual([1, 2]);
  });
  it('allows a yearly figure said by the month or the week, and a stay said in months', () => {
    expect(wasSaid(96_000, figuresIn('8,000 a month'), { year: true })).toBe(true);
    expect(wasSaid(104_000, figuresIn('2,000 a week'), { year: true })).toBe(true);
    expect(wasSaid(96_000, figuresIn('8,000 a month'))).toBe(false);
    expect(wasSaid(1.5, figuresIn('for 18 months'), { time: true })).toBe(true);
    expect(wasSaid(0, figuresIn('0 and nothing else'), { year: true })).toBe(true);
    expect(wasSaid(500, figuresIn('0'), { year: true, month: true, large: true })).toBe(false);
  });
  it('knows when it cannot have read every figure', () => {
    expect(allRead('should I buy at 480k or keep renting for 2400?')).toBe(true);
    expect(allRead('480k')).toBe(true);
    expect(allRead('¿Compro un piso de trescientos mil euros o sigo de alquiler?')).toBe(false);
  });
  it('reads a page of digits as fast as a page of words', () => {
    for (const s of ['1'.repeat(100_000), '1,'.repeat(50_000), '123 '.repeat(25_000), "123'".repeat(25_000), '1 mil '.repeat(17_000), '1万'.repeat(50_000), 'a million and a half '.repeat(5_000)]) {
      const from = performance.now();
      figuresIn(s);
      expect(performance.now() - from).toBeLessThan(500);
    }
  });
});
