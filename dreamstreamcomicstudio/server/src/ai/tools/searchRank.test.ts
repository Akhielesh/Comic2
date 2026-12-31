// @vitest-environment node
// What a search needs, and one clean ranked list out of several sources.
import { describe, expect, it } from 'vitest';
import { cleanResult, dayOf, mergeResults, pageKey, searchNeed, type WebResult } from './searchRank.js';

const NOW = Date.parse('2026-12-10T12:00:00Z');
const page = (url: string, snippet = 'Text.', date?: string): WebResult => ({ title: url, url, snippet, ...(date ? { date } : {}) });
const urls = (list: WebResult[]) => list.map((r) => r.url);

describe('searchNeed', () => {
  const need = (q: string) => searchNeed(q, new Date(NOW));
  it.each(['latest bridge toll prices', 'who won the harbour race', 'ferry strike', 'museum opening 2026', 'headlines about the reef'])('about now: %s', (q) => {
    expect(need(q)).toMatchObject({ timely: true, background: false });
  });
  it.each(['what is photosynthesis', 'who was Ada Lovelace', 'history of the printing press', 'osmosis definition'])('settled: %s', (q) => {
    expect(need(q)).toMatchObject({ timely: false, background: true });
  });
  it('the rest is neither, and an old year is not about now', () => {
    expect(need('best hiking boots for wide feet')).toEqual({ timely: false, news: false, background: false });
    expect(need('eclipse 1999 path').timely).toBe(false);
    expect(need('reef news').news).toBe(true);
  });
});

describe('cleanResult', () => {
  it('gives plain text, takes the date out of the snippet and keeps it', () => {
    expect(cleanResult({ title: 'Ferry <b>times</b> &amp; fares', url: 'https://ferry.example/times', snippet: 'Dec 3, 2026 — The <strong>first</strong> boat leaves at 6:10.' }, NOW)).toEqual({
      title: 'Ferry times & fares',
      url: 'https://ferry.example/times',
      snippet: 'The first boat leaves at 6:10.',
      date: '2026-12-03'
    });
    expect(cleanResult({ title: 'A', url: 'https://a.example/', snippet: '2 days ago · New pier open' }, NOW)).toMatchObject({ snippet: 'New pier open', date: '2026-12-08' });
  });
  it('drops markdown a source left in, and cuts after a whole word', () => {
    const out = cleanResult({ title: '', url: 'https://www.a.example/x', snippet: `![logo](https://a.example/l.png) ## Fares See [the table](https://a.example/t). ${'word '.repeat(200)}` }, NOW)!;
    expect(out.title).toBe('a.example');
    expect(out.snippet).toMatch(/^Fares See the table\. word word/);
    expect(out.snippet.length).toBeLessThanOrEqual(400);
    expect(out.snippet).toMatch(/word…$/);
  });
  it('is null for what is no page', () => {
    for (const url of ['javascript:alert(1)', '', undefined, 'https://localhost/x', '/relative']) expect(cleanResult({ title: 'x', url }, NOW)).toBeNull();
  });
});

describe('dayOf', () => {
  it.each([
    ['2026-12-01T10:22:00', '2026-12-01'],
    ['Tue, 02 Dec 2026 10:00:00 GMT', '2026-12-02'],
    ['December 3, 2026', '2026-12-03'],
    ['3 Dec 2025', '2025-12-03'],
    ['yesterday', '2026-12-09'],
    ['3 weeks ago', '2026-11-19'],
    ['an hour ago', '2026-12-10']
  ])('%s', (raw, day) => expect(dayOf(raw, NOW)).toBe(day));
  it('gives nothing for a day to come, or no day', () => {
    for (const raw of ['2027-03-01', 'soon', '', 5, undefined, '1066-10-14']) expect(dayOf(raw, NOW)).toBeUndefined();
  });
});

describe('mergeResults', () => {
  const merge = (lists: WebResult[][], opts: Partial<Parameters<typeof mergeResults>[1]> = {}) => mergeResults(lists, { query: 'harbour ferry', limit: 6, now: NOW, ...opts });

  it('shows one page once, with the longer text and any date, and puts what two sources name first', () => {
    const out = merge([
      [page('https://a.example/1'), page('https://www.b.example/x/?utm_source=s', 'Short.')],
      [page('http://b.example/x', 'A longer text about the page.', '2026-12-01'), page('https://c.example/3')]
    ]);
    expect(urls(out)[0]).toBe('https://www.b.example/x/?utm_source=s');
    expect(out[0]).toMatchObject({ snippet: 'A longer text about the page.', date: '2026-12-01' });
    expect(out).toHaveLength(3);
    expect(pageKey('https://m.b.example/x/amp/?utm_source=q')).toBe(pageKey('https://www.b.example/x'));
  });

  it('lifts public bodies and the subject’s own site, not over a clear first', () => {
    const list = [page('https://a.example/1'), page('https://b.example/2'), page('https://c.example/3'), page('https://transport.gov/fares'), page('https://d.example/5'), page('https://harbour.org/'), page('https://e.example/7')];
    const out = urls(merge([list]));
    expect(out[0]).toBe('https://a.example/1');
    expect(out.indexOf('https://transport.gov/fares')).toBeLessThan(out.indexOf('https://c.example/3'));
    expect(out.indexOf('https://harbour.org/')).toBeLessThan(out.indexOf('https://d.example/5'));
  });

  it('for a question about now a new page passes an old one; otherwise the order stays', () => {
    const list = [page('https://a.example/old', 'x', '2023-01-05'), page('https://b.example/new', 'x', '2026-12-09')];
    expect(urls(merge([list]))[0]).toBe('https://a.example/old');
    expect(urls(merge([list], { timely: true }))[0]).toBe('https://b.example/new');
  });

  it('a window drops what says it is older and keeps what says nothing', () => {
    const list = [page('https://a.example/old', 'x', '2026-10-05'), page('https://b.example/undated'), page('https://c.example/new', 'x', '2026-12-08')];
    expect(urls(merge([list], { recency: 'week' }))).toEqual(['https://c.example/new', 'https://b.example/undated']);
  });

  it('one site does not fill the list', () => {
    const list = [...[1, 2, 3, 4].map((n) => page(`https://a.example/${n}`)), page('https://b.example/1')];
    expect(urls(merge([list], { limit: 4 }))).toEqual(['https://a.example/1', 'https://a.example/2', 'https://b.example/1', 'https://a.example/3']);
  });
});
