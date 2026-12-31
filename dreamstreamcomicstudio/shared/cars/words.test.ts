import { describe, expect, it } from 'vitest';
import type { CarChooserArtifact, CarItem, CarYear } from '../../apiTypes';
import { boardWords, costWords, crashWords, factLines, missedShort, missedWords, nothingCame, recallWords, reportWords, sellerQuestions, startDriving, unevenWords, urgentWords, useDetail, useWords } from './words';

const NOW = new Date('2026-06-15T12:00:00');
const year = (y: number, total: number, parts: Record<string, number> = {}, state: CarYear['state'] = 'ok'): CarYear => ({ year: y, state, total, parts, crashes: 0, fires: 0, hurt: 0, reports: [] });
const ok = (['use', 'crash', 'recalls', 'reports'] as const).map((source) => ({ source, state: 'ok' as const }));
const car = (model: string, mpg: number | null, o: Partial<CarItem> = {}): CarItem => ({ id: model, make: 'Aurelo', model, year: 2024, years: [year(2024, 12, { engine: 7, brakes: 5 })], recalls: [], checks: ok, ...(mpg ? { use: { id: model, version: `${model} FWD`, url: 'https://www.fueleconomy.gov/', fuel: 'regular' as const, mpg: { city: mpg, highway: mpg, combined: mpg } } } : {}), ...o });
const card = (cars: CarItem[], o: Partial<CarChooserArtifact> = {}): CarChooserArtifact => ({ id: 'c', cars, driving: {}, prices: { fuel: { regular: 3 } }, checkedAt: NOW.toISOString(), ...o });
const missed = (source: CarItem['checks'][number]['source']) => ok.map((k) => (k.source === source ? { ...k, state: 'missed' as const } : k));

describe('what a source did not say', () => {
  it('is never a zero or a none', () => {
    const c = car('Pilgrim', 30, { recalls: undefined, crash: undefined, checks: [{ source: 'use', state: 'ok' }, { source: 'crash', state: 'missed' }, { source: 'recalls', state: 'missed' }, { source: 'reports', state: 'missed' }], years: [year(2024, 0, {}, 'missed')] });
    expect([crashWords(c), recallWords(c), reportWords(c)]).toEqual(Array(3).fill('Could not check just now'));
    expect(missedWords(card([c]))).toEqual(['NHTSA did not answer about crash tests.', 'NHTSA did not answer about recalls.', 'NHTSA did not answer about owner reports.']);
    expect(missedShort(card([c]))).toBe('Could not check crash tests, recalls and owner reports just now');
    expect(nothingCame(card([c]))).toBe(false);
  });
  it('differs from what it answered with nothing', () => {
    const none = car('Pilgrim', null, { checks: ok.map((k) => ({ ...k, state: 'none' as const })), years: [year(2024, 0, {}, 'none')], recalls: undefined });
    expect([crashWords(none), recallWords(none), reportWords(none)]).toEqual(['Not rated', 'Name not on the list', 'Not listed']);
    expect(recallWords(car('Pilgrim', 30))).toBe('None listed');
    expect(missedShort(card([none]))).toBeNull();
    expect(missedWords(card([none]))).toEqual(['FuelEconomy.gov lists no 2024 Aurelo Pilgrim.']);
  });
  it('is never "none listed" after half an answer', () => {
    const half = car('Pilgrim', 30, { recalls: [], checks: ok.map((k) => (k.source === 'recalls' ? { ...k, state: 'part' as const, why: 'x' } : k)) });
    expect(recallWords(half)).toBe('Only checked in part');
    expect(recallWords({ ...half, recalls: [{ id: '1', title: 'Steering', url: '' }] })).toBe('At least 1 recall');
    expect(missedWords(card([half]))).toEqual(['NHTSA answered only in part about recalls for the Pilgrim. Nothing was found in what came.']);
    expect(reportWords(car('Pilgrim', 30, { years: [year(2024, 0, {}, 'part')] }))).toBe('None in what came');
  });
  it('names the cars it is about when only some were missed', () => {
    expect(missedWords(card([car('Pilgrim', 30, { checks: missed('recalls') }), car('Linden', 40)]))).toEqual(['NHTSA did not answer about recalls for the Pilgrim.']);
  });
});

describe('which costs least', () => {
  const at = (cars: CarItem[], typed = {}) => costWords(cars, startDriving(card(cars)), typed);
  it('says it with the difference', () => {
    expect(at([car('Pilgrim', 30), car('Linden', 40)])).toEqual({ say: 'The Linden costs least: about $1,125 a year to run, $375 less than the Pilgrim.', first: 'Linden' });
  });
  it('calls a small difference the same', () => {
    expect(at([car('Pilgrim', 40), car('Linden', 40.5)])).toMatchObject({ tie: true, say: expect.stringContaining('cost about the same') });
  });
  it('does not blame the car when the source was silent', () => {
    expect(at([car('Pilgrim', null, { checks: missed('use') })]).say).toBe('FuelEconomy.gov did not answer about fuel use, so there is no yearly cost yet.');
    expect(at([car('Pilgrim', null)]).say).toBe('No official fuel use was found, so there is no yearly cost yet.');
  });
  it('warns when insurance is typed for some of them only', () => {
    const cars = [car('Pilgrim', 30), car('Linden', 40)];
    expect(unevenWords(cars, { Pilgrim: { yearly: 900 } })).toBe('No insurance, tax or repairs are typed for the Linden, so it looks cheaper than it is.');
    expect(unevenWords(cars, {})).toBeNull();
    expect(unevenWords(cars, { Pilgrim: { yearly: 900 }, Linden: { yearly: 800 } })).toBeNull();
    expect(unevenWords([cars[0]], { Pilgrim: { yearly: 900 } })).toBeNull();
  });
});

describe('one car in words', () => {
  it('says whose stars they are when another body was tested', () => {
    const crash = { id: '1', name: '2021 Ford F-150 PU/RC', url: '', overall: 4 };
    expect(crashWords(car('F-150', 20, { crash }))).toBe('4 of 5 stars');
    const other = car('F-150', 20, { crash: { ...crash, testedAs: 'regular cab' } });
    expect(crashWords(other)).toBe('4 of 5 stars for the regular cab');
    expect(factLines(card([other]), NOW)[0]).toContain('4 of 5 stars for the regular cab');
  });
  it('says that some plug-in hybrids burn gas on power too', () => {
    const use = { id: '1', version: 'v', url: '', fuel: 'regular' as const, mpg: { city: 50, highway: 50, combined: 50 }, kwh: { city: 29, highway: 29, combined: 29 }, electricMiles: 11, mixes: true as const };
    expect(useWords(use)).toBe('50 mpg on gas, 29 kWh per 100 miles on power with some gas');
    expect(useDetail(use)).toContain('11 miles on electricity with some gas');
  });
  it('reads its use, with and without a plug', () => {
    expect(useWords({ mpg: { city: 40, highway: 40, combined: 40 }, kwh: { city: 30, highway: 30, combined: 30 } })).toBe('40 mpg on gas, 30 kWh per 100 miles on power');
    expect(useDetail({ id: '1', version: 'v', url: '', fuel: 'regular', mpg: { city: 27, highway: 34, combined: 30 } })).toBe('27 in town, 34 on the highway. Regular gas');
    expect(useDetail({ id: '1', version: 'v', url: '', fuelName: 'Electricity', kwh: { city: 25, highway: 31, combined: 28 }, range: 310 })).toBe('25 in town, 31 on the highway. 310 miles on a full battery');
  });
  it('asks a seller only about what is listed', () => {
    const recall = (id: string, title: string) => ({ id, title, url: '' });
    expect(sellerQuestions(car('Pilgrim', 30, { years: [], recalls: [] }))).toEqual([]);
    expect(sellerQuestions(car('Pilgrim', 30, { recalls: [recall('a', 'Seat belts: front')] }))).toEqual(['Was the recall done (seat belts)? Is there a receipt from the dealer?', 'Was anything repaired on the engine and the brakes? Owners report these most.']);
    expect(sellerQuestions(car('Pilgrim', 30, { years: [], recalls: [recall('a', 'Seat belts: front'), recall('b', 'Brakes: hose'), recall('c', 'Wheels')] }))[0]).toBe('Were all 3 recalls done, the newest first (seat belts and brakes)? Is there a receipt from the dealer?');
  });
});

describe('a recall that cannot wait', () => {
  const recall = (id: string, urgent?: string) => ({ id, title: id, url: '', ...(urgent ? { urgent } : {}) });
  const outside = 'Park it outside, away from buildings, until it is fixed.', still = 'Do not drive it until it is fixed.';
  it('says each thing once, and not driving it first', () => {
    expect(urgentWords(car('Pilgrim', 30, { recalls: [recall('a', outside), recall('b'), recall('c', `${still} ${outside}`)] }))).toBe(`${still} ${outside}`);
    expect(urgentWords(car('Pilgrim', 30, { recalls: [recall('a')] }))).toBe('');
    expect(urgentWords(car('Pilgrim', 30, { recalls: undefined }))).toBe('');
  });
});

describe('for a board and for the answer', () => {
  it('puts no dollars on a board', () => {
    const d = card([car('Pilgrim', 30), car('Linden', 40)]);
    expect(boardWords(d)).toBe('The Linden costs least to run of the 2');
    expect(boardWords(card([car('Pilgrim', 30)]))).toBe('2024 Aurelo Pilgrim: 30 mpg');
    expect(boardWords(card([]))).toBeNull();
  });
  it('gives each figure with where it is from', () => {
    const [line] = factLines(card([car('Pilgrim', 30)]), NOW);
    expect(line).toContain('30 mpg for "Pilgrim FWD" (EPA)');
    expect(line).toContain('About $1,500 a year at 15,000 miles a year, 55% in town.');
    expect(line).toContain('Owner reports for 2024: 12 reports, most about the engine and the brakes.');
  });
  it('starts at a round number of kilometres where people count in them', () => {
    expect(startDriving(card([car('Pilgrim', 30)], { outside: 'Ireland', place: 'IE', money: 'EUR' })).miles * 1.609344).toBeCloseTo(24_000);
  });
});
