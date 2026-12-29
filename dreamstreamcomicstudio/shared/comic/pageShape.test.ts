// The shape a page is asked for (pageShape.ts): GPT Image 2.6 learned 4:5 and 5:4 after comics were drawn on it, and a
// comic drawn before that must not get pages of two shapes.
import { describe, expect, it } from 'vitest';
import { coverSpecHash, emptyRender, pageSpecHash, type AspectRatio, type ComicDoc } from './doc.js';
import { IMAGE_MODELS, getImageModel } from './models.js';
import { makeLakeComic } from './__fixtures__/lakeComic.js';
import { drawnPageAspect } from './pageShape.js';

const GPT = getImageModel('gpt-image-2.6-sunburst')!;

/** A comic locked to GPT Image 2.6 whose book shape is `shape`, with nothing drawn. */
const book = (shape: AspectRatio): ComicDoc => {
  const doc = makeLakeComic();
  doc.imageModel = { modelId: GPT.id, lockedAt: 1, origin: 'first_render' };
  doc.format = { ...doc.format, kind: 'comic', pageAspect: shape };
  doc.pages = doc.pages.map((p) => ({ ...p, render: emptyRender() }));
  doc.cover = { ...doc.cover, render: emptyRender() };
  return doc;
};
/** The first page drawn at `aspect` for the book as it is now. */
const drawFirst = (doc: ComicDoc, aspect: AspectRatio): ComicDoc => {
  const page = doc.pages[0];
  page.render = { ...emptyRender(), status: 'ready', aspect, specHash: pageSpecHash(doc, page), asset: { path: 'u/1/p/1/img/a.webp', source: 'generated', at: 1 } };
  return doc;
};

describe('drawnPageAspect', () => {
  it('a comic with nothing drawn gets the shape it asked for', () => {
    expect(drawnPageAspect(book('4:5'), GPT)).toBe('4:5');
    expect(drawnPageAspect(book('5:4'), GPT)).toBe('5:4');
  });

  it('a comic with pages drawn the old way keeps their shape, also after its story was edited', () => {
    expect(drawnPageAspect(drawFirst(book('4:5'), '3:4'), GPT)).toBe('3:4');
    expect(drawnPageAspect(drawFirst(book('5:4'), '4:3'), GPT)).toBe('4:3');
    const edited = drawFirst(book('4:5'), '3:4');
    edited.pages[0].panels[0].action = 'Something else happens here now.';
    expect(edited.pages[0].render.specHash).not.toBe(pageSpecHash(edited, edited.pages[0]));
    expect(drawnPageAspect(edited, GPT)).toBe('3:4');
  });

  it('the cover counts too', () => {
    const doc = book('4:5');
    doc.cover.render = { ...emptyRender(), status: 'ready', aspect: '3:4', specHash: coverSpecHash(doc), asset: { path: 'u/1/p/1/img/c.webp', source: 'generated', at: 1 } };
    expect(drawnPageAspect(doc, GPT)).toBe('3:4');
  });

  it('a person who changes the page shape after drawing gets the new shape', () => {
    const doc = drawFirst(book('3:4'), '3:4');
    doc.format = { ...doc.format, pageAspect: '4:5' };
    expect(drawnPageAspect(doc, GPT)).toBe('4:5');
  });

  it('a page already drawn in the book shape decides', () => {
    const doc = drawFirst(book('4:5'), '3:4');
    doc.pages[1].render = { ...doc.pages[0].render, aspect: '4:5' };
    expect(drawnPageAspect(doc, GPT)).toBe('4:5');
  });

  it('nothing else changes: other models and other shapes draw as before', () => {
    for (const spec of IMAGE_MODELS) {
      for (const shape of ['2:3', '3:4', '4:3', '16:9'] as const) {
        if (spec.aspects.includes(shape)) expect(drawnPageAspect(drawFirst(book(shape), shape), spec), `${spec.id} ${shape}`).toBe(shape);
      }
      if (!spec.earlierShapes && spec.aspects.includes('4:5')) expect(drawnPageAspect(drawFirst(book('4:5'), '3:4'), spec), spec.id).toBe('4:5');
    }
    // Every shape recorded as the earlier one is still one the model draws.
    for (const spec of IMAGE_MODELS) for (const [now, before] of Object.entries(spec.earlierShapes ?? {})) expect(spec.aspects).toEqual(expect.arrayContaining([now, before]));
  });
});
