// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { NewsItem } from '../../../../apiTypes.js';
import { clusterStories, headlineFromUrl, headlineOverlap, headlineWords, sameStory, searchWords } from './storyMatch.js';

const item = (title: string, source: string, hour = 9, more: Partial<NewsItem> = {}): NewsItem => ({
  title,
  url: `https://${source.toLowerCase()}.test/${encodeURIComponent(title.slice(0, 20))}`,
  source,
  sourceDomain: `${source.toLowerCase()}.test`,
  publishedAt: `2026-12-30T${String(hour).padStart(2, '0')}:00:00.000Z`,
  ...more
});

const same = (a: string, b: string) => sameStory(headlineOverlap(headlineWords(a), headlineWords(b)));

describe('two headlines, one story?', () => {
  it.each([
    ['Central bank holds rates at 4.25% as inflation cools', 'Inflation cools and the central bank keeps rates on hold at 4.25%'],
    ['Night ferry returns to Harbourtown after ten years', 'After ten years, the Harbourtown night ferry returns'],
    ['Storm Vera shuts airports across the north', 'Airports shut as Storm Vera hits the north coast'],
    ['夜行フェリーが十年ぶりに復活', '十年ぶり、夜行フェリー復活へ']
  ])('yes: %s / %s', (a, b) => expect(same(a, b)).toBe(true));

  it.each([
    ['Central bank holds rates at 4.25% as inflation cools', 'River bank walk reopens after repairs'],
    ['Storm Vera shuts airports across the north', 'New airport lounge opens in the south'],
    ['Team wins the cup in extra time', 'Team loses its coach before the cup']
  ])('no: %s / %s', (a, b) => expect(same(a, b)).toBe(false));
});

describe('a feed as stories', () => {
  it('groups outlets, leads with a piece that is open, counts everyone', () => {
    const out = clusterStories([
      item('Storm Vera shuts airports across the north', 'Ledger', 8, { paywall: true }),
      item('City council approves the tram budget', 'Post', 7),
      item('Airports shut as Storm Vera hits the north coast', 'Wire', 9),
      item('Storm Vera: airports in the north stay shut', 'Echo', 11)
    ]);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ source: 'Wire', outlets: 3 });
    expect(out[0].related?.map((r) => r.source)).toEqual(['Echo', 'Ledger']);
    expect(out[0].related?.[1]).toMatchObject({ paywall: true });
    expect(out[1].related).toBeUndefined();
    expect(out[1].outlets).toBeUndefined();
  });

  it('does not join pieces only because both hold the words searched for', () => {
    const out = clusterStories([item('Acme Robotics opens a plant in Spain', 'Post'), item('Acme Robotics sued over a patent', 'Wire')], 'Acme Robotics');
    expect(out).toHaveLength(2);
  });

  it('does not join the same words from different weeks', () => {
    const old = { ...item('Storm Vera shuts airports across the north', 'Echo'), publishedAt: '2026-12-10T09:00:00.000Z' };
    expect(clusterStories([item('Storm Vera shuts airports across the north', 'Post'), old])).toHaveLength(2);
  });

  it('adds the outlets the feed itself lists, once each', () => {
    const out = clusterStories([
      item('Storm Vera shuts airports across the north', 'Post', 9, {
        related: [
          { title: 'Vera closes northern airports', url: 'https://wire.test/1', source: 'Wire' },
          { title: 'Vera closes northern airports', url: 'https://wire.test/2', source: 'Wire' }
        ]
      })
    ]);
    expect(out[0]).toMatchObject({ outlets: 2 });
    expect(out[0].related).toHaveLength(1);
  });
});

describe('what to search for', () => {
  it('names and numbers survive when a headline is long', () => {
    expect(searchWords('Why the small town of Harbourtown says its 1920 ferry will never again leave the old quay at night', 5).split(' ')).toEqual(expect.arrayContaining(['Harbourtown', '1920']));
    expect(searchWords('What it is and why')).toBe('');
  });

  it('reads the headline out of an address that spells it', () => {
    expect(headlineFromUrl('https://x.test/city/2026/12/29/night-ferry-returns-after-ten-years-a1b2c3d4e5.html')).toBe('night ferry returns after ten years');
    expect(headlineFromUrl('https://x.test/article/48213')).toBeUndefined();
  });
});
