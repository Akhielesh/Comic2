// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CarChooserArtifact } from '../../../apiTypes';
import { listDatasets, loadDatasets, resetDatasetsForTests } from '../../../services/board/datasets';
import type { DrivingData } from '../../../shared/board/data/types';
import { CAR_SAMPLES } from '../gallery/carDemos';
import { CarChooserCard } from './CarChooserCard';
import { DensityProvider, LiveDataContext, type LiveDataApi } from './kit';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));

const { three, two, one, half, down, abroad, none } = CAR_SAMPLES;
const [pilgrim] = three.cars;
const show = (data: CarChooserArtifact, { compact = false, live }: { compact?: boolean; live?: Partial<LiveDataApi> } = {}) =>
  render(
    <LiveDataContext.Provider value={{ canRefresh: !!live, refreshing: false, refresh: async () => undefined, ...live }}>
      <DensityProvider value={compact ? 'compact' : 'detailed'}><CarChooserCard data={data} /></DensityProvider>
    </LiveDataContext.Provider>
  );
const say = () => document.body.textContent ?? '';
const slider = (name: RegExp) => screen.getByRole('slider', { name });
const slide = (name: RegExp, to: number) => fireEvent.change(slider(name), { target: { value: String(to) } });
const type = (name: RegExp, words: string) => {
  const field = screen.getByRole('textbox', { name });
  fireEvent.focus(field);
  fireEvent.change(field, { target: { value: words } });
  fireEvent.blur(field);
};
const mine = () => listDatasets('driving')[0]?.data as DrivingData | undefined;

beforeEach(async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  localStorage.clear();
  resetDatasetsForTests();
  await loadDatasets();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('several cars at a glance', () => {
  it('names the cheapest to run, puts it first, and says when that changes', () => {
    show(three, { compact: true });
    expect(screen.getByText('The Arc costs least: about $715 a year to run, $490 less than the Linden.')).toBeTruthy();
    const rows = within(screen.getByRole('list', { name: 'The cheapest to run first' })).getAllByRole('listitem').map((r) => r.textContent);
    expect(rows.map((r) => /^(Arc|Linden|Pilgrim)/.exec(r ?? '')?.[0])).toEqual(['Arc', 'Linden', 'Pilgrim']);
    expect(rows[0]).toContain('Park it outside');
    expect(say()).toMatch(/The Linden is cheapest when regular gas costs less than \$1\.\d\d a gallon\./);
  });
  it('counts again when the miles move, and keeps them for the next card', () => {
    vi.useFakeTimers();
    show(three, { compact: true });
    slide(/Miles a year/, 30_000);
    expect(screen.getByText('The Arc costs least: about $1,429 a year to run, $980 less than the Linden.')).toBeTruthy();
    expect(mine()).toBeUndefined();
    act(() => void vi.advanceTimersByTime(700));
    expect(mine()?.me[0]).toMatchObject({ miles: 30_000 });
    expect(JSON.stringify(mine())).not.toMatch(/fuel"/);
  });
  it('says for each car what a source did not say, and never as none', () => {
    show(half, { compact: true });
    expect(say()).toMatch(/30 mpg, crash tests not checked, 2 recalls/);
    expect(say()).toMatch(/40 mpg, 5 of 5 stars, recalls not checked/);
    expect(say()).toContain('Could not check owner reports just now');
    expect(say()).not.toContain('Not crash rated');
    expect(say()).not.toContain('No recalls listed');
  });
  it('outside the US asks for the price nobody publishes and then counts in their money', () => {
    show(abroad, { compact: true });
    expect(say()).toContain('Figures for cars sold in the US');
    expect(say()).toContain('Type what a litre costs you');
    type(/Fuel, a litre/, '1,75');
    expect(say()).toMatch(/The Pilgrim costs about €3,\d{3} a year to run\. The other has no yearly cost yet\./);
  });
});

describe('one car at a glance', () => {
  it('answers which years to avoid, as bars that say their number', () => {
    show(one, { compact: true });
    const [bad] = [pilgrim.year - 5];
    expect(say()).toContain(`${bad} has the most owner reports for its age`);
    const tall = (y: number) => Number(screen.getByRole('button', { name: new RegExp(`^${y}: `) }).querySelector<HTMLElement>('.car-bar-fill')!.style.getPropertyValue('--share'));
    expect([tall(bad), tall(bad + 1), tall(bad + 2)]).toEqual([1, expect.closeTo(331 / 402), expect.closeTo(104 / 402)]);
    expect(screen.getByRole('button', { name: new RegExp(`^${bad}: 402 reports, most about the engine\\. Stands out`) })).toBeTruthy();
    expect(say()).toContain('Photo: NHTSA');
  });
  it('with nothing read says so, and shows no figure at all', () => {
    show(down, { compact: true });
    expect(say()).toContain('FuelEconomy.gov did not answer about fuel use, so there is no yearly cost yet.');
    expect(say()).toContain('Could not check fuel use, crash tests, recalls, owner reports and gas prices just now');
    expect(say()).not.toMatch(/\$\d|\b0 (reports|recalls)/);
  });
  it('with no car says what to give', () => {
    show(none, { compact: true });
    expect(say()).toContain('Check the spelling, or give the year too.');
  });
});

describe('side by side', () => {
  it('shows each figure with its source, and what is not rated in words', () => {
    show(three);
    expect(screen.getAllByText('5 of 5 stars').length).toBeGreaterThan(1);
    expect(screen.getByText('Not rated')).toBeTruthy();
    expect(screen.getByRole('link', { name: /30 mpg/ }).getAttribute('href')).toBe('https://www.fueleconomy.gov/');
    expect(say()).toContain('No open source has car prices');
  });
  it('moves the prices, says they are yours, and goes back to the published ones', () => {
    show(three);
    type(/Gas, a gallon/, '1.60');
    expect(say()).toContain('The Linden costs least');
    fireEvent.click(screen.getByRole('button', { name: 'Use the US average again' }));
    expect(say()).toContain('The Arc costs least: about $715');
  });
  it('says which cab the stars are for, when the tests were on another one', () => {
    const [first, ...rest] = two.cars;
    show({ ...two, id: 'cab', cars: [{ ...first, crash: { ...first.crash!, testedAs: 'regular cab' } }, ...rest] });
    expect(say()).toContain('5 of 5 stars for the regular cab');
  });
  it('says when the prices were read', () => {
    show({ ...three, id: 'aged', prices: { ...three.prices, fuelFrom: { ...three.prices.fuelFrom!, read: '2026-09-14T00:00:00.000Z' } } });
    expect(say()).toMatch(/read (?:Sep(?:tember)? 1[34]|1[34] Sep)/);
  });
  it('adds what is typed for one car, and warns that the others look cheaper', () => {
    show(three);
    fireEvent.click(screen.getByRole('button', { name: 'Add a price or insurance' }));
    type(/repairs a year for the Arc/, '3,000');
    expect(say()).toContain('The Linden costs least: about $1,205 a year, with what you added');
    expect(say()).toContain('No insurance, tax or repairs are typed for the Pilgrim and Linden, so they look cheaper than they are.');
    type(/Price of the Arc/, '30000');
    expect(say()).toContain('5 years with it');
    expect(say()).toContain('$48,573');
    expect(mine()?.cars[0]).toMatchObject({ yearly: 3000, price: 30000 });
  });
  it('compares two by how long the dearer one takes to pay back', () => {
    show(two);
    fireEvent.click(screen.getByRole('button', { name: 'Add a price or insurance' }));
    type(/Price of the Pilgrim/, '24000');
    type(/Price of the Linden/, '27000');
    expect(say()).toMatch(/At this driving the Linden makes up its higher price in about 7 years\./);
  });
  it('keeps one pick, and takes it back', () => {
    show(three);
    fireEvent.click(screen.getByRole('button', { name: 'Pick this one' }));
    expect(mine()?.cars.filter((c) => c.pick)).toHaveLength(1);
    fireEvent.click(screen.getByRole('radio', { name: 'Pilgrim' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pick this one' }));
    expect(mine()?.cars.filter((c) => c.pick).map((c) => c.name)).toEqual([expect.stringContaining('Pilgrim')]);
    fireEvent.click(screen.getByRole('button', { name: 'Your pick' }));
    expect(mine()?.cars.some((c) => c.pick) ?? false).toBe(false);
  });
});

describe('which years to avoid', () => {
  const bad = pilgrim.year - 5;
  it('opens the reports behind a count, as quotes nobody checked', () => {
    show(one);
    const cell = screen.getByRole('button', { name: `Engine, ${bad}: 214 reports` });
    fireEvent.click(cell);
    expect(cell.getAttribute('aria-expanded')).toBe('true');
    expect(say()).toContain('“The engine lost power on the highway');
    expect(say()).toContain('2 of 214 are here. Owners wrote these, and nobody has checked them.');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(say()).not.toContain('lost power on the highway');
  });
  it('looks at one part alone', () => {
    show(one);
    fireEvent.click(screen.getByRole('button', { name: 'Engine' }));
    expect(say()).toContain(`${bad} has the most owner reports about the engine for its age`);
    fireEvent.click(screen.getByRole('button', { name: 'Show all parts' }));
    expect(say()).not.toContain('about the engine for its age');
  });
  it('always says that sales are not known, and names a year that was not read', () => {
    const years = pilgrim.years.map((y, i) => (i === 1 ? { ...y, state: 'missed' as const, total: 0, parts: {} } : y));
    show({ ...one, id: 'gap', cars: [{ ...pilgrim, years }] });
    expect(say()).toContain('How many were sold each year is not known');
    expect(say()).toContain(`${pilgrim.year - 6} could not be read just now.`);
    expect(screen.queryByRole('button', { name: new RegExp(`^${pilgrim.year - 6}: 0`) })).toBeNull();
  });
  it('says the agency did not answer when no year came', () => {
    show(down);
    expect(say()).toContain('The agency did not answer about owner reports just now.');
    expect(say()).toContain('The US safety agency did not answer about recalls just now.');
    expect(say()).toContain('With a fuel use and a price that you type, the yearly cost works without them.');
  });
});

describe('asking again', () => {
  const cars = (refresh: ReturnType<typeof vi.fn>) => refresh.mock.calls[0][0].cars as Record<string, unknown>[];
  it('sends only the front of a VIN, once, and empties the field', () => {
    const refresh = vi.fn(async () => undefined);
    show(two, { live: { refresh } });
    const field = screen.getByLabelText('Add a car, or check one by its VIN') as HTMLInputElement;
    fireEvent.change(field, { target: { value: '1m8gdm9axkp042788' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh.mock.calls[0]).toEqual([{ cars: expect.any(Array), vin: '1M8GDM9AXKP' }]);
    expect(JSON.stringify(refresh.mock.calls)).not.toMatch(/042788/);
    expect(field.value).toBe('');
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/1M8GDM9/i);
  });
  it('says what is wrong with a VIN and sends nothing', () => {
    const refresh = vi.fn(async () => undefined);
    show(two, { live: { refresh } });
    fireEvent.change(screen.getByLabelText('Add a car, or check one by its VIN'), { target: { value: '1M8GDM9A1KP042788' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('alert').textContent).toContain('One character of that VIN is wrong');
    expect(refresh).not.toHaveBeenCalled();
  });
  it('takes a VIN with a character missing for a VIN, not for the name of a car', () => {
    const refresh = vi.fn(async () => undefined);
    show(two, { live: { refresh } });
    fireEvent.change(screen.getByLabelText('Add a car, or check one by its VIN'), { target: { value: 'VIN 1M8GDM9AXKP04278' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('alert').textContent).toContain('A VIN has 17 characters, and this one has 16');
    expect(refresh).not.toHaveBeenCalled();
  });
  it('adds a car by name, changes a year or a version, and takes one off', () => {
    const refresh = vi.fn(async () => undefined);
    show(two, { live: { refresh } });
    fireEvent.change(screen.getByLabelText('Add a car, or check one by its VIN'), { target: { value: '2022 Novane Arc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(cars(refresh)).toEqual([expect.objectContaining({ make: 'Aurelo', model: 'Pilgrim', year: pilgrim.year }), expect.objectContaining({ model: 'Linden', version: 'Hybrid' }), '2022 Novane Arc']);
    refresh.mockClear();
    fireEvent.click(screen.getByRole('radio', { name: 'Pilgrim' }));
    fireEvent.change(screen.getByLabelText('Version of the Aurelo Pilgrim'), { target: { value: '2' } });
    expect(cars(refresh)[0]).toMatchObject({ version_id: '2' });
    refresh.mockClear();
    fireEvent.change(screen.getByLabelText('Model year of the Aurelo Pilgrim'), { target: { value: String(pilgrim.year - 5) } });
    expect(cars(refresh)[0]).toMatchObject({ year: pilgrim.year - 5 });
    expect(cars(refresh)[0]).not.toHaveProperty('version_id');
    refresh.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'More years' }));
    expect(cars(refresh)[0]).toMatchObject({ all_years: true });
    refresh.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Take it off' }));
    expect(cars(refresh)).toHaveLength(1);
  });
  it('sends nothing about the person: no miles, prices or insurance', () => {
    const refresh = vi.fn(async () => undefined);
    show(two, { live: { refresh } });
    slide(/Miles a year/, 22_500);
    fireEvent.click(screen.getByRole('button', { name: 'More years' }));
    expect(Object.keys(refresh.mock.calls[0][0 as never] as object)).toEqual(['cars']);
    expect(JSON.stringify(refresh.mock.calls)).not.toMatch(/22500|miles/);
  });
});
