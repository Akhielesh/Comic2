// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { WeatherArtifact } from '../../../../apiTypes';
import { lyon, threeCities, tromso } from '../../gallery/weatherDemo';
import { DensityProvider } from '../kit';
import { LiveDataContext } from '../kit/liveData';
import { WeatherStation } from '../WeatherStation';
import { readerOf, readForecast, sunMarks } from './model';
import { curve, rainScale } from './HoursPlot';
import { nextHourWords, planFor, planLead, usualWords, windowWords } from './words';

// What the weather card says, not how it looks: the sentence that decides something in every state of the data, that an old
// card never passes for a new one, and that one hour, one day and one plan can be read out of the drawing.

const NOW = Date.parse('2026-05-14T12:20:00Z');
const HOUR = 3_600_000;
const r = readerOf('C', 'en-GB');

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-GB');
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const glance = (data: WeatherArtifact) => render(<DensityProvider value="compact"><WeatherStation data={data} /></DensityProvider>);
const full = (data: WeatherArtifact) => render(<DensityProvider value="detailed"><WeatherStation data={data} /></DensityProvider>);
const words = () => document.body.textContent ?? '';

/** A card as it was saved before the hours had more than a temperature, a code and a chance. */
const old: WeatherArtifact = {
  location: 'New York',
  coords: { lat: 40.71, lng: -74.01 },
  current: { tempC: 22, tempF: 72, code: 2, description: 'Partly cloudy', windKph: 14, humidity: 58, isDay: true },
  hourly: Array.from({ length: 12 }, (_, i) => ({ time: `2026-05-14T${String(8 + i).padStart(2, '0')}:00`, tempC: 18 + i / 2, code: 2, precipProb: 5 })),
  daily: [
    { date: '2026-05-14', minC: 14, maxC: 24, code: 2, description: 'Partly cloudy' },
    { date: '2026-05-15', minC: 15, maxC: 26, code: 61, description: 'Light rain', precipProb: 70 }
  ]
};

describe('the hours of a card', () => {
  it('drops the hours that have passed and keeps where in the hour it is', () => {
    const f = readForecast(lyon(NOW), NOW + 3 * HOUR);
    expect(f.hours).toHaveLength(45);
    expect(f.past).toBeCloseTo(1 / 3, 1);
    // The reading is three hours old: the forecast's own hour is nearer the truth, and it is marked as such.
    expect(f.now.forecast).toBe(true);
    expect(f.now.tempC).toBe(f.hours[0].tempC);
  });
  it('says when it has run out instead of showing an old hour as now', () => {
    const f = readForecast(lyon(NOW), NOW + 60 * HOUR);
    expect(f.over).toBe(true);
    expect(f.past).toBeNull();
  });
  it('reads times without a zone on the clock of the place', () => {
    const f = readForecast(old, NOW);
    expect(f.hours[0].time).toBe('2026-05-14T08:00');
    // 12:20 UTC is 08:20 in New York, by the sun of the place as the card has no zone.
    expect(f.past).toBeLessThan(1);
  });
  it('puts sunrise and sunset where the sun crosses the horizon', () => {
    const f = readForecast(lyon(NOW), NOW);
    const marks = sunMarks(f, 25);
    expect(marks.map((m) => m.up)).toEqual([false, true]);
    expect(marks[0].stamp.slice(11, 13)).toBe('21');
  });
  it('draws rain by the chance, by the amount without one, and not at all when it stays dry', () => {
    expect(rainScale([{ precipProb: 80 }, { precipProb: 10 }])?.by).toBe('chance');
    expect(rainScale([{ rainMm: 4 }, { rainMm: 0 }])?.by).toBe('amount');
    expect(rainScale([{ precipProb: 4, rainMm: 0 }])).toBeNull();
    expect(rainScale([{}])).toBeNull();
  });
  it('never draws the line past the temperatures it goes through', () => {
    const ys = [...curve([[0, 10], [10, 40], [20, 40], [30, 5]]).matchAll(/ (-?[\d.]+)/g)].map((m) => Number(m[1]));
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(5);
    expect(Math.max(...ys)).toBeLessThanOrEqual(40);
  });
});

describe('a day kept as a full time', () => {
  it('has a name, not a stamp', () => {
    full({ ...old, daily: old.daily!.map((d) => ({ ...d, date: `${d.date}T08:47:12.000Z` })) });
    expect(words()).toMatch(/tomorrow/i);
    expect(words()).not.toContain('2026-05-15T');
  });
});

describe('sentences', () => {
  it('says the best hours for a plan, the day once, and what the forecast cannot say', () => {
    const f = readForecast(lyon(NOW), NOW);
    const said = planLead(f, planFor(f, 'run', 49)!, r);
    expect(said.lead).toMatch(/^Good for a run: /);
    expect(said.lead.match(/tomorrow/g) ?? []).toHaveLength(1);
    const bare = readForecast(old, NOW);
    expect(planLead(bare, planFor(bare, 'walk')!, r).advice).toMatch(/does not say anything about wind and the strength of the sun/);
  });
  it('starts a window that is open already with "now"', () => {
    const f = readForecast(lyon(NOW), NOW);
    expect(windowWords(f, { from: 0, to: 3 }, r)).toBe('now to 17:00');
  });
  it('compares with the usual weather of the week and says when it is rare', () => {
    const f = readForecast(lyon(NOW), NOW);
    expect(usualWords(lyon(NOW), f, r)).toMatch(/warmer than usual for this week of the year/);
    expect(usualWords({ ...lyon(NOW), usual: undefined }, f, r)).toBeNull();
  });
  it('reads the radar: when it starts, when it stops, and when nothing comes', () => {
    const steps = (mm: number[]) => mm.map((v, i) => ({ time: new Date(NOW + i * 5 * 60_000).toISOString(), mmPerHour: v }));
    expect(nextHourWords(steps([0, 0, 0, 1, 1, 0, 0, 0]), false, NOW)).toBe('Light rain starts in about 15 minutes and stops in about 25 minutes.');
    expect(nextHourWords(steps([3, 3, 3, 3]), false, NOW)).toBe('Steady rain now, and it goes on for at least 15 minutes.');
    expect(nextHourWords(steps([0, 0, 0, 0]), false, NOW)).toBe('No rain on the radar for the next 15 minutes.');
    expect(nextHourWords([], false, NOW)).toBeNull();
  });
});

describe('the glance', () => {
  it('answers with a decision, not only a number', () => {
    glance(lyon(NOW));
    expect(words()).toMatch(/Dry until about \d\d:00, then rain/);
    expect(words()).toMatch(/Take a rain jacket/);
    expect(screen.getByRole('heading', { name: 'Lyon, France' })).toBeInTheDocument();
    expect(words()).toMatch(/Forecast made at/);
  });
  it('puts an official warning on the first lines, with who gave it', () => {
    glance(tromso(NOW));
    expect(words()).toMatch(/Blowing snow, from sample warning/);
  });
  it('compares several places in one sentence and gives each its own hours', () => {
    glance(threeCities(NOW));
    expect(words()).toMatch(/Marrakesh is the warmest at .*Hamburg the coldest/);
    expect(screen.getAllByRole('slider', { name: /Weather hour by hour in/ })).toHaveLength(3);
  });
  it('answers for the day they asked about, and says when the forecast does not reach it', () => {
    const data = lyon(NOW);
    glance({ ...data, focus: data.daily[3].date });
    expect(words()).toMatch(/Dry and .* on Sunday/);
    cleanup();
    glance({ ...data, focus: '2026-08-01' });
    expect(words()).toMatch(/The forecast ends on .*, before .*Aug.* Usually/);
  });
  it('draws an old card, and one with days only', () => {
    glance(old);
    expect(words()).toMatch(/New York/);
    expect(words()).toMatch(/22°/);
    cleanup();
    glance({ ...old, hourly: undefined });
    expect(screen.queryByRole('slider', { name: /hour by hour/ })).toBeNull();
    expect(screen.getByRole('slider', { name: 'The next days' })).toBeInTheDocument();
  });
  it('does not pass an old forecast off as the weather now', () => {
    vi.setSystemTime(NOW + 80 * HOUR);
    glance(lyon(NOW));
    expect(words()).toMatch(/This forecast ended on/);
    expect(words()).not.toMatch(/Dry until/);
  });
  it('says when the service does not answer and when the reading is from', () => {
    glance({ ...lyon(NOW), readAt: new Date(NOW).toISOString() });
    expect(words()).toMatch(/Read at \d\d:\d\d\. The service does not answer now\./);
  });
  it('reads an hour out with the arrow keys', () => {
    glance(lyon(NOW));
    const hours = screen.getByRole('slider', { name: /Weather hour by hour in Lyon/ });
    act(() => hours.focus());
    fireEvent.keyDown(hours, { key: 'ArrowRight' });
    fireEvent.keyDown(hours, { key: 'ArrowRight' });
    expect(hours).toHaveAttribute('aria-valuetext', expect.stringMatching(/^\d\d:00: \d+°.*rain \d+%/));
    // The same words stand where the sentence was.
    expect(document.querySelector('[data-peek-line]')?.textContent).toContain(hours.getAttribute('aria-valuetext')!);
  });
});

describe('the full card', () => {
  it('gives a warning in full, with its times, advice and source', () => {
    full(tromso(NOW));
    expect(words()).toMatch(/Heavy snow with gusts up to 25 m\/s/);
    expect(words()).toMatch(/Leave more time, or wait/);
    expect(words()).toMatch(/Official warning from sample warning/);
    expect(words()).toMatch(/snow now, over in about/);
  });
  it('works out the good hours for a plan at once and writes down the limits', () => {
    full(lyon(NOW));
    expect(words()).not.toMatch(/Our limits/);
    fireEvent.click(screen.getByRole('radio', { name: 'A walk' }));
    expect(words()).toMatch(/Good for a walk: /);
    expect(words()).toMatch(/Our limits: chance of rain 30% or less/);
    expect(document.querySelectorAll('[data-weather-rail] [data-window]').length).toBeGreaterThan(0);
  });
  it('opens a day in place and takes the hours there', () => {
    full(lyon(NOW));
    const day = screen.getByRole('button', { name: /^Tomorrow: / });
    expect(day).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(day);
    expect(day).toHaveAttribute('aria-expanded', 'true');
    expect(words()).toMatch(/Sun up from 06:10 to 21:06, 14 h 56 min of daylight/);
    expect(within(screen.getByRole('radiogroup', { name: 'Hours shown' })).getByRole('radio', { name: 'Tomorrow' })).toHaveAttribute('aria-checked', 'true');
  });
  it('keeps the figure clear of the dot for now where it is as cold or as warm as the day gets', () => {
    const now = (tempC: number) => ({ ...old, current: { ...old.current, tempC } });
    const gaps = () => {
      const row = document.querySelector('[data-now]')!.parentElement!;
      const [low, high] = [...row.querySelectorAll<HTMLElement>(':scope > span')].slice(-2);
      return [low.style.paddingInlineEnd, high.style.paddingInlineStart];
    };
    full(now(14));
    expect(gaps()).toEqual(['12px', '6px']);
    cleanup();
    full(now(24));
    expect(gaps()).toEqual(['6px', '12px']);
    cleanup();
    full(now(19));
    expect(gaps()).toEqual(['6px', '6px']);
  });
  it('says more about a reading in a line a phone can hold', () => {
    full(lyon(NOW));
    const details = screen.getAllByRole('button').flatMap((b) => [...b.querySelectorAll('dd .sr-only')].map((e) => e.textContent!.replace(/^\. /, '')));
    expect(details.length).toBeGreaterThan(3);
    expect(details.filter((d) => d.length > 46)).toEqual([]);
  });
  it('changes every temperature with the unit', () => {
    full(lyon(NOW));
    fireEvent.click(screen.getByRole('radio', { name: '°F' }));
    expect(screen.getByRole('button', { name: /^Tomorrow: 4\d° to [67]\d°/ })).toBeInTheDocument();
  });
  it('says what the source does not have instead of leaving a hole', () => {
    full({ ...lyon(NOW), airQuality: undefined, pollen: undefined });
    expect(words()).toMatch(/This source has no figures for air quality or pollen here/);
    expect(words()).toMatch(/Official warnings are not read here/);
  });
  it('draws an old card without parts it cannot fill', () => {
    full(old);
    expect(words()).toMatch(/The next 2 days/);
    expect(words()).not.toMatch(/undefined|NaN/);
    expect(screen.queryByText('Wind')).toBeInTheDocument();
    expect(screen.queryByText('Sun strength')).toBeNull();
  });
  it('asks for a second place with the same call', () => {
    const refresh = vi.fn(async () => undefined);
    render(<LiveDataContext.Provider value={{ canRefresh: true, refreshing: false, refresh }}><DensityProvider value="detailed"><WeatherStation data={lyon(NOW)} /></DensityProvider></LiveDataContext.Provider>);
    fireEvent.click(screen.getByRole('button', { name: 'Compare with another place' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Place to compare with' }), { target: { value: 'Oslo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
    expect(refresh).toHaveBeenCalledWith({ also: ['Oslo'] });
  });
});
