// @vitest-environment node
// New comic's chips become the comic (startSetup.ts, through simpleDefaultsFor): the Format, Feel and Look lines, a
// Library book's own page lines, and what the words ask for, all free on the one set-up. Kids books keep their own shape,
// lettering and calm layouts; a look somebody already chose is never replaced. Synthetic ideas only: no network, $0.
import { describe, expect, it } from 'vitest';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities.js';
import { createEmptyDoc, type ComicDoc, type RefAsset } from '../../../shared/comic/doc.js';
import { defaultLayoutFormat } from '../../../shared/comic/composition/family.js';
import { applyOps } from '../../../shared/comic/ops.js';
import { sanitizePatchOps } from './jobs.js';
import { simpleDefaultsFor } from './simpleStart.js';
import { turnVoiceOf } from './voice.js';

const SIMPLE: StudioCaps = { ...DEFAULT_CAPS, simple: true };
const YOUNG: StudioCaps = { ...SIMPLE, youngCreator: true };
const COMPOSED: StudioCaps = { ...SIMPLE, composedPages: true };
const drawing: RefAsset = { path: 'refs/inbox/drawing-1.webp', caption: 'a crayon dragon', photo: false, addedBy: 'user' } as RefAsset;

const start = (text: string, caps: StudioCaps = SIMPLE, images: RefAsset[] = [], change?: (d: ComicDoc) => void) => {
  const doc = createEmptyDoc('start_setup', 'Untitled comic', 1_700_000_000_000);
  if (caps.composedPages) doc.format = { ...doc.format, ...defaultLayoutFormat('comic', false) };
  change?.(doc);
  const out = simpleDefaultsFor({ caps }, doc, turnVoiceOf({ caps }, doc, { text }), text, images);
  // Everything it writes is what a client may write back, so the receipt's Undo and Redo apply (a drawing's own ops need
  // the uploaded file, which simpleStart.test.ts covers).
  if (out.ops.length && !images.length) expect(sanitizePatchOps(doc, out.ops, { caps } as Parameters<typeof sanitizePatchOps>[2])).toHaveLength(out.ops.length);
  return { out, doc: applyOps(doc, out.ops) };
};

describe('the chips a start sends', () => {
  it('make the comic: its kind, pages, reading direction, feel and look', () => {
    const { doc, out } = start('A baker who only opens at night.\n\nFormat: 8-page manga.\nFeel: Mysterious.\nLook: Noir ink.');
    expect(doc.format).toMatchObject({ kind: 'manga', pageCount: 8, readingDirection: 'rtl', pageAspect: '2:3' });
    expect(doc.brief.tone).toBe('Mystery');
    expect(doc.style.presetId).toBe('noir-ink');
    expect(out.presetId).toBe('noir-ink');
  });

  it.each([
    ['strip', 'Format: 1-page strip.', { kind: 'strip', pageCount: 1, pageAspect: '4:1' }],
    ['webtoon', 'Format: webtoon.', { kind: 'webtoon', pageCount: 6, pageAspect: '9:16' }],
    ['picture book', 'Format: 6-page picture book.', { kind: 'storybook', pageCount: 6, pageAspect: '3:4' }],
    ['length alone', 'Format: 12 pages.', { kind: 'comic', pageCount: 12, pageAspect: '2:3' }]
  ])('%s', (_name, line, format) => {
    expect(start(`A cat on a roof.\n\n${line}`).doc.format).toMatchObject(format);
  });

  it('the words ask for the same things, and a chip wins over them', () => {
    expect(start('A funny 12-page manga about a goose').doc).toMatchObject({ format: { kind: 'manga', pageCount: 12 }, brief: { tone: 'Funny' } });
    expect(start('A funny 12-page manga about a goose.\n\nFormat: 4-page comic.').doc.format).toMatchObject({ kind: 'comic', pageCount: 4, readingDirection: 'ltr' });
  });

  it('a written range comes to its middle, and the length the person settled on wins over the words', () => {
    expect(start('A goose who guards a lighthouse, 15-20 pages').doc.format.pageCount).toBe(18);
    expect(start('A goose who guards a lighthouse, 15-20 pages.\n\nFormat: 8 pages.').doc.format.pageCount).toBe(8);
  });

  it('left to the studio, a grown-up’s comic keeps its format and gets the look that fits the feel', () => {
    const { doc, out } = start('A lighthouse keeper finds a map.');
    expect(doc.format).toMatchObject({ kind: 'comic', pageCount: 6 });
    expect(out.presetId).toBeTruthy();
  });

  it('a look in their own words is the look; one already on the comic stays', () => {
    const own = start('A fox learns to paint.\n\nFormat: Storybook, 6 pages\nLook: Ink wash').doc;
    expect(own.style).toMatchObject({ status: 'drafted', name: 'Ink wash' });
    expect(own.style.presetId).toBeUndefined();
    const adopted = start('A fox.\n\nArt direction: Black-and-white manga. Black ink and screentone.', SIMPLE, [], (d) => {
      d.style = { ...d.style, status: 'drafted', name: 'Margin Notes', spec: 'Black ink.' };
    }).doc;
    expect(adopted.style.name).toBe('Margin Notes');
    expect(adopted.format.colorMode).toBe('color');
    expect(start('A fox.\n\nArt direction: Black-and-white manga. Black ink and screentone.').doc.format.colorMode).toBe('bw');
  });

  it('a long pasted script keeps its chips: the message is cut short, the saved source is whole', () => {
    const script = `PAGE 1\nRain on the harbour.\n\nPAGE 2\nThe ferry leaves.\n\nPAGE 3\nNobody is on it.\n\nFormat: manga.\nLook: Noir ink.`;
    const { doc } = start('PAGE 1…\n\n[Pasted 9,000 words — saved as the source script. Call save_source (no text) to read it.]', SIMPLE, [], (d) => {
      d.source = { ...d.source, script };
    });
    expect(doc.format).toMatchObject({ kind: 'manga', pageCount: 3 });
    expect(doc.style.presetId).toBe('noir-ink');
  });

  it('a format somebody already set is theirs', () => {
    const { doc } = start('A fox.\n\nFormat: 8-page manga.', SIMPLE, [], (d) => {
      d.format = { ...d.format, pageCount: 3 };
    });
    expect(doc.format).toMatchObject({ kind: 'comic', pageCount: 3 });
  });
});

describe('drawings beside a look', () => {
  it('drawings alone are the look and the hero; with a look they picked, the hero only', () => {
    const alone = start('My dragon.', SIMPLE, [drawing]).doc;
    expect(alone.style.refs).toHaveLength(1);
    const { doc, out } = start('My dragon.\n\nLook: Retro pop.', SIMPLE, [drawing]);
    expect(doc.style.presetId).toBe('retro-pop');
    expect(doc.style.refs).toHaveLength(0);
    expect(doc.cast.find((c) => c.tier === 'lead')!.refs.map((r) => r.path)).toEqual([drawing.path]);
    const card = out.card!;
    if (card.type !== 'options') throw new Error('no card');
    expect(card.choices.find((c) => c.id === card.picked)?.label).toBe('Just the hero');
    expect(card.question).not.toMatch(/look/i);
  });
});

describe('a Library book’s page lines', () => {
  const LIBRARY = 'Format: 8-page comic, landscape, left to right.\nDesign: glass-hills\nLayout: cinematic\nPage shape: 16:9';
  it('bring its layouts, its page shape and its design where composed pages are on, and are ignored where they are off', () => {
    const { doc } = start(`A ferry at night.\n\n${LIBRARY}`, COMPOSED);
    expect(doc.format).toMatchObject({ layoutFamily: 'cinematic', pageAspect: '16:9', lettering: 'overlay' });
    expect(doc.pageDesign?.id).toBe('glass-hills');
    const off = start(`A ferry at night.\n\n${LIBRARY}`).doc;
    expect(off.format).toMatchObject({ pageAspect: '3:2', pageCount: 8 });
    expect(off.pageDesign).toBeUndefined();
  });

  it('another kind lays its pages out like one', () => {
    expect(start('A cat.\n\nFormat: 8-page manga.', COMPOSED).doc.format).toMatchObject({ layoutFamily: 'manga' });
    expect(start('A cat.\n\nFormat: 1-page strip.', COMPOSED).doc.format).toMatchObject({ layoutFamily: 'strip' });
  });

  it('page layouts the person chose before starting stay', () => {
    const chose = (d: ComicDoc) => { d.format.layoutFamily = 'action'; d.format.layoutVariety = 'bold'; };
    expect(start('A cat.\n\nFormat: 8-page manga.', COMPOSED, [], chose).doc.format).toMatchObject({ kind: 'manga', layoutFamily: 'action', layoutVariety: 'bold' });
    // A young reader's books don't have those.
    expect(['picturebook', 'quiet', 'classic']).toContain(start('A cat.\n\nFormat: 8-page manga.', { ...COMPOSED, youngCreator: true }, [], chose).doc.format.layoutFamily);
  });

  it('a young creator’s book stays calm whatever the line says', () => {
    const { doc } = start('A cat.\n\nFormat: 8-page manga, portrait, right to left.\nLayout: action', { ...COMPOSED, youngCreator: true });
    expect(['picturebook', 'quiet', 'classic']).toContain(doc.format.layoutFamily);
    expect(doc.letterStyle?.presetId).toBe('storybook');
  });
});

describe('a young creator', () => {
  it('gets the kids book, with a chip’s kind and length on it, never past twelve pages', () => {
    expect(start('A dragon who makes pancakes', YOUNG).doc.format).toMatchObject({ kind: 'storybook', pageCount: 4 });
    const { doc } = start('A dragon who makes pancakes.\n\nFormat: 24-page webtoon.', YOUNG);
    expect(doc.format).toMatchObject({ kind: 'webtoon', pageCount: 12 });
    expect(doc.brief.audience).toBe('Kids');
    expect(doc.letterStyle?.presetId).toBe('storybook');
  });

  it('gets the length its words ask for: a range’s middle and a script’s own pages, inside twelve', () => {
    expect(start('A dragon who makes pancakes, 4 to 8 pages', YOUNG).doc.format.pageCount).toBe(6);
    expect(start('A dragon who makes pancakes, 15-20 pages', YOUNG).doc.format.pageCount).toBe(12);
    expect(start('PAGE 1\nA dragon yawns.\nPAGE 2\nPancakes!\nPAGE 3\nMore pancakes!', YOUNG).doc.format.pageCount).toBe(3);
  });
});
