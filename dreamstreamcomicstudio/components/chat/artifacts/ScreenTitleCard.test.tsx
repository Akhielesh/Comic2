// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScreenTitleArtifact } from '../../../apiTypes';
import { getPlayer, stopVideo } from '../video/playerStore';
import { DensityProvider } from './kit';
import { ScreenTitleCard } from './ScreenTitleCard';

const api = vi.hoisted(() => ({ refreshArtifact: vi.fn() }));
vi.mock('../../../services/chatApi', () => api);

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const marks = [7.4, 7.9, 8.6, 8.1, 7.7, 9.2];
const series: ScreenTitleArtifact = {
  kind: 'series', title: 'Paper Boat', years: '2024', genres: ['Animated'], status: 'Still running', on: 'Sample Channel', cast: [{ name: 'Mara Linde', as: 'Ines' }],
  rating: { value: 8.1, outOf: 10, from: 'TVmaze viewers' }, next: { season: 2, number: 4, name: 'Slack water', at: day(4) },
  episodes: [...marks.map((rating, i) => ({ season: 1, number: i + 1, name: `Part ${i + 1}`, at: day(-400 + i * 7), rating })), ...[8, 8.2, 8.4].map((rating, i) => ({ season: 2, number: i + 1, name: `Tide ${i + 1}`, at: day(-21 + i * 7), rating })), { season: 2, number: 4, name: 'Slack water', at: day(4) }],
  links: [], source: { name: 'TVmaze', url: 'https://example.com/', at: new Date().toISOString() }
};
const film: ScreenTitleArtifact = { kind: 'film', title: 'Paper Lighthouse', years: '2019', genres: ['Animated'], minutes: 96, by: ['Ada Brook'], ratings: [{ by: 'Sample Critics', value: 94, outOf: 100, reviews: 251 }], ratingsFrom: { name: 'Wikidata', url: 'https://example.com/d' }, links: [], source: { name: 'Wikipedia and Wikidata', url: 'https://example.com/', at: new Date().toISOString() } };
const show = (data: ScreenTitleArtifact, density: 'compact' | 'detailed' = 'detailed') => render(<DensityProvider value={density}><ScreenTitleCard data={data} /></DensityProvider>);
const found = (...titles: string[]) => ({ artifacts: [{ type: 'video_results', data: { query: 'x', results: titles.map((title, i) => ({ title, url: `https://www.youtube.com/watch?v=${String(i + 1).repeat(11)}`, publisher: 'Sample Channel' })) } }] });
const composed = () => {
  const texts: string[] = [];
  const hear = (e: Event) => texts.push((e as CustomEvent).detail.text);
  window.addEventListener('dreamstream:compose', hear);
  return { texts, stop: () => window.removeEventListener('dreamstream:compose', hear) };
};

beforeEach(() => api.refreshArtifact.mockReset());
afterEach(() => {
  stopVideo();
  cleanup();
});

describe('ScreenTitleCard', () => {
  it('its glance says when the next episode is and what viewers gave each one', () => {
    show(series, 'compact');
    expect(screen.getByText(/^The next episode, “Slack water”, is on /)).toBeTruthy();
    expect(screen.getByLabelText('What viewers gave each episode, from 7 to 10 of 10')).toBeTruthy();
    expect(screen.getByText('Each episode, of ten, from TVmaze viewers')).toBeTruthy();
  });

  it('writes the name of a season on one line, also at the edge of the card', () => {
    const { container } = show(series, 'compact');
    const names = [...container.querySelectorAll('span')].filter((e) => /^Season\s\d+$|^\d+$/.test(e.textContent ?? '') && e.className.includes('absolute'));
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(name.className).toContain('w-max');
  });
  it('the glance of a film has its critics with their count, and draws nothing when there are none', () => {
    const { unmount } = show(film, 'compact');
    expect(screen.getByText('94%')).toBeTruthy();
    expect(screen.getByText('251 reviews')).toBeTruthy();
    unmount();
    const { container } = show({ ...film, ratings: undefined }, 'compact');
    expect(container.querySelector('[data-part="graph"]')).toBeNull();
  });

  it('opens on the season that is on now, and shows another one, best first, on request', () => {
    show(series);
    const rows = () => within(screen.getByRole('region', { name: 'Episodes' })).getAllByRole('button', { name: /Ask about it$/ }).map((b) => b.getAttribute('aria-label')!.split(':')[0]);
    expect(rows()).toHaveLength(4);
    expect(rows()[3]).toBe('Season 2, episode 4, “Slack water”');
    fireEvent.click(screen.getByRole('radio', { name: 'Season 1' }));
    expect(rows()).toHaveLength(6);
    fireEvent.click(screen.getByRole('radio', { name: 'Best first' }));
    expect(rows()[0]).toBe('Season 1, episode 6, “Part 6”');
  });

  it('asks about an episode without giving away what comes after it', () => {
    const box = composed();
    show(series);
    fireEvent.click(screen.getByRole('button', { name: /^Season 2, episode 1/ }));
    expect(box.texts).toEqual(['What happens in season 2, episode 1 of Paper Boat, “Tide 1”? Do not give away what comes after it.']);
    box.stop();
  });

  it('looks for the trailer only when it is pressed, and plays the one that is of this title', async () => {
    api.refreshArtifact.mockResolvedValue(found('Paper Boat reaction', 'Paper Boat | Official Trailer'));
    const { container } = show(series);
    expect(api.refreshArtifact).not.toHaveBeenCalled();
    expect(container.querySelector('iframe')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Play the trailer' }));
    await waitFor(() => expect(container.querySelector('iframe')?.title).toBe('Paper Boat | Official Trailer'));
    expect(api.refreshArtifact).toHaveBeenCalledWith('video_search', { query: 'Paper Boat series official trailer' });
    expect(screen.getByText('Put online by Sample Channel')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(getPlayer().video).toBeNull();
    // It was found once: it is not looked for again.
    fireEvent.click(screen.getByRole('button', { name: 'Play the trailer' }));
    await waitFor(() => expect(container.querySelector('iframe')).toBeTruthy());
    expect(api.refreshArtifact).toHaveBeenCalledTimes(1);
  });

  it('says that there is no trailer, which is not the same as no answer', async () => {
    api.refreshArtifact.mockResolvedValueOnce(found('Another film, trailer'));
    const { unmount } = show(series);
    fireEvent.click(screen.getByRole('button', { name: 'Play the trailer' }));
    expect(await screen.findByText(/No video that calls itself a trailer of Paper Boat \(2024\) was found\./)).toBeTruthy();
    unmount();
    api.refreshArtifact.mockRejectedValueOnce(new Error('away'));
    show(series);
    fireEvent.click(screen.getByRole('button', { name: 'Play the trailer' }));
    expect(await screen.findByText(/The video search did not answer\./)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Look on YouTube' }).getAttribute('href')).toContain('youtube.com/results?search_query=Paper%20Boat');
  });

  it('still draws an answer saved before there were episodes and critics', () => {
    show({ kind: 'series', title: 'Old', genres: ['Drama'], on: 'One', last: { season: 2, number: 8, name: 'The end', at: '2020-02-02' }, status: 'Ended', seasons: [{ number: 1, episodes: 8 }, { number: 2, episodes: 8 }], links: [], source: series.source });
    expect(screen.getByText('It ended in 2020 after 2 seasons.')).toBeTruthy();
    expect(screen.getByText('16 episodes in 2 seasons.')).toBeTruthy();
    expect(screen.getByText('Season 2, episode 8: The end')).toBeTruthy();
    expect(screen.getByText('Made for One.')).toBeTruthy();
  });
});
