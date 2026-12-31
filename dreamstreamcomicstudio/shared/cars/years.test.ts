import { describe, expect, it } from 'vitest';
import type { CarYear } from '../../apiTypes.js';
import { gridOf, partsIn, reportRate, stepOf, topParts, verdictWords, yearList, yearsOut, yearVerdict } from './years.js';

const NOW = new Date('2026-12-30T12:00:00Z');
const year = (y: number, total: number, parts: Record<string, number> = {}, state: CarYear['state'] = 'ok'): CarYear => ({ year: y, state, total, parts, crashes: 0, fires: 0, hurt: 0, reports: [] });

describe('parts of a report', () => {
  it.each([
    ['SERVICE BRAKES, HYDRAULIC', ['brakes']],
    ['ENGINE,ELECTRICAL SYSTEM', ['engine', 'electrical']],
    ['FUEL/PROPULSION SYSTEM', ['fuel']],
    ['FUEL SYSTEM, GASOLINE', ['fuel']],
    ['POWER TRAIN', ['transmission']],
    ['ELECTRONIC STABILITY CONTROL (ESC)', ['stability']],
    ['FORWARD COLLISION AVOIDANCE: AUTOMATIC EMERGENCY BRAKING', ['assist']],
    ['VISIBILITY/WIPER,STEERING', ['glass', 'steering']],
    ['EXTERIOR LIGHTING', ['lights']],
    ['SEAT BELTS', ['seats']],
    ['STRUCTURE,LATCHES/LOCKS/LINKAGES', ['body']],
    ['HYBRID PROPULSION SYSTEM', ['hybrid']],
    ['UNKNOWN OR OTHER', ['other']],
    ['', ['other']]
  ])('%s', (text, want) => expect(partsIn(text)).toEqual(want));
});

describe('which years stand out', () => {
  it('compares by years on the road, so an old car is not blamed for being old', () => {
    // The same number a year on the road, so none stands out though the oldest has five times the reports.
    const even = [2016, 2018, 2020, 2022, 2024].map((y) => year(y, Math.round(20 * yearsOut(y, NOW))));
    expect(even[0].total).toBeGreaterThan(even[4].total * 3);
    expect(yearVerdict(even, NOW)).toEqual({ stand: [], state: 'even' });
    expect(verdictWords(even, NOW)).toBe('Among 2016, 2018, 2020, 2022 and 2024, no year stands out.');
  });
  it('names the years that are far above the middle one', () => {
    const v = yearVerdict([year(2015, 90), year(2016, 100), year(2017, 480), year(2018, 260), year(2019, 70), year(2020, 60)], NOW);
    expect(v).toMatchObject({ state: 'some', stand: [2017, 2018] });
    expect(verdictWords([year(2015, 90), year(2016, 100), year(2017, 480), year(2018, 260), year(2019, 70), year(2020, 60)], NOW)).toMatch(/^2017 has the most owner reports for its age, \d(\.5)? times a typical year\. 2018 is high too\.$/);
  });
  it('does not speak of a handful of reports', () => {
    expect(yearVerdict([year(2019, 1), year(2020, 9), year(2021, 2)], NOW).state).toBe('few');
    expect(verdictWords([year(2019, 1), year(2020, 9), year(2021, 2)], NOW)).toBe('12 owner reports for 2019 to 2021: too few to compare the years.');
    expect(verdictWords([year(2020, 0), year(2021, 0)], NOW)).toBe('No owner reports are listed for 2020 and 2021.');
  });
  it('leaves out a year that was not read, and one too new to say', () => {
    expect(reportRate(year(2019, 0, {}, 'missed'), NOW)).toBeNull();
    expect(reportRate(year(2019, 0, {}, 'none'), NOW)).toBeNull();
    expect(reportRate(year(2027, 3), NOW)).toBeNull();
    expect(verdictWords([year(2020, 0, {}, 'missed')], NOW)).toBe('Owner reports could not be read just now.');
  });
  it('can ask about one part', () => {
    const years = [year(2016, 100, { engine: 10 }), year(2017, 100, { engine: 90 }), year(2018, 100, { engine: 9 }), year(2019, 100, { engine: 8 })];
    expect(yearVerdict(years, NOW, 'engine').stand).toEqual([2017]);
    expect(verdictWords(years, NOW, 'engine')).toContain('owner reports about the engine');
  });
});

describe('the grid', () => {
  const years = [year(2018, 12, { brakes: 4, other: 30 }), year(2017, 10, { engine: 9, brakes: 1 }), year(2019, 0, {}, 'missed')];
  it('puts the most reported part first, the rest last, and the years in order', () => {
    const g = gridOf(years);
    expect(g.years.map((y) => y.year)).toEqual([2017, 2018, 2019]);
    expect(g.rows.map((r) => r.part.id)).toEqual(['engine', 'brakes', 'other']);
    expect(g.rows[0].counts).toEqual([9, 0, null]);
    expect(g.reports).toBe(22);
    expect(topParts(years).map((r) => r.part.id)).toEqual(['engine', 'brakes']);
  });
  it('is empty for nothing', () => expect(gridOf([])).toEqual({ years: [], rows: [], max: 1, reports: 0 }));
  it('steps from none to the most', () => expect([stepOf(0, 100), stepOf(1, 100), stepOf(25, 100), stepOf(100, 100)]).toEqual([0, 1, 3, 6]));
  it('writes runs of years', () => expect([yearList([2016, 2017, 2018, 2020]), yearList([2017, 2018]), yearList([2020]), yearList([])]).toEqual(['2016 to 2018 and 2020', '2017 and 2018', '2020', '']));
});
