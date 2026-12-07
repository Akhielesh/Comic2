import { describe, expect, it } from 'vitest';
import { createEmptyDoc, normalizeDoc, type ComicDoc } from '../doc';
import { applyOps, type DocOp } from '../ops';
import { inverseOps } from '../undo';
import { bubbleGeometry } from '../lettering/shapes';
import { LETTERING_PRESET_IDS, LETTERING_PRESETS, resolveLetterStyle } from '../lettering/style';
import { isProFontId } from '../lettering/proFonts';
import { getStylePreset, HANDMADE_PRESET_ID, STYLE_PRESETS } from '../stylePresets';
import { boardOf, cropFigure, hueOf, removeRules, whitenBoxes } from './board';
import { castIdOfName, castPlanOf, propIdOf, textLookOf } from './cast';
import { measureHand } from './fingerprint';
import { chromaOf, lumaOf, type Rgba } from './image';
import { measurePaper } from './paper';
import { buildSource } from './source';
import { handmadeStyle, notebookBorderWidth, notebookLettering, strokePercent } from './style';
import { fallbackPlan, pagesOfPlan } from './verbatim';
import { goldenBook } from './__fixtures__/synthStory';
import { synthNotebook } from './__fixtures__/synthNotebook';
import type { Box1000 } from './types';

const cover = synthNotebook({ kind: 'cover', seed: 3 }).truth;
const page = cover.page;
const TITLE: Box1000 = [180, 60, 720, 140];
const BYLINE: Box1000 = [530, 860, 300, 70];

/** Blue printed-rule pixels left (a rule pixel the truth marks, away from ink, still pale blue). */
const ruleLeft = (img: Rgba): number => {
  let left = 0;
  let total = 0;
  for (let i = 0; i < img.w * img.h; i += 1) {
    if (!cover.rules[i] || cover.ink[i]) continue;
    const y = Math.floor(i / img.w);
    const x = i % img.w;
    // Away from the drawing (a rule pixel touching a stroke is left alone by design).
    let near = false;
    for (let dy = -2; dy <= 2 && !near; dy += 1) for (let dx = -2; dx <= 2 && !near; dx += 1) if (cover.ink[(y + dy) * img.w + (x + dx)]) near = true;
    if (near) continue;
    total += 1;
    const r = img.data[i * 4];
    const g = img.data[i * 4 + 1];
    const b = img.data[i * 4 + 2];
    const hue = hueOf(r, g, b);
    if (chromaOf(r, g, b) > 18 && hue > 180 && hue < 250) left += 1;
  }
  return total ? left / total : 0;
};

describe('the style board', () => {
  const paper = measurePaper(page);

  it('has no rule pixels left and keeps the crayons', () => {
    expect(ruleLeft(page)).toBeGreaterThan(0.5);
    const clean = removeRules(page, paper);
    expect(ruleLeft(clean)).toBeLessThan(0.03);
    // Crayon inside the figures is untouched.
    for (const c of cover.crayons) {
      const [x, y] = c.samples[0];
      const i = (Math.round(y) * page.w + Math.round(x)) * 4;
      expect(Array.from(clean.data.slice(i, i + 3))).toEqual(Array.from(page.data.slice(i, i + 3)));
    }
  });

  it('whitens the title and the by-line, and is cropped to the drawing', () => {
    const board = boardOf(page, { paper, writing: [TITLE, BYLINE] });
    expect(board.image.w).toBeLessThan(page.w);
    expect(board.image.h).toBeLessThanOrEqual(page.h);
    const white = whitenBoxes(page, [TITLE, BYLINE]);
    for (const b of [TITLE, BYLINE]) {
      const x = Math.round(((b[0] + b[2] / 2) / 1000) * page.w);
      const y = Math.round(((b[1] + b[3] / 2) / 1000) * page.h);
      const i = (y * page.w + x) * 4;
      expect(Array.from(white.data.slice(i, i + 3))).toEqual([255, 255, 255]);
    }
    // No dark marker is left where the by-line was (the name never reaches an image model).
    let dark = 0;
    const by = [Math.round((BYLINE[0] / 1000) * page.w), Math.round((BYLINE[1] / 1000) * page.h), Math.round((BYLINE[2] / 1000) * page.w), Math.round((BYLINE[3] / 1000) * page.h)];
    for (let y = by[1]; y < by[1] + by[3]; y += 1) for (let x = by[0]; x < by[0] + by[2]; x += 1) if (lumaOf(white.data[(y * page.w + x) * 4], white.data[(y * page.w + x) * 4 + 1], white.data[(y * page.w + x) * 4 + 2]) < 120) dark += 1;
    expect(dark).toBe(0);
  });

  it('crops a figure with room, on white, at 3:4', () => {
    const crop = cropFigure(page, [220, 300, 240, 450], { paper });
    expect(crop.w / crop.h).toBeCloseTo(3 / 4, 1);
    expect(Array.from(crop.data.slice(0, 3))).toEqual([255, 255, 255]);
  });

  it('a figure used exactly as drawn keeps every mark, light pencil too, padded with the paper’s own tone', () => {
    const w = 200;
    const h = 200;
    const PAPER = [236, 230, 214];
    const PENCIL = [196, 196, 196];
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i += 1) data.set([...PAPER, 255], i * 4);
    // A light pencil line beside a dark inked block, inside the figure's box.
    for (let y = 60; y < 140; y += 1) data.set([...PENCIL, 255], (y * w + 90) * 4);
    for (let y = 80; y < 120; y += 1) for (let x = 100; x < 120; x += 1) data.set([20, 20, 20, 255], (y * w + x) * 4);
    const img: Rgba = { w, h, data } as Rgba;
    const count = (c: Rgba, rgb: number[]) => {
      let n = 0;
      for (let i = 0; i < c.w * c.h; i += 1) if (c.data[i * 4] === rgb[0] && c.data[i * 4 + 1] === rgb[1] && c.data[i * 4 + 2] === rgb[2]) n += 1;
      return n;
    };
    const crop = cropFigure(img, [400, 250, 300, 500], { asDrawn: true });
    expect(crop.w / crop.h).toBeCloseTo(3 / 4, 1);
    expect(count(crop, PENCIL)).toBe(80);
    expect(count(crop, [20, 20, 20])).toBe(800);
    // The margin is the paper, never a white frame around it.
    expect(Array.from(crop.data.slice(0, 3))).toEqual(PAPER);
    expect(count(crop, [255, 255, 255])).toBe(0);
  });
});

describe('the hand, measured', () => {
  it('reads the marker width the cover was drawn with', async () => {
    const hand = await measureHand(page, { exclude: [TITLE, BYLINE] });
    // The synthetic marker is 1.2 % of the page width.
    expect(hand.strokeW).toBeGreaterThan(0.007);
    expect(hand.strokeW).toBeLessThan(0.018);
    expect(hand.palette.length).toBeGreaterThanOrEqual(3);
    for (const k of ['crayonHf', 'shadingLf', 'detail'] as const) {
      expect(hand[k]).toBeGreaterThanOrEqual(0);
      expect(hand[k]).toBeLessThanOrEqual(1);
    }
  });

  it('writes a style spec with the measured stroke that never names who drew it', async () => {
    const hand = await measureHand(page, { exclude: [TITLE, BYLINE] });
    const style = handmadeStyle(hand);
    expect(style.spec).toContain(`about ${strokePercent(hand.strokeW)} of the page width`);
    expect(style.linework).toContain(strokePercent(hand.strokeW));
    for (const text of [style.spec, style.linework, ...(style.avoid ?? [])]) expect(text).not.toMatch(/\b(child|children|kid|kids|young|toddler|age)\b/i);
    expect(style).toMatchObject({ status: 'locked', presetId: HANDMADE_PRESET_ID, paperGround: 'ruled' });
    expect(style.palette).toEqual(hand.palette.slice(0, 8));
  });

  it('the handmade look is hidden from the picker but known by id', () => {
    expect(STYLE_PRESETS.some((p) => p.id === HANDMADE_PRESET_ID)).toBe(false);
    expect(getStylePreset(HANDMADE_PRESET_ID)?.name).toBe('Drawn like the cover');
  });

  it('picking another look takes the notebook paper away', () => {
    let doc = createEmptyDoc('c1');
    doc = applyOps(doc, [{ op: 'style', patch: handmadeStyle(undefined) }]);
    expect(doc.style.paperGround).toBe('ruled');
    doc = applyOps(doc, [{ op: 'style', patch: { presetId: 'noir-ink', status: 'locked' } }]);
    expect(doc.style.paperGround).toBeUndefined();
  });
});

describe('notebook lettering', () => {
  it('uses only base faces, so nothing is Pro-locked', () => {
    const p = LETTERING_PRESETS.notebook;
    const fonts = [p.base.font, ...Object.values(p.kinds).map((k) => k.font).filter(Boolean)] as string[];
    expect(fonts).toEqual(expect.arrayContaining(['shantell-sans', 'kalam', 'permanent-marker']));
    for (const f of fonts) expect(isProFontId(f)).toBe(false);
    expect(p.kinds.caption).toMatchObject({ shape: 'note', font: 'kalam' });
    expect(p.kinds.thought?.shape).toBe('cloud');
    expect(p.kinds.whisper?.borderStyle).toBe('dashed');
    expect(p.kinds.shout).toMatchObject({ shape: 'jagged', font: 'permanent-marker' });
  });

  it('outlines balloons like the measured marker, within 1.2-3.2', () => {
    expect(notebookBorderWidth(0.0001)).toBe(1.2);
    expect(notebookBorderWidth(0.5)).toBe(3.2);
    expect(notebookBorderWidth(0.006)).toBeCloseTo(2.14, 2);
    const doc = { ...createEmptyDoc('c1'), letterStyle: notebookLettering(0.006) } as ComicDoc;
    const speech = resolveLetterStyle(doc, { id: 'l', kind: 'speech', text: 'Hi' });
    expect(speech).toMatchObject({ font: 'shantell-sans', shape: 'wavy', borderWidth: notebookBorderWidth(0.006), textCase: 'as_typed' });
  });

  it('is a handmade book\'s own look: kept on load, never offered in the picker', () => {
    expect(LETTERING_PRESET_IDS).not.toContain('notebook');
    const doc = normalizeDoc({ ...createEmptyDoc('c1'), letterStyle: notebookLettering(0.006) } as ComicDoc);
    expect(doc.letterStyle).toMatchObject({ presetId: 'notebook', kinds: { speech: { borderWidth: notebookBorderWidth(0.006) } } });
  });

  it('draws the note caption: a strip with rules and a margin line', () => {
    const g = bubbleGeometry('note', 200, 60, { inset: { x: 12, y: 10 }, seed: 1, tail: 'none', tailWidth: 1, stroke: 1 });
    expect(g.body).toMatch(/^M/);
    expect(g.inner).toBeDefined();
    expect((g.inner!.match(/M/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(g.bounds).toEqual({ x: 0, y: 0, w: 200, h: 60 });
  });
});

describe('the cast from the book', () => {
  const book = goldenBook();
  const src = buildSource(book);

  it('names in the words become support characters with a look from the story', () => {
    const plan = castPlanOf(createEmptyDoc('c1'), book, src);
    const ids = plan.map((e) => e.characterId);
    expect(ids).toEqual(expect.arrayContaining([castIdOfName('n_pip'), castIdOfName('n_tam'), castIdOfName('n_nell')]));
    expect(plan.every((e) => e.fromWords)).toBe(true);
    expect(textLookOf(src, 'Nell').summary).toMatch(/^In the story: .*bushy tail/);
  });

  it('a named cover figure is drawn by the artist, and a thing the story names is a prop', () => {
    const withCover = {
      ...book,
      cover: { ...book.cover!, figures: [{ id: 'f1', box: [200, 300, 200, 400] as Box1000, kind: 'person' as const, look: { hair: 'brown ponytail' }, palette: [], characterId: castIdOfName('n_pip') }], objects: [{ id: 'o1', box: [700, 600, 200, 150] as Box1000, name: 'a kite' }] }
    };
    const plan = castPlanOf(createEmptyDoc('c1'), withCover, src);
    const pip = plan.find((e) => e.characterId === castIdOfName('n_pip'))!;
    expect(pip.drawing.from).toBe('cover');
    expect(pip.look.hair).toBe('brown ponytail');
    expect(plan.find((e) => e.characterId === propIdOf('o1'))).toMatchObject({ kind: 'object', name: 'Kite' });
  });
});

describe('figures, picks and fixing a word after the storyboard', () => {
  const base = (): ComicDoc => {
    const book = goldenBook();
    book.cover = { ...book.cover!, figures: [{ id: 'f1', box: [200, 300, 200, 400], kind: 'person', look: {}, palette: [], cropPath: 'u/u1/p/c1/ref/crop.webp' }], objects: [] };
    const doc = { ...createEmptyDoc('c1'), handmade: book };
    return applyOps(doc, [{ op: 'character', id: castIdOfName('n_pip'), patch: { name: 'Pip', tier: 'lead', look: { summary: 'Pip' }, refs: [] } }]);
  };

  it('"Who\'s this?" and a new box, undone exactly', () => {
    const doc = base();
    const ops: DocOp[] = [{ op: 'handmade_figure', figureId: 'f1', patch: { characterId: castIdOfName('n_pip'), box: [210, 310, 190, 380] } }];
    const after = applyOps(doc, ops);
    const f = after.handmade!.cover!.figures[0];
    expect(f.characterId).toBe(castIdOfName('n_pip'));
    expect(f.box).toEqual([210, 310, 190, 380]);
    // A new box is cropped again.
    expect(f.cropPath).toBeUndefined();
    const undone = applyOps(after, inverseOps(doc, ops));
    expect(undone.handmade!.cover!.figures[0].characterId).toBeUndefined();
    expect(undone.handmade!.cover!.figures[0].box).toEqual([200, 300, 200, 400]);
  });

  it('a pick on another page, never carrying a crop from the client, undone exactly', () => {
    const doc = base();
    const ops: DocOp[] = [{ op: 'handmade_pick', id: 'p1', pick: { id: 'p1', photoId: 'page2', box: [100, 100, 300, 400], kind: 'figure', characterId: castIdOfName('n_pip'), cropPath: 'u/x/forged.webp' } }];
    const after = applyOps(doc, ops);
    expect(after.handmade!.picks).toEqual([{ id: 'p1', photoId: 'page2', box: [100, 100, 300, 400], kind: 'figure', characterId: castIdOfName('n_pip') }]);
    expect(applyOps(after, inverseOps(doc, ops)).handmade!.picks).toBeUndefined();
  });

  it('a word fixed in Check reaches the bound lettering only once the words are confirmed again, keeping hand edits', () => {
    const doc = base();
    const src = buildSource(doc.handmade!);
    let k = 0;
    const planned: ComicDoc = { ...doc, pages: pagesOfPlan(fallbackPlan({ src, castIds: new Set(doc.cast.map((c) => c.id)), speakerCast: () => undefined }), src, (kind) => `${kind}${(k += 1)}`) };
    // The family re-lettered the last line by hand (the badge counts it): no fix in Check may undo that.
    const lastPage = planned.pages.at(-1)!;
    const lastPanel = lastPage.panels.at(-1)!;
    const lastLine = lastPanel.lines.at(-1)!;
    const handEdited = applyOps(planned, [{ op: 'line', pageId: lastPage.id, panelId: lastPanel.id, id: lastLine.id, patch: { text: 'The very end' } }]);
    const line = handEdited.handmade!.photos.find((p) => p.id === 'page1')!.read!.lines[0];
    const fix: DocOp = { op: 'handmade_line', photoId: 'page1', lineId: line.id, patch: { text: line.text.replace('fox called Pip', 'clever fox called Pip') } };
    const after = applyOps(handEdited, [fix]);
    const lettered = (d: ComicDoc) => d.pages.flatMap((p) => p.panels.flatMap((pan) => pan.lines.map((l) => l.text))).join(' ');
    // Not yet: the fixed words have not passed the text check. The line waits, its words' place already moved.
    expect(lettered(after)).not.toContain('clever');
    expect(Object.keys(after.handmade!.refill ?? {})).toHaveLength(1);
    const srcAfter = buildSource(after.handmade!);
    expect(after.pages.at(-1)!.panels.at(-1)!.lines.at(-1)!.src!.to).toBe(srcAfter.tokens.length);
    // Confirmed again: the waiting line takes the fixed words; the hand-edited line keeps its text.
    const confirmed = applyOps(after, [{ op: 'handmade_status', status: 'confirmed', confirmed: { at: 2, words: srcAfter.words, hash: 'h2' } }]);
    expect(lettered(confirmed)).toContain('clever fox called Pip');
    expect(confirmed.handmade!.refill).toBeUndefined();
    for (const l of confirmed.pages.flatMap((p) => p.panels.flatMap((pan) => pan.lines))) {
      if (l.id === lastLine.id) expect(l.text).toBe('The very end');
      else expect(srcAfter.tokens.slice(l.src!.from, l.src!.to).join(' ')).toBe(l.text);
    }
    // Undo of the fix puts everything back exactly (nothing left waiting).
    const undone = applyOps(after, inverseOps(handEdited, [fix]));
    expect(undone.handmade!.refill).toBeUndefined();
    expect(undone.pages).toEqual(handEdited.pages);
  });

  it('the inverse of a built pick never carries its crop (the sanitizer refuses one)', () => {
    const doc = base();
    const pick: DocOp = { op: 'handmade_pick', id: 'p1', pick: { id: 'p1', photoId: 'page2', box: [100, 100, 300, 400], kind: 'figure', characterId: castIdOfName('n_pip') } };
    const made = applyOps(doc, [pick, { op: 'handmade_built', picks: { p1: 'u/u1/p/c1/ref/pick.webp' }, build: { at: 1, hash: 'h' } }]);
    expect(made.handmade!.picks![0].cropPath).toBe('u/u1/p/c1/ref/pick.webp');
    const moved: DocOp = { op: 'handmade_pick', id: 'p1', pick: { id: 'p1', photoId: 'page2', box: [120, 100, 300, 400], kind: 'figure', characterId: castIdOfName('n_pip') } };
    const inverse = inverseOps(made, [moved]);
    expect(inverse).toEqual([{ op: 'handmade_pick', id: 'p1', pick: { id: 'p1', photoId: 'page2', box: [100, 100, 300, 400], kind: 'figure', characterId: castIdOfName('n_pip') } }]);
  });
});
