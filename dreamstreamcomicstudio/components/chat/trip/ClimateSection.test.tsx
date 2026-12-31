// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sampleTripBoard, sampleWeeks } from '../../../shared/trip/sample';
import type { TripBoardData, TripForecastDay, TripWhen } from '../../../shared/trip/types';
import { climateFor, tripView, type ClimateView } from '../../../shared/trip/when';
import { WidgetViewProvider } from '../artifacts/kit/viewState';
import { ClimateSection } from './ClimateSection';
import { climateStory, codeOfWords, packFor } from './climateWords';
import { NO_EDITS } from './contract';
import { localeUnit } from './temperature';

vi.setConfig({ testTimeout: 20_000 });

const MAY: TripWhen = { start: '2027-05-10', nights: 6 };
const show = (change?: (b: TripBoardData) => void, when = MAY) => {
  const board = sampleTripBoard();
  change?.(board);
  return render(
    <WidgetViewProvider>
      <ClimateSection board={board} view={tripView(board, when)} edits={NO_EDITS} mode="page" />
    </WidgetViewProvider>
  );
};
const day = (date: string, over: Partial<TripForecastDay> = {}): TripForecastDay => ({ placeKey: 'lisbon', date, highC: 20, lowC: 12, rainChance: 10, text: 'Partly cloudy', src: ['s-climate'], ...over });

afterEach(cleanup);

describe('the weather on the chosen dates', () => {
  it('has a line for each stop on the days spent there, and calls the past the past', () => {
    show();
    const table = screen.getByRole('table', { name: 'Weather on your dates' });
    expect(within(table).getByRole('row', { name: /^LisbonMay 11 to 14/ })).toBeInTheDocument();
    expect(within(table).getByRole('row', { name: /^PortoMay 14 to 16/ })).toBeInTheDocument();
    expect(screen.getByText(/^Usually 68 to 82° by day and 53 to 63° at night in Lisbon/)).toBeInTheDocument();
    expect(screen.getByText(/Daily records, 2006 to 2025\./)).toBeInTheDocument();
    expect(screen.queryByText(/forecast/i)).toBeNull();
  });

  it('writes every figure in the other unit when asked', () => {
    show();
    fireEvent.click(screen.getByRole('radio', { name: '°C' }));
    expect(screen.getByText(/^Usually 20 to 28° by day and 12 to 17° at night in Lisbon/)).toBeInTheDocument();
    expect(screen.getByText(/with a usual high of 28°/)).toBeInTheDocument();
  });

  it('names a forecast when it covers the stay, and says how far it reaches when it does not', () => {
    show((b) => {
      b.forecast = ['2027-05-10', '2027-05-11'].map((d) => day(d));
    });
    expect(screen.getByText(/The forecast reaches 1 of your 4 days in Lisbon\. The rest is what is usual\./)).toBeInTheDocument();
    expect(screen.getByText(/^Usually /)).toBeInTheDocument();
    cleanup();
    show((b) => {
      b.forecast = [10, 11, 12, 13, 14].map((d) => day(`2027-05-${d}`));
    });
    expect(screen.getByText(/^The forecast is 68° by day and 54° at night in Lisbon/)).toBeInTheDocument();
    expect(screen.getByText(/The forecast for your days in Lisbon/)).toBeInTheDocument();
  });

  it('shows the year of the stop that is chosen', () => {
    show();
    expect(screen.getByText('The year in Lisbon')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Porto' }));
    expect(screen.getByText('The year in Porto')).toBeInTheDocument();
    expect(screen.getByText(/^Porto is warmest in/)).toBeInTheDocument();
  });

  it('says when a stop, or all of them, have no records', () => {
    show((b) => {
      b.climate = b.climate.filter((c) => c.placeKey === 'lisbon');
    });
    expect(screen.getByText('No weather records were found for Porto.')).toBeInTheDocument();
    cleanup();
    show((b) => {
      b.climate = [];
    });
    expect(screen.getByText('No weather records were found for these places.')).toBeInTheDocument();
  });

  it('stays quiet while the records are still being read', () => {
    const { container } = show((b) => {
      b.climate = [];
      b.status = b.status.map((s) => (s.key === 'climate' ? { ...s, state: 'working', note: undefined } : s));
    });
    expect(container.textContent).toBe('');
  });
});

describe('what the figures mean', () => {
  const past = { ...sampleTripBoard().climate[0] };
  const story = (when: TripWhen, over: Partial<typeof past> = {}) => {
    const c = { ...past, ...over };
    return climateStory(c, climateFor({ climate: [c], forecast: [] }, 'lisbon', when)!, when, 'Lisbon', 'C');
  };

  it('ranks the dates in the year and says how unusual a cold day would be', () => {
    const july = story({ start: '2027-07-20', nights: 2 });
    expect(july[0]).toBe('Lisbon is warmest in mid July, with a usual high of 28°, and coldest in mid January (15°).');
    expect(july).toContain('Your dates are among the warmest and driest weeks of the year.');
    // One week: its own edges. Several: the outermost edges, so a day beyond them is rarer.
    expect(story({ start: '2027-07-24', nights: 2 }).join(' ')).toContain('About 1 day in 10 at this time of year has a high below 25°, and as few go above 32°.');
    expect(story({ start: '2027-05-10', nights: 12 }).join(' ')).toContain('Fewer than 1 day in 10');
  });

  it('says what two weeks later would change, or that it would not', () => {
    expect(story(MAY).pop()).toBe('Two weeks later is usually 1° warmer.');
    expect(story({ start: '2027-07-16', nights: 4 }).pop()).toBe('Two weeks later is usually much the same.');
  });

  it('does not rank a place that is the same all year', () => {
    const flat = story(MAY, { weeks: sampleWeeks(30, 31) }).join(' ');
    expect(flat).toContain('Lisbon is about as warm all year: the usual high moves only between 30° and 31°.');
    expect(flat).not.toContain('warmest');
    // "Between 30° and 30°" is no range.
    expect(story(MAY, { weeks: sampleWeeks(30, 30) }).join(' ')).toContain('Lisbon is as warm all year, with a usual high of 30°.');
  });

  it('says nothing from half a year of records', () => {
    expect(story(MAY, { weeks: past.weeks.slice(10, 30) })).toEqual([]);
  });
});

describe('what to pack', () => {
  const at = (high: number, low: number, wet: number, daylight = 12, name?: string) => ({
    name, daylight, view: { placeKey: 'x', from: 'history', highC: { low: high - 3, mid: high, high: high + 3 }, lowC: { low: low - 3, mid: low, high: low + 3 }, wetDays: 0, wetShare: wet, src: [] } as ClimateView
  });
  const said = (places: ReturnType<typeof at>[], unit: 'C' | 'F' = 'C') => packFor(places, unit).map((l) => `${l.take}: ${l.because}`);

  it('follows from the figures it names', () => {
    expect(said([at(-2, -9, 0.6, 8)])).toEqual([
      'A winter coat, a hat and gloves: nights fall to about -9°', 'Thermal layers for the day: days reach about -2°',
      'A waterproof jacket and shoes that can get wet: rain on 6 days in 10'
    ]);
    expect(said([at(33, 24, 0, 14)])).toEqual([
      'Nothing warm for the evenings: nights stay around 24°', 'Loose, light clothes and a hat: days reach about 33°', 'No rain gear: rain on almost no days',
      'Sunscreen and sunglasses: 14 h of daylight'
    ]);
  });

  it('packs one bag for the coldest, the warmest and the wettest stop', () => {
    expect(said([at(26, 15, 0.02, 14, 'Lima'), at(19, 2, 0.3, 13, 'Cusco')], 'F')).toEqual([
      'A warm coat: nights in Cusco fall to about 36°', 'Summer clothes: days in Lima reach about 79°', 'A rain jacket or an umbrella: rain on 3 days in 10 in Cusco',
      'Layers you can take off: the day is 31° warmer than the night in Cusco', 'Sunscreen and sunglasses: 14 h of daylight in Lima'
    ]);
  });
});

it('reads the unit from the language and the picture from the words of a forecast', () => {
  expect(['en-US', 'en-GB', 'fr', 'es-PR', undefined].map((l) => (l ? localeUnit(l) : 'C'))).toEqual(['F', 'C', 'C', 'F', 'C']);
  expect(['Partly cloudy', 'Light rain', 'Clear sky', 'Thunderstorm with hail', 'Snow showers', 'A fine day'].map(codeOfWords)).toEqual([2, 63, 0, 95, 73, null]);
});
