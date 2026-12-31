// @vitest-environment node
// What the reader takes out of a page, on invented pages built like the ones news sites serve.
import { describe, expect, it } from 'vitest';
import { articleMinutes, type ArticleBlock } from '../../../../shared/article.js';
import { extractPage } from './articleExtract.js';

const URL_ = 'https://www.harbourpost.test/city/2026/12/29/ferry-line-returns';
const words = (n: number, seed = 'The council met again on Monday to settle the timetable') => `${`${seed}, `.repeat(Math.ceil(n / (seed.length + 2))).slice(0, n).trim()}.`;
const kinds = (blocks: ArticleBlock[]) => blocks.map((b) => b.type).join(' ');
const text = (blocks: ArticleBlock[]) => blocks.map((b) => b.text).join('\n');

const ld = (more: Record<string, unknown> = {}) =>
  `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', name: 'Harbour Post' },
      {
        '@type': 'NewsArticle',
        headline: 'Night ferry returns after ten years',
        author: [{ '@type': 'Person', name: 'Ines Moreau' }, { name: 'Tom Hale' }],
        datePublished: '2026-12-29T06:30:00+01:00',
        dateModified: '2026-12-29T09:45:00+01:00',
        articleSection: 'City',
        publisher: { name: 'Harbour Post' },
        ...more
      }
    ]
  })}</script>`;

const NEWS_PAGE = `<!doctype html><html lang="en-GB"><head>
<title>Night ferry returns after ten years | Harbour Post</title>
<meta property="og:title" content="Night ferry returns after ten years | Harbour Post">
<meta property="og:site_name" content="Harbour Post"><meta property="og:type" content="article">
<meta property="og:description" content="The first crossing leaves on Friday, with room for ninety cars.">
<meta property="og:image" content="https://img.harbourpost.test/2026/ferry-1200x675.jpg?w=1200">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="675">
${ld()}
<style>.x{color:red}</style></head>
<body class="article-page has-ads newsletter-enabled">
<nav><ul><li><a href="/">Home</a></li><li><a href="/city">City</a></li></ul></nav>
<div id="cookie-consent"><p>We use cookies to make this site work and to show you advertising that matters to you.</p></div>
<div class="page-with-sidebar"><article>
  <header><h1>Night ferry returns after ten years</h1><p class="byline">By Ines Moreau</p>
    <figure><img src="https://img.harbourpost.test/2026/ferry-640x360.jpg" width="640" height="360" alt="A white ferry at dusk">
      <figcaption>The ferry Alba leaves the old quay. <span class="credit">Photo: Lena Ortiz</span></figcaption></figure>
    <ul class="share-tools"><li><a href="https://social.test/share">Share on Social</a></li></ul></header>
  <p>The night ferry will sail again on <a href="/city/quay?utm_source=home&amp;id=7">Friday from the old quay</a>, ten years after the last crossing. ${words(180)}</p>
  <div class="ad-slot"><p>Advertisement</p><iframe src="https://ads.test/x"></iframe><p>Buy the best mattress of the year with forty nights to try it at home.</p></div>
  <p>&ldquo;It is about time,&rdquo; she said.</p>
  <h2>What it costs</h2>
  <p>A cabin starts at 45 euros &mdash; less than the train. ${words(160, 'Prices were set after a long talk with the unions')}</p>
  <table><thead><tr><th>Ticket</th><th>Price</th></tr></thead><tbody><tr><td>Seat</td><td>&euro;19</td></tr><tr><td>Cabin</td><td>&euro;45</td></tr></tbody></table>
  <div class="newsletter-signup"><h3>Sign up for our morning briefing</h3><p>Get the day's five stories in your inbox every morning before seven.</p></div>
  <h3>Before you go</h3>
  <ul><li>Bring a <strong>passport</strong></li><li>Arrive 40 minutes early</li></ul>
  <figure><picture><source srcset="https://img.harbourpost.test/2026/deck-480.jpg 480w, https://img.harbourpost.test/2026/deck-1280.jpg 1280w, https://img.harbourpost.test/2026/deck-2400.jpg 2400w"><img src="data:image/gif;base64,R0lGOD" alt="The upper deck"></picture><figcaption>Cars on the upper deck (Image: Harbour Post)</figcaption></figure>
  <blockquote><p>We kept the cabins as they were.</p><footer>Marta Ruiz, captain</footer></blockquote>
  <p><strong>Read more:</strong> <a href="/city/train">The slow death of the night train</a></p>
  <img src="https://stats.test/pixel.gif?u=1" width="1" height="1">
  <img src="https://img.harbourpost.test/authors/ines-headshot.jpg" width="200" height="200" alt="Ines">
  <p>${words(200, 'The first week is almost sold out')}</p>
  <section class="related-stories"><h2>Related stories</h2><ul><li><a href="/a">Harbour dredging runs late again this winter</a></li><li><a href="/b">A new bridge for the east side of town</a></li></ul></section>
  <h2>More from City</h2>
  <ul><li><a href="/c">The market hall reopens on Saturday morning</a></li><li><a href="/d">Tram line four gets new stops</a></li></ul>
</article><aside><p>${words(400, 'Aside text that is long but is not the story')}</p></aside></div>
<footer><p>Copyright Harbour Post. ${words(120, 'All rights reserved everywhere')}</p></footer></body></html>`;

describe('a news page, read clean', () => {
  const out = extractPage(NEWS_PAGE, URL_);

  it('says who, when and what', () => {
    expect(out).toMatchObject({
      title: 'Night ferry returns after ten years',
      dek: 'The first crossing leaves on Friday, with room for ninety cars.',
      byline: 'Ines Moreau, Tom Hale',
      siteName: 'Harbour Post',
      section: 'City',
      publishedAt: '2026-12-29T05:30:00.000Z',
      modifiedAt: '2026-12-29T08:45:00.000Z',
      lang: 'en-GB',
      access: 'open'
    });
    expect(out.readMinutes).toBe(articleMinutes(out.blocks));
  });

  it('keeps the lead picture once, with the caption and credit of its smaller copy', () => {
    expect(out.lead).toEqual({
      src: 'https://img.harbourpost.test/2026/ferry-1200x675.jpg?w=1200',
      width: 1200,
      height: 675,
      caption: 'The ferry Alba leaves the old quay.',
      credit: 'Lena Ortiz'
    });
    expect(out.blocks.filter((b) => b.type === 'img')).toHaveLength(1);
  });

  it('keeps the shape of the piece', () => {
    expect(kinds(out.blocks)).toBe('p p h p table h list img quote p');
  });

  it('keeps links without campaign tags, short lines and emphasis', () => {
    const first = out.blocks[0] as Extract<ArticleBlock, { type: 'p' }>;
    expect(first.spans?.find((s) => s.href)).toEqual({ text: 'Friday from the old quay', href: 'https://www.harbourpost.test/city/quay?id=7' });
    expect(first.spans?.map((s) => s.text).join('')).toBe(first.text);
    expect(out.blocks[1].text).toBe('“It is about time,” she said.');
    expect(out.blocks[6]).toMatchObject({ type: 'list', items: [{ text: 'Bring a passport', spans: [{ text: 'Bring a ' }, { text: 'passport', strong: true }] }, { text: 'Arrive 40 minutes early' }] });
  });

  it('reads tables, quotes and inline pictures with their captions', () => {
    expect(out.blocks[4]).toMatchObject({ type: 'table', head: ['Ticket', 'Price'], rows: [['Seat', '€19'], ['Cabin', '€45']] });
    expect(out.blocks[7]).toMatchObject({ type: 'img', src: 'https://img.harbourpost.test/2026/deck-1280.jpg', alt: 'The upper deck', caption: 'Cars on the upper deck', credit: 'Harbour Post' });
    expect(out.blocks[8]).toMatchObject({ type: 'quote', text: 'We kept the cabins as they were.', cite: 'Marta Ruiz, captain' });
  });

  it('leaves out ads, newsletter boxes, share rows, cookies, trackers, related links and the author portrait', () => {
    const all = JSON.stringify(out.blocks);
    for (const junk of ['mattress', 'Advertisement', 'inbox', 'cookies', 'Share on', 'pixel.gif', 'headshot', 'slow death', 'dredging', 'market hall', 'More from City', 'Aside text', 'rights reserved']) {
      expect(all, junk).not.toContain(junk);
    }
  });
});

describe('pages that are built differently', () => {
  it('finds the text by itself when nothing marks it', () => {
    const page = `<html><body><div class="top"><a href="/1">One</a> <a href="/2">Two</a></div>
      <div class="wrap"><div class="col-a"><div class="txt"><p>${words(300, 'First part of the story')}</p><p>${words(200, 'Second part of the story')}</p></div>
      <div class="txt"><p>${words(300, 'Third part of the story')}</p></div></div>
      <div class="col-b"><ul>${'<li><a href="/x">Another headline to click on somewhere else</a></li>'.repeat(20)}</ul></div></div></body></html>`;
    const out = extractPage(page, 'https://plain.test/a');
    expect(out.blocks.map((b) => b.text.split(' ')[0])).toEqual(['First', 'Second', 'Third']);
  });

  it('reads old pages that end paragraphs with two line breaks', () => {
    const page = `<body><table><tr><td><font size=2>${words(120, 'One')}<br><br>${words(120, 'Two')}<br>\n<br>${words(120, 'Three')}</font></td></tr></table></body>`;
    expect(extractPage(page, 'https://old.test/a').blocks.map((b) => b.text.slice(0, 3))).toEqual(['One', 'Two', 'Thr']);
  });

  it('uses the text a page states about itself when scripts draw the rest', () => {
    const body = `${words(500, 'The stated text opens here')}\n\n${words(500, 'And it goes on')}`;
    const out = extractPage(`<html><head>${ld({ articleBody: body })}</head><body><div id="root"></div></body></html>`, URL_);
    expect(out.access).toBe('open');
    expect(out.blocks).toHaveLength(2);
    expect(out.charCount).toBeGreaterThan(900);
  });

  it('reads right to left', () => {
    const line = 'عاد القارب الليلي إلى الميناء القديم بعد عشر سنوات من التوقف وسط ترحيب من السكان والتجار. ';
    const out = extractPage(`<html lang="ar"><body><article><p>${line.repeat(3)}</p><p>${line.repeat(2)}</p></article></body></html>`, 'https://ar.test/a');
    expect(out.dir).toBe('rtl');
    expect(out.blocks).toHaveLength(1 + 1);
  });

  it('counts minutes by characters where words are not spaced', () => {
    expect(articleMinutes([{ type: 'p', text: '夜行フェリーが戻ってきた。'.repeat(150) }])).toBe(4);
  });

  it('keeps a long page that is a list of steps, and code as it was typed', () => {
    const page = `<main><h1>Set up</h1><h2>Steps</h2><ol><li>Install the package with your own package manager</li><li>Run it</li></ol><pre><code>npm install x\n  npm start</code></pre><p>${words(260)}</p></main>`;
    const out = extractPage(page, 'https://docs.test/a');
    expect(kinds(out.blocks)).toBe('h list code p');
    expect(out.blocks[1]).toMatchObject({ ordered: true });
    expect(out.blocks[2].text).toBe('npm install x\n  npm start');
  });

  it('points to the lighter page the site links, on its own site only', () => {
    const page = (href: string) => `<html><head><link rel="amphtml" href="${href}"></head><body><p>Loading</p></body></html>`;
    expect(extractPage(page('https://amp.harbourpost.test/ferry'), URL_).lighterUrl).toBe('https://amp.harbourpost.test/ferry');
    expect(extractPage(page('https://cache.other.test/ferry'), URL_).lighterUrl).toBeUndefined();
  });

  it('never keeps a link or a picture that is not a web address', () => {
    const out = extractPage(`<article><p><a href="javascript:alert(1)">Tap</a> ${words(300)}</p><figure><img src="javascript:alert(1)"></figure></article>`, 'https://x.test/a');
    expect(JSON.stringify(out)).not.toContain('javascript:');
  });
});

describe('is it free to read? The page says', () => {
  const FULL = Array.from({ length: 8 }, (_, i) => `<p>Paragraph ${i + 1}. ${words(280)}</p>`).join('');

  it('markup that says it is not free: the part shown to everyone, and no more', () => {
    const page = `<html><head>${ld({ isAccessibleForFree: 'False', hasPart: { '@type': 'WebPageElement', isAccessibleForFree: 'False', cssSelector: '.locked-text' } })}</head>
      <body><article><p>Paragraph open. ${words(200)}</p><div class="locked-text">${FULL}</div></article></body></html>`;
    const out = extractPage(page, URL_);
    expect(out.access).toBe('subscribers');
    expect(text(out.blocks)).toContain('Paragraph open');
    expect(text(out.blocks)).not.toContain('Paragraph 1.');
  });

  it('markup that names no part: only the opening', () => {
    const out = extractPage(`<html><head>${ld({ isAccessibleForFree: false, articleBody: words(3000, 'Hidden text') })}</head><body><article>${FULL}</article></body></html>`, URL_);
    expect(out.access).toBe('subscribers');
    expect(out.blocks.length).toBeLessThanOrEqual(3);
    expect(text(out.blocks)).not.toContain('Hidden text');
  });

  it('the number a paper states for itself, and none that it only cites', () => {
    const page = (head: string) => extractPage(`<html><head>${head}</head><body><article>${FULL}<p>As shown before (doi: 10.1000/cited.9).</p></article></body></html>`, URL_);
    expect(page('<meta name="citation_doi" content="doi:10.1000/own.1">').doi).toBe('10.1000/own.1');
    expect(page('<meta name="DC.Identifier" content="123">').doi).toBeUndefined();
    expect(page('').doi).toBeUndefined();
  });

  it('a locked content tier', () => {
    expect(extractPage(`<html><head><meta property="article:content_tier" content="locked"></head><body><article>${FULL}</article></body></html>`, URL_).access).toBe('subscribers');
  });

  it('a metered page that serves its text is open', () => {
    expect(extractPage(`<html><head><meta property="article:content_tier" content="metered"></head><body><article>${FULL}</article></body></html>`, URL_).access).toBe('open');
  });

  it.each([
    ['Subscribe to continue reading this story and every other one.', 'subscribers'],
    ['This article is for subscribers only.', 'subscribers'],
    ['Cet article est réservé aux abonnés du journal.', 'subscribers'],
    ['Create a free account to continue reading.', 'account'],
    ['Sign in to continue.', 'account']
  ])('a short opening followed by "%s"', (line, access) => {
    const out = extractPage(`<article><p>${words(300)}</p></article><div class="gate"><p>${line}</p></div>`, URL_);
    expect(out.access).toBe(access);
    expect(text(out.blocks)).not.toContain(line);
  });

  it('a full piece is open even when its header asks people to subscribe', () => {
    expect(extractPage(`<div class="top">Already a subscriber? Subscribe to continue reading.</div><article>${FULL}</article>`, URL_).access).toBe('open');
  });

  it('a page that checks for robots is a refusal, not an article', () => {
    const out = extractPage('<html><head><title>Just a moment...</title></head><body><p>Checking your browser before you can go on. This will take a few seconds.</p></body></html>', URL_);
    expect(out.access).toBe('refused');
    expect(out.blocks).toEqual([]);
  });
});

describe('hostile pages', () => {
  it.each([
    ['nested tables', '<table><tr><td>'],
    ['nested quotes', '<blockquote><figure>'],
    ['open quotes in tags', '<p a="'],
    ['deep lists', '<ul><li>'],
    ['closers of nothing', '</x></y>']
  ])('%s take linear time', (_name, unit) => {
    const make = (kb: number) => unit.repeat(Math.ceil((kb * 1024) / unit.length));
    const started = performance.now();
    extractPage(make(1000), 'https://x.test/');
    expect(performance.now() - started).toBeLessThan(2500);
  });
});
