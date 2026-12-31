import { describe, expect, it } from 'vitest';
import type { VideoResultsArtifact } from '../../../apiTypes';
import { ageWords, askWords, canPlay, chapterAt, inOrder, linkAt, ordersFor, readVideos, viewText, whyWords } from './videoResults.model';

const NOW = Date.parse('2026-06-15T12:00:00Z');
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const yt = (n: number) => `https://www.youtube.com/watch?v=aaaaaaaaaa${n}`;
const chapters = [{ at: 0, title: 'Intro' }, { at: 80, title: 'Picking a stone' }, { at: 252, title: 'Finding the right angle' }];
const set = (over: Partial<VideoResultsArtifact> = {}): VideoResultsArtifact => ({
  query: 'knife sharpening angle',
  source: { name: 'YouTube', url: 'https://www.youtube.com/results?search_query=x', at: ago(0) },
  results: [
    { title: 'Sharpen a knife', url: yt(1), publisher: 'Edge School', seconds: 754, publishedAt: ago(240), viewCount: 1_234_000, state: 'plays', chapters },
    { title: 'Knives in a minute', url: yt(2), publisher: 'Quick Cuts', seconds: 58, publishedAt: ago(3), viewCount: 9_100, state: 'plays' },
    { title: 'The long course', url: yt(3), publisher: 'Slow Hands', seconds: 5400, publishedAt: ago(900), viewCount: 80_000, state: 'elsewhere' }
  ],
  ...over
});

describe('reading the results', () => {
  it('reads an older answer, which had only words', () => {
    const [v] = readVideos({ query: 'tides', results: [{ title: 'Tides', url: yt(1), duration: '18:40', publisher: 'YouTube', views: '1.2M views' }] }, NOW);
    expect(v).toMatchObject({ seconds: 1120, length: '19 min', maker: undefined, site: 'YouTube', chapters: [], moment: null, blocked: null });
    expect(viewText(v)).toBe('1.2M views');
    expect(canPlay(v)).toBe(true);
  });
  it('drops doubles and rows without an address or a title', () => {
    expect(readVideos({ query: 'x', results: [{ title: 'A', url: yt(1) }, { title: 'A again', url: yt(1) }, { title: '', url: yt(2) }, { title: 'B', url: '' }] })).toHaveLength(1);
    expect(readVideos({ query: 'x' } as VideoResultsArtifact)).toEqual([]);
  });
  it('does not show a count that was read more than a month ago', () => {
    const old = readVideos(set({ source: { name: 'YouTube', url: 'https://youtube.com', at: ago(31) } }), NOW);
    expect(old.map(viewText)).toEqual(['', '', '']);
    expect(readVideos(set(), NOW).map(viewText)).toEqual(['1.2M views', '9.1K views', '80K views']);
  });
  it('says before a press why one does not play here', () => {
    const videos = readVideos({ query: 'x', results: [{ title: 'A', url: 'https://www.dailymotion.com/video/x1' }, { title: 'B', url: yt(1), state: 'gone' }, { title: 'C', url: yt(2), state: 'region' }] });
    expect(videos.map((v) => v.blocked)).toEqual(['It plays only on dailymotion.com', 'YouTube has taken it down or made it private', 'It is not shown in your country']);
    expect(videos.map((v) => v.opens)).toEqual([true, false, true]);
  });
  it('says a broadcast is on, not how long it is', () => {
    const [v] = readVideos({ query: 'x', results: [{ title: 'Launch', url: yt(1), live: 'now', seconds: 5 }] });
    expect(v).toMatchObject({ length: 'Live now', seconds: undefined });
  });
});

describe('why this one', () => {
  it('names the chapter that holds what was asked', () => {
    const videos = readVideos(set(), NOW);
    expect(whyWords(videos[0], videos, 'YouTube')).toBe('It has a chapter called “Finding the right angle”');
  });
  it('says where the source put it and what sets it apart, from facts known for all of them', () => {
    const videos = readVideos(set({ query: 'knives' }), NOW);
    expect(whyWords(videos[0], videos, 'YouTube')).toBe('The first result on YouTube, and the most watched of the 3');
    expect(whyWords(videos[1], videos, 'YouTube')).toBe('The newest and the shortest of the 3');
    const partial = readVideos(set({ query: 'knives', results: set().results.map((r, i) => (i === 2 ? { ...r, viewCount: undefined } : r)) }), NOW);
    expect(whyWords(partial[0], partial)).toBe('The first result of the search');
  });
  it('says when the first result does not play here, and nothing about a single video', () => {
    const videos = readVideos(set({ query: 'knives', results: [{ ...set().results[2], viewCount: undefined }, set().results[0]] }), NOW);
    expect(whyWords(inOrder(videos, 'match')[0], videos, 'YouTube')).toBe('The first that plays here');
    const one = readVideos({ query: 'Sharpen a knife', results: [set().results[0]] });
    expect(one[0].moment).toBeNull();
    expect(whyWords(one[0], one)).toBe('');
  });
});

describe('orders', () => {
  it('puts one that plays before one that does not, and a chapter with two of the words first', () => {
    const videos = readVideos(set({ query: 'the right angle for a knife', results: [set().results[2], set().results[1], set().results[0]] }), NOW);
    expect(inOrder(videos, 'match').map((v) => v.title)).toEqual(['Sharpen a knife', 'Knives in a minute', 'The long course']);
  });
  it('puts one that opens on its own site before one that is gone', () => {
    const videos = readVideos({ query: 'x', results: [{ title: 'Gone', url: yt(1), state: 'gone' }, { title: 'There', url: 'https://example.com/v' }] });
    expect(inOrder(videos, 'match').map((v) => v.title)).toEqual(['There', 'Gone']);
  });
  it('sorts by length, age and views, with the unknown last', () => {
    const videos = readVideos(set({ results: [...set().results, { title: 'Nobody knows', url: yt(4) }] }), NOW);
    expect(inOrder(videos, 'short').map((v) => v.seconds)).toEqual([58, 754, 5400, undefined]);
    expect(inOrder(videos, 'long').map((v) => v.seconds)).toEqual([5400, 754, 58, undefined]);
    expect(inOrder(videos, 'new')[0].title).toBe('Knives in a minute');
    expect(inOrder(videos, 'seen')[0].title).toBe('Sharpen a knife');
  });
  it('offers only what the data can answer', () => {
    expect(ordersFor(readVideos(set(), NOW))).toEqual(['match', 'short', 'long', 'new', 'seen']);
    expect(ordersFor(readVideos({ query: 'x', results: [1, 2, 3].map((n) => ({ title: `${n}`, url: yt(n), duration: '1:00' })) }))).toEqual(['match', 'short', 'long']);
    expect(ordersFor(readVideos(set({ results: set().results.slice(0, 2) }), NOW))).toEqual([]);
  });
});

it('says how old a video is', () => {
  expect([0, 1, 5, 21, 100, 365, 800].map((d) => ageWords(ago(d), NOW))).toEqual(['today', 'yesterday', '5 days ago', '3 weeks ago', '3 months ago', '1 year ago', '2 years ago']);
  expect(ageWords(undefined)).toBe('');
  expect(ageWords(ago(-3), NOW)).toBe('');
});

it('knows the chapter that is on, and links to a second', () => {
  expect([0, 79, 80, 300].map((t) => chapterAt(chapters, t))).toEqual([0, 0, 1, 2]);
  const [v] = readVideos(set(), NOW);
  expect(linkAt(v, 252.4)).toBe('https://youtu.be/aaaaaaaaaa1?t=252');
  expect(linkAt(v)).toBe(yt(1));
  expect(askWords(v, 252)).toBe('About the video “Sharpen a knife” by Edge School (https://youtu.be/aaaaaaaaaa1?t=252): ');
});
