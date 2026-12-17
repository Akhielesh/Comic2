// @vitest-environment node
// The designed link cards (PUB-1 ogTemplates.ts): every template paints the SAME plan the Publish sheet previews,
// 1200×630, ≤ 300 KB, from synthetic pictures; the designs look different from one another (dHash); user words reach
// Pango escaped; the file name follows the plan. Synthetic doc and pictures only; no network.
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { CARD_TEMPLATES, type CardTemplate } from '../../../../shared/comic/release/card.js';
import { cardLayout, type CardLayoutPlan } from '../../../../shared/comic/release/cardLayout.js';
import { cardInputOf, cardMeta } from '../../../../shared/comic/release/cardInput.js';
import { estimateMeasure } from '../../../../shared/comic/lettering/layout.js';
import { releaseDoc } from '../../../../shared/comic/release/__fixtures__/releaseDoc.js';
import { dHashImage } from '../assets.js';
import { OG_H, OG_W } from './ogImage.js';
import { pangoFamilies, renderTemplateCard, sourceKey, templateOgHash } from './ogTemplates.js';
import { buildTeaserOg, teaserPathsOf } from './teaser.js';

/** A synthetic picture: a two-colour diagonal split with a few blocks, so crops and blurs differ visibly. */
const picture = async (a: string, b: string, seed: number): Promise<Buffer> => {
  const blocks = Array.from({ length: 6 }, (_v, i) => `<rect x="${(i * 260 + seed * 37) % 1400}" y="${(i * 410 + seed * 53) % 2200}" width="220" height="300" fill="${i % 2 ? '#ffffff' : '#111111'}"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="2400"><rect width="1600" height="2400" fill="${a}"/><polygon points="0,2400 1600,0 1600,2400" fill="${b}"/>${blocks}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
};

const COLOURS: Array<[string, string]> = [
  ['#1d3557', '#e63946'],
  ['#2a9d8f', '#e9c46a'],
  ['#264653', '#f4a261'],
  ['#6a4c93', '#ffca3a'],
  ['#3a86ff', '#ff006e'],
  ['#8ac926', '#1982c4'],
  ['#ff595e', '#6a994e']
];

const planFor = (template: CardTemplate, title = 'The Lantern Thief'): CardLayoutPlan => {
  const doc = releaseDoc();
  doc.cover = { ...doc.cover, badge: { kind: 'text', text: 'No. 2' } };
  doc.release = { v: 1, card: { template, ...(template === 'poster' ? { line: 'Mira and the Lantern Market' } : {}) } };
  const input = cardInputOf(doc, { title, meta: cardMeta(doc, doc.pages.length), chip: 'Rated PG', lang: 'en', themeColor: '#1d3557', hasCover: true });
  return cardLayout(input, estimateMeasure);
};

const picturesFor = async (plan: CardLayoutPlan): Promise<Map<string, Buffer>> => {
  const out = new Map<string, Buffer>();
  let i = 0;
  for (const img of plan.images) {
    const key = sourceKey(img.src);
    if (out.has(key)) continue;
    const [a, b] = COLOURS[i % COLOURS.length];
    out.set(key, await picture(a, b, i));
    i += 1;
  }
  return out;
};

const hamming = (a: string, b: string): number => {
  let n = 0;
  for (let i = 0; i < a.length; i += 1) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) {
      n += x & 1;
      x >>= 1;
    }
  }
  return n;
};

describe('designed link cards (ogTemplates)', () => {
  it('every design renders a 1200×630 JPEG of at most 300 KB, and the designs look different from one another', { timeout: 60_000 }, async () => {
    const hashes: Record<string, string> = {};
    for (const template of CARD_TEMPLATES.filter((t) => t !== 'cover')) {
      const plan = planFor(template);
      expect(plan.images.length + plan.texts.length).toBeGreaterThan(0);
      const out = await renderTemplateCard(plan, await picturesFor(plan));
      const meta = await sharp(out.jpeg).metadata();
      expect([meta.format, meta.width, meta.height], template).toEqual(['jpeg', OG_W, OG_H]);
      expect(out.jpeg.byteLength, template).toBeLessThanOrEqual(300 * 1024);
      hashes[template] = await dHashImage(out.jpeg);
    }
    const names = Object.keys(hashes);
    expect(names.sort()).toEqual(['issue', 'panel', 'peek', 'poster', 'quote']);
    for (let i = 0; i < names.length; i += 1)
      for (let j = i + 1; j < names.length; j += 1) expect(hamming(hashes[names[i]], hashes[names[j]]), `${names[i]} vs ${names[j]}`).toBeGreaterThanOrEqual(12);
  });

  it('a title with markup and ampersands is drawn as words (escaped), never as Pango markup', async () => {
    const plan = planFor('poster', 'Tom & Jerry <span foreground="red">x</span>');
    expect(plan.texts.some((t) => t.lines.join(' ').includes('&'))).toBe(true);
    const out = await renderTemplateCard(plan, await picturesFor(plan));
    expect((await sharp(out.jpeg).metadata()).width).toBe(OG_W);
  });

  it('a missing or unreadable picture leaves its place on the ground colour (the card still renders)', async () => {
    const plan = planFor('panel');
    const pictures = new Map<string, Buffer | null>(plan.images.map((img) => [sourceKey(img.src), Buffer.from('not an image')]));
    const out = await renderTemplateCard(plan, pictures);
    expect((await sharp(out.jpeg).metadata()).height).toBe(OG_H);
    const none = await renderTemplateCard(plan, new Map());
    expect(none.jpeg.byteLength).toBeGreaterThan(0);
  });

  it('the file name follows the plan and the pictures: same card, same name; any change, a new name', () => {
    const plan = planFor('quote');
    const paths = { cover: 'pub/K/cover-aaaaaaaaaaaa.webp' };
    const hash = templateOgHash(plan, paths);
    expect(hash).toMatch(/^[0-9a-f]{12}$/);
    expect(templateOgHash(planFor('quote'), { ...paths })).toBe(hash);
    expect(templateOgHash(planFor('quote', 'Another Title'), paths)).not.toBe(hash);
    expect(templateOgHash(plan, { cover: 'pub/K/cover-bbbbbbbbbbbb.webp' })).not.toBe(hash);
    expect(templateOgHash(planFor('issue'), paths)).not.toBe(hash);
  });

  it('draws masthead faces with the vendored family and falls back through Noto (no tofu)', () => {
    expect(pangoFamilies('luckiest-guy').startsWith('Luckiest Guy,Noto Sans')).toBe(true);
    expect(pangoFamilies('bowlby-one-sc').startsWith('Bowlby One SC,')).toBe(true);
    expect(pangoFamilies('noto-sans')).toMatch(/^Noto Sans,/);
    expect(pangoFamilies('nonexistent-face' as never)).toMatch(/^Noto Sans,/);
  });
});

describe('the Coming soon link card (PUB-5 teaser.ts)', () => {
  const RELEASE = Date.UTC(2026, 11, 18, 18, 0);
  const input = (over: Partial<Parameters<typeof buildTeaserOg>[0]> = {}) => {
    const files = new Map<string, Buffer>();
    return {
      files,
      args: {
        languages: ['en', 'es'],
        titleFor: (lang: string) => (lang === 'es' ? 'El ladrón de linternas' : 'The Lantern Thief'),
        sourceLang: 'en',
        sourceTitle: 'The Lantern Thief',
        meta: 'Comic · 6 pages',
        rating: 'PG' as const,
        releaseAt: RELEASE,
        tz: 'Europe/London',
        assetKey: 'Kteaser000000000000000',
        coverPath: 'pub/Kteaser000000000000000/cover-aaaaaaaaaaaa.webp',
        readCover: () => picture('#1d3557', '#e63946', 1),
        put: async (path: string, jpeg: Buffer) => void files.set(path, jpeg),
        ...over
      }
    };
  };

  it('paints one 1200×630 card per language over the cover, says the time in English, and reuses an unchanged card', { timeout: 60_000 }, async () => {
    const { files, args } = input();
    const first = await buildTeaserOg(args);
    expect(Object.keys(first.ogTeaser).sort()).toEqual(['en', 'es']);
    expect(first.written).toHaveLength(2);
    for (const lang of ['en', 'es']) {
      const card = first.ogTeaser[lang]!;
      expect(card.path).toMatch(/^pub\/Kteaser000000000000000\/og-/);
      expect(card.alt).toContain('Out Fri 18 Dec · 6:00 pm GMT');
      const meta = await sharp(files.get(card.path)!).metadata();
      expect([meta.format, meta.width, meta.height]).toEqual(['jpeg', OG_W, OG_H]);
      expect(files.get(card.path)!.byteLength).toBeLessThanOrEqual(300 * 1024);
    }
    expect(first.ogTeaser.es!.alt).toBe('Coming soon: El ladrón de linternas. Out Fri 18 Dec · 6:00 pm GMT');
    // The same release again draws nothing; a moved release is a new file.
    const again = await buildTeaserOg({ ...args, previous: first.ogTeaser });
    expect(again.written).toEqual([]);
    expect(again.ogTeaser).toEqual(first.ogTeaser);
    const moved = await buildTeaserOg({ ...args, previous: first.ogTeaser, releaseAt: RELEASE + 86_400_000 });
    expect(moved.written).toHaveLength(2);
    expect(moved.ogTeaser.en!.path).not.toBe(first.ogTeaser.en!.path);
  });

  it('a card that fails to paint is left out (the link falls back to its own card), never failing the publish', async () => {
    const { args } = input({ render: async () => Promise.reject(new Error('no pango')) });
    const out = await buildTeaserOg(args);
    expect(out).toEqual({ ogTeaser: {}, written: [] });
    expect(teaserPathsOf({ ogTeaser: { en: { path: 'pub/K/og-en-a.jpg' }, es: { nope: 1 } } })).toEqual(['pub/K/og-en-a.jpg']);
    expect(teaserPathsOf(null)).toEqual([]);
  });
});
