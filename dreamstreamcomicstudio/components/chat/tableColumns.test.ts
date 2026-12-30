import { describe, expect, it } from 'vitest';
import { barSpan, compareCells, describeColumn, isFigure, isMissing, labelColumn, readNumber } from './tableColumns';

const value = (text: string) => readNumber(text)?.value ?? null;
const sorted = (header: string, cells: string[], dir: 'asc' | 'desc') => {
  const column = describeColumn(header, cells);
  return [...cells].sort((a, b) => compareCells(column, a, b, dir));
};
/** How long each cell's bar is, in percent (null: none). */
const lengths = (header: string, cells: string[]) => {
  const column = describeColumn(header, cells);
  return cells.map((c) => {
    const n = column.bars ? readNumber(c, column) : null;
    return n && Math.round(barSpan(column, n.value).width * 100);
  });
};

describe('readNumber: a cell is a number only when the whole cell is one', () => {
  it.each([
    ['65.2', 65.2], ['1,234.5', 1234.5], ['$4', 4], ['US$1,200', 1200], ['USD 40', 40], ['73%', 73], ['1M', 1_000_000], ['1.05M', 1_050_000], ['128K', 128_000],
    ['30 °C', 30], ['12 kcal', 12], ['65 km/h', 65], ['$20/mo', 20], ['4x', 4], ['~50', 50], ['.5', 0.5],
    ['+3.4', 3.4], ['-3.4', -3.4], ['−3.4%', -3.4], ['-$1.20', -1.2], ['$-1.20', -1.2], ['(3.2%)', -3.2], ['0', 0],
    ['▲ 12%', 12], ['↓8%', -8], ['1,000+', 1000], ['8*', 8], ['61.9 [1]', 61.9], ['12¹', 12], ['65.', 65], ['from $20', 20], ['$20 per month', 20], ['12 €', 12], ['CHF 1,299', 1299],
    ['12,50 €', 12.5], ['€1.299', 1299], ['1.299,00 €', 1299], ['₹1,20,000', 120_000], ['1 299', 1299], ['$1.2 billion', 1.2e9], ['$900m', 9e8], ['₹12 lakh', 1.2e6], ['1,200 sq ft', 1200],
    // Three decimals are not thousands: energy, fuel and API prices.
    ['€0.285', 0.285], ['0,285 €', 0.285], ['€0.015', 0.015], ['€1.659/L', 1.659], ['€1.599 per litre', 1.599], ['€1.299/Monat', 1299], ['0,750 kg', 750], ['€1.125B', 1.125e9], ['1,234', 1234],
    ['5 mm', 0.005], ['$12MM', 12_000_000], ['₹85 L', 8_500_000], ['₹24 LPA', 2_400_000], ['₹1.2 Cr', 12_000_000], ['85 L', 85],
    ['1h 30m', 5400], ['1 hr 30 min', 5400], ['2 hours, 5 minutes', 7500], ['1h5m', 3900], ['500 mW', 0.5], ['5 MW', 5_000_000]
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
    const parts = ['~', '(', '+', '$', '€', ' ', '1', ',', '111', '.', '0.', '0,', '1h', 'm ', 'k', '/', 'per ', 'x', '%', '[1]', '*', '-'];
    const cells = parts.flatMap((a) => [run(a, 5000), `~${run(a, 5000)}x`, ...parts.flatMap((b) => [run(a + b, 47), `1${run(a + b, 46)}!`])]);
    const start = performance.now();
    for (const c of cells) compareCells(describeColumn('Price', [c, '1', '2']), c, '1', 'asc');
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
    ['Goals against avg', ['-1', '2']], ['Model', ['330i', '540i']], ['Price', ['$1,299', '$799']],
    // A plus sign can be a gap, a side or a surcharge.
    ['Gap', ['—', '+2.5s', '+18.1s']], ['Time difference', ['-5 hours', '+1 hour', '+9 hours']], ['Extra cost', ['+$200', '+$400']], ['Extra cost', ['$0', '+$200', '+$400']], ['Surcharge', ['+$20', '+$35']], ['Upgrade price', ['+$20', '+$35']],
    ['Moneyline', ['-150', '+120']], ['Odds', ['-150', '+120']], ['Spread', ['-3.5', '+3.5']], ['Oxidation state', ['-2', '+3']], ['Sphere', ['-2.5', '+1.25']], ['Weight class', ['-60 kg', '+100 kg']], ['Elevation gain', ['+300 m', '+450 m']], ['Age rating', ['12', '16', '+18']],
    ['10-year yield', ['-0.4%', '4.2%']], ['Interest rate', ['-0.5%', '+1.2%']], ['UTC offset', ['-5 h', '+1 h']], ['Latitude (±90)', ['-33.9', '40.7']],
    // Two things side by side, all on one side: a gap, not news.
    ['Delta', ['—', '+0.123s', '+0.456s']], ['Delta', ['-0.15', '-0.30', '-0.45']], ['Diff', ['+12', '+45']], ['vs New York', ['+5 h', '+6 h', '+14 h']], ['Price difference', ['+$20', '+$35', '+$110']], ['Cost vs economy', ['+$200', '+$400']], ['Gain', ['+650 m', '+850 m']], ['Loss', ['-420 m', '-650 m']], ['Return loss', ['-15 dB', '-32 dB']], ['Hearing loss', ['-20 dB', '-45 dB']],
    // A plus is what is added: a tax, a tip, a fee.
    ['Tariff', ['+25%', '+10%', '+50%']], ['VAT', ['+20%', '+19%']], ['Sales tax', ['+8%', '+6%']], ['Foreign transaction fee', ['+3%', '+1%']], ['Tip', ['+15%', '+20%']], ['Single supplement', ['+50%', '+25%']], ['Peak season', ['+30%', '+20%']], ['Added risk', ['+12%', '+40%']], ['Cost increase', ['+5%', '+9%']],
    // Falling is the good news.
    ['Weight loss', ['-5 kg', '-3 kg']], ['Weight change', ['-5 kg', '+1 kg']], ['Price vs. MSRP', ['-12%', '-5%']], ['vs. list price', ['-12%', '+5%']], ['CO2 vs 1990', ['-53%', '-46%', '+3%']], ['Latency change', ['-12%', '-35%', '+4%']], ['LDL change', ['-30%', '+5%']], ['A1C change', ['-1.2%', '+0.3%']], ['Error rate change', ['-8%', '+2%']],
    // Weather and depths.
    ['Today (°C)', ['-3', '-8', '-12']], ['Today (°C)', ['-3', '8', '4']], ['Tomorrow (°C)', ['-4', '9']], ['Next 24h (°C)', ['-4', '9']], ['6h (°C)', ['-4', '9']], ['10 m (°C)', ['-4', '9']], ['Temp change', ['-4 °C', '+9 °C']],
    // Odds, golf, clocks, weight classes, lenses, floors.
    ['Home', ['-150', '+130', '-110']], ['Draw', ['+240', '+260']], ['Away', ['+130', '-150', '+105']], ['Bookmaker', ['-150', '+240']], ['ML', ['-150', '+130']], ['Line', ['-3.5', '+7']], ['Handicap', ['-1.5', '+1.5']], ['Run line', ['-1.5', '+1.5']], ['To par', ['-12', '-8', '+3']], ['Round 1', ['-4', '+1', '-2']], ['Hours from London', ['-5', '+1', '+9']], ['DST', ['-4', '+1']],
    ['Category', ['-66 kg', '+100 kg']], ['SPH', ['-2.50', '+1.25']], ['Right eye', ['-2.50', '+1.25']], ['Standard potential (V)', ['-0.76', '+0.34']], ['Floor', ['-1', '0', '+1']]
  ])('%s is not good or bad news: no green, no red', (header, cells) => expect(describeColumn(header, cells).kind).not.toBe('change'));

  it.each([
    ['CPU', ['9950X', '7950X', '14900K']], ['World rank', ['12', '3', '45']], ['Order ID', ['1042', '998', '1377']], ['ZIP code', ['94107', '10001']], ['Status code', ['200', '404']], ['Port', ['80', '443']],
    ['Released', ['2024', '2025']], ['Founded', ['1886', '1998']], ['Launch date', ['5 Mar', '12 Mar']], ['Finish', ['4th', '10th', '7th']], ['Kick-off', ['7pm', '9pm']], ['Era', ['1990s', '1980s']], ['Expires', ['09/27', '11/27', '03/27']],
    ['Python', ['3.8.1', '3.10.0']], ['Latest version', ['18', '20.1', '22']], ['Phone', ['+12125550142', '+442079460958']],
    ['UTC offset', ['+5.5', '+9', '-3']], ['GPU model', ['4090', '4080']], ['Car model', ['911', '718']], ['Aircraft type', ['737', '787']], ['Model [1]', ['911', '718']], ['Rank [1]', ['12', '3']], ['Code', ['62', '58', '71']],
    ['Published', ['1813', '1925', '1960']], ['Completed', ['1889', '1931', '1973']], ['Opened', ['1889', '1931', '2010']], ['Died', ['1954', '1955']], ['Discovered', ['1781', '1846']], ['Pincode', ['110001', '400001', '560001']], ['Zipcode', ['10001', '94107']], ['Barcode', ['5012345678900', '4006381333931']], ['Tel.', ['2125550101', '4155550199']],
    // Beside a unit, a bare number could be anything: no bars rather than false ones.
    ['Engine', ['1.5L', '2.0L', '2.0T']], ['Followers', ['950k', '1.2m', '640k']], ['Population', ['950k', '8.3m', '1.4bn']], ['Context', ['128k', '200k', '1m']], ['Battery', ['8 h', '12', '10 h']],
    // A year with "~" and a shared place are still years and places.
    ['Year', ['1492', '~1200', '1066', '~1450', '1776']], ['World rank', ['=4', '1', '=34', '12', '58']], ['World ranking', ['~80', '3', '210', '12', '~150']], ['Pos', ['1', '2', 'T3', 'T5', '7', 'T8']],
    // An hour's price, a day's and a week's are not sizes of one thing. Nor are bands.
    ['Rental', ['$15 hour', '$90 day', '$400 week']], ['Income', ['Under $300', '$300–$600', 'Over $1,000']],
    ['CPU', ['9950X', '7950X']], ['Car', ['330i', '540i', '320d']], ['GPU', ['4090', '4080', '5090']], ['Refrigerant', ['R32', 'R290', 'R600']]
  ])('%s measures nothing: no bars', (header, cells) => expect(describeColumn(header, cells).bars).toBe(false));

  it.each([
    ['Day', ['+1.2%', '-0.4%']], ['Week', ['-2%', '+1%']], ['Change', ['▲ 12%', '▼ 8%']], ['P&L', ['$1,200', '($300)']], ['Move', ['+25 basis points', '-50 basis points']], ['Points', ['+1 point', '-2 points']],
    ['YTD', ['-3.2%', '4.0%']], ['3Y', ['-2.0%', '6.0%']], ['5Y', ['-1.1%', '5.0%']], ['1 year', ['-4%', '12%']], ['5-year', ['-4%', '12%']], ['Today', ['-4%', '12%']], ['Revenue (YoY)', ['-4%', '12%']], ['Price (24h change)', ['-4%', '12%']], ['S&P 500 (YTD)', ['-4%', '12%']],
    ['Change vs last version', ['+12%', '-5%', '-12%', '+3%']], ['Product growth', ['-4%', '-12%', '5%']], ['Growth rate', ['-2%', '3%']], ['Q3', ['+3.1%', '+1.2%']], ['Net change', ['-12,000,000', '+15,000,000']],
    ['Change', ['🟢 +3.2%', '🔴 -5.0%', '🔴 -1.2%', '🟢 +12.0%']], ['Change', ['📈 5.1%', '📉 2.4%']], ['Move', ['🔺 1.5', '🔻 1.2']], ['Difference', ['+5%', '-1%']], ['Gain', ['+$1,200', '-$300']], ['vs last year', ['+12%', '+3%']], ['Return (after fees)', ['+8%', '-3%']],
    ['24h', ['+1.2%', '+3%']], ['24h', ['-1.2%', '-3%']], ['1M', ['-4%', '3%']]
  ])('%s says what moved', (header, cells) => expect(describeColumn(header, cells)).toMatchObject({ kind: 'change', bars: true }));

  it.each([
    ['Position', ['$12,000', '$4,500']], ['Order', ['$120', '$80']], ['Level', ['80%', '45%']], ['Lead time', ['1 day', '5 days', '3 days']], ['Size', ['500 MB', '2 GB']], ['Revenue', ['$1.2B', '$900 million']], ['Wins', ['12 wins', '9 wins']], ['Score', ['87/100', '9/100']],
    ['Code', ['62.4', '62.35', '58.1']], ['Mobile', ['1.85 s', '1.9 s', '2.3 s']], ['Average position', ['3.4', '12.25', '8.1']],
    ['Model size', ['900 MB', '4.7 GB', '40 GB']], ['GPU memory', ['2 GB', '8 GB', '48 GB']], ['CPU score', ['120', '90']], ['CPU cores', ['8', '16']], ['Car price', ['$30,000', '$45,000']], ['Part cost', ['$4', '$12']], ['Products', ['12', '45', '300']], ['Titles', ['3', '7', '15']],
    ['Car', ['4h 30m', '45 min', '6h']], ['CPU', ['45%', '80%', '12%']], ['GPU', ['98%', '72%']], ['Price vs base model', ['+$1,200', '+$3,500']], ['Cost per model', ['$900K', '$1.2M']],
    ['Seed ($M)', ['2.25', '12', '1.5']], ['No (%)', ['12.5', '40.25']], ['Round (s)', ['4.5', '12.25']], ['Step (mm)', ['0.5', '1.25']],
    ['Rating', ['⭐ 4.5', '⭐ 4.25', '⭐ 4.8']], ['Accuracy', ['✅ 95%', '❌ 41%', '⚠️ 72%', '✅ 88%']]
  ])('%s is a measure when its cells say of what', (header, cells) => expect(describeColumn(header, cells)).toMatchObject({ kind: 'measure', bars: true }));

  it.each([
    ['Price per kWh', ['€0.275', '€0.285', '€0.31'], [89, 92, 100]], ['Price per litre', ['€1.659', '€1.72', '€1.599'], [96, 100, 93]], ['Preis pro kWh', ['0,285 €', '1,125 €', '1,5 €'], [19, 75, 100]],
    ['Thickness', ['5 mm', '2 cm', '15 cm'], [3, 13, 100]], ['Size', ['64 B', '32 KB', '48 KB'], [0, 67, 100]], ['Price', ['₹85 L', '₹1.2 Cr', '₹75,000'], [71, 100, 1]], ['Growth', ['12%', '0', '6%'], [100, 0, 50]],
    ['Duration', ['1h 30m', '2h', '3h'], [50, 67, 100]], ['Time', ['45 min', '1h 30min', '2h 15min'], [33, 67, 100]],
    ['Speed', ['100 Mbps', '1 Gbps', '10 Gbps'], [1, 10, 100]], ['Power', ['500 W', '1.5 kW', '3 kW'], [17, 50, 100]], ['Volume', ['250 ml', '1 L', '2 L'], [13, 50, 100]], ['Dose', ['500 mcg', '5 mg', '10 mg'], [5, 50, 100]],
    ['Color temperature', ['2700K', '4000K', '6500K', '10000K'], [27, 40, 65, 100]], ['Price', ['$15 month-to-month', '$25', '$40', '$60'], [null, 42, 67, 100]],
    ['Car', ['4h 30m', '45 min', '6h'], [75, 13, 100]], ['Change', ['🟢 +3%', '🔴 -5%', '🟢 +5%'], [30, 50, 50]],
    ['Price', ['฿3.5M', '฿12M', '฿3M'], [29, 100, 25]], ['Price', ['₫50,000', '₫100,000'], [50, 100]], ['Price', ['RM 3.50', 'RM 7'], [50, 100]], ['Price', ['AED 120', 'AED 240'], [50, 100]], ['Price', ['120 zł', '1 200 zł'], [10, 100]], ['Price', ['R120', 'R1,200'], [10, 100]], ['Price', ['AU$49', 'AU$98'], [50, 100]], ['Price', ['₱350', '₱700'], [50, 100]], ['Price', ['NT$350', 'NT$700'], [50, 100]],
    // Half typed: the last price is on its way to $2,499, and the others stay as they are.
    ['Rent', ['$1,299', '$799', '$2,4'], [100, 62, 2]], ['Rent', ['$1,299', '$799', '$2,49'], [100, 62, 19]], ['Rent', ['$1,299', '$799', '$2,499'], [52, 32, 100]], ['Preis', ['12,50 €', '25 €'], [50, 100]]
  ] as Array<[string, string[], Array<number | null>]>)('%s: a bar twice as long is a number twice as big', (header, cells, want) => expect(lengths(header, cells)).toEqual(want));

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
    ['Note', ['2 seats, billed yearly', '10 seats', '1,000 seats, on request']], ['Date', ['2025-01-02', '2026-02-01', '2026-12-30']], ['Status', ['Delivered', 'Pending', 'Shipped']], ['UTC offset', ['-5', '+1', '+9']],
    ['Price per kWh', ['€0.275', '€0.285', '€0.31']], ['Cost per call', ['€0.002', '€0.015', '€0.15', '€3']], ['Fuel', ['€1.599/L', '€1.659/L', '€1.72/L']], ['Price per litre', ['€1.599', '€1.659', '€2']], ['Diesel', ['€1.599', '€1.659', '€1.72']], ['Preis', ['0,285 €', '0,31 €', '1,125 €', '1,2 €']], ['Preis', ['€49,99', '€799', '€1.299']],
    ['In / out', ['€0.075 / €0.30', '€0.15 / €0.60', '€1.125 / €4.50']],
    ['Thickness', ['5 mm', '2 cm', '15 cm']], ['Length', ['900 mm', '1.2 m', '2 m']], ['Size', ['64 B', '32 KB', '48 KB']], ['Engine', ['1.5L', '2.0T', '2.5L']], ['Battery', ['8 h', '10 h', '12', '14 h']], ['Latency', ['200 ms', '300', '400 ms']], ['Storage', ['4', '8 GB', '16', '32 GB', '64 GB']],
    ['Code', ['58.1', '62.35', '62.4']], ['Change vs last version', ['-12%', '-5%', '+3%', '+12%']], ['Mobile', ['1.85 s', '1.9 s', '2.3 s']], ['Average position', ['3.4', '8.1', '8.15', '12.25']], ['UTC offset', ['-5', '-3.5', '+5.5', '+9']], ['UTC offset', ['-5 h', '-3.5 h', '+1 h', '+9 h']], ['Offset', ['0.25', '0.5', '1.0']], ['Net change', ['-15,000,000', '-12,000,000', '+11,000,000']],
    ['Model size', ['900 MB', '4.7 GB', '40 GB']], ['Product growth', ['-12%', '-4%', '5%']],
    ['Duration', ['1h 30m', '2h', '3h']], ['Flight time', ['1h 5m', '2h', '3h', '11h']], ['Trip', ['1h 45m', '2h', '2h 30m', '3h', '4h']], ['Time', ['45 min', '1h 30min', '2h 15min']], ['Lap', ['1m 30s', '2m', '2m 15s', '3m', '4m']], ['Stay', ['1 day', '1 day 4 hours', '2 days', '3 days']], ['Height', ['5 ft', '5 ft 9 in', '6 ft', '6 ft 2 in', '7 ft']],
    ['Price', ['₹75,000', '₹85 L', '₹1.2 Cr']], ['Pay', ['₹24 LPA', '₹85 LPA', '₹1.2 Cr']],
    ['Budget', ['$50–$500', '$500–$1K', '$1K–$5K']], ['Users', ['100–1K', '1K–10K', '10K–100K']], ['Raise', ['$900K', '$1–2m', '$3–5m']], ['Pay', ['₹5.5 to 10.5 L', '₹8 to 12 L', '₹1–2 Cr']],
    ['Speed', ['100 Mbps', '1 Gbps', '10 Gbps']], ['Dose', ['500 mcg', '5 mg', '1 g']], ['Power', ['500 W', '1.5 kW', '5 MW']], ['Power', ['500 mW', '2 W', '10 W']], ['Volume', ['250 ml', '1 L', '2 litres']],
    // A note after the figure does not send the cell to the end.
    ['Price', ['$4', '$8 (promo)', '$20']], ['Memory', ['4 GB', '8 GB (max)', '16 GB', '32 GB']], ['Change', ['-8%', '-5% (worst)', '+2%', '+3%']], ['Speed', ['9 km/h', '14 km/h each', '20 km/h', '30 km/h']],
    ['Effect', ['-12% slower than before', '-5% slower than before', '+3% faster than before']], ['Rating', ['4.25/5 from 300 reviews', '4.5/5 from 90 reviews', '4.75/5 from 1,200 reviews']],
    // "10+ years" is years, and an unfamiliar word after a figure takes nothing from it.
    ['Experience', ['0–2 years', '3–5 years', '6–9 years', '10+ years']], ['Cook time', ['5 min', '12 min per side', '20 min', '45 min']], ['Delivery', ['1 day', '2 business days', '3–5 days', '7–10 days']], ['Speed', ['5–12 Mbps', '25–100 Mbps', '500+ Mbps']],
    ['Copies sold', ['49 million', '83 million', '100+ million', '238 million', '300+ million']], ['Distance', ['5K', '10K', '21.1 km', '42.2 km']],
    // Dates by the calendar, not the alphabet.
    ['Released', ['November 2022', 'March 2023', 'May 2024', 'February 2025']], ['Released', ['Nov 2022', 'Mar 2023', 'May 2024']], ['Knowledge cutoff', ['October 2023', 'April 2024', 'January 2025']], ['Term', ['Fall 2021', 'Summer 2022', 'Spring 2023']], ['Signed', ['Dec 5, 2024', 'Jan 12, 2025', 'Apr 3, 2025']], ['Due', ['5 Dec 2024', '12 Jan 2025', '3 Apr 2025']],
    ['Expected', ['Early 2025', 'Mid 2025', 'Late 2025', 'Early 2026']], ['Expected', ['Q3 2025', 'Q4 2025', 'Q1 2026']],
    // Under, about, nearly, over.
    ['BMI', ['Below 18.5', '18.5–24.9', '25–29.9', '30 or higher']], ['Attendance', ['About 200', 'Nearly 500', 'Over 1,000', 'More than 2,000']], ['Price', ['$299', 'Starting at $499', '$799', '$1,099', '$1,999']], ['Date', ['c. 1485', 'c. 1503–1519', 'c. 1665', '1889', '1937']],
    ['Price', ['Under $300', '$300–$600', '$600–$1,000', 'Over $1,000']], ['Age', ['Under 18', '18–24', '25–34', '65+']], ['Fee', ['Up to $50', '$50–$100', '$100–$200']],
    // A word or a sign every cell opens with.
    ['Time zone', ['UTC-8', 'UTC-5', 'UTC+0', 'UTC+1', 'UTC+9']], ['Time zone', ['UTC−8', 'UTC−5', 'UTC+1', 'UTC+5:30', 'UTC+9']], ['Zone', ['GMT-5', 'GMT', 'GMT+1']], ['Aperture', ['f/1.6', 'f/1.78', 'f/1.8', 'f/2.2']], ['Tolerance', ['±0.25%', '±0.5%', '±1%', '±2.5%']], ['Top speed', ['Mach 1.6', 'Mach 2.25', 'Mach 2.5']], ['Countdown', ['T-30 days', 'T-7 days', 'T-1 day']],
    ['Margin', ['SOFR + 2.25%', 'SOFR + 2.5%', 'SOFR + 3%']], ['Contrast', ['4.5:1', '4.54:1', '4.6:1']], ['Zoom', ['×1.25', '×1.5', '×2']], ['Value', ['CA$1.9B', 'CA$2.05B', 'CA$2.5B']], ['p-value', ['p < 0.001', 'p = 0.012', 'p = 0.05', 'p = 0.3']], ['Runtime', ['Runtime 3.9', 'Runtime 3.10', 'Runtime 3.12']], ['Jet', ['F-16', 'F-22', 'F-35']],
    // Years, places and rounds.
    ['Year', ['1066', '~1200', '~1450', '1492', '1776']], ['World rank', ['1', '=4', '12', '=34', '58']], ['World ranking', ['3', '12', '~80', '~150', '210']], ['Pos', ['1', '2', 'T3', 'T5', '7', 'T8']], ['Seed ($M)', ['1.5', '2.25', '2.5', '12']],
    // An emoji or a verdict before the figure.
    ['Accuracy', ['❌ 41%', '⚠️ 72%', '✅ 88%', '✅ 95%']], ['Change', ['🔴 -4.2%', '🔴 -1.5%', '🟢 +0.8%', '🟢 +3.2%']], ['Rating', ['⭐ 4.5', '⭐ 4.65', '⭐ 4.7']], ['Severity', ['Low (3.1)', 'Medium (6.5)', 'High (8.8)', 'Critical (9.8)']], ['Difficulty', ['Easy (2/10)', 'Medium (5/10)', 'Hard (8/10)']],
    // The price of a day pass is its price.
    ['Membership', ['$25 day pass', '$150 monthly', '$299 monthly']], ['Price', ['$15 month-to-month', '$25', '$40', '$55']], ['Ticket', ['€16 day ticket', '€22', '€30']],
    ['Getting there', ['2-3 hours by train', '~8 hours by car', '10-12 hours by bus']], ['Flight', ['~$400 round trip', '$600-800 round trip', '~$1,200 round trip']],
    ['Context', ['4K tokens', '11.5K tokens', '75 → 125K tokens', '200K tokens']], ['Load time', ['12 → 8 ms', '40 → 25 ms', '90 → 30 ms']],
    ['Color temperature', ['2700K', '4000K', '6500K', '10000K']], ['Surface temperature', ['3,500 K', '9940 K', '12100 K', '28000 K']],
    ['Price', ['฿3.25M', '฿3.5M', '฿12M']], ['Price', ['₺350', '₺1.200', '₺12.000']], ['Price', ['R120', 'R1,300', 'R15,000']], ['Harga', ['Rp15.000', 'Rp150.000', 'Rp1.500.000']], ['Einwohner', ['753.056', '1.084.795', '3.769.495']], ['Amount', ['1/4 cup', '1/2 cup', '1 cup', '2 cups']]
  ])('%s sorts the way a person reads it', (header, want) => {
    const shuffled = [want[1], want[want.length - 1], ...want.slice(2, -1), want[0]];
    expect(sorted(header, shuffled, 'asc')).toEqual(want);
    expect(sorted(header, shuffled, 'desc')).toEqual([...want].reverse());
  });

  it('keeps an empty cell, or a word among numbers, last both ways', () => {
    expect(sorted('Score', ['varies', '2', '1', '3'], 'asc')).toEqual(['1', '2', '3', 'varies']);
    // Nor does a "3,4" among words turn $1,299 into $1.299.
    expect(sorted('Price', ['see notes 3,4', '$1,299', '$799'], 'asc')).toEqual(['$799', '$1,299', 'see notes 3,4']);
    expect(sorted('Score', ['varies', '2', '1', '3'], 'desc')).toEqual(['3', '2', '1', 'varies']);
    expect(sorted('Score', ['n/a', '2', '1'], 'asc')).toEqual(['1', '2', 'n/a']);
    expect(sorted('Score', ['n/a', '2', '1'], 'desc')).toEqual(['2', '1', 'n/a']);
    expect(sorted('Name', ['—', 'a', 'b'], 'desc')).toEqual(['b', 'a', '—']);
  });
});

describe('isFigure', () => {
  it('knows a shared place, and a kelvin beside other kelvins', () => {
    const place = describeColumn('Pos', ['1', 'T3', '=4']);
    const heat = describeColumn('Color temperature', ['2700K', '10000K']);
    expect(['T3', '=4'].every((t) => isFigure(t, place))).toBe(true);
    expect(isFigure('10000K', heat)).toBe(true);
    expect(isFigure('T3')).toBe(false);
  });
});

describe('labelColumn: the column that names the rows', () => {
  const label = (headers: string[], rows: string[][]) => labelColumn(headers, headers.map((h, i) => describeColumn(h, rows.map((r) => r[i]))), rows);

  it('is the first, or the second beside a rank or a running count', () => {
    expect(label(['City', 'People'], [['Oslo', '700,000'], ['Rome', '2,800,000']])).toBe(0);
    expect(label(['#', 'City'], [['1', 'Oslo'], ['2', 'Rome']])).toBe(1);
    expect(label(['Rank', 'City', 'People'], [['3', 'Oslo', '700,000'], ['1', 'Rome', '2,800,000']])).toBe(1);
  });

  it('is never a column of notes', () => {
    expect(label(['Year', 'Inflation', 'What happened'], [['2022', '8.0%', 'Energy prices jumped'], ['2023', '4.1%', 'Rates rose']])).toBe(-1);
    expect(label(['Year', 'What happened'], [['2022', 'Energy prices jumped'], ['2023', 'Rates rose']])).toBe(-1);
    const long = 'Mix the flour with the water and leave it to rest overnight';
    expect(label(['Step', 'What to do'], [['1', long], ['2', long], ['3', 'Bake']])).toBe(-1);
    expect(label(['Name'], [['Oslo']])).toBe(-1);
    expect(label([], [])).toBe(-1);
  });
});
