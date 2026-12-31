import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VideoResultsArtifact } from '../../../apiTypes';
import { stopVideo } from '../video/playerStore';
import { DensityProvider, LiveDataContext } from './kit';
import { VideoResults } from './VideoResults';

afterEach(() => {
  act(() => stopVideo());
  cleanup();
});

const yt = (n: number) => `https://www.youtube.com/watch?v=aaaaaaaaaa${n}`;
const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const data: VideoResultsArtifact = {
  query: 'knife sharpening angle',
  source: { name: 'YouTube', url: 'https://www.youtube.com/results?search_query=x', at: ago(0) },
  results: [
    { title: 'Sharpen a knife', url: yt(1), publisher: 'Edge School', seconds: 754, publishedAt: ago(240), state: 'plays', about: 'How to hold the blade.', chapters: [{ at: 0, title: 'Intro' }, { at: 80, title: 'Picking a stone' }, { at: 252, title: 'Finding the right angle' }] },
    { title: 'Knives in a minute', url: yt(2), publisher: 'Quick Cuts', seconds: 58, publishedAt: ago(3), state: 'plays' },
    { title: 'The long course', url: yt(3), publisher: 'Slow Hands', seconds: 5400, publishedAt: ago(900), state: 'elsewhere' }
  ]
};
const glance = (d: VideoResultsArtifact) => render(<DensityProvider value="compact"><VideoResults data={d} /></DensityProvider>);
const frame = () => document.querySelector('iframe');
const start = () => new URL(frame()!.src).searchParams.get('start');

describe('the glance', () => {
  it('says which one, whose, how old and why, and plays the part that was asked about', () => {
    glance(data);
    expect(screen.getByRole('heading', { name: 'Sharpen a knife' })).toBeTruthy();
    expect(screen.getByText('Edge School')).toBeTruthy();
    expect(screen.getByText('7 months ago')).toBeTruthy();
    expect(screen.getByText(/It has a chapter called “Finding the right angle”/)).toBeTruthy();
    expect(frame()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Play from 4:12' }));
    expect(start()).toBe('252');
    expect(frame()!.title).toBe('Sharpen a knife');
  });

  it('shows the others in a row, and says of one that does not play here where it does', () => {
    glance(data);
    expect(screen.getByRole('button', { name: 'Play Knives in a minute, 58 sec' })).toBeTruthy();
    const away = screen.getByRole('link', { name: /The long course.*Open on YouTube/ });
    expect(away.getAttribute('href')).toBe(yt(3));
  });

  it('has only what is known about one video from an older answer', () => {
    glance({ query: 'Tides', results: [{ title: 'Tides', url: yt(4), duration: '18:40' }] });
    expect(screen.getByRole('button', { name: 'Play Tides, 19 min' })).toBeTruthy();
    expect(screen.queryByText(/found for/)).toBeNull();
  });

  it('says so when nothing was found', () => {
    glance({ query: 'nothing here', results: [] });
    expect(screen.getByText('No videos were found for “nothing here”.')).toBeTruthy();
  });

  it('says a video is gone before anyone presses it', () => {
    glance({ query: 'x', results: [{ title: 'Lost', url: yt(5), state: 'gone' }] });
    expect(screen.getByText('YouTube has taken it down or made it private.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Play/ })).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('the full card', () => {
  it('goes to a chapter from the list and from the line of chapters', () => {
    render(<VideoResults data={data} />);
    const list = screen.getByRole('region', { name: 'Chapters' });
    fireEvent.click(within(list).getByRole('button', { name: /Picking a stone/ }));
    expect(start()).toBe('80');
    const rail = within(list).getByRole('slider');
    expect(rail.getAttribute('aria-valuetext')).toBe('1:20, Picking a stone');
    fireEvent.keyDown(rail, { key: 'PageUp' });
    expect(start()).toBe('252');
    expect(within(list).getByRole('button', { name: /Finding the right angle/ }).getAttribute('aria-current')).toBe('true');
  });

  it('compares all of them on one scale, in the order asked for, with what is shown marked', () => {
    render(<VideoResults data={data} />);
    const list = screen.getByRole('region', { name: 'All of the videos' });
    const titles = () => within(list).getAllByRole('listitem').map((li) => li.querySelector('[data-reach]')!.textContent);
    expect(titles()).toEqual(['Sharpen a knife', 'Knives in a minute', 'The long course']);
    fireEvent.click(screen.getByRole('radio', { name: 'Longest' }));
    expect(titles()).toEqual(['The long course', 'Sharpen a knife', 'Knives in a minute']);
    expect(within(list).getByText('Its maker lets it play only on YouTube.')).toBeTruthy();
    fireEvent.click(within(list).getByRole('button', { name: 'Play Knives in a minute' }));
    expect(frame()!.title).toBe('Knives in a minute');
    expect(screen.getByRole('heading', { name: 'Knives in a minute' })).toBeTruthy();
  });

  it('puts a question about the video, with its link, in the message box', () => {
    const heard = vi.fn();
    window.addEventListener('dreamstream:compose', heard);
    render(<VideoResults data={data} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ask about this video' }));
    expect(heard.mock.calls[0][0].detail.text).toBe(`About the video “Sharpen a knife” by Edge School (${yt(1)}): `);
    window.removeEventListener('dreamstream:compose', heard);
  });

  it('offers the next one when the player says a video is gone, and does not offer the lost one again', () => {
    render(<VideoResults data={data} />);
    fireEvent.click(screen.getByRole('button', { name: 'Play Sharpen a knife, 13 min' }));
    act(() => {
      window.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ event: 'onError', info: 100 }), origin: 'https://www.youtube-nocookie.com', source: frame()!.contentWindow }));
    });
    expect(screen.getAllByText('YouTube has taken it down or made it private.').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Play Sharpen a knife, 13 min' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Play the next one' }));
    expect(frame()!.title).toBe('Knives in a minute');
  });

  it('looks again for shorter or newer ones only where the search can be asked', () => {
    const refresh = vi.fn(async () => undefined);
    const { unmount } = render(<VideoResults data={data} />);
    expect(screen.queryByRole('combobox', { name: 'How long' })).toBeNull();
    unmount();
    render(<LiveDataContext.Provider value={{ canRefresh: true, refreshing: false, refresh }}><VideoResults data={data} /></LiveDataContext.Provider>);
    fireEvent.change(screen.getByRole('combobox', { name: 'How long' }), { target: { value: 'short' } });
    expect(refresh).toHaveBeenCalledWith({ length: 'short' });
  });

  it('keeps a hundred of them behind one press', () => {
    const many = Array.from({ length: 100 }, (_, i) => ({ title: `Video ${i}`, url: `https://www.youtube.com/watch?v=bbbbbbbb${String(i).padStart(3, '0')}`, seconds: 60 + i }));
    render(<VideoResults data={{ query: 'many', results: many }} />);
    expect(within(screen.getByRole('region', { name: 'All of the videos' })).getAllByRole('listitem')).toHaveLength(100);
  });
});
