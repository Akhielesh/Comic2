// PUB-1 release design: data, ops, copy rules, picks, design checks and the card geometry (synthetic comic only).

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, normalizeDoc, type ComicDoc } from '../doc';
import { applyOps, CLIENT_PATCHABLE_OPS } from '../ops';
import { inverseOps as invertOps } from '../undo';
import { publishableText } from '../safety';
import { estimateMeasure } from '../lettering/layout';
import { CARD_TEMPLATES, cleanLine, issueNumeralOf, normalizeCoverBadge, normalizeRelease, normalizeReleaseCard, releaseCardOf } from './card';
import { copyCheck, copyFactsOf, passingCopy } from './copyCheck';
import { quotePick } from './quotePick';
import { cropPick, fitCrop, pictureablePages } from './cropPick';
import { contrastRatio, ensureContrast, faceCover, facesClear, hammingHex, luminance, luminanceOfHex, squareSafe, swatchesOf, SQUARE_SAFE } from './designChecks';
import { cardLayout, teaserCardLayout, textBoxes, CARD_CROP_ASPECT, type CardInput } from './cardLayout';
import { cardInputOf, cardMeta, cardTemplateReady, drawnCardOf } from './cardInput';
import { releaseDoc } from './__fixtures__/releaseDoc';
import { MASTHEAD_PRESETS, mastheadBox, thirdOf } from '../lettering/masthead';
import { releaseLookOf as lookOf, releaseLookOps as lookOps, releaseLookUndoOps } from './look';
import { planCoverTitle } from '../lettering/coverTitle';
import { sharedTexts, mentionPlaceWords } from '../handmade/privacy';

describe('release data', () => {
  it('a doc without release fields normalizes byte-identical', () => {
    const doc = createEmptyDoc('p1', 'Plain', 1);
    const once = normalizeDoc(JSON.parse(JSON.stringify(doc)));
    expect(normalizeDoc(JSON.parse(JSON.stringify(once)))).toEqual(once);
    expect('release' in once).toBe(false);
    expect(Object.keys(once.cover)).toEqual(['render']);
  });

  it('clamps and drops malformed values', () => {
    const raw = createEmptyDoc('p1', 'X', 1) as unknown as Record<string, unknown>;
    raw.cover = { render: { status: 'none', history: [] }, kicker: `  ${'k'.repeat(60)}\n`, badge: { kind: 'text', text: 'No. 12345678901' }, source: { kind: 'page', pageId: 'pg_1', box: { x: -1, y: 0, w: 2, h: 0.5 } }, titleStyle: { preset: 'nope' } };
    raw.release = { v: 1, card: { template: 'quote', line: 'L'.repeat(60), tone: 'neon', swatch: '#ABCDEF', crop: { pageId: '../x', box: { x: 0, y: 0, w: 1, h: 1 } } } };
    const doc = normalizeDoc(raw as unknown as ComicDoc);
    expect(doc.cover.kicker).toHaveLength(40);
    expect(doc.cover.badge).toEqual({ kind: 'text', text: 'No. 12345678' });
    expect(doc.cover.source).toEqual({ kind: 'page', pageId: 'pg_1', box: { x: 0, y: 0, w: 1, h: 0.5 } });
    expect(doc.cover.titleStyle).toEqual({});
    expect(doc.release).toEqual({ v: 1, card: { template: 'quote', line: 'L'.repeat(40), swatch: '#abcdef' } });
    expect(normalizeRelease({ v: 1, card: { template: 'billboard' } })).toBeUndefined();
    expect(normalizeCoverBadge({ kind: 'issue' })).toBeUndefined();
    expect(cleanLine('a b\tc', 40)).toBe('a b c');
  });

  it('the release op sets and clears the card, and Undo puts it back', () => {
    expect(CLIENT_PATCHABLE_OPS.has('release')).toBe(true);
    const doc = createEmptyDoc('p1', 'X', 1);
    const ops = [{ op: 'release' as const, card: { template: 'poster' as const, line: 'Mira runs' } }];
    const next = applyOps(doc, ops);
    expect(releaseCardOf(next)).toEqual({ template: 'poster', line: 'Mira runs' });
    const back = applyOps(next, invertOps(doc, ops));
    expect(back.release).toBeUndefined();
    expect(applyOps(doc, [{ op: 'release', card: { template: 'nope' } as never }]).release).toBeUndefined();
  });

  it('a cover patch clears a kicker to absent, never to null', () => {
    const doc = applyOps(createEmptyDoc('p1', 'X', 1), [{ op: 'cover', patch: { kicker: 'A Lantern story' } }]);
    const cleared = applyOps(doc, invertOps(createEmptyDoc('p1', 'X', 1), [{ op: 'cover', patch: { kicker: 'A Lantern story' } }]));
    expect(doc.cover.kicker).toBe('A Lantern story');
    expect('kicker' in cleared.cover).toBe(false);
  });

  it('publishable text gains the kicker, badge and card line only when set', () => {
    const doc = releaseDoc();
    const before = publishableText(doc);
    const withExtras = { ...doc, cover: { ...doc.cover, kicker: 'Book one', badge: { kind: 'text' as const, text: 'No. 2' } }, release: { v: 1 as const, card: { template: 'poster' as const, line: 'Mira wants her lights back' } } };
    expect(publishableText({ ...doc, release: undefined })).toBe(before);
    const after = publishableText(withExtras);
    expect(after.startsWith(before)).toBe(true);
    expect(after).toContain('Book one\nNo. 2\nMira wants her lights back');
  });

  it('reads the issue number from the badge', () => {
    expect(issueNumeralOf({ kind: 'text', text: 'No. 2' })).toBe('2');
    expect(issueNumeralOf({ kind: 'text', text: 'Special' })).toBeUndefined();
    expect(issueNumeralOf(undefined)).toBeUndefined();
  });
});

describe('copyCheck', () => {
  const facts = copyFactsOf(releaseDoc());
  const golden: Array<[string, string[]]> = [
    ['Mira chases the missing lanterns', []],
    ['A night at the Lantern Market', []],
    ['An epic must-read adventure!', ['hype', 'no_name']],
    ['Read Mira at comics.example.com', ['link']],
    ['Ask @mira_fan about Mira', ['handle']],
    ['Mira, only $2 today', ['price']],
    ['', ['empty']],
    ['Mira and Toma search every rooftop, river and bridge in town', ['too_long']],
    ['The thief was the moon all along', ['spoiler']],
    ['Someone loses something', ['no_name']]
  ];
  it.each(golden)('%s', (text, problems) => {
    expect(copyCheck(text, facts).problems).toEqual(problems.length ? problems : []);
  });
  it('kids get short, plain words', () => {
    const kids = { ...facts, kids: true };
    expect(copyCheck('Mira finds extraordinarily luminous lanterns', kids).problems).toContain('kids_words');
    expect(copyCheck('Mira finds the lost lights', kids).ok).toBe(true);
  });
  it('a quoted line of the book needs no name', () => {
    expect(copyCheck('Where did the lanterns go?', facts, { needName: false }).ok).toBe(true);
    expect(passingCopy(['epic!', 'Mira looks up', 'Mira looks up', 'Toma rows on'], facts)).toEqual(['Mira looks up', 'Toma rows on']);
  });
});

describe('quotePick', () => {
  it('spoken lines of the lead, 3–14 words, from the first 60% only', () => {
    const picks = quotePick(releaseDoc());
    expect(picks.length).toBeGreaterThan(0);
    for (const p of picks) {
      expect(p.speaker).toBe('Mira');
      expect(p.n).toBeLessThanOrEqual(3);
      const words = p.text.split(/\s+/).length;
      expect(words).toBeGreaterThanOrEqual(3);
      expect(words).toBeLessThanOrEqual(14);
    }
    expect(picks.map((p) => p.text)).not.toContain('The thief was the moon all along.');
    // A feeling or a question first.
    expect(/[!?]/.test(picks[0].text)).toBe(true);
  });
});

describe('cropPick', () => {
  it('never offers the last 20% of the pages, keeps faces, and is at least 600 px short', () => {
    const doc = releaseDoc(5);
    expect(pictureablePages(doc).map((p) => p.n)).toEqual([1, 2, 3, 4]);
    const picks = cropPick(doc, { aspect: CARD_CROP_ASPECT, count: 6 });
    expect(picks.length).toBeGreaterThan(0);
    for (const p of picks) {
      expect(p.n).toBeLessThanOrEqual(4);
      expect(p.shortPx).toBeGreaterThanOrEqual(600);
      expect(p.box.x).toBeGreaterThanOrEqual(0);
      expect(p.box.x + p.box.w).toBeLessThanOrEqual(1.0001);
      expect(Math.abs((p.box.w * 1600) / (p.box.h * 2400) - CARD_CROP_ASPECT)).toBeLessThan(0.02);
    }
    expect(picks[0].faces).toBeGreaterThan(0);
    expect(picks[0].label).toMatch(/^Page \d, panel \d: /);
  });
  it('drops near-duplicates by hash', () => {
    const doc = releaseDoc(4);
    const all = cropPick(doc, { aspect: 1, count: 6 });
    const same = cropPick(doc, { aspect: 1, count: 6, hash: () => '0f0f0f0f0f0f0f0f' });
    expect(all.length).toBeGreaterThan(1);
    expect(same).toHaveLength(1);
  });
  it('fits the target shape around the focus, inside the page', () => {
    const box = fitCrop({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 }, 2 / 3, { w: 1000, h: 1500 }, { x: 0.95, y: 0.6 });
    expect(box.x + box.w).toBeLessThanOrEqual(1);
    expect(box.y + box.h).toBeLessThanOrEqual(1);
  });
});

describe('design checks', () => {
  it('contrast: white on light art gets an outline, ink on light art does not', () => {
    const light = luminance([240, 235, 220]);
    const dark = luminance([20, 22, 30]);
    const plain = { ...MASTHEAD_PRESETS.minimal.title, textColor: '#ffffff' };
    expect(ensureContrast(plain, light).changed).toBe(true);
    expect(ensureContrast(plain, light).style.textStroke?.color).toBe('#111111');
    expect(ensureContrast(plain, dark).changed).toBe(false);
    expect(ensureContrast({ ...plain, textColor: '#111111' }, light).changed).toBe(false);
    // The classic outline already reads on any art.
    expect(ensureContrast(MASTHEAD_PRESETS.classic.title, light).changed).toBe(false);
    expect(contrastRatio(1, 0)).toBeCloseTo(21, 0);
  });
  it('faces, the square and hashes', () => {
    const face = { x: 0.4, y: 0.4, w: 0.2, h: 0.2 };
    expect(faceCover({ x: 0, y: 0, w: 0.41, h: 0.41 }, face)).toBeCloseTo(0.0025, 3);
    expect(facesClear([{ x: 0, y: 0, w: 0.45, h: 0.45 }], [face])).toBe(false);
    expect(squareSafe({ x: SQUARE_SAFE.x, y: 10, w: 600, h: 100 })).toBe(true);
    expect(squareSafe({ x: 100, y: 10, w: 200, h: 100 })).toBe(false);
    expect(hammingHex('0000000000000000', 'ffffffffffffffff')).toBe(64);
    expect(hammingHex('0000000000000000', '000000000000000f')).toBe(4);
  });
  it('swatches come from the art’s own pixels', () => {
    const px: number[] = [];
    for (let i = 0; i < 300; i += 1) px.push(200, 30, 30, 255);
    for (let i = 0; i < 100; i += 1) px.push(30, 60, 200, 255);
    const sw = swatchesOf(px, 3);
    expect(sw[0]).toBe('#c81e1e');
    expect(sw).toContain('#1e3cc8');
  });
});

describe('card layout', () => {
  const doc = releaseDoc();
  const words = { title: 'The Lantern Thief', meta: cardMeta(doc, 6), chip: 'Rated PG', lang: 'en', hasCover: true };
  const inputFor = (template: (typeof CARD_TEMPLATES)[number], over: Partial<CardInput> = {}): CardInput => ({
    ...cardInputOf({ ...doc, cover: { ...doc.cover, badge: { kind: 'text', text: 'No. 2' } } }, words, { template, line: 'Mira chases the lights' }),
    ...over
  });

  it.each(CARD_TEMPLATES.filter((t) => t !== 'cover'))('%s keeps its words, chip and title inside the centre square', (template) => {
    const plan = cardLayout(inputFor(template), estimateMeasure);
    expect(plan.w).toBe(1200);
    expect(plan.h).toBe(630);
    const boxes = textBoxes(plan, estimateMeasure);
    expect(boxes.some((b) => b.role === 'chip')).toBe(true);
    for (const b of boxes) {
      expect(squareSafe(b.rect), `${template} ${b.role} ${JSON.stringify(b.rect)}`).toBe(true);
      expect(b.rect.y + b.rect.h).toBeLessThanOrEqual(630);
    }
    for (const img of plan.images) {
      expect(img.rect.x).toBeGreaterThanOrEqual(0);
      expect(img.rect.x + img.rect.w).toBeLessThanOrEqual(1200);
    }
  });

  it.each([
    ['en', 'The Extraordinarily Long Adventures of Mira and the Lantern Market Thieves'],
    ['hi', 'लालटेन चोर और बाज़ार की लंबी रात की कहानी'],
    ['ar', 'سارق الفوانيس في السوق القديم عند منتصف الليل']
  ])('fits a long %s title without leaving the square', (lang, title) => {
    for (const template of ['poster', 'panel', 'quote', 'issue', 'peek'] as const) {
      const plan = cardLayout(inputFor(template, { title, lang }), estimateMeasure);
      for (const b of textBoxes(plan, estimateMeasure)) expect(squareSafe(b.rect), `${lang} ${template} ${b.role}`).toBe(true);
      const t = plan.texts.find((x) => x.role === 'title')!;
      expect(t.dir).toBe(lang === 'ar' ? 'rtl' : 'ltr');
    }
  });

  it.each([
    ['en', 'The Lantern Thief'],
    ['en', 'The Extraordinarily Long Adventures of Mira and the Lantern Market Thieves'],
    ['hi', 'लालटेन चोर और बाज़ार की लंबी रात की कहानी']
  ])('no two words overlap on any design (%s: %s), and the rating sits in the foot row with the meta words', (lang, title) => {
    const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
    for (const template of ['poster', 'panel', 'quote', 'issue', 'peek'] as const) {
      const plan = cardLayout(inputFor(template, { title, lang, line: 'Mira and the Lantern Market' }), estimateMeasure);
      const boxes = textBoxes(plan, estimateMeasure);
      for (let i = 0; i < boxes.length; i += 1)
        for (let j = i + 1; j < boxes.length; j += 1) expect(overlap(boxes[i].rect, boxes[j].rect), `${template}: ${boxes[i].role} meets ${boxes[j].role}`).toBe(false);
      const chip = boxes.find((b) => b.role === 'chip')!;
      const meta = boxes.find((b) => b.role === 'meta')!;
      expect(Math.abs(chip.rect.y + chip.rect.h / 2 - (meta.rect.y + meta.rect.h / 2))).toBeLessThan(3);
      expect(chip.rect.x).toBeLessThan(meta.rect.x);
    }
  });

  it('builds the same input from the doc on both sides, and says when a design cannot be drawn', () => {
    const input = cardInputOf(doc, words, { template: 'quote' });
    expect(input.quote?.speaker).toBe('Mira');
    expect(input.titleFont).toBe('bangers');
    expect(cardTemplateReady(doc, 'issue')).toEqual({ ok: false, why: expect.stringContaining('badge') });
    expect(cardTemplateReady({ ...doc, cover: { ...doc.cover, badge: { kind: 'text', text: 'No. 3' } } }, 'issue').ok).toBe(true);
    expect(cardInputOf(doc, words, { template: 'peek' }).peeks).toHaveLength(3);
  });

  it.each([
    ['en', 'The Lantern Thief'],
    ['en', 'The Extraordinarily Long Adventures of Mira and the Lantern Market Thieves'],
    ['ar', 'سارق الفوانيس في السوق القديم عند منتصف الليل']
  ])('the Coming soon card (PUB-5) keeps every word in the square, apart, with the time in English (%s: %s)', (lang, title) => {
    const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
    const plan = teaserCardLayout({ title, titleFont: 'bangers', titleCase: 'upper', when: 'Out Fri 18 Dec · 6:00 pm GMT', meta: 'Comic · 6 pages', chip: 'Rated PG', lang, hasCover: true }, estimateMeasure);
    expect(plan.template).toBe('teaser');
    const boxes = textBoxes(plan, estimateMeasure);
    expect(boxes.map((b) => b.role)).toEqual(expect.arrayContaining(['eyebrow', 'title', 'line', 'chip', 'meta']));
    for (const b of boxes) expect(squareSafe(b.rect), `${b.role} ${JSON.stringify(b.rect)}`).toBe(true);
    for (let i = 0; i < boxes.length; i += 1)
      for (let j = i + 1; j < boxes.length; j += 1) expect(overlap(boxes[i].rect, boxes[j].rect), `${boxes[i].role} meets ${boxes[j].role}`).toBe(false);
    const line = plan.texts.find((t) => t.role === 'line')!;
    expect(line.lang).toBe('en');
    expect(plan.texts.find((t) => t.role === 'title')!.dir).toBe(lang === 'ar' ? 'rtl' : 'ltr');
    // The cover rides outside the square as decoration; without one the card is words on the ground.
    expect(plan.images.map((i) => i.slot)).toEqual(['backdrop', 'thumb']);
    expect(teaserCardLayout({ title, titleFont: 'bangers', titleCase: 'upper', when: 'Out Fri 18 Dec', meta: 'Comic', lang, hasCover: false }, estimateMeasure).images).toEqual([]);
  });
});

// ── Review fixes (PUB-1 fixer) ─────────────────────────────────────────────────────────────────────────────────────


describe('release review fixes', () => {
  it('the release look card’s Undo puts the cover’s title style back exactly (absent stays absent), not the preset’s place', () => {
    const doc = releaseDoc();
    doc.cover = { ...doc.cover, lettering: 'overlay' };
    expect(doc.cover.titleStyle).toBeUndefined();
    const before = lookOf(doc);
    const beforeTitleStyle = doc.cover.titleStyle ?? null;
    const designed = applyOps(doc, lookOps(doc, { ...before, preset: 'poster' }));
    expect(thirdOf(designed.cover.titleStyle?.box)).toBe('bottom');
    const undone = applyOps(designed, releaseLookUndoOps(designed, { before, beforeTitleStyle }));
    expect(undone.cover.titleStyle).toBeUndefined();
    expect('titleStyle' in undone.cover).toBe(false);
    expect(lookOf(undone)).toEqual(before);
    // A title the person had placed (top, Storybook) comes back to that exact box.
    const placed = applyOps(doc, lookOps(doc, { ...before, preset: 'storybook' }));
    const box = placed.cover.titleStyle!.box;
    const poster = applyOps(placed, lookOps(placed, { ...lookOf(placed), preset: 'poster' }));
    const back = applyOps(poster, releaseLookUndoOps(poster, { before: lookOf(placed), beforeTitleStyle: placed.cover.titleStyle ?? null }));
    expect(back.cover.titleStyle).toEqual(placed.cover.titleStyle);
    expect(back.cover.titleStyle?.box).toEqual(box);
  });

  it('a title look on a cover with a face in the preset’s third goes to the clearest third (never on the face)', () => {
    const doc = releaseDoc();
    doc.cover = { ...doc.cover, lettering: 'overlay', render: { ...doc.cover.render, qc: { score: 1, issues: [], checkedAt: 1, keepOut: [{ panel: 1, kind: 'face', box: { x: 0.3, y: 0.7, w: 0.4, h: 0.2 } }] } } as ComicDoc['cover']['render'] };
    const poster = applyOps(doc, lookOps(doc, { ...lookOf(doc), preset: 'poster' }));
    // Poster's own third is the bottom, where the face is: the title moves to a clear third.
    expect(thirdOf(poster.cover.titleStyle?.box)).not.toBe('bottom');
    const clear = releaseDoc();
    clear.cover = { ...clear.cover, lettering: 'overlay' };
    expect(applyOps(clear, lookOps(clear, { ...lookOf(clear), preset: 'poster' })).cover.titleStyle?.box).toEqual(mastheadBox('poster', 'bottom'));
  });

  it('a title colour that would not read on the art gets a light outline; the presets’ own looks are unchanged', () => {
    const doc = releaseDoc();
    doc.cover = { ...doc.cover, lettering: 'overlay' };
    const plain = planCoverTitle(doc, 2 / 3, estimateMeasure);
    expect(plain.title?.style.textStroke).toEqual(MASTHEAD_PRESETS.classic.title.textStroke);
    for (const preset of ['classic', 'magazine', 'minimal'] as const) {
      const dark = { ...doc, cover: { ...doc.cover, titleStyle: { preset, title: { textColor: '#111111' } } } } as ComicDoc;
      const plan = planCoverTitle(dark, 2 / 3, estimateMeasure);
      expect(plan.title?.style.textColor).toBe('#111111');
      const stroke = plan.title?.style.textStroke;
      expect(stroke?.color).toBe('#ffffff');
      expect(contrastRatio(luminanceOfHex(stroke!.color)!, luminanceOfHex('#111111')!)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('the names check reads the kicker, the badge and the link card’s line (drawn on the public preview image)', () => {
    const doc = releaseDoc();
    doc.cover = { ...doc.cover, kicker: 'A Mira Lopez story', badge: { kind: 'text', text: 'No. 2' } };
    doc.release = { v: 1, card: { template: 'poster', line: 'By Mia Lopez' } };
    const texts = sharedTexts(doc);
    expect(texts).toEqual(expect.arrayContaining([
      { place: 'kicker', text: 'A Mira Lopez story' },
      { place: 'badge', text: 'No. 2' },
      { place: 'card_line', text: 'By Mia Lopez' }
    ]));
    expect(mentionPlaceWords({ place: 'card_line' })).toBe("The link card's line");
    expect(mentionPlaceWords({ place: 'kicker' })).toBe('The line above the title');
  });

  it('back to the Cover card stores nothing, and its preview draws the comic’s description, never a design’s line', () => {
    const doc = releaseDoc();
    const poster = applyOps(doc, [{ op: 'release', card: { template: 'poster', line: 'Mira and the Lantern Market', tone: 'ink' } }]);
    const words = { title: 'The Lantern Thief', meta: 'Comic · 6 pages', lang: 'en', hasCover: true, description: 'Mira chases the lights stolen from her market.' };
    const cover = cardLayout(cardInputOf(poster, words, { ...releaseCardOf(poster), template: 'cover' }), estimateMeasure);
    const drawn = cover.texts.map((t) => t.lines.join(' ')).join(' ');
    expect(drawn).toMatch(/Mira chases the lights/);
    expect(drawn).not.toMatch(/Mira and the Lantern Market/);
  });

  it('a design this comic can’t draw any more shows as the Cover card, with the reason (the server draws the same)', () => {
    const doc = releaseDoc();
    doc.release = { v: 1, card: { template: 'issue' } };
    expect(drawnCardOf(doc)).toEqual({ card: { template: 'cover' }, why: expect.stringMatching(/badge/) });
    doc.cover = { ...doc.cover, badge: { kind: 'text', text: 'No. 3' } };
    expect(drawnCardOf(doc).card.template).toBe('issue');
  });

  it('the Colour tone draws the art palette’s colour on both sides, never a colour only the server knows', () => {
    const doc = releaseDoc();
    doc.style = { ...doc.style, palette: ['#c0392b', '#2c3e50'] };
    const words = { title: 'The Lantern Thief', meta: 'Comic · 6 pages', lang: 'en', hasCover: true };
    const client = cardLayout(cardInputOf(doc, words, { template: 'panel', tone: 'colour' }), estimateMeasure);
    const server = cardLayout(cardInputOf(doc, { ...words, themeColor: '#7a7a7a' }, { template: 'panel', tone: 'colour' }), estimateMeasure);
    expect(client.ground).toBe('#c0392b');
    expect(server.ground).toBe(client.ground);
  });
});
