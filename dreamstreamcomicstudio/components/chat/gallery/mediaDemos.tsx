import React from 'react';
import type { ImageResultsArtifact, ScreenTitleArtifact, VideoResultsArtifact } from '../../../apiTypes';
import type { GalleryDemo } from '../ComponentGallery';
import { ImageResults } from '../artifacts/ImageResults';
import { ScreenTitleCard } from '../artifacts/ScreenTitleCard';
import { VideoResults } from '../artifacts/VideoResults';
import { agoIso } from './demoDates';

// Samples of the cards for watching and looking. The four videos are real lessons of a public course; their dates,
// lengths and chapters are the ones their maker published. What changes by the day, such as how often one was watched, is
// left out.

const lessons: VideoResultsArtifact = {
  query: 'what softmax and temperature do in a language model',
  source: { name: 'YouTube', url: 'https://www.youtube.com/@3blue1brown', at: agoIso(4) },
  results: [
    {
      title: 'Transformers, the tech behind LLMs | Deep Learning Chapter 5', url: 'https://www.youtube.com/watch?v=wjZofJX0v4M', thumbnail: 'https://i.ytimg.com/vi/wjZofJX0v4M/mqdefault.jpg',
      publisher: '3Blue1Brown', seconds: 1634, publishedAt: '2024-04-01', state: 'plays', about: 'A visual introduction to transformers.',
      chapters: [{ at: 0, title: 'Predict, sample, repeat' }, { at: 183, title: 'Inside a transformer' }, { at: 396, title: 'Chapter layout' }, { at: 440, title: 'The premise of Deep Learning' }, { at: 747, title: 'Word embeddings' }, { at: 1105, title: 'Embeddings beyond words' }, { at: 1222, title: 'Unembedding' }, { at: 1342, title: 'Softmax with temperature' }, { at: 1563, title: 'Up next' }]
    },
    { title: 'But what is a neural network? | Deep learning chapter 1', url: 'https://www.youtube.com/watch?v=aircAruvnKk', thumbnail: 'https://i.ytimg.com/vi/aircAruvnKk/mqdefault.jpg', publisher: '3Blue1Brown', seconds: 1120, publishedAt: '2017-10-05', state: 'plays' },
    { title: 'Gradient descent, how neural networks learn | Deep Learning Chapter 2', url: 'https://www.youtube.com/watch?v=IHZwWFHWa-w', thumbnail: 'https://i.ytimg.com/vi/IHZwWFHWa-w/mqdefault.jpg', publisher: '3Blue1Brown', seconds: 1233, publishedAt: '2017-10-16', state: 'plays' },
    { title: 'Attention in transformers, step-by-step | Deep Learning Chapter 6', url: 'https://www.youtube.com/watch?v=eMlx5fFNoYc', thumbnail: 'https://i.ytimg.com/vi/eMlx5fFNoYc/mqdefault.jpg', publisher: '3Blue1Brown', seconds: 1569, publishedAt: '2024-04-07', state: 'plays' }
  ]
};

/** None of these play here: one was taken down, one stays on its own site, one says next to nothing about itself. */
const blocked: VideoResultsArtifact = {
  query: 'how a paper lantern is folded',
  results: [
    { title: 'A paper lantern in twelve folds', url: 'https://example.com/watch/twelve-folds', publisher: 'The Sample Workshop', seconds: 754, state: 'gone', poster: '/assets/original-looks/margin.webp' },
    { title: 'Folding a lantern from one sheet, slowly, with every crease shown from above and no music', url: 'https://example.com/watch/one-sheet', publisher: 'Sample Paper School', seconds: 5400, publishedAt: '2023-02-11', poster: '/assets/original-looks/night-atlas.webp' },
    { title: 'فانوس من ورقة واحدة', url: 'https://example.com/watch/fanous' }
  ]
};

// The app's own sample art, so the gallery needs no other site. One of them does not exist: it shows the tile for a picture that did not load.
const imagesFound: ImageResultsArtifact = {
  query: 'drawn and printed pages',
  images: [
    { url: '/assets/comic-sample/last-tram-page-1-1200.webp', thumbnail: '/assets/comic-sample/last-tram-page-1-480.webp', title: 'The last tram, page 1', source: 'dreamstream.example', pageUrl: 'https://example.com/last-tram', width: 1200, height: 960, license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', author: 'Mira Okonkwo-Reyes' },
    { url: '/assets/comic-sample/a-small-giant-page-1-1200.webp', thumbnail: '/assets/comic-sample/a-small-giant-page-1-480.webp', title: 'A small giant, page 1', source: 'dreamstream.example', pageUrl: 'https://example.com/a-small-giant', width: 1200, height: 1499 },
    { url: '/assets/comic-sample/hello-europa-page-1-1200.webp', thumbnail: '/assets/comic-sample/hello-europa-page-1-480.webp', title: 'Hello, Europa, page 1', source: 'dreamstream.example', pageUrl: 'https://example.com/hello-europa', width: 1200, height: 800 },
    { url: '/assets/comic-sample/paper-boat-cover.webp', title: 'Paper boat, the cover', source: 'dreamstream.example', pageUrl: 'https://example.com/paper-boat', width: 768, height: 1152, license: 'CC0 1.0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' },
    { url: '/assets/original-looks/harbor.webp', title: 'Buttons on blue cloth', source: 'dreamstream.example', width: 480, height: 360 },
    { url: '/assets/original-looks/night-atlas.webp', title: 'A balcony cut from paper', source: 'dreamstream.example', width: 480, height: 360 },
    { url: '/assets/comic-sample/last-tram-page-2-1200.webp', thumbnail: '/assets/comic-sample/last-tram-page-2-480.webp', title: 'The last tram, page 2', source: 'dreamstream.example', pageUrl: 'https://example.com/last-tram-2', width: 1200, height: 1000 },
    { url: '/assets/comic-sample/no-such-picture.webp', title: 'A picture its site took down', source: 'example.com', pageUrl: 'https://example.com/gone', width: 800, height: 600 },
    { url: '/assets/original-looks/fox.webp', title: 'Brass wheels in a clock', source: 'dreamstream.example', width: 480, height: 360 }
  ]
};
const imageMade: ImageResultsArtifact = {
  generated: true,
  images: [{ url: '/assets/comic-sample/ligne-claire-1.webp', title: 'A quiet street at noon, drawn in clear lines', width: 1224, height: 1020 }]
};

const fromNow = (minutes: number): string => agoIso(-minutes);
const sampleSource = (name: string, note?: string) => ({ name, url: 'https://example.com/', at: agoIso(1), ...(note ? { note } : {}) });
const SERIES_NAMES = [
  ['The first boat', 'High water', 'What the dog heard', 'Under the baker’s bridge', 'A letter, folded', 'Fog', 'The lamplighter', 'Downstream'],
  ['Ice on the canal', 'The other bank', 'Low tide', 'A boat with a name', 'Nine lanterns', 'The lock keeper', 'Rain for a week', 'Where it stopped', 'Two tickets', 'The harbour'],
  ['Salt', 'The mapmaker’s daughter', 'Neap', 'Slack water', 'Lights out at sea', 'The way back']
];
const SERIES_MARKS = [[7.4, 7.6, 7.9, 7.7, 8.2, 7.8, 8.3, 8.6], [7.9, 7.7, 8.0, 8.4, 8.9, 8.1, 7.6, 8.7, 8.8, 9.3], [8.2, 8.5, 8.1]];
// A made-up series: its third season is on now, one episode a week.
const seriesDemo: ScreenTitleArtifact = {
  kind: 'series', title: 'Paper Boat', years: '2024', poster: '/assets/comic-sample/paper-boat-cover.webp', genres: ['Animated', 'Adventure'], minutes: 24, status: 'Still running', on: 'Sample Channel', countries: ['Ireland'], language: 'English', by: ['Ada Brook'],
  cast: [{ name: 'Mara Linde', as: 'Ines, who folds the boats', face: '/assets/comic-start/feel-dramatic.webp' }, { name: 'Tomas Reyl', as: 'The baker' }, { name: 'Joss Wren', as: 'The dog', face: '/assets/comic-start/feel-funny.webp' }, { name: 'Adaeze Okonkwo-Reyes', as: 'The lock keeper, and her sister' }],
  about: 'A girl and her dog follow a paper boat down the canals of an old town, and find out who has been folding them.', rating: { value: 8.1, outOf: 10, from: 'TVmaze viewers' },
  ratings: [{ by: 'Sample Critics', value: 91, outOf: 100, reviews: 34, at: '2026-03-02' }], ratingsFrom: { name: 'Wikidata', url: 'https://example.com/' },
  channel: { name: 'Sample Channel', url: 'https://example.com/', country: 'Ireland' }, pages: [{ name: 'Sample Stream', url: 'https://example.com/stream' }],
  next: { season: 3, number: 4, name: 'Slack water', at: fromNow(4 * 1440), about: 'The canal stands still for an hour, and so does everything on it.' }, last: { season: 3, number: 3, name: 'Neap', at: fromNow(-3 * 1440) },
  seasons: [{ number: 1, episodes: 8, from: '2024-02-18' }, { number: 2, episodes: 10, from: '2025-02-16' }, { number: 3, episodes: 6, from: '2026-02-15' }],
  episodes: SERIES_NAMES.flatMap((names, s) => names.map((name, i) => ({ season: s + 1, number: i + 1, name, at: fromNow((s === 2 ? (i - 3) * 7 + 4 : (s - 2) * 365 + i * 7) * 1440).slice(0, 10), ...(SERIES_MARKS[s][i] ? { rating: SERIES_MARKS[s][i] } : {}) }))),
  links: [{ label: 'On TVmaze', url: 'https://example.com/' }], source: sampleSource('TVmaze', 'CC BY-SA 4.0')
};
/** A film has no picture that may be shown here, and its critics do not agree. */
const filmDemo: ScreenTitleArtifact = {
  kind: 'film', title: 'Paper Lighthouse', years: '2019', genres: ['Animated', 'Family'], minutes: 96, by: ['Ada Brook'], countries: ['Portugal', 'France'], language: 'Portuguese',
  cast: [{ name: 'Mara Linde', as: 'The keeper' }, { name: 'Joss Wren', as: 'The gull' }], about: 'A keeper folds a new lighthouse out of old letters, and the ships begin to follow it.',
  ratings: [{ by: 'Sample Critics', value: 94, outOf: 100, reviews: 251, at: '2024-06' }, { by: 'The Other Page', value: 6.8, outOf: 10, reviews: 29, at: '2023' }], ratingsFrom: { name: 'Wikidata', url: 'https://example.com/' },
  links: [{ label: 'On Wikipedia', url: 'https://example.com/' }], source: sampleSource('Wikipedia and Wikidata', 'CC BY-SA 4.0')
};
/** All that an older answer, or a source with little to say, leaves. */
const bareSeriesDemo: ScreenTitleArtifact = {
  kind: 'series', title: 'Die lange Fahrt der Papierlaternenmacherinnen', years: '1998 to 2003', genres: [], status: 'Ended', last: { season: 5, number: 12, at: '2003-11-30' },
  seasons: [{ number: 1, episodes: 8 }, { number: 2, episodes: 12 }, { number: 3, episodes: 12 }, { number: 4, episodes: 10 }, { number: 5, episodes: 12 }], links: [], source: sampleSource('TVmaze', 'CC BY-SA 4.0')
};

export const MEDIA_DEMOS: GalleryDemo[] = [
  { title: 'Videos (plays in place · chapters · compared by length and age)', type: 'video_results', category: 'World & media', node: <VideoResults data={lessons} /> },
  { title: 'Videos that do not play here', type: 'video_results', category: 'World & media', state: true, node: <VideoResults data={blocked} /> },
  { title: 'Pictures found (rows that fill the width · sources · one that did not load)', type: 'image_results', category: 'World & media', node: <ImageResults data={imagesFound} /> },
  { title: 'Picture made for you (whole, large)', type: 'image_results', category: 'World & media', label: 'Picture made for you', line: 'One picture, whole and large. Press it to look closer.', prompt: 'Draw a paper lantern shop at night in the rain', needs: ['create', 'fun'], node: <ImageResults data={imageMade} /> },
  { title: 'Series (next episode · every episode rated · trailer in place · cast)', type: 'screen_title', category: 'World & media', node: <ScreenTitleCard data={seriesDemo} /> },
  { title: 'Film (critics on one scale · where to watch · who plays whom)', type: 'screen_title', category: 'World & media', state: true, node: <ScreenTitleCard data={filmDemo} /> },
  { title: 'Series the source says little about', type: 'screen_title', category: 'World & media', state: true, node: <ScreenTitleCard data={bareSeriesDemo} /> }
];
