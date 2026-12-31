import { describe, expect, it } from 'vitest';
import type { ScreenEpisode, ScreenTitleArtifact } from '../../../apiTypes';
import { readVideos } from './videoResults.model';
import { bestEpisode, episodesSentence, episodeWords, markScale, ratingRows, ratingsSentence, seasonsOf, trailerQuery, trailersIn, whereWords } from './screenTitle.model';

const NOW = Date.parse('2027-01-05T12:00:00Z');
const source = { name: 'TVmaze', url: 'https://example.com/', at: '2027-01-05T11:00:00Z' };
const title = (o: Partial<ScreenTitleArtifact> = {}): ScreenTitleArtifact => ({ kind: 'series', title: 'Paper Boat', genres: [], links: [], source, ...o });
const run = (season: number, marks: (number | undefined)[]): ScreenEpisode[] => marks.map((rating, i) => ({ season, number: i + 1, name: `S${season}E${i + 1}`, at: `202${season}-03-0${i + 1}`, ...(rating ? { rating } : {}) }));
const seasons = (...marks: (number | undefined)[][]) => seasonsOf(title({ episodes: marks.flatMap((m, i) => run(i + 1, m)) }));

describe('the episodes of a series', () => {
  it('works out each season over the episodes that were rated', () => {
    const [one, two] = seasons([7, 8, 9], [6, undefined]);
    expect(one).toMatchObject({ number: 1, rated: 3, mean: 8 });
    expect(two).toMatchObject({ number: 2, rated: 1, mean: 6 });
    expect(seasonsOf(title())).toEqual([]);
  });

  it('puts them on one scale of whole numbers, and draws none for too few', () => {
    expect(markScale(seasons([7.2, 8.9, 8]))).toEqual([7, 9]);
    expect(markScale(seasons([8, 8, 8]))).toEqual([6, 8]);
    expect(markScale(seasons([8, 9]))).toBeNull();
  });

  it('names the season people like best, those that share the place, and the favourite', () => {
    expect(episodesSentence(seasons([7, 7, 7], [8, 8, 9.1]))).toBe('Season 2 is liked best, 8.4 on average. The favourite is “S2E3”, 9.1.');
    expect(episodesSentence(seasons([7, 7, 7], [8, 8, 8], [8, 8, 8]))).toMatch(/^Seasons 2 and 3 are liked best, 8 on average\./);
    expect(episodesSentence(seasons([8, 8, 8], [8, 8, 8]))).toMatch(/^Every season is liked the same, 8 on average\./);
    // One good first episode does not make the best season.
    expect(episodesSentence(seasons([7, 7, 7], [9.9, undefined, undefined, undefined]))).toBe('');
    expect(bestEpisode(seasons([7, 8]))).toBeUndefined();
  });

  it('says of one episode what is known: its mark, that nobody rated it, or that it is not out', () => {
    expect(episodeWords({ season: 2, number: 3, name: 'Neap', at: '2026-03-08', rating: 8.4 }, NOW)).toMatch(/^Season 2, episode 3, “Neap”: 8\.4 of 10, .*2026.*\.$/);
    expect(episodeWords({ season: 2, number: 3, at: '2026-03-08' }, NOW)).toMatch(/^Season 2, episode 3: not rated, /);
    expect(episodeWords({ season: 2, number: 4, at: '2027-03-08' }, NOW)).toMatch(/: not out yet, /);
  });
});

describe('ratings', () => {
  const data = title({ rating: { value: 8.1, outOf: 10, from: 'TVmaze viewers' }, ratings: [{ by: 'Sample Critics', value: 94, outOf: 100, reviews: 1251, at: '2024-06' }, { by: 'Broken', value: 12, outOf: 10 }] });

  it('puts each on a line of a hundred, in its own words, with its count or the lack of one', () => {
    const rows = ratingRows(data);
    expect(rows.map((r) => [r.by, r.text, Math.round(r.at)])).toEqual([['Sample Critics', '94%', 94], ['TVmaze viewers', '8.1 of 10', 81]]);
    expect(rows[0].note).toMatch(/^1,251 reviews, read .*2024$/);
    expect(rows[1].note).toBe('Number of votes not given');
  });

  it('says whether they agree, and nothing about one', () => {
    expect(ratingsSentence(ratingRows(data))).toBe('They are close: 81 to 94 of 100 on one scale.');
    expect(ratingsSentence(ratingRows(title({ ratings: [{ by: 'A', value: 90, outOf: 100 }, { by: 'B', value: 5, outOf: 10 }] })))).toBe('They do not agree: from 50 to 90 of 100 on one scale.');
    expect(ratingsSentence(ratingRows(title({ ratings: [{ by: 'A', value: 90, outOf: 100 }] })))).toBe('');
  });
});

describe('where to watch', () => {
  it('never says that it plays on a service, only what the source knows', () => {
    expect(whereWords(title({ on: 'Old card' }))).toEqual(['Made for Old card.', 'Which services have it differs by country and is not in this source.']);
    expect(whereWords(title({ channel: { name: 'One', country: 'Ireland' }, pages: [{ name: 'A', url: 'https://a.example' }, { name: 'B', url: 'https://b.example' }] }))).toEqual(['Made for One and first shown in Ireland.', 'It has a page on A and B. Whether it plays there depends on your country.']);
  });
});

describe('the trailer', () => {
  const videos = (...titles: string[]) => readVideos({ query: 'x', results: titles.map((t, i) => ({ title: t, url: `https://www.youtube.com/watch?v=${String(i).repeat(11)}` })) });
  const picked = (d: ScreenTitleArtifact, ...titles: string[]) => trailersIn(videos(...titles), d).map((v) => v.title);

  it('takes only a video that calls itself a trailer of this title', () => {
    expect(trailerQuery(title({ kind: 'film', years: '2019' }))).toBe('Paper Boat 2019 film official trailer');
    expect(picked(title(), 'Paper Boat | Official Trailer', 'Paper Boat trailer reaction', 'How to fold a paper boat', 'Stone Boat - Trailer', 'PAPER BOAT: Season 2 Teaser')).toEqual(['Paper Boat | Official Trailer', 'PAPER BOAT: Season 2 Teaser']);
  });

  it('leaves out the trailer of a film with the same name from another year', () => {
    const film = title({ kind: 'film', years: '2019' });
    expect(picked(film, 'Paper Boat (1954) Trailer', 'Paper Boat Trailer (2019)', 'Paper Boat Trailer')).toEqual(['Paper Boat Trailer (2019)', 'Paper Boat Trailer']);
    expect(picked(title({ kind: 'film', title: '1984', years: '1956' }), '1984 - Trailer')).toEqual(['1984 - Trailer']);
  });
});
