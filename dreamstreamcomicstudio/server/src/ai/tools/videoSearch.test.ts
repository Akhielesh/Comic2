// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ key: 'k' }));
vi.mock('../../config.js', async (original) => ({ ...(await original<object>()), get YOUTUBE_API_KEY() { return env.key; } }));
const net = vi.hoisted(() => ({ fetchJson: vi.fn(), fetchText: vi.fn() }));
vi.mock('./http.js', async (original) => ({ ...(await original<object>()), ...net }));

const { HttpStatusError } = await import('./http.js');
const { clearVideoChecks } = await import('./checkVideo.js');
const { clearVideoSearches, makeVideoSearchTool } = await import('./videoSearch.js');
const { toVideoResult } = await import('./duckduckgo.js');

const IDS = ['aaaaaaaaaa1', 'aaaaaaaaaa2', 'aaaaaaaaaa3', 'aaaaaaaaaa4'];
const PUBLISHED = new Date(Date.now() - 40 * 86_400_000).toISOString();
const LISTED = 'How to hold the knife and the stone.\n0:00 Intro\n1:20 Picking a stone\n4:12 Finding the angle\n9:05 Polishing';
const search = { items: IDS.map((videoId, i) => ({ id: { videoId }, snippet: { title: `Knife &amp; stone ${i + 1}`, channelTitle: 'Edge School' } })) };
const details = {
  items: [
    { id: IDS[0], snippet: { title: 'Knife & stone 1', channelTitle: 'Edge School', publishedAt: PUBLISHED, description: LISTED, thumbnails: { medium: { url: 'https://i.ytimg.com/m.jpg' }, maxres: { url: 'https://i.ytimg.com/x.jpg' } } }, contentDetails: { duration: 'PT12M34S', caption: 'true' }, status: { privacyStatus: 'public', embeddable: true }, statistics: { viewCount: '1234567' } },
    { id: IDS[1], snippet: { title: 'Knife & stone 2' }, contentDetails: { duration: 'PT2M' }, status: { embeddable: false } },
    { id: IDS[2], snippet: { title: 'Knife & stone 3' }, contentDetails: { duration: 'PT1H', regionRestriction: { blocked: ['DE'] } }, status: { embeddable: true } }
  ]
};
const answer = (rows: object = details) => net.fetchJson.mockImplementation(async (url: string) => (url.includes('/search?') ? search : rows));
const urls = () => net.fetchJson.mock.calls.map((c) => String(c[0]));
const data = (out: { artifacts?: { data: unknown }[] }) => out.artifacts![0].data as { results: Record<string, unknown>[]; source: { name: string; url: string; at: string }; asked?: object };

beforeEach(() => {
  env.key = 'k';
  net.fetchJson.mockReset();
  net.fetchText.mockReset();
  clearVideoChecks();
  clearVideoSearches();
});

describe('video_search', () => {
  it('says how long, how old and what each one holds, with one more call for all of them', async () => {
    answer();
    const out = await makeVideoSearchTool().execute({ query: 'knife sharpening angle' });
    const { results, source } = data(out);
    expect(urls()).toHaveLength(2);
    expect(urls()[1]).toContain(`id=${IDS.join(',')}`);
    expect(results[0]).toMatchObject({ title: 'Knife & stone 1', seconds: 754, publishedAt: PUBLISHED, viewCount: 1234567, state: 'plays', captions: true, about: 'How to hold the knife and the stone.', poster: 'https://i.ytimg.com/x.jpg' });
    expect(results[0].chapters).toHaveLength(4);
    expect(source).toMatchObject({ name: 'YouTube', url: expect.stringContaining('knife%20sharpening%20angle') });
    expect(out.content).toContain('its chapter "Finding the angle" starts at 4:12');
    expect(out.content).toContain('do not claim to know it');
  });

  it('leaves out a video that is gone, and says which ones play only elsewhere or not in this country', async () => {
    answer();
    const { results } = data(await makeVideoSearchTool({ location: { country: 'Germany' } }).execute({ query: 'knife' }));
    expect(results.map((r) => r.state)).toEqual(['plays', 'elsewhere', 'region']);
    expect(urls()[0]).toContain('regionCode=DE');
  });

  it('passes a length and an age on, and holds the results to them', async () => {
    answer();
    const out = await makeVideoSearchTool().execute({ query: 'knife', length: 'medium', recent: 'year' });
    expect(urls()[0]).toMatch(/videoDuration=medium/);
    expect(urls()[0]).toMatch(/publishedAfter=20\d\d-/);
    expect(data(out)).toMatchObject({ asked: { length: 'medium', recent: 'year' } });
    expect(data(out).results.some((r) => r.seconds === 120 || r.seconds === 3600)).toBe(false);
    clearVideoSearches();
    await makeVideoSearchTool().execute({ query: 'knife', length: 'endless' });
    expect(urls().at(-2)).not.toContain('videoDuration');
  });

  it('still shows what was found when the second call does not answer', async () => {
    net.fetchJson.mockImplementation(async (url: string) => {
      if (url.includes('/search?')) return search;
      throw new HttpStatusError('no', 500);
    });
    const { results } = data(await makeVideoSearchTool().execute({ query: 'knife' }));
    expect(results).toHaveLength(4);
    expect(results[0]).toEqual({ title: 'Knife & stone 1', url: `https://www.youtube.com/watch?v=${IDS[0]}`, publisher: 'Edge School' });
  });

  it('asks once for the same words within a quarter of an hour, and never keeps an empty answer', async () => {
    answer();
    await makeVideoSearchTool().execute({ query: 'Knife' });
    await makeVideoSearchTool().execute({ query: 'knife' });
    expect(urls()).toHaveLength(2);
    clearVideoSearches();
    env.key = '';
    net.fetchText.mockResolvedValue('vqd="4-1"');
    net.fetchJson.mockReset().mockResolvedValue({ results: [] });
    expect((await makeVideoSearchTool().execute({ query: 'nothing' })).failure).toBe('empty');
    await makeVideoSearchTool().execute({ query: 'nothing' });
    expect(net.fetchJson).toHaveBeenCalledTimes(2);
  });

  it('without a key it reads the other search and checks only the first few links', async () => {
    env.key = '';
    net.fetchText.mockResolvedValue('vqd="4-1"');
    const rows = [...IDS, 'aaaaaaaaaa5', 'aaaaaaaaaa6'].map((id, i) => ({ title: `Video ${i}`, content: `https://www.youtube.com/watch?v=${id}`, duration: '10:00', published: '2024-02-03T04:05:06.0000000', statistics: { viewCount: 900 }, description: 'A calm talk about how the tides are made.' }));
    net.fetchJson.mockImplementation(async (url: string) => {
      if (url.includes('duckduckgo.com')) return { results: rows };
      if (url.includes(IDS[0])) throw new HttpStatusError('gone', 404);
      if (url.includes(IDS[1])) throw new HttpStatusError('closed', 401);
      return { title: 'x', author_name: 'Sea School' };
    });
    const { results, source } = data(await makeVideoSearchTool().execute({ query: 'tides', length: 'medium' }));
    expect(source.name).toBe('DuckDuckGo');
    expect(urls().filter((u) => u.includes('/oembed'))).toHaveLength(4);
    expect(results.map((r) => r.state)).toEqual(['closed', 'plays', 'plays', undefined, undefined]);
    expect(results[1]).toMatchObject({ seconds: 600, publishedAt: '2024-02-03T04:05:06.000Z', viewCount: 900 });
    // Older than the month that was asked for: not shown as if it were recent.
    const late = await makeVideoSearchTool().execute({ query: 'tides', recent: 'month' });
    expect(urls().filter((u) => u.includes('v.js')).at(-1)).toContain('f=publishedAfter:m,,,,,');
    expect(late).toMatchObject({ failure: 'empty', content: expect.stringContaining('from the last month') });
  });
});

describe('a row of the video answer', () => {
  it('keeps the date, the count and what it is about', () => {
    expect(toVideoResult({ title: 'Tides <b>made</b> easy', content: 'https://vimeo.com/1', duration: '10:05', uploader: 'Sea School', published: '2024-02-03T04:05:06.0000000', statistics: { viewCount: 1500 }, description: 'A calm talk about how the tides are made.' })).toMatchObject({
      title: 'Tides made easy', seconds: 605, publisher: 'Sea School', publishedAt: '2024-02-03T04:05:06.000Z', viewCount: 1500, views: '1.5K views', about: 'A calm talk about how the tides are made.'
    });
  });
  it('says nothing it was not told', () => {
    expect(toVideoResult({ title: 'Bare', content: 'https://vimeo.com/1' })).toEqual({ title: 'Bare', url: 'https://vimeo.com/1', thumbnail: undefined, duration: undefined, publisher: undefined, views: undefined });
    expect(toVideoResult({ title: '', content: 'https://vimeo.com/1' })).toBeNull();
    expect(toVideoResult({ title: 'x', content: 'javascript:alert(1)' })).toBeNull();
  });
});
