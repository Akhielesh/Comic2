// @vitest-environment node
// deck_create's deck: ids, a look that suits the subject, free pictures with their credit, and what the model is told.
import { describe, expect, it, vi } from 'vitest';
import { buildDeckStory, choosePicture, creditOf, deckSummary, unsourced, type FindPictures } from './deckStory.js';
import type { ImageResult } from './imageSearch.js';

const shot = (over: Partial<ImageResult> = {}): ImageResult => ({
  url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Turbines.jpg/1280px-Turbines.jpg',
  thumbnail: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Turbines.jpg/500px-Turbines.jpg',
  pageUrl: 'https://commons.wikimedia.org/wiki/File:Turbines.jpg',
  width: 4000,
  height: 2600,
  license: 'CC BY-SA 4.0',
  author: 'A. Example',
  ...over
});
const slide = (title: string, over: object = {}) => ({ title, ...over });
const asks = (search: string) => ({ picture: { search, alt: `A picture of ${search}` } });
const opts = (find?: FindPictures) => ({ draftId: 'd1', governed: true, ...(find ? { find } : {}) });
const built = async (input: unknown, find?: FindPictures) => {
  const out = await buildDeckStory(input, opts(find));
  if (out.ok === false) throw new Error(JSON.stringify(out.errors));
  return out;
};

describe('a deck story', () => {
  it('gets an id per slide, drops empty fields, and a look that suits the subject', async () => {
    const out = await built({ title: 'Bees on the roof', slides: [slide('Why bees need our garden'), slide('What to plant', { points: [{ text: 'Clover' }], figures: [], say: '' })] });
    expect(out.artifact.story.look).toBe('field');
    expect(out.artifact.story.slides[1]).toEqual({ id: 's2', title: 'What to plant', points: [{ text: 'Clover' }] });
    expect((await built({ title: 'Bees', look: 'poster', slides: [slide('Bees')] })).artifact.story.look).toBe('poster');
  });

  it('asks for no picture when no slide wants one', async () => {
    const find = vi.fn<FindPictures>(async () => []);
    await built({ title: 'T', slides: [slide('One'), slide('Two')] }, find);
    expect(find).not.toHaveBeenCalled();
  });

  it('puts a found picture on the slide with who made it, where it is from and its licence', async () => {
    const out = await built({ title: 'Wind', slides: [slide('Wind pays', asks('offshore wind farm')), slide('Costs')] }, async () => [shot()]);
    expect(out.artifact.story.slides[0].picture).toMatchObject({ url: shot().url, thumb: shot().thumbnail, width: 4000, height: 2600, credit: 'Picture: A. Example, Wikimedia Commons, CC BY-SA 4.0', page: shot().pageUrl });
    expect(out.output.pictures).toBe(1);
    expect(out.artifact.noPicture).toBeUndefined();
  });

  it('says which slides got none, and keeps the slide', async () => {
    const failing: FindPictures = async (q) => {
      if (q === 'fog') throw new Error('down');
      return q === 'rain' ? [] : [shot()];
    };
    const out = await built({ title: 'Weather', slides: [slide('A', asks('sun')), slide('B', asks('rain')), slide('C', asks('fog'))] }, failing);
    expect(out.artifact.noPicture).toEqual(['s2', 's3']);
    expect(out.artifact.story.slides).toHaveLength(3);
    expect(deckSummary(out.artifact)).toContain('No free picture was found for slides 2 and 3');
  });

  it('never uses one picture twice, and looks for none where a chart or table stands', async () => {
    const find = vi.fn<FindPictures>(async () => [shot(), shot({ url: 'https://upload.wikimedia.org/b.jpg' })]);
    const chart = { type: 'line', labels: ['a', 'b'], series: [{ name: 's', values: [1, 2] }] };
    const out = await built({ title: 'T', slides: [slide('A', asks('x')), slide('B', asks('x')), slide('C', { ...asks('x'), chart })] }, find);
    expect(out.artifact.story.slides.map((s) => s.picture?.url)).toEqual([shot().url, 'https://upload.wikimedia.org/b.jpg', undefined]);
    expect(find).toHaveBeenCalledTimes(2);
  });

  it('does not wait for a search that never answers once the turn stops', async () => {
    const stop = new AbortController();
    const waiting = buildDeckStory({ title: 'T', slides: [slide('A', asks('x'))] }, { ...opts(() => new Promise(() => undefined)), signal: stop.signal });
    stop.abort();
    const out = await waiting;
    expect(out.ok && out.artifact.noPicture).toEqual(['s1']);
  });

  it('looks up at most eight pictures', async () => {
    const find = vi.fn<FindPictures>(async () => []);
    await built({ title: 'T', slides: Array.from({ length: 14 }, (_, i) => slide(`Slide ${i}`, asks(`thing ${i}`))) }, find);
    expect(find).toHaveBeenCalledTimes(8);
  });
});

describe('choosing a picture', () => {
  it('skips one without a licence, one that may not be cut, a small one, a drawing file and a wrong shape', () => {
    const none = new Set<string>();
    expect(choosePicture([shot({ license: undefined })], false, none)).toBeUndefined();
    expect(choosePicture([shot({ license: 'CC BY-ND 4.0' })], false, none)).toBeUndefined();
    expect(choosePicture([shot({ width: 320, height: 240 })], false, none)).toBeUndefined();
    expect(choosePicture([shot({ url: 'https://upload.wikimedia.org/a.svg' })], false, none)).toBeUndefined();
    expect(choosePicture([shot({ width: 1000, height: 1400 })], true, none)).toBeUndefined();
    expect(choosePicture([shot({ width: 1000, height: 1400 })], false, none)).toBeDefined();
  });

  it('credits a page that is not Commons by its site', () => {
    expect(creditOf(shot({ url: 'https://live.example.net/1.jpg', pageUrl: 'https://www.photos.example.net/1', author: undefined, license: 'CC BY 2.0' }))).toBe('Picture: photos.example.net, CC BY 2.0');
  });
});

describe('what the model is told', () => {
  it('names the slides that give figures without a source', async () => {
    const out = await built({ title: 'T', slides: [slide('A'), slide('B', { figures: [{ value: '38%', label: 'of trips' }] }), slide('C', { quote: { text: 'Words' }, sources: [{ name: 'A book' }] })] });
    expect(unsourced(out.artifact.story)).toEqual([2]);
    expect(deckSummary(out.artifact)).toContain('No source is named on slide 2');
  });
});
