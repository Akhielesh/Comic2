// @vitest-environment node
//
// The layout engine of a deck: whatever is written, nothing overlaps or leaves the slide, no word is lost, words stay
// large enough to read, and the words a person edits are the story's own.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  LOOK_IDS,
  SLIDE_KINDS,
  axisOf,
  chartMarks,
  kindOf,
  layoutStory,
  numberFormatCode,
  numberShape,
  readField,
  sceneOverlaps,
  storyFromDeck,
  textWidth,
  wrapText,
  writeNumber,
  type DeckSpec,
  type DeckStory,
  type LookId,
  type SceneChart,
  type SceneItem,
  type StorySlide,
} from './index.js';

const deck = (slides: Omit<StorySlide, 'id'>[], over: Partial<DeckStory> = {}): DeckStory => ({ v: 1, title: 'A deck', size: '16:9', look: 'studio', slides: slides.map((s, i) => ({ id: `s${i + 1}`, ...s })), ...over });

const clashes = (story: DeckStory): string[] => {
  const d = layoutStory(story);
  return d.scenes.reduce((all, s) => all.concat(sceneOverlaps(s, d.width, d.height).map((o) => `${s.id} (${s.kind}): ${o.a} and ${o.b}`)), [] as string[]);
};
const wordsIn = (item: SceneItem): string[] =>
  item.kind === 'text' ? [item.text]
    : item.kind === 'table' ? item.rows.reduce((a, r) => a.concat(r.map((c) => c.text)), [] as string[])
      : item.kind === 'chart' ? item.labels.concat(item.series.map((s) => s.name)) : [];
/** Letters and figures only: the layout may break a line or a very long word, and it may not lose any of it. */
const letters = (text: string): string => text.replace(/[^\p{L}\p{N}]/gu, '');
const shown = (story: DeckStory): string => letters(layoutStory(story).scenes.map((s) => s.items.map((i) => wordsIn(i).join('')).join('')).join(''));

const LONG = 'The regional transport authority postponed the consultation on interoperability requirements because the procurement department had not answered. ';

// A small generator with a fixed seed, so a failure can be run again.
const maker = (seed: number) => {
  let x = seed;
  const next = (): number => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return x / 2147483648;
  };
  const upTo = (n: number): number => Math.floor(next() * (n + 1));
  const WORDS = ['ice', 'harbour', 'interoperability', 'we', 'measured', 'the', 'Donaudampfschifffahrtsgesellschaftskapitän', 'cost', '38%', 'north', 'of', 'réseau', 'and', 'slowly', '東京都交通局', 'محطة'];
  let unique = 0;
  const words = (n: number): string => Array.from({ length: Math.max(1, n) }, () => WORDS[upTo(WORDS.length - 1)]).join(' ') + ` w${++unique}`;
  const list = <T,>(n: number, make: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => make(i));
  const slide = (id: string): StorySlide => {
    const s: StorySlide = { id, title: words(1 + upTo(16)) };
    if (upTo(1)) s.say = words(upTo(50));
    if (upTo(2) === 0) s.points = list(1 + upTo(11), () => ({ text: words(1 + upTo(24)), ...(upTo(2) === 0 ? { detail: words(upTo(40)) } : {}) }));
    if (upTo(3) === 0) s.figures = list(1 + upTo(3), () => ({ value: words(upTo(2)).slice(0, 24), label: words(upTo(8)), ...(upTo(1) ? { note: words(upTo(8)) } : {}) }));
    if (upTo(3) === 0) s.sides = list(1 + upTo(3), () => ({ name: words(1 + upTo(5)), points: list(upTo(8), () => words(1 + upTo(16))) }));
    if (upTo(3) === 0) s.steps = list(1 + upTo(11), (i) => ({ name: words(1 + upTo(6)), ...(upTo(1) ? { detail: words(upTo(30)) } : {}), ...(upTo(1) ? { when: `${1900 + i}` } : {}) }));
    if (upTo(4) === 0) s.table = { head: list(1 + upTo(7), () => words(upTo(2))), rows: list(upTo(24), () => list(1 + upTo(7), () => words(upTo(5)))) };
    if (upTo(4) === 0) s.quote = { text: words(4 + upTo(60)), ...(upTo(1) ? { who: words(upTo(6)) } : {}) };
    if (upTo(4) === 0) {
      const n = 1 + upTo(23);
      s.chart = { type: (['bar', 'line', 'share'] as const)[upTo(2)], labels: list(n, (i) => `${words(upTo(2))} ${i}`), series: list(1 + upTo(5), () => ({ name: words(upTo(2)), values: list(n, () => Math.round(next() * 1e7) / 100) })), stacked: upTo(1) === 1, reading: words(upTo(20)) };
    }
    if (upTo(3) === 0) s.picture = { alt: 'A picture', url: 'https://example.com/a.jpg', credit: words(upTo(10)), ...(upTo(1) ? { full: true } : {}) };
    if (upTo(2) === 0) s.sources = list(1 + upTo(2), () => ({ name: words(1 + upTo(12)), url: 'https://example.com' }));
    if (upTo(3) === 0) s.kind = SLIDE_KINDS[upTo(SLIDE_KINDS.length - 1)];
    return s;
  };
  return { slide, look: (): LookId => LOOK_IDS[upTo(LOOK_IDS.length - 1)], size: () => (upTo(1) ? '16:9' as const : '4:3' as const), many: () => 1 + upTo(5) };
};

describe('nothing overlaps, whatever is written', () => {
  it.each([...LOOK_IDS])('in the look %s and both sizes, for a slide of each kind with far too many words', (look) => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => i);
    const slides: Omit<StorySlide, 'id'>[] = [
      { title: LONG, say: LONG.repeat(3) },
      { title: LONG, points: many(12).map(() => ({ text: LONG, detail: LONG })) },
      { title: LONG, figures: many(4).map(() => ({ value: '1,234,567,890 kWh', label: LONG.slice(0, 118), note: LONG.slice(0, 118) })) },
      { title: LONG, sides: many(4).map(() => ({ name: LONG.slice(0, 98), points: many(8).map(() => LONG) })) },
      { title: LONG, steps: many(12).map((i) => ({ name: LONG.slice(0, 98), when: `January ${2000 + i}`, detail: LONG.repeat(2) })) },
      { title: LONG, table: { head: many(8).map(() => 'Interoperability'), rows: many(40).map(() => many(8).map(() => LONG.slice(0, 80))) } },
      { title: LONG, quote: { text: LONG.repeat(3), who: LONG.slice(0, 118) } },
      { title: 'Thanks', kind: 'closing', say: LONG.repeat(4) },
    ];
    for (const size of ['16:9', '4:3'] as const) expect(clashes(deck(slides, { look, size })), `${look} ${size}`).toEqual([]);
  });

  it.each([1, 31, 61, 91])('in the thirty decks put together at random from number %i on, and no word of them is lost', (first) => {
    for (let seed = first; seed < first + 30; seed++) {
      const m = maker(seed * 7919);
      const story: DeckStory = { v: 1, title: 'A deck', size: m.size(), look: m.look(), slides: Array.from({ length: m.many() }, (_, i) => m.slide(`s${i + 1}`)) };
      expect(clashes(story), `seed ${seed}`).toEqual([]);
      const seen = shown(story);
      const missing: string[] = [];
      const look = (v: unknown, key = ''): void => {
        if (typeof v === 'string') {
          // Every text ends in a word of its own.
          const own = /w\d+$/.exec(v.trim());
          if (own && !/^(alt|url|kind|id)$/.test(key) && seen.indexOf(own[0]) === -1) missing.push(`${key}: ${v}`);
        } else if (Array.isArray(v)) v.forEach((x) => look(x, key));
        else if (v && typeof v === 'object') Object.keys(v).forEach((k) => look((v as Record<string, unknown>)[k], k));
      };
      story.slides.forEach((s) => {
        const { chart, picture, ...rest } = s;
        look(rest);
        look(chart && chart.reading, 'reading');
        void picture;
      });
      expect(missing, `seed ${seed}`).toEqual([]);
    }
  });
});

describe('words on a slide', () => {
  it('stay large enough to read from a chair', () => {
    const d = layoutStory(deck([{ title: LONG, points: Array.from({ length: 12 }, () => ({ text: LONG, detail: LONG })) }]));
    d.scenes.forEach((s) => s.items.forEach((i) => {
      if (i.kind === 'text' && i.role !== 'small' && i.role !== 'mark') expect(i.size, `${s.id} ${i.id}`).toBeGreaterThanOrEqual(11);
    }));
  });

  it('that do not fit move to a second slide, which says which part it is', () => {
    const d = layoutStory(deck([{ title: 'First' }, { title: 'Details', notes: 'Say this once.', points: Array.from({ length: 12 }, (_, i) => ({ text: `Point ${i + 1}`, detail: LONG })) }, { title: 'Last' }]));
    const parts = d.scenes.filter((s) => s.of === 's2');
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.map((s) => s.part)).toEqual(parts.map((_, i) => i + 1));
    expect(parts.map((s) => s.notes).filter(Boolean)).toEqual(['Say this once.']);
    expect(d.scenes.map((s) => s.number)).toEqual(d.scenes.map((_, i) => i + 1));
    expect(parts[1].items.some((i) => i.kind === 'text' && /\(2\/\d\)/.test(i.text))).toBe(true);
  });

  it('that can be edited are the words the story has at that place, on every slide they reach', () => {
    const story = deck([{ title: 'First' }, { title: 'Details', points: Array.from({ length: 11 }, (_, i) => ({ text: `Point ${i + 1}`, detail: `Detail ${i + 1} ${LONG.trim()}` })) }, { title: 'When', steps: Array.from({ length: 12 }, (_, i) => ({ when: String(1990 + i), name: `Step ${i + 1}`, detail: LONG.trim() })) }, { title: 'T', table: { head: ['A', 'B'], rows: Array.from({ length: 30 }, (_, i) => [`r${i}`, String(i)]) } }]);
    let checked = 0;
    layoutStory(story).scenes.forEach((scene) => {
      const slide = story.slides.filter((s) => s.id === scene.of)[0];
      scene.items.forEach((i) => {
        const cells = i.kind === 'text' ? [i] : i.kind === 'table' ? i.rows.reduce((a, r) => a.concat(r), []) : [];
        (cells as { field?: string; text: string }[]).forEach((c) => {
          if (!c.field) return;
          checked++;
          expect(readField(slide, c.field), c.field).toBe(c.text);
        });
      });
    });
    expect(checked).toBeGreaterThan(80);
  });

  it('are measured with the faces the app ships, and a word wider than its line is cut', () => {
    const style = { face: 'plex' as const, bold: false, size: 10 };
    const lines = wrapText('Donaudampfschifffahrtsgesellschaft goes', 60, style);
    expect(lines.length).toBeGreaterThan(2);
    lines.forEach((l) => expect(textWidth(l.trim(), style)).toBeLessThanOrEqual(60));
    expect(lines.join('')).toContain('Donau');
  });

  it('set a title in lines of about the same length, not with one word left over', () => {
    for (const title of ['The map has grown almost five times in nine years', 'A street is a room, not a pipe, and it belongs to us all', 'Less than a third of the sea floor has been mapped so far']) {
      const d = layoutStory(deck([{ title: 'First' }, { title, points: [{ text: 'One' }, { text: 'Two' }] }]));
      const item = d.scenes[1].items.filter((i) => i.kind === 'text' && i.role === 'title')[0];
      if (item.kind !== 'text') throw new Error('no title');
      const style = { face: item.face, bold: item.bold, size: item.size };
      const wide = wrapText(title, item.box[2], style).map((l) => textWidth(l.trim(), style));
      expect(wide.length * item.line).toBeCloseTo(item.box[3], 1);
      if (wide.length > 1) expect(wide[wide.length - 1] / Math.max(...wide), title).toBeGreaterThan(0.55);
    }
  });

  it('that read from right to left mirror the slide', () => {
    const d = layoutStory(deck([{ title: 'محطة جديدة للمدينة' }, { title: 'الخطوة الأولى', points: [{ text: 'نبدأ من الشارع' }] }]));
    expect(d.rtl).toBe(true);
    const title = d.scenes[1].items.filter((i) => i.kind === 'text' && i.role === 'title')[0];
    expect(title).toMatchObject({ rtl: true, align: 'right' });
  });
});

describe('what a slide is for', () => {
  it('follows from what it holds and where it stands', () => {
    const place = (index: number, count = 5) => ({ index, count });
    const s = (over: Partial<StorySlide>): StorySlide => ({ id: 'x', title: 'T', ...over });
    expect(kindOf(s({}), place(0))).toBe('opening');
    expect(kindOf(s({ points: [{ text: 'Do this' }] }), place(4))).toBe('closing');
    expect(kindOf(s({ points: [{ text: 'Do this' }] }), place(2))).toBe('points');
    expect(kindOf(s({ sides: [{ name: 'a', points: [] }, { name: 'b', points: [] }] }), place(2))).toBe('comparison');
    expect(kindOf(s({ sides: [1, 2, 3].map((n) => ({ name: String(n), points: [] })) }), place(2))).toBe('columns');
    expect(kindOf(s({ steps: [{ name: 'a', when: '1960' }] }), place(2))).toBe('timeline');
    expect(kindOf(s({ steps: [{ name: 'a' }] }), place(2))).toBe('process');
    // A picture that was asked for and not found is not a picture slide; neither is an empty chart a chart.
    expect(kindOf(s({ kind: 'picture', picture: { alt: 'x', search: 'x' } }), place(2))).toBe('statement');
    expect(kindOf(s({ kind: 'chart' }), place(2))).toBe('statement');
  });
});

describe('charts', () => {
  const chartOf = (chart: StorySlide['chart']): SceneChart => {
    const items = layoutStory(deck([{ title: 'A' }, { title: 'B', chart }, { title: 'C' }])).scenes.reduce((a, s) => a.concat(s.items), [] as SceneItem[]);
    return items.filter((i): i is SceneChart => i.kind === 'chart')[0];
  };

  it('have an axis in round steps that holds every value, and starts at 0 for bars', () => {
    expect(axisOf(0, 28.7)).toEqual({ min: 0, max: 30, step: 10 });
    expect(axisOf(-3, 18)).toEqual({ min: -10, max: 20, step: 10 });
    expect(axisOf(0, 0)).toMatchObject({ min: 0 });
    expect(chartOf({ type: 'bar', labels: ['a', 'b'], series: [{ name: 's', values: [98, 99] }] }).axis.min).toBe(0);
  });

  it('draw bars as long as their values, from the same foot', () => {
    const c = chartOf({ type: 'bar', labels: ['2017', '2026'], series: [{ name: 'Mapped', values: [6, 28.7] }], after: '%' });
    const bars = chartMarks(c).filter((m): m is Extract<typeof m, { mark: 'rect' }> => m.mark === 'rect');
    expect(bars).toHaveLength(2);
    expect(bars[1].h / bars[0].h).toBeCloseTo(28.7 / 6, 1);
    expect(bars[0].y + bars[0].h).toBeCloseTo(bars[1].y + bars[1].h, 3);
  });

  it('write figures one way: grouped, short when large, no more exact than they were given, and zero as 0', () => {
    const money = numberShape([1200000, 350000], '$');
    expect(writeNumber(1200000, money)).toBe('$1.20m');
    expect(writeNumber(350000, money)).toBe('$0.35m');
    expect(writeNumber(0, money)).toBe('$0');
    expect(writeNumber(-4, numberShape([-4, 2]))).toBe('-4');
    expect(writeNumber(12345, numberShape([12345], '', ' km'))).toBe('12,345 km');
    expect(numberFormatCode(money)).toBe('"$"#,##0.00,,"m";-"$"#,##0.00,,"m";"$"0');
    // A figure is not given a decimal its source did not have, except in money.
    const share = numberShape([6, 28.7], '', '%');
    expect([6, 28.7].map((v) => writeNumber(v, share))).toEqual(['6%', '28.7%']);
    expect(numberFormatCode(share)).toBe('General"%";-General"%";0"%"');
    expect(numberFormatCode(share, 0)).toBe('#,##0"%";-#,##0"%";0"%"');
    expect(writeNumber(40, numberShape([40, 2.5], '$'))).toBe('$40.0');
  });

  it('a ring keeps its largest parts and adds up the rest', () => {
    const c = chartOf({ type: 'share', labels: 'abcdefghij'.split(''), series: [{ name: 's', values: [30, 20, 10, 9, 8, 7, 6, 5, 3, 2] }] });
    expect(c.labels).toHaveLength(6);
    expect(c.labels[5]).toBe('Other');
    expect(c.series[0].values.reduce((a, b) => a + b, 0)).toBe(100);
  });
});

describe('a deck saved before the layouts', () => {
  it('is read as a story with all its words, its chart and its table, and draws without an overlap', () => {
    const full = JSON.parse(readFileSync(new URL('../../../fixtures/contract/deck/full.json', import.meta.url), 'utf8')) as DeckSpec;
    const story = storyFromDeck(full);
    expect(story.slides.length).toBeGreaterThanOrEqual(full.slides.length);
    expect(clashes(story)).toEqual([]);
    const seen = shown(story);
    full.slides.forEach((s) => s.elements.forEach((e) => {
      if (e.kind === 'text') e.paragraphs.forEach((p) => expect(seen).toContain(letters(p.runs.map((r) => r.text).join(''))));
    }));
  });

  it('whose shapes lay over its chart no longer has anything on top of anything', () => {
    const { slide } = JSON.parse(readFileSync(new URL('../../../fixtures/models/deck/smartart-over-chart.json', import.meta.url), 'utf8')) as { slide: DeckSpec['slides'][number] };
    const story = storyFromDeck({ v: 1, title: 'Old', size: '16:9', theme: { preset: 'light' }, slides: [slide] });
    expect(clashes(story)).toEqual([]);
    expect(story.slides[0].chart).toBeDefined();
  });
});
