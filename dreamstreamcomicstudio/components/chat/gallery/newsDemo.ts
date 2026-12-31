import type { NewsItem, NewsResultsArtifact } from '../../../apiTypes';
import type { ArticleBlock, OpenCoverage, ReadArticleResult } from '../../../shared/article';
import { keepArticle, keepOpenCoverage } from '../../../services/chatApi';
import { agoIso } from './demoDates';

// The gallery's sample of a news card (artifacts/NewsDigest.tsx) with stories to read: every story is invented, and its
// article is in hand, so the reading room opens in full without asking a server. One is kept for subscribers, to show
// what the reader does then.

const at = (path: string) => `https://example.com/news/${path}`;

const items: NewsItem[] = [
  {
    title: 'Neighbours buy the last hat shop on Mill Street',
    url: at('hat-shop'),
    source: 'Harbour Post',
    publishedAt: agoIso(95),
    snippet: 'Four hundred people put in the price of a hat each, and the shop stays. The new owners meet on Thursday to choose who runs it.',
    image: '/assets/original-looks/hat-shop.webp',
    readMinutes: 2,
    outlets: 5,
    related: [
      { title: 'A shop with 412 owners: how the Mill Street sale works', url: at('hat-shop-sale'), source: 'City Ledger', publishedAt: agoIso(130) },
      { title: 'Who gains when a street buys its own shops', url: at('street-shops'), source: 'The Quarterly Bridge', publishedAt: agoIso(260), paywall: true },
      { title: 'The hat maker who stayed for one more winter', url: at('hat-maker'), source: 'North Shore Radio', publishedAt: agoIso(400) }
    ]
  },
  {
    title: 'The old arcade opens again as a winter garden',
    url: at('arcade'),
    source: 'Field Notes Weekly',
    publishedAt: agoIso(180),
    snippet: 'Forty planters, a glass roof and doors that stay open until eight. Entry is free on weekdays.',
    image: '/assets/original-looks/orchard.webp',
    readMinutes: 1,
    outlets: 3,
    related: [{ title: 'Winter garden draws a queue on its first day', url: at('arcade-queue'), source: 'City Ledger', publishedAt: agoIso(220) }]
  },
  { title: 'Town clock strikes the hour after eleven years of silence', url: at('clock'), source: 'City Ledger', publishedAt: agoIso(310), snippet: 'Two retired engineers cut the missing gear by hand. It loses four seconds a week.', image: '/assets/original-looks/fox.webp', readMinutes: 1 },
  { title: 'Repair cafés mend forty thousand appliances in a year', url: at('repair'), source: 'North Shore Radio', publishedAt: agoIso(420), snippet: 'Kettles lead the list. Two of three came back to life for the price of a part.', outlets: 2 },
  { title: 'What the new rail timetable changes for the valley', url: at('rail'), source: 'The Quarterly Bridge', publishedAt: agoIso(540), snippet: 'Four more trains a day, one stop fewer, and a longer wait on Sundays.', paywall: true },
  { title: 'Small theatre sells out a play performed in the dark', url: at('theatre'), source: 'Harbour Post', publishedAt: agoIso(700), snippet: 'The audience hears rain, a kitchen and four voices. Nobody sees a thing for an hour.' },
  { title: 'Students map every street tree and find nine lost elms', url: at('elms'), source: 'Field Notes Weekly', publishedAt: agoIso(1_100), snippet: 'The map took a term. The elms had been marked as gone since the seventies.' },
  { title: 'The diner on the coast road keeps its red chairs', url: at('diner'), source: 'North Shore Radio', publishedAt: agoIso(1_300), snippet: 'A new cook, the same counter, and pie from noon.', image: '/assets/original-looks/table-nine.webp' }
];

export const newsDemo: NewsResultsArtifact = { query: '', topic: 'top', items, credit: { label: 'Google News', url: 'https://news.google.com/' }, asOf: agoIso(4) };

const p = (text: string): ArticleBlock => ({ type: 'p', text });

const HAT_SHOP: ArticleBlock[] = [
  p('The bell over the door has rung since 1931, and it will go on ringing. On Tuesday evening 412 people from Mill Street and the streets around it bought the hat shop on the corner, for about the price of one hat each.'),
  { type: 'p', text: 'The owner had planned to close in January. Instead the shop now belongs to its neighbours, under the same community purchase rules that saved the baths two years ago.', spans: [{ text: 'The owner had planned to close in January. Instead the shop now belongs to its neighbours, under the same ' }, { text: 'community purchase rules', href: at('community-purchase') }, { text: ' that saved the baths two years ago.' }] },
  { type: 'h', text: 'How a street buys a shop', level: 2 },
  p('Every share cost the same, and nobody could hold more than five. The money came in over 60 days, most of it in the last week, when a photograph of the empty window went round the school.'),
  { type: 'quote', text: 'I do not even wear hats. I like to walk past a window with somebody behind it.', cite: 'Rosa Lind, shareholder number 7' },
  { type: 'img', text: 'The winter garden', src: '/assets/original-looks/orchard.webp', alt: 'A glass arcade with planters and open doors', caption: 'The arcade around the corner opened again this month.', credit: 'DreamStream' },
  { type: 'h', text: 'Where the money goes', level: 2 },
  { type: 'table', text: 'Money', caption: 'What the shares pay for', head: ['Item', 'Amount', 'Share'], rows: [['The building', '61,000', '74%'], ['Stock and tools', '14,500', '18%'], ['A year of heating', '6,900', '8%']] },
  { type: 'h', text: 'What comes next', level: 2 },
  { type: 'list', text: 'Steps', ordered: true, items: [{ text: 'On Thursday the owners choose who runs the shop day to day.' }, { text: 'From February there is a class on Saturdays, for people who want to learn the trade.' }, { text: 'In June they vote on the empty unit next door.' }] },
  p('Until then the hours stay as they are. The hat in the window is not for sale: it was the first one made there.')
];

const ready = (item: { title: string; url: string; source?: string; publishedAt?: string; image?: string }, blocks: ArticleBlock[], extra: Partial<ReadArticleResult> = {}): ReadArticleResult => ({
  url: item.url,
  host: 'example.com',
  ok: true,
  access: 'open',
  title: item.title,
  siteName: item.source,
  publishedAt: item.publishedAt,
  lang: 'en',
  ...(item.image ? { lead: { src: item.image } } : {}),
  readMinutes: 1,
  blocks,
  ...extra
});

for (const item of items) {
  const tellings: Pick<NewsItem, 'title' | 'url' | 'source' | 'publishedAt' | 'image' | 'paywall' | 'snippet'>[] = [item, ...(item.related ?? [])];
  for (const story of tellings) {
    if (story.paywall) keepArticle(story.url, { url: story.url, host: 'example.com', siteName: story.source, ok: false, access: 'subscribers', blocks: [] });
    else keepArticle(story.url, ready(story, [p(story.snippet || `${story.title}.`), p('This story is part of the gallery’s sample, so it ends here.')]));
  }
}
// What the reader offers for the stories their publisher keeps for subscribers.
const OPEN: Record<string, OpenCoverage[]> = {
  [at('rail')]: [
    { title: 'Four more trains a day for the valley from Sunday', url: at('rail-open'), source: 'City Ledger', sourceDomain: 'example.com', publishedAt: agoIso(520), dek: 'The extra trains run before nine and after six. The stop at the mill is dropped.', readMinutes: 2, differs: 'Has the full table of times.', ready: true },
    { title: 'Valley riders lose a stop and gain an hour', url: at('rail-riders'), source: 'North Shore Radio', sourceDomain: 'example.com', publishedAt: agoIso(480), dek: 'Three people who take the first train say what changes for them.', readMinutes: 1, differs: 'Speaks to the people who ride it.', ready: true }
  ],
  [at('street-shops')]: [
    { title: 'A shop with 412 owners: how the Mill Street sale works', url: at('hat-shop-sale'), source: 'City Ledger', sourceDomain: 'example.com', publishedAt: agoIso(130), readMinutes: 1, differs: 'Explains the shares step by step.', ready: true }
  ]
};
for (const [url, pieces] of Object.entries(OPEN)) {
  keepOpenCoverage(url, pieces);
  for (const piece of pieces) keepArticle(piece.url, ready(piece, [p(piece.dek ?? `${piece.title}.`), p('This story is part of the gallery’s sample, so it ends here.')]));
}
keepArticle(
  items[0].url,
  ready(items[0], HAT_SHOP, {
    section: 'City',
    dek: 'Four hundred people put in the price of a hat each. Now they have to decide who opens the door in the morning.',
    byline: 'By Ines Falk',
    readMinutes: 2,
    lead: { src: '/assets/original-looks/hat-shop.webp', alt: 'A corner shop with a striped awning and hats in the window', caption: 'The shop on the corner of Mill Street.', credit: 'DreamStream' }
  })
);
