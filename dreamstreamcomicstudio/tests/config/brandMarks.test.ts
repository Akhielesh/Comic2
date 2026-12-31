// @vitest-environment node
/**
 * The four marks (shared/brand/marks.ts, docs/design/brand.md) and everything drawn from them.
 *
 * Checks that the outlines are the shapes they were designed as (rebuilt here from circles, lines and masks); that a mark
 * is one path in the page's own ink with a real hole, no ids and no colour of its own; that every icon file, and both
 * splashes, are what `npm run gen:icons` draws today; that a tab icon swaps on a dark device and an icon that cannot
 * follow the page still shows on black and on white; and that every address of an icon carries today's revision.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { BrandMark } from '../../components/brand/BrandMark';
import { EDGE, ICON_FILES, ICON_REF, INK, PAPER, PLATE, REV_FILES, SOURCE_FILES, SPLASH_MARK, markRev, renderPng } from '../../scripts/gen-icons.mjs';
import { APP_ROOT, listScannedFiles } from './classLists';
import { COMICS_APPLE_TOUCH_ICON, MARK_ICON, MARK_REV, STREAM_BADGE } from '../../shared/brand/icons';
import { COMIC_GLYPH_SMALL, MARK_GLYPH, SMALL_MARK_MAX, markPath, paintedMarkSvg, type MarkId } from '../../shared/brand/marks';

const read = (rel: string) => readFileSync(path.join(APP_ROOT, rel), 'utf8');
const REGENERATE = 'run npm run gen:icons';
const MARKS = Object.keys(MARK_GLYPH) as MarkId[];

const pixels = async (input: Buffer) => (await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true }));
const at = ({ data, info }: Awaited<ReturnType<typeof pixels>>, x: number, y: number) => [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)];
const hex = (value: string) => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
/** Pixels of two pictures that differ by more than antialiasing. */
const unlike = async (a: Buffer, b: Buffer) => {
  const [x, y] = [await pixels(a), await pixels(b)];
  expect([x.info.width, x.info.height]).toEqual([y.info.width, y.info.height]);
  let count = 0;
  for (let i = 0; i < x.data.length; i += 4) {
    if (x.data[i + 3] === 0 && y.data[i + 3] === 0) continue;
    if ([0, 1, 2, 3].some((c) => Math.abs(x.data[i + c] - y.data[i + c]) > 80)) count += 1;
  }
  return count;
};

describe('the shapes', () => {
  // Each glyph as it was designed: white is kept, black is cut away.
  const D = '<path fill="#fff" d="M18 12H32A20 20 0 0 1 32 52H18A6 6 0 0 1 12 46V18A6 6 0 0 1 18 12Z"/>';
  const cut = (d: string, width: number) => `<path stroke="#000" stroke-width="${width}" d="${d}"/>`;
  const dot = (x: number, y: number, fill: string) => `<circle cx="${x}" cy="${y}" r="4" fill="${fill}"/>`;
  const arc = 'M43.29 15.49A20 20 0 0 1 43.29 48.51A2 2 0 0 1 40.4 47.79L38.51 44.23A2 2 0 0 1 39.09 41.68A12 12 0 0 0 39.09 22.32A2 2 0 0 1 38.51 19.77L40.4 16.21A2 2 0 0 1 43.29 15.49Z';
  const DESIGN: Record<string, [string, string]> = {
    main: [MARK_GLYPH.main, `${D}<path d="M22 20H32A12 12 0 0 1 32 44H28L21.6 48.2A1 1 0 0 1 20 47.4V22A2 2 0 0 1 22 20Z"/>${cut('M31.8 8L29.18 26', 5)}${dot(32, 32, '#fff')}`],
    chat: [MARK_GLYPH.chat, `<path fill="#fff" d="M18 12H36A16 16 0 0 1 36 44H28L17.32 50.49A3.5 3.5 0 0 1 12 47.5V18A6 6 0 0 1 18 12Z"/>${dot(20, 32, '#000')}<rect x="28" y="24" width="8" height="12" rx="4"/><rect x="39" y="20" width="8" height="16" rx="4"/>`],
    comic: [MARK_GLYPH.comic, `${D}${cut('M8 32L56 26', 4.4)}${cut('M31.8 8L28.6 30', 4.4)}${dot(20, 20, '#000')}${dot(39.6, 20, '#000')}<path d="M22.5 36H42A1.5 1.5 0 0 1 43.5 37.5C43.5 43.3 38.6 47.4 32.25 47.4S21 43.3 21 37.5A1.5 1.5 0 0 1 22.5 36Z"/>`],
    'comic, small': [COMIC_GLYPH_SMALL, `${D}${cut('M8 33.5L56 28.5', 4.4)}${cut('M27.2 8L24 32', 4.4)}${dot(36, 20, '#000')}<path d="M22.5 38H42A1.5 1.5 0 0 1 43.5 39.5C43.5 44.6 38.6 47.6 32.25 47.6S21 44.6 21 39.5A1.5 1.5 0 0 1 22.5 38Z"/>`],
    stream: [MARK_GLYPH.stream, `<path fill="#fff" d="${arc}"/><path fill="#fff" transform="matrix(-1 0 0 1 64 0)" d="${arc}"/>${dot(32, 32, '#fff')}`]
  };

  it.each(Object.entries(DESIGN))('%s: the one path is the design, edge for edge', async (_, [glyph, design]) => {
    const frame = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64"/>${body}</svg>`;
    const [outline, built] = [await renderPng(frame(`<path fill="#fff" fill-rule="evenodd" d="${glyph}"/>`), 640), await renderPng(frame(design), 640)];
    expect(await unlike(outline, built)).toBeLessThanOrEqual(12);
  });

  it('comic takes its small drawing at 30 px and below; the others have one', () => {
    expect(SMALL_MARK_MAX).toBe(30);
    expect(markPath('comic', 30)).toContain(COMIC_GLYPH_SMALL);
    expect(markPath('comic', 31)).toContain(MARK_GLYPH.comic);
    for (const mark of MARKS.filter((m) => m !== 'comic')) expect(markPath(mark, 16)).toBe(markPath(mark));
  });
});

describe('a mark on a page', () => {
  it('is one path in the page’s ink with a real hole: no colour, no mask and no id that could clash', () => {
    for (const mark of MARKS) {
      const html = renderToStaticMarkup(React.createElement(BrandMark, { mark }));
      expect(html).toBe(`<svg width="28" height="28" viewBox="0 0 64 64" aria-hidden="true" data-mark="${mark}"><path fill="currentColor" fill-rule="evenodd" d="${markPath(mark, 28)}"></path></svg>`);
    }
  });

  it('shows the page through the glyph in light, dark and Paper', async () => {
    for (const [ink, paper] of [[INK, '#ffffff'], [PAPER, INK], ['#29221c', '#fbf8f0']]) {
      for (const mark of MARKS) {
        const svg = renderToStaticMarkup(React.createElement(BrandMark, { mark, size: 64 })).replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" color="${ink}" `);
        const page = await pixels(await sharp({ create: { width: 64, height: 64, channels: 4, background: paper } }).composite([{ input: Buffer.from(svg) }]).png().toBuffer());
        const seen = new Set<string>();
        for (let i = 0; i < page.data.length; i += 4) seen.add([...page.data.subarray(i, i + 3)].join());
        expect(at(page, 32, 4).slice(0, 3), `${mark}: the tile`).toEqual(hex(ink));
        expect(at(page, 0, 0).slice(0, 3), `${mark}: the corner`).toEqual(hex(paper));
        // A point inside each glyph: the body of the D, the balloon, the lower panel, the bracket.
        const [x, y] = { main: [16, 32], chat: [26, 41], comic: [16, 45], stream: [16, 32] }[mark];
        expect(at(page, x, y).slice(0, 3), `${mark}: the glyph`).toEqual(hex(paper));
      }
    }
  });

  /** The program's files, Stream Studio's too (the class guards leave live/ out). */
  const STREAM = readdirSync(path.join(APP_ROOT, 'live'), { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
    .map((f) => `live/${f}`);
  const FILES = [...listScannedFiles(), ...STREAM];
  /** A notification takes an address, not a component. */
  const NAMES_ICONS = ['live/monitor/push.ts'];

  it('is never a letter typed into a tile, nor an icon file put into a page', () => {
    expect(STREAM.length).toBeGreaterThan(100);
    for (const file of FILES) {
      const source = read(file);
      expect(source, `${file}: use BrandMark`).not.toMatch(/aria-hidden[^>]*>\s*D\s*<\//);
      expect(source, `${file}: use BrandMark`).not.toMatch(/<img[^>]*(?:stream-studio|-mark\.svg|icons\/(?:app|comics|chat|stream)-)/);
      if (!NAMES_ICONS.includes(file)) expect(source, `${file}: use BrandMark`).not.toMatch(/\bMARK_ICON\b|\bCOMICS_APPLE_TOUCH_ICON\b/);
    }
  });

  // With forced colours (high contrast) an svg that has a colour of its own keeps it: near-black on black. One without
  // follows its parent. So the ink is on the element around the mark, and `className` says size and place only.
  it('takes its ink from what it sits in, and its size in rem in the main app', () => {
    let seen = 0;
    for (const file of FILES) {
      const source = read(file);
      for (const [tag] of source.matchAll(/<(?:BrandMark|HeaderMark|StreamStudioMark)\b[^>]*>/g)) {
        seen += 1;
        const given = /className=(?:"([^"]*)"|\{([^}]*)\})/.exec(tag);
        // A name of this file (`className={CARD_MARK}`) is read where it is set.
        const named = given?.[2] && new RegExp(`const ${given[2]} = '([^']*)'`).exec(source)?.[1];
        const classes = given?.[1] ?? named ?? given?.[2] ?? '';
        expect(classes, `${file}: ${tag}`).not.toMatch(/\b(?:INK|MUTED|text-)/);
        const size = Number(/\bsize=\{(\d+)\}/.exec(tag)?.[1] ?? 28);
        if (/^components\//.test(file) && tag.startsWith('<BrandMark')) expect(classes.split(' '), `${file}: ${tag}`).toContain(`size-${size / 4}`);
      }
    }
    expect(seen).toBeGreaterThan(12);
  });

  it('with a title it is a picture of that name', () => {
    const html = renderToStaticMarkup(React.createElement(BrandMark, { mark: 'stream', title: 'Stream Studio' }));
    expect(html).toContain('role="img" aria-label="Stream Studio"');
    expect(html).not.toContain('aria-hidden');
  });
});

describe('the icon files', () => {
  const png = ICON_FILES.filter(([, , size]) => size) as Array<[string, string, number]>;
  const committed = (file: string) => readFileSync(path.join(APP_ROOT, 'public', file));

  it('are what the script draws from the marks today, ink and paper only', async () => {
    for (const [file, drawing] of ICON_FILES.filter(([, , size]) => !size)) expect(committed(file).toString('utf8'), `${file}: ${REGENERATE}`).toBe(drawing);
    for (const [file, drawing, size] of png) expect(await unlike(committed(file), await renderPng(drawing, size)), `${file}: ${REGENERATE}`).toBeLessThanOrEqual(size);
    for (const [file, drawing] of SOURCE_FILES) expect(read(`docs/design/brand/${file}`), REGENERATE).toBe(drawing);
    for (const [file, drawing] of ICON_FILES) {
      for (const [colour] of drawing.matchAll(/#[0-9a-f]+/gi)) expect(new Set(hex(colour)).size, `${file}: ${colour} has a hue`).toBe(1);
      expect(drawing).not.toMatch(/url\(|gradient|rgba?\(|hsl/i);
    }
  });

  it('a tab icon paints both colours and swaps them on a dark device', () => {
    for (const mark of MARKS) {
      const svg = committed(MARK_ICON[mark].svg.split('?')[0]).toString('utf8');
      expect(svg).toContain(`<style>.tile{fill:${INK}}.glyph{fill:${PAPER}}@media (prefers-color-scheme:dark){.tile{fill:${PAPER}}.glyph{fill:${INK}}}</style>`);
      expect(svg.match(/<path class="(?:tile|glyph)"/g)).toHaveLength(2);
      expect(svg).toContain(markPath(mark, 16).slice(markPath(mark, 16).indexOf('Z') + 1));
    }
  });

  it('an icon for any page has clear corners and an edge that shows on black; a full-bleed one fills its square', async () => {
    const luminance = (value: string) => hex(value)[0];
    // Against #000: the edge and the plate must be there to be seen, and stay dark enough to carry the light glyph.
    expect(luminance(EDGE)).toBeGreaterThanOrEqual(0x40);
    expect(luminance(PLATE)).toBeGreaterThanOrEqual(0x18);
    expect(luminance(PLATE)).toBeLessThanOrEqual(0x24);
    for (const [file, , size] of png.filter(([f]) => !f.includes('badge'))) {
      const picture = await pixels(committed(file));
      expect([picture.info.width, picture.info.height], file).toEqual([size, size]);
      const bleeds = /maskable|apple-touch/.test(file);
      if (bleeds) {
        expect(picture.data.every((v, i) => i % 4 !== 3 || v === 255), `${file}: a clear pixel`).toBe(true);
        expect(at(picture, 0, 0).slice(0, 3), file).toEqual(hex(PLATE));
      } else {
        expect(at(picture, 0, 0)[3], `${file}: the corner`).toBe(0);
        expect(at(picture, size / 2, 0).slice(0, 3), `${file}: the edge`).toEqual(hex(EDGE));
        expect(at(picture, size / 2, Math.round(size / 16)).slice(0, 3), `${file}: the tile`).toEqual(hex(INK));
      }
    }
  });

  it('a maskable icon keeps its glyph inside the safe circle (80% of the square)', async () => {
    for (const [file, , size] of png.filter(([f]) => f.includes('maskable'))) {
      const { data } = await pixels(committed(file));
      let farthest = 0;
      for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) if (data[(y * size + x) * 4] > 128) farthest = Math.max(farthest, Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2));
      expect(farthest, file).toBeLessThan(size * 0.4);
      expect(farthest, `${file}: the glyph is drawn`).toBeGreaterThan(size * 0.25);
    }
  });

  it('the notification badge is the glyph alone: a phone uses only its outline', async () => {
    const { data } = await pixels(committed(STREAM_BADGE.split('?')[0]));
    const solid = data.filter((v, i) => i % 4 === 3 && v > 128).length / (data.length / 4);
    expect(solid).toBeGreaterThan(0.15);
    expect(solid).toBeLessThan(0.5);
  });

  it('every address of one carries today’s revision and leads to a file, so no cache can mix old and new', () => {
    expect(MARK_REV, REGENERATE).toBe(markRev());
    const named = [...Object.values(MARK_ICON).flatMap((icon) => [icon.svg, icon.png]), COMICS_APPLE_TOUCH_ICON, STREAM_BADGE];
    for (const rel of REV_FILES) {
      const refs = [...read(rel).matchAll(ICON_REF)].map(([, , file, rev]) => `${file}${rev ?? ''}`);
      expect(refs.length, rel).toBeGreaterThan(0);
      named.push(...refs);
    }
    for (const url of named) {
      expect(url, REGENERATE).toMatch(new RegExp(String.raw`\?v=${MARK_REV}$`));
      expect(existsSync(path.join(APP_ROOT, 'public', url.split('?')[0])), url).toBe(true);
    }
  });

  it('the two splashes hold today’s drawing', () => {
    for (const [page, mark] of [['index.html', 'main'], ['live.html', 'stream']] as const) {
      const found = [...read(page).matchAll(SPLASH_MARK)];
      expect(found.map((m) => m[3]), page).toEqual([mark]);
      expect(read(page), REGENERATE).toContain(`d="${markPath(mark, Number(found[0][2]))}"`);
    }
  });

  it('a painted mark is a tile and a glyph in the two colours asked for', () => {
    const svg = paintedMarkSvg('comic', { size: 36, tile: PAPER, glyph: INK });
    expect(svg).toContain('width="36" height="36"');
    expect([...svg.matchAll(/fill="(#\w+)"/g)].map((m) => m[1])).toEqual([PAPER, INK]);
    expect(svg).toContain(MARK_GLYPH.comic);
  });
});
