// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
// The world clocks: what the glance says for three places, one place and an impossible group, and the meeting that is tried.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorldClocksArtifact } from '../../../../apiTypes';
import { farApart, threeOffices } from '../../gallery/timeDemo';
import { DensityProvider } from '../kit/density';
import { WorldClocks } from '../WorldClocks';

/** A Thursday, 13:20 in London; the clocks change ten days later. */
const NOW = new Date('2026-10-15T12:20:00Z');
const glance = (data: WorldClocksArtifact) => render(<DensityProvider value="compact"><WorldClocks data={data} /></DensityProvider>).container;
const full = (data: WorldClocksArtifact) => render(<DensityProvider value="detailed"><WorldClocks data={data} /></DensityProvider>).container;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(NOW);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-GB');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the glance', () => {
  it('says who is awake, until when, and what the clock shows in each place', () => {
    const el = glance(threeOffices());
    expect(el.textContent).toContain('Everyone is awake now, until 17:30 in London. Their working hours never meet.');
    const rows = [...el.querySelectorAll('[data-clock-strip] li')].map((li) => li.textContent);
    expect(rows[0]).toMatch(/London.*13:20/);
    expect(rows[1]).toMatch(/New York.*08:20/);
    expect(rows[2]).toMatch(/Mumbai.*17:50/);
    expect(el.textContent).toContain('Clocks go back an hour in London on');
    expect(el.querySelectorAll('[data-good]').length).toBeGreaterThan(0);
    // The hours are an assumption, so they are written down.
    expect(el.textContent).toContain('At work 9 to 17');
  });
  it('says so when there is no such hour, and draws none', () => {
    const el = glance(farApart());
    expect(el.textContent).toMatch(/It is night in San Francisco and Auckland\. There is no hour when everyone is awake\. The fairest is today 22:30 in London/);
    expect(el.querySelectorAll('[data-good]')).toHaveLength(0);
    expect(el.textContent).toMatch(/Auckland.*Fri.*01:20/);
  });
  it('compares one place with the reader', () => {
    const el = glance({ zones: [{ label: 'Tokyo, Japan', tz: 'Asia/Tokyo' }] });
    expect(el.textContent).toContain('21:20');
    expect(el.textContent).toMatch(/ahead of you/);
    expect(el.textContent).toMatch(/People are up there, and it is not too late to call until 22:00, \d\d:\d\d for you\./);
    expect(el.textContent).not.toContain('in You');
  });
  it('draws nothing for zones nobody knows, and the good ones beside them', () => {
    expect(glance({ zones: [{ label: 'Atlantis', tz: 'Sea/Atlantis' }] }).innerHTML).toBe('');
    expect(glance({ zones: undefined as never }).innerHTML).toBe('');
    expect(glance({ zones: [{ label: 'Atlantis', tz: 'Sea/Atlantis' }, ...threeOffices().zones] }).textContent).not.toContain('Atlantis');
  });
  it('draws five of many places, but the sentence counts them all', () => {
    const el = glance({ zones: [...threeOffices().zones, ...farApart().zones.slice(1), { label: 'Lima', tz: 'America/Lima' }] });
    expect(el.querySelectorAll('[data-clock-strip] li')).toHaveLength(5);
    expect(el.textContent).toContain('There is no hour when everyone is awake.');
  });
  it('moves with the clock, on the full minute', () => {
    const el = glance(threeOffices());
    act(() => {
      vi.advanceTimersByTime(60_100);
    });
    expect(el.textContent).toContain('13:21');
  });
  it('is read along the day with the arrow keys', () => {
    const el = glance(threeOffices());
    const strip = el.querySelector<HTMLElement>('[data-clock-strip]')!;
    fireEvent.focus(strip);
    for (let i = 0; i < 3; i += 1) fireEvent.keyDown(strip, { key: 'ArrowRight' });
    expect(strip.getAttribute('aria-valuetext')).toMatch(/in London, .* in New York, .* in Mumbai/);
  });
});

describe('the full card', () => {
  it('tries a meeting time and says it in every place, with what is wrong with it', () => {
    const el = full(threeOffices());
    const slider = screen.getByRole('slider', { name: 'Meeting time in London' });
    fireEvent.keyDown(slider, { key: 'PageUp' });
    const said = () => el.querySelector('[data-meeting-words]')!.textContent!;
    expect(said()).toContain('Today, 14:30 to 15:30 in London.');
    expect(said()).toContain('That is 09:30 in New York, 19:00 in Mumbai.');
    expect(said()).toContain('Everyone is awake. Outside working hours in Mumbai.');
    expect(slider.getAttribute('aria-valuetext')).toBe('14:30 in London, 09:30 in New York, 19:00 in Mumbai');
    for (let i = 0; i < 4; i += 1) fireEvent.keyDown(slider, { key: 'PageUp' });
    expect(said()).toContain('It is night in Mumbai.');
    fireEvent.click(screen.getByRole('radio', { name: '2 h' }));
    expect(said()).toContain('18:30 to 20:30 in London.');
    fireEvent.click(screen.getByRole('button', { name: 'Back to now' }));
    expect(el.querySelector('[data-meeting-words]')).toBeNull();
  });
  it('offers the fairest starts once, with the days they work on', () => {
    const el = full(threeOffices());
    expect(el.textContent).toContain('13:00 in London, 08:00 in New York, 17:30 in Mumbai.');
    const days = screen.getByRole('radiogroup', { name: 'Days for 13:00' });
    fireEvent.click(within(days).getByRole('radio', { name: 'Monday' }));
    expect(el.querySelector('[data-meeting-words]')!.textContent).toContain('Monday, 13:00 to 14:00 in London.');
  });
  it('says every clock change ahead and what it does to the difference', () => {
    const el = full(threeOffices());
    expect(el.textContent).toContain('From then New York is 4 hours behind London');
    expect(full({ zones: [{ label: 'Tokyo', tz: 'Asia/Tokyo' }, { label: 'Seoul', tz: 'Asia/Seoul' }] }).textContent).toContain('No clock changes in these places in the next eight months.');
    expect(el.querySelectorAll('[data-meeting-words]')).toHaveLength(0);
  });
  it('opens on the time that was asked about', () => {
    const el = full({ ...threeOffices(), meet: { at: '2026-10-16T14:00:00Z', minutes: 45 } });
    expect(el.querySelector('[data-meeting-words]')!.textContent).toContain('Tomorrow, 15:00 to 15:45 in London.');
  });
  it('asks the chat for the calendar entry, with every time in it', () => {
    const heard = vi.fn();
    const listen = (e: Event) => heard((e as CustomEvent<{ text: string }>).detail.text);
    window.addEventListener('dreamstream:send', listen);
    full(threeOffices());
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Meeting time in London' }), { key: 'PageUp' });
    fireEvent.click(screen.getByRole('button', { name: 'Put it in my calendar' }));
    window.removeEventListener('dreamstream:send', listen);
    expect(heard.mock.calls[0][0]).toMatch(/^Put a meeting in my calendar: Thursday,? (?:15 October|October 15), 14:30 in London, 09:30 in New York, 19:00 in Mumbai, for 1 hour\.$/);
  });
});
