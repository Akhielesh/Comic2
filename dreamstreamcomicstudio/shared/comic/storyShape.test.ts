// @vitest-environment node
// Story shapes (docs/features/comic-studio-v4.md § Story shapes): what a story asks for by itself, and the page checks
// that go by the shape a plan was written to.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, normalizeDoc, type Brief, type ComicDoc, type Format, type Page } from './doc';
import { applyOps } from './ops';
import { panelCountProblem, panelCountRule } from './panelRules';
import { splashIssues } from './pagePlanCheck';
import { STORY_SHAPES, STORY_SHAPE_IDS, inferStoryShape, pageRangeAround, plannedShapeOf, shapeFor } from './storyShape';

const comic = (brief: Partial<Brief> = {}, format: Partial<Format> = {}): ComicDoc => {
  const doc = createEmptyDoc('p');
  return { ...doc, brief: { ...doc.brief, ...brief }, format: { ...doc.format, ...format } };
};

describe('the shape a story asks for', () => {
  it.each<[string, Partial<Brief>, Partial<Format>, string]>([
    ['a storybook', {}, { kind: 'storybook' }, 'picturebook'],
    ['a scary storybook stays a picture book', { tone: 'spooky' }, { kind: 'storybook' }, 'picturebook'],
    ['a webtoon', { genre: 'romance' }, { kind: 'webtoon' }, 'webtoon'],
    ['a strip', {}, { kind: 'strip' }, 'gag'],
    ['horror by genre', { genre: 'folk horror' }, {}, 'horror'],
    ['horror by tone', { tone: 'creepy, slow' }, {}, 'horror'],
    ['a horror manga', { genre: 'horror' }, { kind: 'manga' }, 'horror'],
    ['a manga', { genre: 'adventure' }, { kind: 'manga' }, 'manga'],
    ['superheroes', { genre: 'superhero' }, {}, 'action'],
    ['a cosy story', { genre: 'slice of life', tone: 'cozy' }, {}, 'slice'],
    ['a how-to in the premise', { premise: 'How to repot a cactus without getting hurt.' }, {}, 'howto'],
    ['a silent comic in a note', { notes: ['Tell it without any words'] }, {}, 'silent'],
    ['a plain adventure', { genre: 'adventure', premise: 'Maya must learn how to fly the glider home.' }, {}, 'classic'],
    ['a silent forest is a place, not a silent comic', { premise: 'Ada walks into the silent forest.' }, {}, 'classic'],
    ['nothing said', {}, {}, 'classic']
  ])('%s', (_name, brief, format, shape) => {
    expect(inferStoryShape(comic(brief, format))).toBe(shape);
  });

  it('a picked shape stays; one the last plan used follows the story again', () => {
    expect(shapeFor(comic({ genre: 'horror' }, { storyShape: 'gag', storyShapeBy: 'person' })).id).toBe('gag');
    expect(shapeFor(comic({ genre: 'horror' }, { storyShape: 'gag' })).id).toBe('horror');
  });

  it('every shape keeps to what a page can hold', () => {
    for (const id of STORY_SHAPE_IDS) {
      const { panels, splash } = STORY_SHAPES[id];
      expect(panels.min).toBeGreaterThanOrEqual(1);
      expect(panels.min).toBeLessThanOrEqual(panels.typical);
      expect(panels.typical).toBeLessThanOrEqual(panels.max);
      expect(panels.max).toBeLessThanOrEqual(7);
      expect(splash.everyPages).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('on the format', () => {
  it('is kept when known, dropped when not, and cleared by an Undo', () => {
    expect(normalizeDoc(comic({}, { storyShape: 'horror', storyShapeBy: 'person' })).format).toMatchObject({ storyShape: 'horror', storyShapeBy: 'person' });
    const odd = normalizeDoc(comic({}, { storyShape: 'opera' as never, storyShapeBy: 'person', pageCountBy: 'robot' as never })).format;
    expect(odd).not.toHaveProperty('storyShape');
    expect(odd).not.toHaveProperty('storyShapeBy');
    expect(odd).not.toHaveProperty('pageCountBy');
    const back = applyOps(comic({}, { storyShape: 'horror', storyShapeBy: 'person' }), [{ op: 'format', patch: { storyShape: null as never, storyShapeBy: null as never } }]);
    expect(back.format).not.toHaveProperty('storyShape');
  });

  it('a comic with no shape, or Classic, keeps the counts it always had', () => {
    const before = panelCountRule({ kind: 'comic', panelsPerPage: 'auto' });
    expect(before).toMatchObject({ typical: 3, min: 2, max: 4, fast: { panels: 5 } });
    expect(panelCountRule({ kind: 'comic', panelsPerPage: 'auto', storyShape: 'classic' })).toEqual(before);
    expect(plannedShapeOf({ storyShape: 'classic' })).toBeNull();
  });

  it('a shaped plan is checked by its own counts; a count the author fixed still wins, and a strip stays a strip', () => {
    const panels = (n: number) => Array.from({ length: n }, () => ({ lines: [{ id: 'l', kind: 'speech' as const, text: 'one two three' }] }));
    expect(panelCountProblem({ kind: 'comic', panelsPerPage: 'auto' }, panels(6))).toBeDefined();
    expect(panelCountProblem({ kind: 'comic', panelsPerPage: 'auto', storyShape: 'action' }, panels(6))).toBeUndefined();
    expect(panelCountProblem({ kind: 'comic', panelsPerPage: 'auto', storyShape: 'horror' }, panels(6))).toMatchObject({ max: 5 });
    expect(panelCountRule({ kind: 'comic', panelsPerPage: 3, storyShape: 'action' }).exact).toBe(3);
    expect(panelCountRule({ kind: 'strip', panelsPerPage: 'auto', storyShape: 'silent' })).toMatchObject({ min: 3, max: 4 });
  });

  it('splashes: manga may take one pair back to back, action one every three pages, Classic neither', () => {
    const page = (n: number, splash: boolean) => ({ id: `p${n}`, n, layout: '', panels: Array.from({ length: splash ? 1 : 3 }, (_, i) => ({ id: `${n}${i}`, n: i + 1, size: splash ? 'splash' : 'medium' })) }) as unknown as Page;
    const book = (splashes: number[], count = 9) => Array.from({ length: count }, (_, i) => page(i + 1, splashes.includes(i + 1)));
    const issues = (shape: Format['storyShape'], splashes: number[]) => splashIssues(comic({}, shape ? { storyShape: shape } : {}), book(splashes)).map((i) => i.pageId);
    expect(issues(undefined, [2, 3])).toEqual(['p3']);
    expect(issues('manga', [2, 3])).toEqual([]);
    expect(issues('manga', [2, 3, 4])).toEqual(['p4']);
    expect(issues(undefined, [2, 5])).toEqual(['p5']);
    expect(issues('action', [2, 5])).toEqual([]);
    expect(issues('action', [2, 4])).toEqual(['p4']);
  });
});

describe('the length', () => {
  it('has a fifth of leeway, none on a short comic, and never passes the longest an unasked comic may be', () => {
    expect(pageRangeAround(4, 40)).toBeNull();
    expect(pageRangeAround(6, 8)).toEqual({ min: 5, max: 7 });
    expect(pageRangeAround(8, 8)).toEqual({ min: 7, max: 8 });
    expect(pageRangeAround(12, 40)).toEqual({ min: 10, max: 14 });
    expect(pageRangeAround(40, 40)).toEqual({ min: 32, max: 40 });
  });
});
