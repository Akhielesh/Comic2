// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SkyTonightArtifact } from '../../../apiTypes';
import { SKY_SAMPLES } from '../gallery/skyDemos';
import { DensityProvider, LiveDataContext, type LiveDataApi } from './kit';
import { SkyTonightCard } from './SkyTonightCard';

const { full, asked, north, down, bright } = SKY_SAMPLES;

const show = (data: SkyTonightArtifact, { compact = false, live, now = Date.parse(data.checkedAt) }: { compact?: boolean; live?: Partial<LiveDataApi>; now?: number } = {}) =>
  render(
    <LiveDataContext.Provider value={{ canRefresh: !!live, refreshing: false, refresh: async () => undefined, ...live }}>
      <DensityProvider value={compact ? 'compact' : 'detailed'}><SkyTonightCard data={data} now={now} /></DensityProvider>
    </LiveDataContext.Provider>
  );
const say = () => (document.body.textContent ?? '').replace(/[\u202f\u00a0]/g, ' ');
const hour = () => screen.getByRole('slider', { name: 'Hour of the night' }) as HTMLInputElement;
const map = (name = 'Map of the whole sky') => screen.getByRole('slider', { name });
/** The strip counts in steps of five minutes from the start of the night. */
const moveTo = (at: string) => fireEvent.change(hour(), { target: { value: String(Math.round((Date.parse(at) - Date.parse('2026-12-30T21:15:00Z')) / 300_000)) } });
const clockNow = () => hour().getAttribute('aria-valuetext')?.split('.')[0];
const button = (name: RegExp | string) => screen.getByRole('button', { name });

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('en-GB');
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('at a glance', () => {
  it('says when to go out, what is up and where, and names the cloud source with its time', () => {
    show(full, { compact: true });
    expect(say()).toContain('The best hour is 21:45 to 22:45, with Saturn, Jupiter and Mars up.');
    expect(button(/^Saturn/).getAttribute('aria-pressed')).toBe('true');
    expect(say()).toContain('Moon 46% lit, last quarter');
    expect(screen.getByRole('link', { name: /MET Norway/ }).getAttribute('href')).toBe('https://www.met.no/en');
    expect(map('The sky the way you face').getAttribute('aria-valuetext')).toMatch(/^Facing south/);
  });
  it('answers what the light in the west is first, at the hour it was asked for', () => {
    show(asked, { compact: true });
    expect(say()).toContain('At 22:15 that is most likely Saturn, in the north west, about three fists above the horizon.');
    expect(hour().getAttribute('aria-valuetext') ?? '').toContain('22:15');
  });
  it('a forecast that did not come is said, and no cloud figure appears', () => {
    show(down, { compact: true });
    expect(say()).toContain('The cloud forecast could not be read just now');
    expect(say()).not.toMatch(/\d% cloud|clear/i);
  });
  it('one picked light tells where to look, and picking it again lets go', () => {
    show(full, { compact: true });
    fireEvent.click(button(/^Jupiter/));
    expect(say()).toMatch(/Jupiter: rises in the .*east at 20:23/);
    fireEvent.click(button(/^Jupiter/));
    expect(say()).not.toContain('Jupiter: ');
  });
});

describe('the whole card', () => {
  it('the hour turns the sky and every sentence with it', () => {
    show(full);
    expect(say()).toContain('In the south, about halfway up the sky, until it sets at 23:58.');
    moveTo('2026-12-31T04:15:00Z');
    expect(say()).toContain('Low in the west, about a fist above the horizon, until it sets at 23:58.');
    expect(say()).toContain('23:15');
    moveTo('2026-12-31T07:00:00Z');
    expect(say()).toContain('Set at 23:58.');
    fireEvent.click(button(/^Go to /));
    expect(say()).toMatch(/until it sets at 23:58/);
    fireEvent.click(button('Best hour'));
    expect(clockNow()).toBe('21:45');
  });
  it('names each source with the time it was read, and what is its own sum', () => {
    show(full);
    for (const [name, href] of [[/MET Norway/, 'https://www.met.no/en'], [/NOAA/, 'https://www.swpc.noaa.gov/products/planetary-k-index'], [/CelesTrak/, 'https://celestrak.org/NORAD/elements/']] as const) expect(screen.getByRole('link', { name }).getAttribute('href')).toBe(href);
    expect(say().match(/read at 17:40/g)).toHaveLength(3);
    expect(say()).toContain('Everything else is worked out here from the place and the date');
  });
  it('with no source at all the map, the hours and the dates stand, and each gap is in words', () => {
    const refresh = vi.fn(async () => undefined);
    show(down, { live: { canRefresh: true, refresh } });
    expect(say()).toContain('MET Norway, NOAA Space Weather Prediction Center and CelesTrak did not answer just now. The map, the hours and the dates do not need them.');
    expect(screen.getAllByText('Could not be read just now')).toHaveLength(3);
    expect(say()).toContain('All of this is worked out here');
    expect(say()).not.toMatch(/mostly clear|sky is clear|no crossing|not likely/i);
    expect(say()).toContain('Partial eclipse of the Sun');
    fireEvent.click(button('Ask again'));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it('half an answer: only the source that failed is named', () => {
    show(bright);
    expect(say()).toContain('CelesTrak did not answer just now.');
    expect(say()).toContain('Never this night');
    expect(say()).toContain('twilight lasts all night');
  });
  it('turns with the arrow keys, and shows one way or the whole sky', () => {
    show(full);
    const before = map().getAttribute('aria-valuenow');
    fireEvent.keyDown(map(), { key: 'ArrowRight' });
    expect(map().getAttribute('aria-valuenow')).not.toBe(before);
    fireEvent.click(screen.getByRole('radio', { name: 'One way' }));
    expect(map('The sky the way you face')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('ds.sky.v1')!)).toEqual({ site: 'suburb', mode: 'one' });
  });
  it('how dark it is where they are is kept for the next card', () => {
    show(full);
    fireEvent.click(screen.getByRole('radio', { name: 'City' }));
    cleanup();
    show(asked);
    expect(screen.getByRole('radio', { name: 'City' }).getAttribute('aria-checked')).toBe('true');
  });
  it('the next night is worked out here, asking no server', async () => {
    const asks = vi.fn();
    vi.stubGlobal('fetch', asks);
    const refresh = vi.fn(async () => undefined);
    show(full, { live: { canRefresh: true, refresh } });
    fireEvent.click(button('The next night'));
    expect(say()).toContain('Tomorrow night');
    await waitFor(() => expect(say()).toContain('until it sets at 23:5'), { timeout: 5_000 });
    fireEvent.click(button('Tonight'));
    expect(say()).toContain('until it sets at 23:58');
    expect(asks).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });
  it('a date ahead opens its own night', async () => {
    show(full);
    fireEvent.click(button(/^Full Moon, .*Show that night$/));
    await waitFor(() => expect(screen.getByRole('region', { name: 'The Moon' })).toBeTruthy(), { timeout: 5_000 });
    await waitFor(() => expect(say()).toContain('99% lit, full'), { timeout: 5_000 });
    expect(map().getAttribute('aria-valuetext')).toMatch(/^Facing (north )?east/);
    expect(say()).toContain('No forecast for this night');
    expect(say()).toContain('Not known for this night');
  });
  it('the night of an eclipse says so beside the Moon', async () => {
    show(full);
    fireEvent.click(button(/^Partial eclipse of the Moon, .*Show that night$/));
    await waitFor(() => expect(say()).toContain("Partial eclipse of the Moon this night. In the Earth's shadow from 22:44 to 23:42, 3% of it at 23:13."), { timeout: 5_000 });
    expect(clockNow()).toMatch(/^23:/);
  });
  it('another place is asked for with only its name and the night', async () => {
    const refresh = vi.fn(async () => undefined);
    show(full, { live: { canRefresh: true, refresh } });
    fireEvent.click(button('Change place'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: ' Reykjavik ' } });
    await act(async () => { fireEvent.click(button('Look there')); });
    expect(refresh).toHaveBeenCalledWith({ place: 'Reykjavik', date: undefined, looking: undefined, at: undefined });
  });
  it('northern lights: the answer first, facing north', () => {
    show(north);
    expect(say()).toContain('Good chance in the north if the sky is clear. The forecast peaks at Kp 5');
    expect(map().getAttribute('aria-valuetext')).toMatch(/^Facing north at/);
    expect(say()).toContain('No crossing in the dark');
  });
  it('the night runs by itself until a hand is on the hour', () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    show(full);
    const before = Number(hour().value);
    fireEvent.click(button('Run through the night'));
    act(() => { vi.advanceTimersByTime(800); });
    expect(Number(hour().value)).toBeGreaterThan(before);
    moveTo('2026-12-31T04:15:00Z');
    act(() => { vi.advanceTimersByTime(800); });
    expect(clockNow()).toBe('23:15');
    vi.useRealTimers();
  });
  it('the picked planet as a telescope shows it, the moons of Jupiter moving with the hour', () => {
    show(full);
    expect(say()).toContain('The rings are open only a little now.');
    fireEvent.click(screen.getAllByRole('button', { name: /Jupiter/ })[0]);
    const line = () => screen.getByRole('img', { name: /^Jupiter and its moons/ });
    expect(line().getAttribute('aria-label')).toBe('Jupiter and its moons, from left to right: Ganymede, Io, Jupiter, Europa, Callisto');
    const io = () => line().querySelectorAll('circle')[1].getAttribute('cx');
    const before = io();
    moveTo('2026-12-31T04:15:00Z');
    expect(io()).not.toBe(before);
    // Nothing is drawn for a planet that cannot be seen, for a star, or on a card from before this was worked out.
    cleanup();
    const old = { ...full, night: { ...full.night, bodies: full.night.bodies.map(({ disc: _disc, ...b }) => b) } };
    show(old);
    expect(say()).toContain('A small telescope shows the rings.');
    expect(say()).not.toContain('Enlarged about');
  });
  it('in the southern half of the world the line of moons is the other way round', () => {
    show(asked);
    fireEvent.click(screen.getAllByRole('button', { name: /Jupiter/ })[0]);
    const label = screen.getByRole('img', { name: /^Jupiter and its moons/ }).getAttribute('aria-label')!;
    const moons = asked.night.bodies.find((b) => b.id === 'jupiter')!.disc!.moons!;
    const callisto = moons.find((m) => m.name === 'Callisto')!.east[0];
    expect(label.indexOf('Callisto') < label.indexOf('Jupiter,')).toBe(callisto < 0);
  });
  it('every line of the night can be picked', () => {
    show(full);
    const lane = screen.getAllByRole('button', { name: /Space station/ })[0];
    fireEvent.click(lane);
    expect(within(screen.getByRole('region', { name: 'Space station' })).getByText(/Appears/)).toBeTruthy();
    expect(say()).toContain('never blinks');
  });
});
