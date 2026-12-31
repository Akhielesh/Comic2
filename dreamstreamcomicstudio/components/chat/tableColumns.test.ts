import { describe, expect, it } from 'vitest';
import { barSpan, compareCells, describeColumn, isMissing, readNumber } from './tableColumns';

const value = (text: string) => readNumber(text)?.value ?? null;
const sorted = (header: string, cells: string[], dir: 'asc' | 'desc') => {
  const column = describeColumn(header, cells);
  return [...cells].sort((a, b) => compareCells(column, a, b, dir));
};

describe('readNumber: a cell is a number only when the whole cell is one', () => {
  it.each([
    ['65.2', 65.2], ['1,234.5', 1234.5], ['$4', 4], ['US$1,200', 1200], ['USD 40', 40], ['73%', 73], ['1M', 1_000_000], ['1.05M', 1_050_000], ['128K', 128_000],
    ['30 °C', 30], ['12 kcal', 12], ['65 km/h', 65], ['$20/mo', 20], ['4x', 4], ['~50', 50], ['.5', 0.5],
    ['+3.4', 3.4], ['-3.4', -3.4], ['−3.4%', -3.4], ['-$1.20', -1.2], ['$-1.20', -1.2], ['(3.2%)', -3.2], ['0', 0],
    ['▲ 12%', 12], ['↓8%', -8], ['1,000+', 1000], ['8*', 8], ['61.9 [1]', 61.9], ['12¹', 12], ['65.', 65], ['from $20', 20], ['$20 per month', 20], ['12 €', 12], ['CHF 1,299', 1299],
    ['12,50 €', 12.5], ['€1.299', 1299], ['1.299,00 €', 1299], ['₹1,20,000', 120_000], ['1 299', 1299], ['$1.2 billion', 1.2e9], ['$900m', 9e8], ['₹12 lakh', 1.2e6], ['1,200 sq ft', 1200]
  ])('%s reads as %d', (text, want) => expect(value(text)).toBeCloseTo(want));

  it.each(['GPT-6.3 Astra', 'Claude Opus 5.6', 'Llama 3.1 8B', 'GPT-4o', 'o3', '4o mini', '73% on Terminal-Bench 4.1', 'Leads the run at 71.7%', '$4 / $20', '1M / 128K', '2026-12-30', '10:30', 'Q4 2026', '(3.2', '3.2)', '-', '', 'not confirmed', '5 Mar', '1990s', '14900K', '1.2.3', '555-1234', '4-bit'])(
    '%j is not one',
    (text) => expect(readNumber(text)).toBeNull()
  );

  it('reads sizes of one thing in one base, so they compare', () => {
    expect(value('2 GB')).toBeGreaterThan(value('900 MB')!);
    expect(value('2 hours')).toBeGreaterThan(value('45 min')!);
    expect(value('1.2 s')).toBeGreaterThan(value('900 ms')!);
    expect(value('5m')).toBe(5);
  });

  it('is quick on any cell: runaway padding once froze the page for seconds', () => {
    const run = (s: string, n: number) => s.repeat(Math.ceil(n / s.length)).slice(0, n);
    const parts = ['~', '(', '+', '$', ' ', '1', ',', '111', '.', 'k', '/', 'per ', 'x', '%', '[1]', '*', '-'];
    const cells = parts.flatMap((a) => [run(a, 5000), `~${run(a, 5000)}x`, ...parts.flatMap((b) => [run(a + b, 47), `1${run(a + b, 46)}!`])]);
    const start = performance.now();
    for (const c of cells) describeColumn('Price', [c, '1']);
    expect(performance.now() - start).toBeLessThan(1500);
  });

  it('knows an empty cell however it is spelled', () => {
    for (const t of ['', ' ', '-', '—', 'n/a', 'N/A', 'TBD', 'not confirmed', 'Not yet reported', 'untested', '?', 'TBC', 'n.a.', 'no data', '−']) expect(isMissing(t), t).toBe(true);
    for (const t of ['0', 'no', 'varies', 'Not bad']) expect(isMissing(t), t).toBe(false);
    // Among words these are answers.
    for (const t of ['Pending', 'None', 'Unlisted']) expect([isMissing(t), isMissing(t, 'text')], t).toEqual([true, false]);
  });
});

describe('describeColumn', () => {
  it('leaves model names as words, whatever digits and dashes they hold (the owner saw GPT-6.3 in red)', () => {
    const c = describeColumn('Model', ['Claude Opus 5.6', 'Claude Fable 5.2', 'GPT-6.3 Astra', 'Gemini 4 Neon', 'Claude Sonnet 5.6']);
    expect(c).toMatchObject({ kind: 'text', bars: false });
  });

  it('gives a rank, a year and a running count no bars', () => {
    expect(describeColumn('#', ['1', '2', '3', '4', '5'])).toMatchObject({ kind: 'order', bars: false });
    expect(describeColumn('Rank', ['3', '1'])).toMatchObject({ kind: 'order', bars: false });
    expect(describeColumn('Released', ['2021', '2024', '2026'])).toMatchObject({ kind: 'order', bars: false });
    expect(describeColumn('Seat', ['1', '2', '3'])).toMatchObject({ kind: 'order', bars: false });
  });

  it('gives pairs and mixed units no bars', () => {
    expect(describeColumn('Price', ['$4 / $20', '$8 / $40', 'not confirmed'])).toMatchObject({ kind: 'figures', bars: false });
    expect(describeColumn('Context', ['1M / 128K', '1.05M / 128K', 'not confirmed', 'not confirmed'])).toMatchObject({ kind: 'figures', bars: false });
    expect(describeColumn('Size', ['500 MB', '2 hours', '900 MB'])).toMatchObject({ kind: 'figures', bars: false });
    expect(describeColumn('Votes', ['120 (12%)', '80 (8%)'])).toMatchObject({ kind: 'figures', bars: false });
    expect(describeColumn('Cost', ['$5', '€6'])).toMatchObject({ kind: 'figures', bars: false });
  });

  it('reads a sentence with a figure in it as words', () => {
    expect(describeColumn('Evidence', ['73% on a test', 'Leads at 71.7%', 'Long agent tasks', '64.1% on the run', 'Best value'])).toMatchObject({ kind: 'text' });
  });

  it('measures from zero', () => {
    const c = describeColumn('Score', ['65.2', '61.9', '61.5', '59.4']);
    expect(c).toMatchObject({ kind: 'measure', low: 0, high: 65.2, bars: true });
    expect(barSpan(c, 65.2)).toEqual({ zero: 0, left: 0, width: 1 });
    expect(barSpan(c, 32.6).width).toBeCloseTo(0.5);
    expect(describeColumn('Score', ['5', '5'])).toMatchObject({ kind: 'measure', bars: false });
    expect(describeColumn('Score', ['5', 'n/a'])).toMatchObject({ kind: 'measure', bars: false });
  });

  it('calls it a change only when the column says so: by a plus sign, or its header', () => {
    expect(describeColumn('Since June', ['+2.1', '-0.4', '0']).kind).toBe('change');
    expect(describeColumn('24h change', ['2.1%', '-0.4%']).kind).toBe('change');
    expect(describeColumn('1Y', ['12%', '-4%']).kind).toBe('change');
    // A cold day is not bad news.
    const cold = describeColumn('Low (°C)', ['-5', '3', '-12']);
    expect(cold).toMatchObject({ kind: 'measure', low: -12, high: 3, bars: true });
    expect(barSpan(cold, 3).left).toBeCloseTo(0.8);
    expect(barSpan(cold, -12)).toMatchObject({ left: 0 });
  });

  it.each([
    ['Phone', ['+12125550142', '+442079460958']], ['Desk', ['+14155550100', '+442071838750']], ['Dial code', ['+1', '+44', '+91']], ['UTC offset', ['-5', '+1', '+9']],
    ['Low', ['-3 °C', '+5 °C', '+9 °C']], ['24h low (°C)', ['-5', '3', '-12']], ['Exchange balance', ['-5', '10', '3']], ['Interchange temp', ['-1', '2', '5']], ['Charge', ['+3 V', '-5 V']],
    ['Goals against avg', ['-1', '2']], ['Model', ['330i', '540i']], ['Price', ['$1,299', '$799']]
  ])('%s is not good or bad news: no green, no red', (header, cells) => expect(describeColumn(header, cells).kind).not.toBe('change'));

  it.each([
    ['CPU', ['9950X', '7950X', '14900K']], ['World rank', ['12', '3', '45']], ['Order ID', ['1042', '998', '1377']], ['ZIP code', ['94107', '10001']], ['Status code', ['200', '404']], ['Port', ['80', '443']],
    ['Released', ['2024', '2025']], ['Founded', ['1886', '1998']], ['Launch date', ['5 Mar', '12 Mar']], ['Finish', ['4th', '10th', '7th']], ['Kick-off', ['7pm', '9pm']], ['Era', ['1990s', '1980s']], ['Expires', ['09/27', '11/27', '03/27']],
    ['Python', ['3.8.1', '3.10.0']], ['Latest version', ['18', '20.1', '22']], ['Phone', ['+12125550142', '+442079460958']]
  ])('%s measures nothing: no bars', (header, cells) => expect(describeColumn(header, cells).bars).toBe(false));

  it.each([
    ['Day', ['+1.2%', '-0.4%']], ['Week', ['-2%', '+1%']], ['Change', ['▲ 12%', '▼ 8%']], ['P&L', ['$1,200', '($300)']], ['Move', ['+25 basis points', '-50 basis points']], ['Points', ['+1 point', '-2 points']], ['Weight loss', ['-5 kg', '-3 kg']]
  ])('%s says what moved', (header, cells) => expect(describeColumn(header, cells)).toMatchObject({ kind: 'change', bars: true }));

  it.each([
    ['Position', ['$12,000', '$4,500']], ['Order', ['$120', '$80']], ['Level', ['80%', '45%']], ['Lead time', ['1 day', '5 days', '3 days']], ['Size', ['500 MB', '2 GB']], ['Revenue', ['$1.2B', '$900 million']], ['Wins', ['12 wins', '9 wins']], ['Score', ['87/100', '9/100']]
  ])('%s is a measure when its cells say of what', (header, cells) => expect(describeColumn(header, cells)).toMatchObject({ kind: 'measure', bars: true }));

  it('has nothing to say about an empty column', () => {
    expect(describeColumn('Notes', ['', '—'])).toMatchObject({ kind: 'text', bars: false });
    expect(describeColumn('Notes', [])).toMatchObject({ kind: 'text', bars: false });
  });
});

describe('compareCells', () => {
  it('sorts names as words, not by the version number inside them', () => {
    expect(sorted('Model', ['GPT-6.3', 'Claude Opus 5.6', 'Gemini 4', 'Claude Opus 5.10'], 'asc')).toEqual(['Claude Opus 5.6', 'Claude Opus 5.10', 'Gemini 4', 'GPT-6.3']);
  });
  it('sorts by size, with K and M applied, and by the first number of a pair', () => {
    expect(sorted('Context', ['1M', '128K', '1.05M'], 'desc')).toEqual(['1.05M', '1M', '128K']);
    expect(sorted('Price', ['$8 / $40', '$2 / $10', '$4 / $20'], 'asc')).toEqual(['$2 / $10', '$4 / $20', '$8 / $40']);
  });
  it.each([
    ['Area', ['800 sq ft', '1,200 sq ft', '2,000 sq ft']], ['Price', ['799 €', '1,299 €', '2,499 €']], ['Users', ['50+', '100+', '1,000+']], ['Votes', ['80 (8%)', '120 (12%)', '1,000 (80%)']], ['Rent', ['$900 per month', '$1,200 per month', '$2,050 per month']],
    ['Cost', ['about $80', 'about $900', 'about $1,200']], ['Rating', ['4.25 (90 reviews)', '4.5 (1,200 reviews)', '4.8 (300 reviews)']], ['Score', ['8*', '12', '42', '100']], ['Price', ['<$50', '$50–$100', '$100+']], ['Price', ['Free', '$20/mo', '$200/mo']],
    ['Revenue', ['$900 million', '$1.2 billion', '$3 billion']], ['Funding', ['$500K–1M', '$1–2M', '$5–10M']], ['Duration', ['30 min', '45 min', '2 hours']], ['Version', ['1.2', '1.9', '1.10']], ['Preis', ['€9', '€12,50', '€100']],
    ['Note', ['2 seats, billed yearly', '10 seats', '1,000 seats, on request']], ['Date', ['2025-01-02', '2026-02-01', '2026-12-30']], ['Status', ['Delivered', 'Pending', 'Shipped']], ['UTC offset', ['-5', '+1', '+9']]
  ])('%s sorts the way a person reads it', (header, want) => {
    const shuffled = [want[1], want[want.length - 1], ...want.slice(2, -1), want[0]];
    expect(sorted(header, shuffled, 'asc')).toEqual(want);
    expect(sorted(header, shuffled, 'desc')).toEqual([...want].reverse());
  });

  it('keeps an empty cell last both ways', () => {
    expect(sorted('Score', ['n/a', '2', '1'], 'asc')).toEqual(['1', '2', 'n/a']);
    expect(sorted('Score', ['n/a', '2', '1'], 'desc')).toEqual(['2', '1', 'n/a']);
    expect(sorted('Name', ['—', 'a', 'b'], 'desc')).toEqual(['b', 'a', '—']);
  });
});
