// Software plates (title page, Meet the cast, The End, back cover): deterministic, free, never overflowing.
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Character, ComicDoc } from '../../../shared/comic/doc';
import { makeSampleDoc } from '../conversation/testing/fixtures';
import { drawPlate, plateSvgMarkup, type PlateArtImage } from '../export/plateDraw';
import { fitPlateText, MADE_WITH, plateLayout, PLATE_WIDTH } from './plates';
import { PlateEditor, PlateView } from './PlateView';

const inside = (t: { lines: string[]; fontSize: number; lineGap: number; box: { x: number; y: number; w: number; h: number } }) =>
  t.lines.length * t.lineGap <= t.box.h + 0.5 && t.box.x >= 0 && t.box.x + t.box.w <= PLATE_WIDTH;

describe('plateLayout', () => {
  it('is deterministic and sized to the book page', () => {
    const doc = makeSampleDoc();
    doc.format = { ...doc.format, pageAspect: '4:5' };
    const a = plateLayout(doc, 'title');
    expect(plateLayout(doc, 'title')).toEqual(a);
    expect(a).toMatchObject({ width: 1000, height: 1250, kind: 'title' });
    expect(a.texts.map((t) => t.id)).toEqual(['title', 'subtitle']);
    expect(a.texts[0].lines.join(' ')).toBe('Rooftop Heist');
    expect(a.texts[1].lines.join(' ')).toBe('A cat burglar meets her match.');
    expect(a.alt).toBe('Title page: Rooftop Heist');
  });

  it('shrinks a long title to fit and ellipsizes only past the minimum size — never overflows', () => {
    const doc = makeSampleDoc();
    doc.cover = { ...doc.cover, title: 'The Extraordinarily Long and Winding Saga of the Rooftop Heist That Never Ended '.repeat(6) };
    const title = plateLayout(doc, 'title').texts[0];
    expect(title.fontSize).toBeLessThan(92);
    expect(inside(title)).toBe(true);
    expect(title.truncated).toBe(true);
    expect(title.lines[title.lines.length - 1].endsWith('…')).toBe(true);
    const short = fitPlateText({ id: 'x', text: 'Hi', box: { x: 0, y: 0, w: 500, h: 200 }, maxSize: 60, minSize: 20, lineHeight: 1.2, font: 'display', weight: 700, tone: 'ink', lang: 'en' })!;
    expect(short).toMatchObject({ lines: ['Hi'], fontSize: 60, truncated: false });
    expect(fitPlateText({ id: 'e', text: '   ', box: { x: 0, y: 0, w: 1, h: 1 }, maxSize: 1, minSize: 1, lineHeight: 1, font: 'body', weight: 400, tone: 'ink', lang: 'en' })).toBeNull();
  });

  it('The End lists the author’s credits (software never adds the owner’s name)', () => {
    const doc = makeSampleDoc({ book: { titlePage: false, endPage: true, backCover: 'none', firstPageRight: true, uniformTrim: true, credits: ['Story: Asha', 'Lettering: the studio'] } });
    const end = plateLayout(doc, 'end');
    expect(end.texts.map((t) => t.lines.join(' '))).toEqual(['The End', 'Story: Asha', 'Lettering: the studio', MADE_WITH]);
    expect(end.texts.every(inside)).toBe(true);
  });

  it('the back cover frames the drawn cover art and the blurb (logline by default); RTL text keeps its direction', () => {
    const doc = makeSampleDoc();
    expect(plateLayout(doc, 'back_cover').art).toBeUndefined();
    doc.cover = { ...doc.cover, render: { status: 'ready', history: [], asset: { path: 'u/x/p/cover.webp', source: 'generated', at: 1, w: 800, h: 1200 } } };
    const back = plateLayout(doc, 'back_cover');
    expect(back.art).toMatchObject({ path: 'u/x/p/cover.webp' });
    expect(back.art!.x + back.art!.w).toBeLessThanOrEqual(PLATE_WIDTH);
    expect(back.texts.find((t) => t.id === 'blurb')?.lines.join(' ')).toBe('A cat burglar meets her match.');
    const blocked = { ...doc, cover: { ...doc.cover, render: { ...doc.cover.render, asset: { ...doc.cover.render.asset!, safety: { assessed: 'X', at: 1 } as never } } } };
    expect(plateLayout(blocked, 'back_cover').art).toBeUndefined();
    const ar = makeSampleDoc();
    ar.format = { ...ar.format, language: 'ar' };
    ar.brief = { ...ar.brief, logline: 'قصة قصيرة عن قطة' };
    expect(plateLayout(ar, 'back_cover').texts.find((t) => t.id === 'blurb')?.dir).toBe('rtl');
  });
});

describe('PlateView', () => {
  it('renders escaped text in an SVG with an accessible name', () => {
    const doc = makeSampleDoc();
    doc.brief = { ...doc.brief, title: '<img src=x onerror=alert(1)>' };
    const { container, getByRole } = render(<PlateView doc={doc} kind="title" />);
    expect(getByRole('img').getAttribute('aria-label')).toBe('Title page: <img src=x onerror=alert(1)>');
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('text')?.textContent).toContain('<img');
  });
});

/** A book with Meet the cast on and n cast members with drawn turnaround sheets (synthetic). */
const castDoc = (n: number, aspect: ComicDoc['format']['pageAspect'] = '2:3'): ComicDoc => {
  const doc = makeSampleDoc({ book: { titlePage: false, endPage: false, backCover: 'none', firstPageRight: true, uniformTrim: true, castPage: true } });
  doc.format = { ...doc.format, pageAspect: aspect };
  const tiers: Character['tier'][] = ['support', 'lead', 'extra'];
  doc.cast = Array.from({ length: n }, (_, i) => ({
    id: `c_${i}`,
    name: `Friend ${i}`,
    role: 'private planning note',
    tier: tiers[i % 3],
    look: { summary: '' },
    refs: [],
    sheet: { status: 'ready', history: [], asset: { path: `u/x/p/sheet_${i}.webp`, source: 'generated', at: 1, w: 1536, h: 1024 } }
  }));
  return doc;
};
const within = (inner: { x: number; y: number; w: number; h: number }, outer: { width: number; height: number }) =>
  inner.x >= 0 && inner.y >= 0 && inner.x + inner.w <= outer.width + 0.5 && inner.y + inner.h <= outer.height + 0.5;

describe('plate words say their language (owner decision 24: a plate sits in English chrome)', () => {
  it('the comic’s own words carry the comic’s language; the plate’s fixed words are English, in the view and in print', () => {
    const doc = castDoc(2);
    doc.format = { ...doc.format, language: 'ja' };
    doc.cast = doc.cast.map((c, i) => ({ ...c, name: ['ハナ', 'ケン'][i] }));
    const layout = plateLayout(doc, 'cast');
    expect(layout.texts.map((t) => [t.lines.join(' '), t.lang])).toEqual([
      ['Meet the cast', 'en'],
      ['ケン', 'ja'],
      ['Lead', 'en'],
      ['ハナ', 'ja'],
      ['Support', 'en']
    ]);
    const { container } = render(<PlateView doc={doc} kind="cast" />);
    const langOf = (text: string) => [...container.querySelectorAll('text')].find((t) => t.textContent === text)?.getAttribute('lang');
    expect([langOf('Meet the cast'), langOf('ハナ')]).toEqual(['en', 'ja']);
    const markup = new DOMParser().parseFromString(plateSvgMarkup(layout), 'image/svg+xml');
    const printed = [...markup.querySelectorAll('text')].map((t) => [t.textContent, t.getAttribute('lang')]);
    expect(printed).toContainEqual(['ケン', 'ja']);
    expect(printed).toContainEqual(['Meet the cast', 'en']);
  });
});

describe('Meet the cast plate', () => {
  it('lays out a heading and one framed figure per member (leads first), names and role words under them', () => {
    const layout = plateLayout(castDoc(3), 'cast');
    expect(layout.kind).toBe('cast');
    expect(layout.texts[0].lines.join(' ')).toBe('Meet the cast');
    expect(layout.figures!.map((f) => f.id)).toEqual(['c_1', 'c_0', 'c_2']);
    expect(layout.texts.map((t) => t.lines.join(' '))).toEqual(['Meet the cast', 'Friend 1', 'Lead', 'Friend 0', 'Support', 'Friend 2', 'Extra']);
    expect(layout.alt).toBe('Meet the cast: Friend 1, Lead; Friend 0, Support; Friend 2, Extra');
    expect(JSON.stringify(layout)).not.toContain('private planning note');
    for (const f of layout.figures!) {
      expect(within(f.frame, layout)).toBe(true);
      expect(f.frame.w / f.frame.h).toBeCloseTo(3 / 4);
      // The front view (left third) covers the frame: the sheet starts at the frame's left edge and top.
      expect(f.image.x).toBeCloseTo(f.frame.x);
      expect(f.image.y).toBeCloseTo(f.frame.y);
      expect(f.image.w / 3).toBeCloseTo(f.frame.w);
    }
    expect(layout.texts.every((t) => t.x >= 0 && t.x <= PLATE_WIDTH)).toBe(true);
  });

  it('grids up to six without overlap on portrait and landscape pages; never more than six', () => {
    for (const aspect of ['2:3', '16:9'] as const) {
      for (const n of [1, 2, 4, 5, 6, 8]) {
        const layout = plateLayout(castDoc(n, aspect), 'cast');
        const figs = layout.figures!;
        expect(figs).toHaveLength(Math.min(n, 6));
        figs.forEach((a, i) => {
          expect(within(a.frame, layout)).toBe(true);
          figs.slice(i + 1).forEach((b) => {
            const apart = a.frame.x + a.frame.w <= b.frame.x + 0.01 || b.frame.x + b.frame.w <= a.frame.x + 0.01 || a.frame.y + a.frame.h <= b.frame.y + 0.01 || b.frame.y + b.frame.h <= a.frame.y + 0.01;
            expect(apart).toBe(true);
          });
        });
      }
    }
  });

  it('PlateView draws each figure clipped to its frame, with a placeholder until the sheet loads', () => {
    const doc = castDoc(2);
    const { container, getByRole } = render(<PlateView doc={doc} kind="cast" urlFor={(p) => (p.endsWith('_1.webp') ? `https://img.example/${p}` : undefined)} />);
    expect(getByRole('img').getAttribute('aria-label')).toBe('Meet the cast: Friend 1, Lead; Friend 0, Support');
    expect(container.querySelectorAll('[data-figure]')).toHaveLength(2);
    const images = container.querySelectorAll('image');
    expect(images).toHaveLength(1);
    expect(images[0].getAttribute('href')).toBe('https://img.example/u/x/p/sheet_1.webp');
    expect(images[0].getAttribute('clip-path')).toMatch(/^url\(#plate-fig-/);
  });

  it('print: the SVG markup carries the same figures with escaped URLs', () => {
    const layout = plateLayout(castDoc(2), 'cast');
    const svg = plateSvgMarkup(layout, undefined, 'pr-1', (p) => `https://img.example/${p}?a=1&b="2"`);
    expect(svg.match(/<image /g)).toHaveLength(2);
    expect(svg).toContain('clip-path="url(#pr-1-art-fig-0)"');
    expect(svg).toContain('sheet_1.webp?a=1&amp;b=&quot;2&quot;');
    expect(svg).not.toContain('b="2"');
    expect(plateSvgMarkup(layout, undefined, 'pr-1').match(/<image /g)).toBeNull();
  });

  it('PDF, ZIP and video: the canvas draws each loaded figure at its image rect inside its clipped frame', () => {
    const layout = plateLayout(castDoc(2), 'cast');
    const calls: { name: string; args: unknown[] }[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, key: string) => (key in target ? target[key] : (...args: unknown[]) => void calls.push({ name: key, args })),
      set: (target, key: string, value) => ((target[key] = value), true)
    }) as unknown as CanvasRenderingContext2D;
    const img: PlateArtImage = { source: {} as CanvasImageSource, width: 1536, height: 1024 };
    const f0 = layout.figures![0];
    drawPlate(ctx, layout, null, new Map([[f0.path, img]]));
    const draws = calls.filter((c) => c.name === 'drawImage');
    expect(draws).toHaveLength(1);
    expect(draws[0].args.slice(1)).toEqual([f0.image.x, f0.image.y, f0.image.w, f0.image.h]);
    expect(calls.filter((c) => c.name === 'clip')).toHaveLength(1);
    expect(calls.filter((c) => c.name === 'fillText').map((c) => c.args[0])).toEqual(['Meet the cast', 'Friend 1', 'Lead', 'Friend 0', 'Support']);
    const spy = vi.fn();
    drawPlate(new Proxy({}, { get: () => spy, set: () => true }) as unknown as CanvasRenderingContext2D, layout);
    expect(spy).toHaveBeenCalled();
  });
});

describe('a book with all its parts, on its plates', () => {
  const NEW = { titlePage: false, endPage: true, backCover: 'auto' as const, firstPageRight: true, uniformTrim: true, auto: ['titlePage' as const, 'endPage' as const, 'backCover' as const] };
  const words = (doc: ComicDoc, kind: 'title' | 'end' | 'back_cover') => plateLayout(doc, kind).texts.map((t) => t.lines.join(' '));

  it('The End prints the maker, the cast and the month; "To be continued" when the person picked it', () => {
    const doc = makeSampleDoc({ createdAt: Date.UTC(2027, 2, 9), book: { ...NEW, author: 'Mina Vale' } });
    expect(words(doc, 'end')[0]).toBe('The End');
    expect(words(doc, 'end')).toEqual(expect.arrayContaining(['Story by Mina Vale', 'March 2027', MADE_WITH]));
    expect(words(doc, 'end').filter((w) => w === MADE_WITH)).toHaveLength(1);
    const more = { ...doc, book: { ...doc.book!, closing: 'to_be_continued' as const } };
    expect(words(more, 'end')[0]).toBe('To be continued');
    expect(plateLayout(more, 'end').alt).toMatch(/^To be continued\. Story by Mina Vale/);
  });

  it('the title page prints the maker’s name once there is one', () => {
    const doc = makeSampleDoc({ book: { ...NEW, author: 'Mina Vale' } });
    expect(words(doc, 'title')).toContain('Mina Vale');
    expect(plateLayout(doc, 'title').alt).toBe('Title page: Rooftop Heist, by Mina Vale');
  });

  it('No cover takes the cover picture off the back too', () => {
    const doc = makeSampleDoc({ book: NEW });
    doc.cover = { ...doc.cover, render: { status: 'ready', history: [], asset: { path: 'u/x/p/cover.webp', source: 'generated', at: 1, w: 800, h: 1200 } } };
    expect(plateLayout(doc, 'back_cover').art).toBeDefined();
    expect(plateLayout({ ...doc, book: { ...NEW, cover: 'none' } }, 'back_cover').art).toBeUndefined();
  });

  it('the credits box opens with the lines on the page; saving them unchanged keeps them automatic', () => {
    const doc = makeSampleDoc({ createdAt: Date.UTC(2027, 2, 9), book: { ...NEW, author: 'Mina Vale' } });
    const save = vi.fn();
    const close = vi.fn();
    const view = render(<PlateEditor doc={doc} kind="end" onSave={save} onEditCover={vi.fn()} onClose={close} />);
    const box = screen.getByRole('textbox') as HTMLTextAreaElement;
    expect(box.value).toContain('Story by Mina Vale');
    fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    expect(save).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(1);
    fireEvent.change(box, { target: { value: 'Drawn on a rainy week' } });
    fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    expect(save).toHaveBeenLastCalledWith({ credits: ['Drawn on a rainy week'] });
    view.unmount();
    // Their own lines: one tap brings the automatic ones back.
    render(<PlateEditor doc={{ ...doc, book: { ...doc.book!, credits: ['Drawn on a rainy week'] } }} kind="end" onSave={save} onEditCover={vi.fn()} onClose={close} />);
    fireEvent.click(screen.getByRole('button', { name: 'Write them for me again' }));
    expect(save).toHaveBeenLastCalledWith({ credits: null });
  });
});
