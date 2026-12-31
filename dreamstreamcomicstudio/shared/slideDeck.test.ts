// The slide maker's layout (shared/slideDeck.ts): whatever the model writes becomes a deck that can be exported, no
// two texts of a slide stand on each other, every word is there and can be read, and every look keeps its contrast.
import { describe, expect, it } from 'vitest';
import type { DeckChart, DeckElement, DeckImage, DeckShape, DeckSpec, DeckTable, DeckText, Slide } from '../packages/platform-core/src/contract/deck.js';
import { checkDeckSpec, deckOverlaps } from '../packages/platform-core/src/models/deck/index.js';
import { luminance, textOn } from '../packages/platform-render/src/style.js';
import { SAMPLE_SLIDES } from '../components/chat/gallery/sampleSlides.js';
import { cutSlidesIn, DECK_LOOKS, deckFromSlides, joinSlides, lastSlidesIn, readSlides, slidesDeck, withoutInnerFences } from './slideDeck.js';

/** A picture as far as its size is read: the head of a PNG file. */
const pngOf = (w: number, h: number, type = 'png'): string =>
  `data:image/${type};base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, w >> 8, w & 255, 0, 0, h >> 8, h & 255, 8, 2, 0, 0, 0]).toString('base64')}`;
const PICTURES: Record<string, string> = { aaaaaaaa: pngOf(1600, 900), bbbbbbbb: pngOf(1024, 1024), cccccccc: pngOf(800, 1400), dddddddd: pngOf(960, 720) };
const pictureOf = (id: string): string | undefined => PICTURES[id];

const deckOf = (code: string): DeckSpec => {
  const deck = deckFromSlides(code, pictureOf);
  if (!deck) throw new Error('expected a deck');
  return deck;
};
const ofKind = <K extends DeckElement['kind']>(slide: Slide, kind: K) => slide.elements.filter((e): e is Extract<DeckElement, { kind: K }> => e.kind === kind);
const texts = (slide: Slide): DeckText[] => ofKind(slide, 'text');
const wordsOf = (el: DeckElement): string => {
  if (el.kind === 'text') return el.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n');
  if (el.kind === 'table') return el.rows.map((r) => r.cells.map((c) => c.runs.map((x) => x.text).join('')).join(' ')).join('\n');
  if (el.kind === 'chart') return [el.title ?? '', ...el.categories, ...el.series.map((s) => s.name)].join('\n');
  return '';
};
const allWords = (deck: DeckSpec): string => deck.slides.flatMap((s) => s.elements.map(wordsOf)).join('\n');
const titleOf = (slide: Slide): string => wordsOf(texts(slide).find((t) => t.role === 'title') ?? texts(slide)[0]);

const LONG = 'A plan for the second season that fits the money we have, the people we can still hire and the rooms that are free before the end of the summer';
const POINT = 'Ask the printers for a second quote before Friday, with and without the fold-out map';
const bullets = (n: number, text = POINT): string => Array.from({ length: n }, (_, i) => `- ${text} number${i + 1}`).join('\n');
const table = (rows: number, cols: number): string =>
  [
    `| ${Array.from({ length: cols }, (_, c) => `Head${c + 1}`).join(' | ')} |`,
    `|${' --- |'.repeat(cols)}`,
    ...Array.from({ length: rows }, (_, r) => `| ${Array.from({ length: cols }, (_, c) => `r${r + 1}c${c + 1}`).join(' | ')} |`)
  ].join('\n');

/** One of everything, and too much of everything. */
const DECKS: Record<string, string> = {
  sample: SAMPLE_SLIDES,
  'long titles': `# ${LONG}\n${LONG}\n---\n## ${LONG}\n- One\n---\n# ${LONG}\n---\n## ${LONG} ${LONG}\nstat: 1 | one\nstat: 2 | two`,
  'twelve points': `# Cover\n---\n## Twelve\n${bullets(12)}`,
  'forty points on the first slide': `## All of it\n${bullets(40)}`,
  'one endless paragraph': `# Cover\n---\n## Words\n${`${LONG}. `.repeat(30)}`,
  'wide and long tables': `# Cover\n---\n## Wide\n${table(4, 14)}\n---\n## Long\n${table(33, 3)}\n- ${POINT}\n- ${POINT}\n---\n## Five\n${table(8, 5)}\n- ${POINT}`,
  'a table of long cells': `# Cover\n---\n## Cells\n| Who | What |\n|---|---|\n${`| ${LONG} | ${LONG} |\n`.repeat(7)}`,
  'six columns': `# Cover\n---\n## Six\nWhat they share\n${[1, 2, 3, 4, 5, 6].map((n) => `### Column ${n}\n${bullets(2, 'A point')}`).join('\n')}`,
  'columns too full to share a slide': `# Cover\n---\n## Two\n### First\n${bullets(9)}\n### Second\n${bullets(3)}`,
  'six numbers': `# Cover\n---\n## Six\n${[1, 2, 3, 4, 5, 6].map((n) => `stat: $${n},000,000 | ${POINT}`).join('\n')}\n${bullets(5)}`,
  'everything on one slide': `# Cover\n---\n## All\nstat: 4 | parts\n> A quote\n| a | b |\n|---|---|\n| 1 | 2 |\n### Left\n- l\n### Right\n- r\n- A last point\nSource: the notebook`,
  'a chart with many points beside it': `# Cover\n---\n## Chart\nchart: bar\n| w | n |\n|---|---|\n| a | 1 |\n| b | 2 |\n${bullets(9)}`,
  'a long quote': `# Cover\n---\n## From the letter\n> ${`${LONG}. `.repeat(12)}\nA friend\nOf a friend`,
  'one number, long and short': `# Cover\n---\nstat: $1,240,000,000 | ${LONG}\n${bullets(2)}\n---\n## ${LONG}\nstat: between twenty and thirty percent | ${LONG}\n${bullets(6)}\n---\nstat: 7`,
  'moments, few and many': `# Cover\n---\n## Two\nwhen: 1901 | ${POINT}\nwhen: 2019 | ${POINT}\n${bullets(2)}\n---\n## Eight\n${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `when: Monday ${n} September | ${LONG}`).join('\n')}`,
  'statements': `# Cover\n---\nstatement: Yes.\n---\n## ${LONG}\nstatement: ${LONG}\n${bullets(3)}\nSource: the notebook\n---\nstatement: ${`${LONG}. `.repeat(9)}`,
  'pictures of every shape': `# ${LONG}\n![a](picture:aaaaaaaa)\n${LONG}\nSource: the archive\n---\n${['aaaaaaaa', 'bbbbbbbb', 'cccccccc', 'dddddddd'].flatMap((id) => [`# ${LONG}\n![b](picture:${id})\n${LONG}`, `![c](picture:${id})`, `## ${LONG}\n![d](picture:${id})\n${bullets(3)}\nSource: the archive`, `## Alone\n![e](picture:${id})`, `## With a chart\n![f](picture:${id})\nchart: bar\n| a | b |\n|---|---|\n| x | 1 |\n${bullets(9)}`]).join('\n---\n')}`,
  'other scripts': `theme: Journal\n# 春学期のまとめ\n三年二組\n---\n## 学んだこと\n${'- 物語の構成は、始まり、中、終わりの三つに分かれるので、順番に読むとわかりやすい\n'.repeat(9)}---\n## తెలుగు\n- మొదటి సీజన్ విజయవంతం\n---\n## عربي\n- الموسم الأول`
};

describe('every deck can be exported', () => {
  for (const [name, code] of Object.entries(DECKS)) {
    for (const size of ['16:9', '4:3']) {
      it(`${name}, ${size}: valid, nothing on top of anything, nothing off the slide`, () => {
        const deck = deckOf(`size: ${size}\n${code}`);
        expect(deck.size).toBe(size);
        const checked = checkDeckSpec(deck);
        expect(checked.ok ? [] : checked.errors).toEqual([]);
        expect(deckOverlaps(deck)).toEqual([]);
        for (const slide of deck.slides) {
          for (const { rect: [x, y, w, h] } of slide.elements) {
            expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
            expect(Math.max(x + w, y + h)).toBeLessThanOrEqual(1 + 1e-9);
          }
          // Small print is the source and the slide's number; words are never smaller than can be read.
          for (const t of texts(slide)) expect(t.fontSize).toBeGreaterThanOrEqual(t.role === 'caption' ? 8 : 12);
        }
      });
    }
  }

  it('no word is lost, however much a slide holds', () => {
    for (const [name, code] of Object.entries(DECKS)) {
      const shown = allWords(deckOf(code)).replace(/\s+/g, '');
      // Without the marks of the notation, what was written is what is shown.
      const written = readSlides(code).slides.flatMap((s) => [s.title, ...s.items.map((i) => i.text), ...s.columns.flatMap((c) => [c.head, ...c.items.map((i) => i.text)]), ...s.quote, ...s.stats.flatMap((x) => [x.value, x.label]), ...s.times.flatMap((x) => [x.when, x.what]), s.statement, s.source, ...(s.chart ? [] : s.table.flat())]);
      for (const word of written.flatMap((t) => t.split(/\s+/))) expect(shown, name).toContain(word);
    }
  });

  it('more slides than a file may hold are left out, not refused', () => {
    const many = (n: number) => slidesDeck(Array.from({ length: n }, (_, i) => `## Slide ${i + 1}\n- One`).join('\n---\n'))!;
    const { deck, leftOut } = many(80);
    expect(deck.slides).toHaveLength(60);
    expect(checkDeckSpec(deck).ok).toBe(true);
    expect(leftOut).toBe(20);
    expect(many(60).leftOut).toBe(0);
    // Slides that became more than one push the last ones out too.
    expect(slidesDeck(`## All\n${bullets(40)}\n---\n${Array.from({ length: 59 }, () => '## One\n- One').join('\n---\n')}`)!.leftOut).toBeGreaterThan(0);
  });
});

describe('looks', () => {
  const contrast = (a: string, b: string): number => {
    const [hi, lo] = [luminance(a.slice(1)), luminance(b.slice(1))].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  /** The renderer's muted ink: 65% text on the paper. */
  const muted = (text: string, bg: string): string =>
    `#${[1, 3, 5].map((i) => Math.round(parseInt(text.slice(i, i + 2), 16) * 0.65 + parseInt(bg.slice(i, i + 2), 16) * 0.35).toString(16).padStart(2, '0')).join('')}`;

  for (const look of DECK_LOOKS) {
    it(`${look.name}: every ink can be read, and its deck is valid`, () => {
      expect(contrast(look.text, look.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(look.text, look.tint)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(muted(look.text, look.bg), look.bg)).toBeGreaterThanOrEqual(4.5);
      // Captions of a section stand on the tint.
      expect(contrast(muted(look.text, look.bg), look.tint)).toBeGreaterThanOrEqual(4.5);
      // A table's heads and a statement are written on the accent.
      expect(contrast(`#${textOn(look.accent.slice(1))}`, look.accent)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(look.accent, look.bg)).toBeGreaterThanOrEqual(3);

      const deck = deckOf(SAMPLE_SLIDES.replace('Editorial', look.name));
      expect(deck.theme).toEqual({ preset: 'light', background: look.bg, text: look.text, accent: look.accent });
      expect(checkDeckSpec(deck).ok).toBe(true);
      // The cover's title stands clear of what is drawn beside it.
      const cover = deck.slides[0];
      for (const t of texts(cover)) {
        for (const s of ofKind(cover, 'shape')) {
          const apart = t.rect[0] + t.rect[2] <= s.rect[0] || s.rect[0] + s.rect[2] <= t.rect[0] || t.rect[1] + t.rect[3] <= s.rect[1] || s.rect[1] + s.rect[3] <= t.rect[1];
          expect(apart, `${look.name}: ${wordsOf(t)}`).toBe(true);
        }
      }
    });
  }

  it('no theme line, or one nobody knows, gives the first look; a decorated name is understood', () => {
    expect(deckOf('# Hello').theme.accent).toBe(DECK_LOOKS[0].accent);
    expect(deckOf('theme: Rainbow\n# Hello').theme.accent).toBe(DECK_LOOKS[0].accent);
    expect(readSlides('theme: **Midnight**\n# Hello').look.name).toBe('Midnight');
    expect(readSlides('---\ntheme: terminal\nsize: 4:3\n---\n# Hello')).toMatchObject({ look: { name: 'Terminal' }, size: '4:3', slides: [{ title: 'Hello' }] });
  });
});

describe('covers', () => {
  const drawnOn = (slide: Slide) => ofKind(slide, 'shape').map((e) => [e.rect, e.fill, e.shape]);

  it('the two dark looks do not open alike: Midnight has a planet with an arc of light and stars', () => {
    const cover = (name: string) => ofKind(deckOf(`theme: ${name}\n# How to photograph nothing\n---\n## T\n- One`).slides[0], 'shape');
    const night = cover('Midnight').filter((e) => e.shape === 'ellipse');
    const [halo, light] = night;
    expect(halo.rect[2] * 720).toBeCloseTo(halo.rect[3] * 405, 6);
    expect(light.fill).toBe('#F4B400');
    // The disc over the light leaves an arc at its upper right, and stands low in the frame.
    const disc = night[3].rect;
    expect(disc[0]).toBeLessThan(light.rect[0]);
    expect(disc[1]).toBeGreaterThan(light.rect[1]);
    expect(light.rect[1] + light.rect[3]).toBeGreaterThan(0.9);
    expect(night.filter((e) => e.rect[2] < 0.02)).toHaveLength(7);
    expect(cover('Terminal').every((e) => e.shape === 'rect')).toBe(true);
  });

  it('the end is drawn like the cover; a part in between is not', () => {
    for (const look of DECK_LOOKS) {
      const { slides } = deckOf(`theme: ${look.name}\n# One\n---\n# Two\n---\n# One`);
      expect(drawnOn(slides[2]), look.name).toEqual(drawnOn(slides[0]));
      expect(drawnOn(slides[1])[0]).toEqual([[0, 0, 1, 1], look.tint, 'rect']);
    }
  });
});

describe('layout', () => {
  it('the sample: a cover, a statement, one number, points, a chart, moments, columns, numbers, a quote and an end', () => {
    const deck = deckOf(SAMPLE_SLIDES);
    expect(deck.title).toBe('Season one in review');
    expect(deck.slides.map((s) => s.layout)).toEqual(['title', 'section', 'content', 'content', 'two-col', 'content', 'two-col', 'content', 'section', 'end']);
    expect(deck.slides[3].notes).toBe('Thank the front-of-house team here. Mention that the waiting list was unplanned.');
    const chart = ofKind(deck.slides[4], 'chart')[0] as DeckChart;
    expect(chart).toMatchObject({ chart: 'bar', title: 'Sign-ups', categories: ['Week 1', 'Week 2', 'Week 3', 'Week 4'], series: [{ name: 'Sign-ups', values: [38, 61, 122, 91] }] });
    expect(allWords(deck)).toContain('Source: sign-up sheet, sample figures');
  });

  it('points have space between them, single lines and titles none', () => {
    const points = deckOf(SAMPLE_SLIDES).slides[3];
    const body = texts(points).find((t) => t.role === 'body')!;
    expect(body.spaceAfter).toBe(Math.round(body.fontSize! * 0.4));
    expect(texts(points).filter((t) => t.role !== 'body').every((t) => t.spaceAfter === undefined)).toBe(true);
  });

  it('panels are as tall as their words need, not the whole slide', () => {
    const [, columns, numbers] = deckOf('# C\n---\n## Two\n### A\n- One\n### B\n- Two\n---\n## Numbers\nstat: 4 | parts\nstat: 9 | lives').slides;
    const panels = (s: Slide): DeckShape[] => ofKind(s, 'shape').filter((e) => e.rect[3] > 0.05);
    expect(panels(columns).map((p) => p.rect[3])).toEqual([0.36, 0.36]);
    for (const p of panels(numbers)) expect(p.rect[3]).toBeLessThan(0.4);
    // Every text of a panel stands inside it.
    for (const slide of [columns, numbers]) {
      const [x0, y0, , h] = panels(slide)[0].rect;
      const inside = texts(slide).filter((t) => t.role !== 'caption' && t.rect[0] >= x0 && t.rect[1] >= y0);
      expect(inside.length).toBeGreaterThan(0);
      for (const t of inside) expect(t.rect[1] + t.rect[3]).toBeLessThanOrEqual(y0 + h + 1e-9);
    }
  });

  it('twelve long points become numbered slides of the same length, with the notes on the first', () => {
    const slides = deckOf(`# C\n---\n## Twelve\n${bullets(12)}\nNote: Slowly.`).slides.slice(1);
    expect(slides.map(titleOf)).toEqual(slides.map((_, i) => `Twelve (${i + 1}/${slides.length})`));
    const counts = slides.map((s) => texts(s).find((t) => t.role === 'body')!.paragraphs.length);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(12);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    expect(slides.map((s) => s.notes)).toEqual(['Slowly.', ...slides.slice(1).map(() => undefined)]);
  });

  it('a long table goes on with its heads; a very wide one with its first column', () => {
    const long = deckOf(`# C\n---\n## Long\n${table(33, 3)}`).slides.slice(1).map((s) => ofKind(s, 'table')[0] as DeckTable);
    expect(long.length).toBeGreaterThan(1);
    for (const t of long) expect(t.rows[0].cells.map((c) => c.runs[0].text)).toEqual(['Head1', 'Head2', 'Head3']);
    expect(long.flatMap((t) => t.rows.slice(1))).toHaveLength(33);
    const wide = deckOf(`# C\n---\n## Wide\n${table(3, 14)}`).slides.slice(1).map((s) => ofKind(s, 'table')[0] as DeckTable);
    expect(wide.length).toBeGreaterThan(1);
    for (const t of wide) expect(t.rows.map((r) => r.cells[0].runs[0].text)).toEqual(['Head1', 'r1c1', 'r2c1', 'r3c1']);
  });

  it('a quote has its slide title above it and the person under it', () => {
    const [, bare, titled] = deckOf('# C\n---\n> I stayed.\nA guest\n---\n## What people said\n> I stayed.').slides;
    expect(texts(bare).map((t) => [t.role, wordsOf(t)])).toEqual([['subtitle', '“'], ['quote', 'I stayed.'], ['body', 'A guest']]);
    expect(texts(titled).map((t) => [t.role, wordsOf(t)])).toEqual([['title', 'What people said'], ['subtitle', '“'], ['quote', 'I stayed.']]);
  });

  it('a paragraph longer than a slide goes on on the next, letter for letter', () => {
    const text = '物語の構成は、始まり、中、終わりの三つに分かれる。'.repeat(40);
    const slides = deckOf(`# C\n---\n## 学んだこと\n${text}`).slides.slice(1);
    expect(slides.length).toBeGreaterThan(1);
    expect(slides.map((s) => wordsOf(texts(s).find((t) => t.role === 'body')!)).join('')).toBe(text);
  });

  it('a slide with too much for its block puts the points on the next one', () => {
    const slides = deckOf(DECKS['a chart with many points beside it']).slides.slice(1);
    expect(ofKind(slides[0], 'chart')).toHaveLength(1);
    expect(slides.slice(1).flatMap((s) => ofKind(s, 'chart'))).toEqual([]);
    expect(slides.length).toBeGreaterThan(1);
  });
});

describe('slides with one big thing', () => {
  const second = (code: string): Slide => deckOf(`theme: Midnight\n# C\n---\n${code}\n---\n# End`).slides[1];
  const accent = '#F4B400';

  it('a statement fills the slide with the accent colour, in words that can be read on it', () => {
    const slide = second('statement: The room was **too small**.\nNobody minded.\nSource: the diary\nNote: Wait.');
    expect(ofKind(slide, 'shape')).toEqual([expect.objectContaining({ rect: [0, 0, 1, 1], fill: accent })]);
    expect(texts(slide).map(wordsOf)).toEqual(['The room was too small.', 'Nobody minded.', 'Source: the diary']);
    expect(texts(slide).every((t) => t.color === `#${textOn(accent.slice(1))}`)).toBe(true);
    // A few words are as large as a poster's.
    expect(texts(slide)[0].fontSize).toBe(88);
    expect(slide.notes).toBe('Wait.');
  });

  it('one number alone takes half of the slide; beside another it is a panel', () => {
    const [value, meaning] = texts(second('stat: 312 | people said yes'));
    expect(value.color).toBe(accent);
    expect(value.fontSize).toBeGreaterThan(140);
    expect(wordsOf(meaning)).toBe('people said yes');
    expect(texts(second('stat: 312 | yes\nstat: 9 | no')).every((t) => t.fontSize! <= 72 && !t.color)).toBe(true);
  });

  it('a number is never broken: fewer stand side by side when one of them is long', () => {
    const slides = deckOf('# C\n---\n## Big\nstat: $1,234,567,890 | raised\nstat: 100% | sure\nstat: 12,000,000+ | people\nstat: 12 million | views').slides.slice(1);
    expect(slides.map((s) => texts(s).filter((t) => t.role === 'title').slice(1).map(wordsOf))).toEqual([['$1,234,567,890', '100%'], ['12,000,000+', '12 million']]);
    // Alone it gets smaller than numbers are, and stays whole.
    const [long] = texts(deckOf('# C\n---\nstat: Donaudampfschifffahrtsgesellschaft').slides[1]);
    expect(long.fontSize! * 18).toBeLessThan(long.rect[2] * 720);
    // One of two words may stand on two lines.
    expect(deckOf('# C\n---\n## Four\nstat: 55 million | a\nstat: 6.5 billion | b\nstat: 42 | c\nstat: 9 | d').slides).toHaveLength(2);
  });

  it('a large title is set smaller before one of its words is broken', () => {
    for (const look of DECK_LOOKS) {
      const title = texts(deckOf(`theme: ${look.name}\n# Internationalisation costs nothing\n---\n## T\n- One`).slides[0])[0];
      // In Inter Bold, a wide face, that word is 9.5 times as long as the letters are high.
      expect(9.5 * title.fontSize!, look.name).toBeLessThan(title.rect[2] * 720);
    }
  });

  it('moments stand from left to right on one line, each word under its own date', () => {
    const slide = second('## So far\nwhen: 1901 | First sketches\nwhen: 1968 | Light traps\nwhen: 2019 | Genes');
    expect(ofKind(slide, 'shape').filter((e) => e.shape === 'ellipse')).toHaveLength(3);
    const at = (word: string) => texts(slide).find((t) => wordsOf(t) === word)!.rect;
    for (const [when, what] of [['1901', 'First sketches'], ['1968', 'Light traps'], ['2019', 'Genes']]) {
      expect(at(what)[0]).toBeCloseTo(at(when)[0], 9);
      expect(at(what)[1]).toBeGreaterThan(at(when)[1] + at(when)[3]);
    }
    expect(at('1901')[0]).toBeLessThan(at('1968')[0]);
    expect(at('1968')[0]).toBeLessThan(at('2019')[0]);
    // An invitation is not a timeline.
    expect(texts(second('## Come\nWhen: Friday at six\nWhere: the old hall')).map(wordsOf)).toContain('When: Friday at six\nWhere: the old hall');
  });

  it('more than five moments go on on the next slide', () => {
    const slides = deckOf(`# C\n---\n## Long\n${[1, 2, 3, 4, 5, 6, 7].map((n) => `when: 190${n} | It went on`).join('\n')}`).slides.slice(1);
    expect(slides.map((s) => ofKind(s, 'shape').filter((e) => e.shape === 'ellipse').length)).toEqual([4, 3]);
  });
});

describe('pictures of the chat', () => {
  const second = (code: string): Slide => deckOf(`# C\n---\n${code}`).slides[1];
  const pictureIn = (slide: Slide): DeckImage => ofKind(slide, 'image')[0];
  /** Its place, as wide and tall as the picture is: nothing is cut off, nothing stays empty. */
  const shapeOf = ({ rect: [, , w, h] }: DeckImage): number => (w * 720) / (h * 405);

  it('under # a wide one fills the slide, with the words on a panel over it', () => {
    const slide = second('# The night shift\n![Hills at dusk](picture:aaaaaaaa)\nWho works when we sleep');
    expect(pictureIn(slide)).toMatchObject({ rect: [0, 0, 1, 1], fit: 'cover', layer: 'background', alt: 'Hills at dusk', ref: { kind: 'data', dataUri: PICTURES.aaaaaaaa } });
    const panel = ofKind(slide, 'shape')[0].rect;
    for (const t of texts(slide)) {
      expect(t.rect[1]).toBeGreaterThan(panel[1]);
      expect(t.rect[0] + t.rect[2]).toBeLessThan(panel[0] + panel[2]);
    }
  });

  it('under # a square or tall one takes the right side; alone it is the whole slide', () => {
    expect(pictureIn(second('# Look\n![x](picture:bbbbbbbb)')).rect).toEqual([0.54, 0, 0.46, 1]);
    expect(second('![Dusk](picture:aaaaaaaa)').elements).toEqual([expect.objectContaining({ kind: 'image', rect: [0, 0, 1, 1], fit: 'cover' })]);
  });

  it('under ## it is whole, whatever its shape, and the points stand beside it', () => {
    for (const [id, shape] of [['aaaaaaaa', 16 / 9], ['bbbbbbbb', 1], ['cccccccc', 8 / 14], ['dddddddd', 4 / 3]] as const) {
      const slide = second(`## A dot is a flower\n![x](picture:${id})\n- One\n- Two`);
      expect(pictureIn(slide)).toMatchObject({ fit: 'contain', layer: 'content' });
      expect(shapeOf(pictureIn(slide))).toBeCloseTo(shape, 6);
      const points = texts(slide).find((t) => t.role === 'body')!;
      expect(points.rect[0] + points.rect[2]).toBeLessThan(pictureIn(slide).rect[0]);
    }
  });

  it('a second picture, and one beside a chart, get a slide of their own', () => {
    const two = deckOf('# C\n---\n## Two\n![x](picture:aaaaaaaa) ![y](picture:bbbbbbbb)\n- One').slides.slice(1);
    expect(two.map((s) => ofKind(s, 'image').map((i) => i.alt))).toEqual([['x'], ['y']]);
    const chart = deckOf('# C\n---\n## Both\n![x](picture:aaaaaaaa)\nchart: bar\n| a | b |\n|---|---|\n| q | 1 |').slides.slice(1);
    expect(chart.map((s) => s.elements.filter((e) => e.kind === 'image' || e.kind === 'chart').map((e) => e.kind))).toEqual([['chart'], ['image']]);
  });

  it('one that is not in the chat, or that the file cannot hold, leaves its description and is counted', () => {
    const found: Record<string, string> = { '11111111': 'https://example.com/a.png', '22222222': 'data:image/svg+xml;base64,AAAA', '33333333': `data:image/png;base64,${'A'.repeat(7_000_000)}`, '44444444': 'data:image/png;base64,bm90IGEgcGljdHVyZQ==' };
    for (const id of ['00000000', ...Object.keys(found)]) {
      const { deck, lost } = slidesDeck(`# C\n---\n## T\n- One\n![A bee on a leaf](picture:${id})`, (x) => found[x])!;
      expect(lost, id).toBe(1);
      expect(allWords(deck)).toContain('A bee on a leaf');
      expect(deck.slides.flatMap((s) => ofKind(s, 'image'))).toEqual([]);
    }
    expect(slidesDeck('# C\n![x](picture:aaaaaaaa)', pictureOf)!.lost).toBe(0);
  });

  it('one that says it is another type than it is still goes into the file', () => {
    const deck = deckFromSlides('# C\n---\n![x](picture:12345678)', () => pngOf(1600, 900, 'jpeg'))!;
    expect(pictureIn(deck.slides[1]).ref).toEqual({ kind: 'data', dataUri: PICTURES.aaaaaaaa });
    expect(checkDeckSpec(deck).ok).toBe(true);
  });
});

describe('charts', () => {
  const chartIn = (code: string) => ofKind(deckOf(`# C\n---\n## Chart\n${code}`).slides[1], 'chart')[0];

  it('a missing or written cell is never drawn as a number: the table is shown as it is', () => {
    for (const cell of ['', '[revenue 2025]', 'about 3']) {
      const slide = deckOf(`# C\n---\n## Sales\nchart: bar\n| Q | Sales |\n|---|---|\n| Q1 | 120 |\n| Q2 | ${cell} |`).slides[1];
      expect(ofKind(slide, 'chart')).toEqual([]);
      const rows = (ofKind(slide, 'table')[0] as DeckTable).rows;
      expect(rows).toHaveLength(3);
      expect(wordsOf(ofKind(slide, 'table')[0])).toContain(cell);
    }
    expect(ofKind(deckOf('# C\n---\n## S\nchart: line\n| Q | A | B |\n|---|---|---|\n| Q1 | 1 |').slides[1], 'chart')).toEqual([]);
  });

  it('units: money, percent, thousands beside millions, and a loss', () => {
    expect(chartIn('chart: bar\n| Q | S |\n|---|---|\n| a | $1,240 |\n| b | (300) |')!.series[0].values).toEqual([1240, -300]);
    expect(chartIn('chart: line\n| Q | S |\n|---|---|\n| a | 42% |\n| b | 7.5% |')).toMatchObject({ chart: 'line', series: [{ values: [42, 7.5] }] });
    expect(chartIn('chart: bar\n| Q | S |\n|---|---|\n| a | 900K |\n| b | 1.2M |')!.series[0].values).toEqual([900_000, 1_200_000]);
  });

  it('a decimal comma is a decimal; a number that could be two is left in the table', () => {
    const valuesOf = (...cells: string[]) => chartIn(`chart: bar\n| Q | S |\n|---|---|\n${cells.map((c, i) => `| q${i} | ${c} |`).join('\n')}`)?.series[0].values;
    expect(valuesOf('3,5', '12', '12,4 %', '3,5 €')).toEqual([3.5, 12, 12.4, 3.5]);
    expect(valuesOf('1,240', '980')).toEqual([1240, 980]);
    expect(valuesOf('₹1,20,000', '1 240,5', '1,240.50', '0.125')).toEqual([120_000, 1240.5, 1240.5, 0.125]);
    expect(valuesOf('1.200', '950')).toBeUndefined();
    expect(valuesOf('1.234.567', '950')).toBeUndefined();
  });

  it('the unit every number of a series has goes into its name, unless the heading has it', () => {
    const named = (heading: string, ...cells: string[]) => chartIn(`chart: bar\n| Q | ${heading} |\n|---|---|\n${cells.map((c, i) => `| q${i} | ${c} |`).join('\n')}`)!.series[0].name;
    expect(named('Revenue', '$1.2M', '$3M')).toBe('Revenue ($M)');
    expect(named('Market share', '42%', '30%')).toBe('Market share (%)');
    expect(named('Umsatz', '3,5 €', '4 €')).toBe('Umsatz (€)');
    expect(named('Sales ($K)', '$120', '$240')).toBe('Sales ($K)');
    expect(named('Share in %', '42%', '30%')).toBe('Share in %');
    expect(named('Seats', '240', '312')).toBe('Seats');
    // Mixed ones are written out, so only the money sign is still true.
    expect(named('Revenue', '$900K', '$1.2M')).toBe('Revenue ($)');
    expect(named('Rate', '42%', '7')).toBe('Rate');
  });

  it('a unit written after every number is read, and named with the series', () => {
    const one = (...cells: string[]) => chartIn(`chart: line\n| Q | Weight |\n|---|---|\n${cells.map((c, i) => `| q${i} | ${c} |`).join('\n')}`)?.series[0];
    expect(one('4 kg', '5.5 kg')).toEqual({ name: 'Weight (kg)', values: [4, 5.5] });
    expect(one('-4 °C', '12 °C')).toEqual({ name: 'Weight (°C)', values: [-4, 12] });
    expect(one('1.5 million', '2 million')).toEqual({ name: 'Weight (M)', values: [1.5, 2] });
    expect(one('$900K', '$1.2 billion')!.values).toEqual([900_000, 1_200_000_000]);
    // Not one unit, or not an exact number.
    for (const cells of [['4 kg', '5 g'], ['4 kg', '5'], ['~4', '~5'], ['120+', '130+']]) expect(one(...cells), cells.join()).toBeUndefined();
  });

  it('a pie holds the parts of one whole; anything else is compared in bars', () => {
    expect(chartIn('chart: donut\n| Q | S |\n|---|---|\n| a | 1 |\n| b | 2 |')!.chart).toBe('pie');
    expect(chartIn('chart: pie\n| Q | S | T |\n|---|---|---|\n| a | 1 | 2 |')!.chart).toBe('bar');
    expect(chartIn('chart: pie\n| Q | S |\n|---|---|\n| a | -1 |')!.chart).toBe('bar');
  });
});

describe('scripts', () => {
  it('Cyrillic letters are given their width: wider than the Latin ones beside them', () => {
    const size = (word: string) => texts(deckOf(`# C\n---\nstat: ${word}`).slides[1])[0].fontSize!;
    expect(size('щщщщщщщщщщщщ')).toBeLessThan(size('nnnnnnnnnnnn') * 0.7);
    expect(size('ДДДДДДДДДДДД')).toBeLessThan(size('DDDDDDDDDDDD'));
    expect(size('дддддддддддд')).toBeLessThan(size('nnnnnnnnnnnn'));
    // Greek and accented capitals, Armenian and Hebrew too.
    for (const wide of ['ΣΣΣΣΣΣΣΣΣΣΣΣ', 'ÜÜÜÜÜÜÜÜÜÜÜÜ', 'մմմմմմմմմմմմ', 'שששששששששששש']) expect(size(wide), wide).toBeLessThan(size('nnnnnnnnnnnn'));
  });

  it('a Japanese mark stays with the letter before it, and the lines are counted that way', () => {
    const size = (text: string) => texts(deckOf(`# C\n---\n> ${text}`).slides[1]).find((t) => t.role === 'quote')!.fontSize!;
    // Where two go together, a line with room for an odd number of letters stays one short, so some of these are smaller.
    const lengths = Array.from({ length: 20 }, (_, i) => 10 + i * 2);
    const total = (pair: string) => lengths.reduce((n, l) => n + size(pair.repeat(l)), 0);
    expect(total('進、')).toBeLessThan(total('進む'));
    // A line of ten squares is a little longer than ten times its height.
    const stat = texts(deckOf('# C\n---\nstat: 一二三四五六七八九十').slides[1])[0];
    expect(stat.fontSize! * 10 * 1.03).toBeLessThanOrEqual(stat.rect[2] * 720);
  });

  it('a deck in Arabic or Hebrew is laid out from the right, one with a few words of it is not', () => {
    const code = (title: string, point: string) => `theme: Civic\n# ${title}\n---\n## ${title}\n- ${point}\nSource: ${title}\n---\n## ${title}\nwhen: 1 | ${title}\nwhen: 2 | ${title}`;
    const plainDeck = deckOf(code('Sun', 'More of it'));
    for (const [title, point] of [['الشمس', 'أكثر من 300 يوم في السنة!'], ['השמש', 'יותר ממנה']]) {
      const deck = deckOf(code(title, point));
      expect(checkDeckSpec(deck).ok).toBe(true);
      expect(deckOverlaps(deck)).toEqual([]);
      const body = texts(deck.slides[1]).find((t) => t.role === 'body')!;
      expect(body.align).toBe('right');
      expect(body.rect[0] + body.rect[2]).toBeCloseTo(0.94 + 4 / 720, 6);
      // Its number stands at the other side too.
      expect(texts(deck.slides[1]).find((t) => wordsOf(t) === '2')).toMatchObject({ align: 'left' });
      const at = (d: DeckSpec) => ofKind(d.slides[2], 'shape').filter((e) => e.shape === 'ellipse').map((e) => e.rect[0]);
      expect(at(deck)[0]).toBeGreaterThan(at(deck)[1]);
      expect(at(plainDeck)[0]).toBeLessThan(at(plainDeck)[1]);
    }
    expect(texts(deckOf(code('Arabic for beginners', 'السلام means peace')).slides[1]).find((t) => t.role === 'body')!.align).toBe('left');
  });
});

describe('what arrives', () => {
  it('nothing, or nothing but notation, is no deck', () => {
    for (const code of ['', '\n\n', 'theme: Midnight', 'theme: Midnight\n---\n---\n']) expect(deckFromSlides(code)).toBeNull();
    expect(deckFromSlides(undefined as unknown as string)).toBeNull();
  });

  it('a block that is still being written is a deck at every letter', () => {
    for (let n = 0; n <= SAMPLE_SLIDES.length; n += 1) {
      const deck = deckFromSlides(SAMPLE_SLIDES.slice(0, n));
      if (!deck) continue;
      const checked = checkDeckSpec(deck);
      if (!checked.ok || deckOverlaps(deck).length) throw new Error(`at ${n}: ${JSON.stringify(checked.ok ? deckOverlaps(deck) : checked.errors)}`);
    }
  });

  it('Windows line ends and old separators read the same', () => {
    expect(deckFromSlides(SAMPLE_SLIDES.replace(/\n/g, '\r\n'))).toEqual(deckFromSlides(SAMPLE_SLIDES));
    expect(deckFromSlides(SAMPLE_SLIDES.replace(/\n/g, '\u2028'))).toEqual(deckFromSlides(SAMPLE_SLIDES));
  });

  it('notes in bold, and a source or a table after them, are read for what they are', () => {
    const [, slide] = readSlides('# C\n---\n## T\n- One\n**Notes:** Say **this**.\nAnd that.\nSource: the diary\n').slides;
    expect(slide).toMatchObject({ notes: ['Say this.', 'And that.', ''].slice(0, slide.notes.length), source: 'Source: the diary' });
    expect(slide.notes.join('\n').trim()).toBe('Say this.\nAnd that.');
  });

  it('marks and links inside a line; a link the file may not hold keeps its words', () => {
    const [, slide] = deckOf('# C\n---\n## T\n- **Bold**, *leaning*, `code`, [a site](https://example.com/a?b=1), [bad](javascript:alert), [odd](https://user@example.com/x)').slides;
    const runs = texts(slide).find((t) => t.role === 'body')!.paragraphs[0].runs;
    expect(runs.filter((r) => r.marks).map((r) => [r.text, r.marks])).toEqual([['Bold', ['b']], ['leaning', ['i']], ['code', ['code']]]);
    expect(runs.filter((r) => r.link)).toEqual([{ text: 'a site', link: { href: 'https://example.com/a?b=1' } }]);
    expect(runs.map((r) => r.text).join('')).toBe('Bold, leaning, code, a site, bad, odd');
  });

  it('both kinds of emphasis at once, underscores, and a <br> that is no code; a name_with_underscores is a name', () => {
    const [, slide] = deckOf('# C\n---\n## T\n- ***Very*** _soft_ snake_case_name one<br>two `<br>`').slides;
    const runs = texts(slide).find((t) => t.role === 'body')!.paragraphs[0].runs;
    expect(runs).toEqual([{ text: 'Very', marks: ['b', 'i'] }, { text: ' ' }, { text: 'soft', marks: ['i'] }, { text: ' snake_case_name one two ' }, { text: '<br>', marks: ['code'] }]);
  });

  it('numbered steps keep their numbers, and do not make a cover of the first slide', () => {
    const body = texts(deckOf('## How to bake\n1. Mix\n2) Bake\n3. Eat').slides[0]).find((t) => t.role === 'body')!;
    expect(body.paragraphs.map((p) => [p.runs[0].text, p.bullet])).toEqual([['1. Mix', undefined], ['2) Bake', undefined], ['3. Eat', undefined]]);
  });

  it('points under a note that came too early are the slide\'s; what a note leads up to stays private', () => {
    const read = (code: string) => readSlides(`# C\n---\n${code}`).slides[1];
    expect(read('## Points\nNote: say this\n- a point\n- b point')).toMatchObject({ notes: ['say this'], items: [{ text: 'a point' }, { text: 'b point' }] });
    for (const code of ['## Thanks\nNote:\n- thank the crew', '## Thanks\nNote: Thank them for:\n- their time', '# Thanks\nNote: Slowly.\n- thank the crew', '## Thanks\n- One\nNote: Slowly.\n- thank the crew']) {
      expect(read(code).items.map((i) => i.text), code).not.toContain('thank the crew');
      expect(read(code).items.map((i) => i.text), code).not.toContain('their time');
    }
  });

  it('a note alone between two lines goes to the slide above it', () => {
    expect(deckOf('# C\nNote: Hello.\n---\nNote: And welcome.\n---\n## T\n- One').slides.map((s) => s.notes)).toEqual(['Hello.\nAnd welcome.', undefined]);
  });

  it('characters a file may not hold are dropped, and a cut never leaves half a letter', () => {
    const deck = deckOf(`# Be\u202Ell\u0007 ${'😀'.repeat(200)}\n---\n## ${'a'.repeat(99)}😀\nchart: bar\n| q | n |\n|---|---|\n| ${'a'.repeat(99)}😀 | 1 |`);
    const checked = checkDeckSpec(deck);
    expect(checked.ok ? [] : checked.errors).toEqual([]);
    expect(allWords(deck)).toContain('Bell');
  });

  it('the last block of a message is the deck', () => {
    expect(lastSlidesIn('Here.\n```slides\n# One\n```\nand\n```slides\n# Two')).toMatchObject({ code: '# Two', closed: false });
    expect(lastSlidesIn('```js\n1\n```')).toBeNull();
  });

  it('a deck is cut when its block was never closed', () => {
    expect(cutSlidesIn('```slides\n# One\n```\nand\n```slides\n# Two')?.code).toBe('# Two');
    expect(cutSlidesIn('```slides\n# One\n---\n## T\n```\nDone.')).toBeNull();
    expect(cutSlidesIn('No slides.')).toBeNull();
  });

  it('the rest of a cut deck takes over at the slide it starts with', () => {
    const cut = 'theme: Midnight\n# A\nsub\n---\n## B\n- one\n---\n## C\n- half a';
    const joined = (rest: string, from = cut) => {
      const { look, slides } = readSlides(joinSlides(from, rest));
      return [look.name, ...slides.map((s) => s.title || s.items[0].text)];
    };
    expect(joined('## C\n- half a point\n---\n# End')).toEqual(['Midnight', 'A', 'B', 'C', 'End']);
    // The next slide instead: the one that was cut stays, without the line that was never finished.
    expect(joined('---\n## D\n- next\n---\n# End')).toEqual(['Midnight', 'A', 'B', 'C', 'D', 'End']);
    expect(readSlides(joinSlides(`${cut} point\n- and h`, '## D\n- next')).slides[2].items.map((i) => i.text)).toEqual(['half a point']);
    // The whole deck again, with its theme or without.
    expect(joined('theme: Swiss\n# New\n---\n## B')).toEqual(['Swiss', 'New', 'B']);
    expect(joined('# A\n---\n## B2')).toEqual(['Midnight', 'A', 'B2']);
    // Cut on its cover.
    expect(joined('# A title\n---\n## B', 'theme: Midnight\n# A ti')).toEqual(['Midnight', 'A title', 'B']);
    expect(readSlides(joinSlides('size: 4:3\ntheme: Midnight\n# A ti', '# A title')).size).toBe('4:3');
    // A line about a theme inside a slide says nothing about the deck.
    expect(joined('## C\nTheme: kindness\n---\n# End')).toEqual(['Midnight', 'A', 'B', 'C', 'End']);
    expect(joinSlides(cut, '')).toBe(cut);
  });

  it('a rest that goes on from the middle of the cut slide belongs to that slide', () => {
    const cut = 'theme: Midnight\n# Plan\n---\n## Costs\n- Rent is the largest part\n- Sal';
    const last = (rest: string, from = cut) => {
      const s = readSlides(joinSlides(from, rest)).slides;
      return [s.length, s[1].title, ...s[1].items.map((i) => i.text)];
    };
    const costs = [2, 'Costs', 'Rent is the largest part', 'Salaries come second', 'Cloud is small'];
    expect(last('- Salaries come second\n- Cloud is small')).toEqual(costs);
    expect(last('aries come second\n- Cloud is small')).toEqual(costs);
    expect(last('## Costs (continued)\n- Salaries come second\n- Cloud is small')).toEqual(costs);
    // The points again, without the title over them.
    expect(last('- Rent is the largest part\n- Salaries come second\n- Cloud is small')).toEqual(costs);
    // A slide without a title that starts after a line is the next one.
    expect(readSlides(joinSlides(cut, '---\nstatement: Go.')).slides.map((s) => s.title || s.statement)).toEqual(['Plan', 'Costs', 'Go.']);
    // Cut inside its title there is nothing to keep, and the title may be finished.
    expect(readSlides(joinSlides('# Plan\n---\n## Cos', '## Costs\n- Rent')).slides.map((s) => s.title)).toEqual(['Plan', 'Costs']);
    expect(readSlides(joinSlides('# Plan\n---\n## Cos', 'ts\n- Rent')).slides.map((s) => s.title)).toEqual(['Plan', 'Costs']);
  });

  it('the rest names its slide in another way, or a slide that only sounds like it', () => {
    const joined = (cut: string, rest: string) => readSlides(joinSlides(`# Plan\n---\n${cut}`, rest)).slides.slice(1).map((s) => [s.title, ...s.items.map((i) => i.text)]);
    const cut = '## Costs\n- Rent\n- Sal';
    expect(joined(cut, '## **costs**\n- Rent\n- Salaries')).toEqual([['**costs**', 'Rent', 'Salaries']]);
    expect(joined(cut, '## Costs, continued\n- Salaries')).toEqual([['Costs', 'Rent', 'Salaries']]);
    expect(joined(cut, '## Costs: contracts\n- Two')).toEqual([['Costs', 'Rent'], ['Costs: contracts', 'Two']]);
    expect(joined(cut, '## Costs next year\n- Less')).toEqual([['Costs', 'Rent'], ['Costs next year', 'Less']]);
    expect(joined(cut, '## Costs next year\n- Rent\n- Salaries')).toEqual([['Costs next year', 'Rent', 'Salaries']]);
    // A full-page title is a whole slide.
    expect(joined('# Part two\n', '---\n## Next\n- One')).toEqual([['Part two'], ['Next', 'One']]);
  });

  it('a chart that was cut inside its table keeps its title, its head and its whole rows', () => {
    const cut = '# Plan\n---\n## Sales\nchart: bar\n| Q | Sales |\n| --- | --- |\n| Q1 | 120 |\n| Q2 | 2';
    for (const rest of ['| Q2 | 240 |\n| Q3 | 300 |', '40 |\n| Q3 | 300 |']) {
      expect(readSlides(joinSlides(cut, rest)).slides[1], rest).toMatchObject({ title: 'Sales', chart: 'bar', table: [['Q', 'Sales'], ['Q1', '120'], ['Q2', '240'], ['Q3', '300']] });
    }
    expect(readSlides(joinSlides(cut.slice(0, cut.lastIndexOf('\n')), '| Q2 | 240 |')).slides[1].table).toEqual([['Q', 'Sales'], ['Q1', '120'], ['Q2', '240']]);
  });

  it('a block of code inside a deck does not end it: its lines stay as code on the slide', () => {
    const lesson = 'Hi.\n```slides\n# Python\n---\n## Loops\n- A loop repeats\n```python\n# count to three\nfor i in range(3):\n    print(i)\n```\n---\n## Next\n- Files\n```\n\nMore?\n```js\nlet a;\n```';
    expect(readSlides(lastSlidesIn(lesson)!.code).slides).toHaveLength(2);
    const clean = withoutInnerFences(lesson);
    const block = lastSlidesIn(clean)!;
    expect(block.closed).toBe(true);
    const { slides } = readSlides(block.code);
    expect(slides.map((s) => s.title)).toEqual(['Python', 'Loops', 'Next']);
    expect(slides[1].items.map((i) => i.text)).toEqual(['A loop repeats', '`# count to three`', '`for i in range(3):`', '`    print(i)`']);
    expect(clean.slice(block.end)).toBe('\n\nMore?\n```js\nlet a;\n```');
    expect(texts(deckOf(block.code).slides[1]).at(-2)!.paragraphs.at(-1)!.runs).toEqual([{ text: '    print(i)', marks: ['code'] }]);
  });

  it('code that never ended stops at the next slide, one fence may close both, and a text without such a deck stays the same', () => {
    expect(withoutInnerFences('```slides\n## A\n```python\nx = 1\n---\n## B\n- b\n```\nBye.')).toBe('```slides\n## A\n`x = 1`\n---\n## B\n- b\n```\nBye.');
    expect(withoutInnerFences('```slides\n## A\n```python\nx = 1\n```\n\nBye.')).toBe('```slides\n## A\n`x = 1`\n```\n\nBye.');
    // A deck that goes on behind its code, and was cut there, is still a deck that was cut.
    expect(cutSlidesIn(withoutInnerFences('```slides\n## A\n```python\nx = 1\n```\n- and th'))?.code).toBe('## A\n`x = 1`\n- and th');
    for (const text of ['', 'Words.', '```slides\n# A\n```\n', '````md\n```slides\n```js\n1\n```\n````', '```python\nx = 1\n```', '```slides\n# A\n- cut he']) expect(withoutInnerFences(text)).toBe(text);
    const long = `\`\`\`slides\n${'```python\nx\n'.repeat(60_000)}${'`'.repeat(200_000)}`;
    const from = performance.now();
    withoutInnerFences(long);
    expect(performance.now() - from).toBeLessThan(1000);
  });

  it('code without a language, with a --- line or a ` in it, is still code of its slide', () => {
    const slidesOf = (code: string) => readSlides(lastSlidesIn(withoutInnerFences(code))!.code).slides.map((s) => [s.title, ...s.items.map((i) => i.text)]);
    expect(slidesOf('```slides\n## A\n```\nprint(1)\n```\n---\n## B\n- b\n```\nBye.')).toEqual([['A', '`print(1)`'], ['B', 'b']]);
    expect(slidesOf('```slides\n## Pod\n```yaml\n---\nkind: Pod\n```\n---\n## B\n- b\n```\nBye.')).toEqual([['Pod', '`---`', '`kind: Pod`'], ['B', 'b']]);
    const shell = slidesOf('```slides\n## Shell\n```bash\n# run `ls` first\necho hi\n```\n---\n## B\n```');
    expect(shell).toEqual([['Shell', '`` # run `ls` first ``', '`echo hi`'], ['B']]);
    expect(texts(deckOf('# C\n---\n## Shell\n`` # run `ls` first ``').slides[1]).at(-2)!.paragraphs[0].runs).toEqual([{ text: '# run `ls` first', marks: ['code'] }]);
    // The bare line that ends a deck still ends it, with a block of code after it too.
    const after = '```slides\n# A\n---\n## B\n- b\n```\nRun it:\n```\nnpm start\n```\n';
    expect(withoutInnerFences(after)).toBe(after);
    const long = `\`\`\`slides\n${'~'.repeat(200_000)}\``;
    const from = performance.now();
    withoutInnerFences(long);
    expect(performance.now() - from).toBeLessThan(1000);
  });

  it('each table of a slide gets a slide of its own, under its own heading', () => {
    const price = (n: number) => `| Item | Price |\n|---|---|\n| Seats | ${n} |`;
    const read = (code: string) => readSlides(`# C\n---\n${code}`).slides.slice(1).map((s) => [s.title, s.chart, s.table.at(-1), s.items.map((i) => i.text), s.columns.length]);
    expect(read(`## Plans\nTwo of them\n### Basic\n${price(5)}\n### Pro\n${price(50)}\n- With support`)).toEqual([
      ['Plans: Basic', null, ['Seats', '5'], ['Two of them'], 0],
      ['Plans: Pro', null, ['Seats', '50'], ['With support'], 0]
    ]);
    expect(read(`## Prices\nBefore\n${price(5)}\n\nAfter\nchart: bar\n${price(50)}`)).toEqual([
      ['Prices', null, ['Seats', '5'], ['Before'], 0],
      ['Prices', 'bar', ['Seats', '50'], ['After'], 0]
    ]);
    // The name of a table may stand a line above it; what is said about the one before stays there.
    expect(read(`## Prices\n**Before**\n\n${price(5)}\n\n**After**\n\n${price(50)}`).map((s) => s[3])).toEqual([['**Before**'], ['**After**']]);
    expect(read(`## Prices\n${price(5)}\n\nA good start.\n\n${price(50)}`).map((s) => s[3])).toEqual([['A good start.'], []]);
    expect(read(`## Plans\n### Basic\n${price(5)}\n### Pro\n- For teams\n\n${price(50)}`).map((s) => [s[0], s[3]])).toEqual([['Plans: Basic', []], ['Plans: Pro', ['For teams']]]);
    // Columns before the first table have a slide too, and a line of dashes above a total starts no table.
    expect(read(`## Plans\n### A\n- one\n### B\n- two\n### Basic\n${price(5)}\n### Pro\n${price(50)}`).map((s) => [s[0], s[4]])).toEqual([['Plans', 2], ['Plans: Basic', 0], ['Plans: Pro', 0]]);
    expect(read(`## Sum\n${price(5)}\n| Desks | 7 |\n|---|---|\n| Total | 12 |`)).toEqual([['Sum', null, ['Total', '12'], [], 0]]);
    // One table stays where it is, with an empty line inside it too.
    expect(read(`## Plans\n### Basic\n| Item | Price |\n|---|---|\n\n| Seats | 5 |`)).toEqual([['Plans', null, ['Seats', '5'], [], 1]]);
  });

  it('the wide colon of a Chinese or Japanese keyboard is a colon', () => {
    const { look, slides } = readSlides('theme：Midnight\n# 蜜蜂\n---\n## 数字\nstat：42 | 只\nSource：日记\nNote：慢慢说');
    expect(look.name).toBe('Midnight');
    expect(slides[1]).toMatchObject({ stats: [{ value: '42', label: '只' }], source: 'Source:日记', notes: ['慢慢说'], items: [] });
  });

  it('an address with brackets in it, or a title behind it, is one link', () => {
    const [, slide] = deckOf('# C\n---\n## T\n- [Mercury](https://en.wikipedia.org/wiki/Mercury_(planet)), [T](https://a.com/x "A title") ([b](https://b.com))').slides;
    const runs = texts(slide).find((t) => t.role === 'body')!.paragraphs[0].runs;
    expect(runs.filter((r) => r.link).map((r) => [r.text, r.link!.href])).toEqual([['Mercury', 'https://en.wikipedia.org/wiki/Mercury_(planet)'], ['T', 'https://a.com/x'], ['b', 'https://b.com']]);
    expect(runs.map((r) => r.text).join('')).toBe('Mercury, T (b)');
  });
});
