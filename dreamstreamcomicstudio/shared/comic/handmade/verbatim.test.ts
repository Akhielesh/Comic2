import { describe, expect, it } from 'vitest';
import { createEmptyDoc, type ComicDoc } from '../doc';
import { applyOps } from '../ops';
import { sceneBreakIssues } from '../pagePlanCheck';
import { castIdOfName, speakerCastId } from './cast';
import { goldenBook, GOLDEN_LONG } from './__fixtures__/synthStory';
import { quoteHandmadePlan } from './planQuote';
import { buildSource, wordsOf, type SourceBook } from './source';
import {
  badgeOf,
  coverageOf,
  fallbackPlan,
  pageOptionsOf,
  pagesOfPlan,
  pageWordsOf,
  planPartsOf,
  splitSpan,
  validateVerbatim,
  VERBATIM_BALLOONS_PER_PANEL,
  VERBATIM_PAGE_WORDS,
  VERBATIM_SPLIT_WORDS,
  type PlacedPage,
  type VerbatimContext
} from './verbatim';
import { estimateVerbatimPlan } from '../models';

const docOf = (book = goldenBook()): ComicDoc => {
  const doc = createEmptyDoc('c1');
  const cast = ['Pip', 'Tam', 'Nell'].map((name) => ({ op: 'character' as const, id: castIdOfName(`n_${name.toLowerCase()}`), patch: { name, tier: 'lead' as const, look: { summary: name }, refs: [] } }));
  return applyOps({ ...doc, handmade: book }, cast);
};
const ctxOf = (doc: ComicDoc, src = buildSource(doc.handmade!)): VerbatimContext => ({
  src,
  castIds: new Set(doc.cast.map((c) => c.id)),
  speakerCast: (id) => speakerCastId(doc, doc.handmade!, id),
  castNames: new Map(doc.cast.map((c) => [c.id, c.name]))
});
const lettered = (src: SourceBook, pages: PlacedPage[]) => pages.flatMap((p) => p.panels.flatMap((pan) => pan.lines));
let n = 0;
const idOf = (k: string) => `${k}_${(n += 1)}`;

/** A planner reply that is exactly the adapter's layout, as spans (what a well-behaved model returns). */
const rawOf = (src: SourceBook, pages: PlacedPage[]) => ({
  pages: pages.map((p) => ({
    panels: p.panels.map((pan) => ({
      description: pan.description,
      castIds: pan.castIds,
      shot: pan.shot,
      lines: pan.lines.map((l) => {
        const seg = src.scenes.flatMap((s) => s.segments).find((g) => g.id === l.segmentId)!;
        return { seg: l.segmentId, from: l.from - seg.from, to: l.to === seg.to ? 0 : l.to - seg.from, kind: l.kind, speakerId: l.speakerId ?? '' };
      })
    }))
  }))
});

describe('the golden story', () => {
  const doc = docOf();
  const src = buildSource(doc.handmade!);
  const ctx = ctxOf(doc, src);

  it('is about 600 words in three scenes', () => {
    expect(src.words).toBeGreaterThan(520);
    expect(src.words).toBeLessThan(700);
    expect(src.scenes).toHaveLength(3);
  });

  it('the fallback adapter keeps every word, in order, each once', () => {
    const pages = fallbackPlan(ctx);
    const lines = lettered(src, pages);
    let at = 0;
    for (const l of lines) {
      expect(l.from).toBe(at);
      at = l.to;
    }
    expect(at).toBe(src.tokens.length);
    expect(validateVerbatim(rawOf(src, pages), ctx).problems).toEqual([]);
  });

  it('every scene starts a new page', () => {
    const pages = pagesOfPlan(fallbackPlan(ctx), src, idOf);
    expect(sceneBreakIssues(pages)).toEqual([]);
    const firstOfScene = src.scenes.map((s) => s.segments[0].from);
    const pageStarts = pages.map((p) => p.panels[0].lines[0].src!.from);
    for (const f of firstOfScene) expect(pageStarts).toContain(f);
  });

  it('long sentences become chained balloons of 25 words or fewer', () => {
    const pages = fallbackPlan(ctx);
    for (const l of lettered(src, pages)) expect(wordsOf(src.tokens.slice(l.from, l.to).join(' ')).length).toBeLessThanOrEqual(VERBATIM_SPLIT_WORDS);
    const longWords = wordsOf(GOLDEN_LONG).length;
    expect(longWords).toBeGreaterThan(VERBATIM_SPLIT_WORDS);
    // The long sentence's pieces follow each other, so they read as one chained balloon run.
    const text = lettered(src, pages).map((l) => src.tokens.slice(l.from, l.to).join(' ')).join(' ');
    expect(text).toContain(GOLDEN_LONG);
  });

  it('keeps panels to three balloons and pages to about 160 words', () => {
    const pages = fallbackPlan(ctx);
    for (const p of pages) {
      for (const pan of p.panels) expect(pan.lines.length).toBeLessThanOrEqual(VERBATIM_BALLOONS_PER_PANEL);
      expect(pageWordsOf(src, p)).toBeLessThanOrEqual(VERBATIM_PAGE_WORDS + VERBATIM_SPLIT_WORDS);
    }
  });

  it('quotes are speech for their speaker, narration is captions, whispers and shouts come from the tag', () => {
    const lines = lettered(src, fallbackPlan(ctx));
    const byText = (t: string) => lines.find((l) => src.tokens.slice(l.from, l.to).join(' ').startsWith(t))!;
    expect(byText('Yes please,')).toMatchObject({ kind: 'speech', speakerId: castIdOfName('n_tam') });
    expect(byText('Oh no,')).toMatchObject({ kind: 'whisper' });
    expect(byText('This is the best day ever!')).toMatchObject({ kind: 'shout' });
    expect(byText('Once upon a time')).toMatchObject({ kind: 'caption' });
    expect(byText('Once upon a time').speakerId).toBeUndefined();
  });

  it('the badge says every word is here, then honestly what changed', () => {
    const pages = pagesOfPlan(fallbackPlan(ctx), src, idOf);
    const planned = { ...doc, pages };
    const c = coverageOf(planned, src)!;
    expect(c).toEqual({ words: src.words, here: src.words, changed: 0 });
    expect(badgeOf(c, 'simply')).toEqual({ text: `Every word is here: ${src.words.toLocaleString('en-US')} of ${src.words.toLocaleString('en-US')}`, note: 'Arranged simply', ok: true });
    const edited = { ...planned, pages: planned.pages.map((p, i) => (i ? p : { ...p, panels: p.panels.map((pan, j) => (j ? pan : { ...pan, lines: pan.lines.map((l, k) => (k ? l : { ...l, text: 'Once upon a day there was' })) })) })) };
    const after = coverageOf(edited, src)!;
    expect(after.changed).toBeGreaterThan(0);
    expect(badgeOf(after).text).toMatch(/^\d+ words? changed$/);
  });

  it('a line moved out of order is counted, never "every word is here"', () => {
    const pages = pagesOfPlan(fallbackPlan(ctx), src, idOf);
    // The second line of the page's second panel read before the first panel's lines (words out of order).
    const page = pages.find((p) => p.panels.length > 1 && p.panels[1].lines.length > 1)!;
    const [a, b, ...rest] = page.panels[1].lines;
    const moved = { ...page, panels: page.panels.map((pan, j) => (j === 0 ? { ...pan, lines: [...pan.lines, b] } : j === 1 ? { ...pan, lines: [a, ...rest] } : pan)) };
    const c = coverageOf({ ...doc, pages: pages.map((p) => (p.id === page.id ? moved : p)) }, src)!;
    expect(c.changed).toBeGreaterThan(0);
    expect(badgeOf(c).ok).toBe(false);
  });

  it('a line added before the book\'s first words counts as added, wherever it is', () => {
    const pages = pagesOfPlan(fallbackPlan(ctx), src, idOf);
    const first = pages[0];
    const added = { ...first, panels: first.panels.map((pan, j) => (j ? pan : { ...pan, lines: [{ id: 'ln_added', kind: 'caption' as const, text: 'Long ago and far away' }, ...pan.lines] })) };
    const c = coverageOf({ ...doc, pages: [added, ...pages.slice(1)] }, src)!;
    expect(c.changed).toBe(5);
  });
});

describe('validateVerbatim', () => {
  const doc = docOf();
  const src = buildSource(doc.handmade!);
  const ctx = ctxOf(doc, src);
  const good = rawOf(src, fallbackPlan(ctx));

  it('sends a missing segment back to the planner', () => {
    const raw = JSON.parse(JSON.stringify(good));
    raw.pages[1].panels[0].lines.splice(0, 1);
    expect(validateVerbatim(raw, ctx).problems.join(' ')).toMatch(/missing/i);
  });

  it('sends a repeated span back', () => {
    const raw = JSON.parse(JSON.stringify(good));
    raw.pages[0].panels[0].lines.push(raw.pages[0].panels[0].lines[0]);
    expect(validateVerbatim(raw, ctx).problems.join(' ')).toMatch(/repeats|missing/i);
  });

  it('a page holding two scenes goes back', () => {
    const raw = JSON.parse(JSON.stringify(good));
    // Move the first page of scene 2 onto the last page of scene 1.
    const scene2 = src.scenes[1].segments[0].id;
    const at = raw.pages.findIndex((p: { panels: { lines: { seg: string }[] }[] }) => p.panels[0].lines[0].seg === scene2);
    raw.pages[at - 1].panels.push(...raw.pages[at].panels);
    raw.pages.splice(at, 1);
    expect(validateVerbatim(raw, ctx).problems.join(' ')).toMatch(/new page/);
  });

  it('splits a long span by code instead of sending it back', () => {
    const seg = src.scenes[0].segments.find((g) => src.tokens.slice(g.from, g.to).join(' ').includes('tall green hedge'))!;
    const raw = { pages: [{ panels: [{ description: 'Walking', castIds: [], shot: 'full', lines: [{ seg: seg.id, from: 0, to: 0, kind: 'caption', speakerId: '' }] }] }] };
    const check = validateVerbatim(raw, { ...ctx, range: { from: seg.from, to: seg.to } });
    expect(check.problems).toEqual([]);
    const lines = check.pages!.flatMap((p) => p.panels.flatMap((pan) => pan.lines));
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.map((l) => src.tokens.slice(l.from, l.to).join(' ')).join(' ')).toBe(src.tokens.slice(seg.from, seg.to).join(' '));
  });

  it('names a speaker who is not in the cast as a problem, and unknown segments too', () => {
    const raw = JSON.parse(JSON.stringify(good));
    raw.pages[0].panels[0].lines[0].speakerId = 'hm_somebody';
    raw.pages[0].panels[0].lines.push({ seg: 'zz_1', from: 0, to: 0, kind: 'caption', speakerId: '' });
    const problems = validateVerbatim(raw, ctx).problems.join(' ');
    expect(problems).toMatch(/not in the cast/);
    expect(problems).toMatch(/no segment/);
  });

  it('can never produce words outside the source, whatever the spans say', () => {
    const segs = src.scenes.flatMap((s) => s.segments);
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let t = 0; t < 40; t += 1) {
      const lines = Array.from({ length: 6 }, () => {
        const g = segs[Math.floor(rnd() * segs.length)];
        return { seg: g.id, from: Math.floor(rnd() * 40) - 5, to: Math.floor(rnd() * 60) - 5, kind: 'speech', speakerId: '' };
      });
      const check = validateVerbatim({ pages: [{ panels: [{ description: 'x', castIds: [], shot: 'full', lines }] }] }, ctx);
      const pages = pagesOfPlan(check.pages ?? [], src, idOf);
      const whole = src.tokens.join(' ');
      for (const l of pages.flatMap((p) => p.panels.flatMap((pan) => pan.lines))) {
        expect(whole).toContain(l.text);
        expect(src.tokens.slice(l.src!.from, l.src!.to).join(' ')).toBe(l.text);
      }
    }
  });
});

describe('speech tags', () => {
  it('stay unless the family chooses to leave them out', () => {
    const book = goldenBook();
    const keep = buildSource(book);
    const drop = buildSource({ ...book, text: { ...book.text!, tags: 'drop' } });
    expect(keep.tags.length).toBeGreaterThan(5);
    expect(keep.tokens.join(' ')).toContain('asked Pip.');
    expect(drop.tokens.join(' ')).not.toContain('asked Pip.');
    expect(drop.words).toBeLessThan(keep.words);
    // The adapter covers exactly the words kept either way.
    for (const src of [keep, drop]) {
      const doc = docOf({ ...book, ...(src === drop ? { text: { ...book.text!, tags: 'drop' as const } } : {}) });
      const lines = lettered(src, fallbackPlan(ctxOf(doc, src)));
      expect(lines[lines.length - 1].to).toBe(src.tokens.length);
    }
  });
});

describe('lengths, parts and the quote', () => {
  const src = buildSource(goldenBook());

  it('offers roomier, balanced and fewer pages, each scene keeping a page', () => {
    const o = pageOptionsOf(src);
    expect(o.roomier).toBeGreaterThanOrEqual(o.balanced);
    expect(o.balanced).toBeGreaterThanOrEqual(o.fewer);
    expect(o.fewer).toBeGreaterThanOrEqual(src.scenes.length);
    expect(o.fewer).toBeGreaterThanOrEqual(Math.ceil(src.words / VERBATIM_PAGE_WORDS));
  });

  it('cuts a long scene into parts of about four pages, so no reply outgrows its cap', () => {
    // The whole book as one scene: about 600 words over 12 pages.
    const one = { ...src, scenes: [{ segments: src.scenes.flatMap((sc) => sc.segments) }] };
    const parts = planPartsOf(one, 12);
    expect(parts.length).toBeGreaterThanOrEqual(3);
    expect(parts[0].from).toBe(0);
    expect(parts[parts.length - 1].to).toBe(src.tokens.length);
    for (let i = 1; i < parts.length; i += 1) expect(parts[i].from).toBe(parts[i - 1].to);
    for (const p of parts) expect(p.pages).toBeLessThanOrEqual(5);
    expect(parts.reduce((n, p) => n + p.pages, 0)).toBe(12);
    // The quote prices every part's prompt.
    expect(estimateVerbatimPlan(one.words, 12, { byok: false, parts: parts.length }).usd).toBeGreaterThan(estimateVerbatimPlan(one.words, 12, { byok: false, parts: 1 }).usd);
  });

  it('arranges whole scenes in parts that together cover the book', () => {
    const parts = planPartsOf(src, 6);
    expect(parts[0].from).toBe(0);
    expect(parts[parts.length - 1].to).toBe(src.tokens.length);
    for (let i = 1; i < parts.length; i += 1) expect(parts[i].from).toBe(parts[i - 1].to);
    expect(parts.flatMap((p) => p.scenes)).toEqual([0, 1, 2]);
  });

  it('the button and the server quote the same, and the allowance pays the markup', () => {
    const doc = docOf();
    const q = quoteHandmadePlan(doc, { byok: false });
    expect(q.blocked).toBeNull();
    expect(q.estimate).toEqual(estimateVerbatimPlan(q.words, q.pages, { byok: false, parts: q.parts }));
    expect(quoteHandmadePlan(doc, { byok: true }).estimate.usd).toBeLessThan(q.estimate.usd);
    expect(quoteHandmadePlan(doc, { byok: false, pages: q.options.fewer }).pages).toBe(q.options.fewer);
    expect(quoteHandmadePlan({ ...doc, handmade: { ...doc.handmade!, text: { ...doc.handmade!.text!, confirmedAt: undefined } } }, { byok: false }).blocked).toMatch(/Confirm the words/);
    // Words edited after Confirm never reach the planner (they have not passed the text check).
    expect(quoteHandmadePlan({ ...doc, handmade: { ...doc.handmade!, text: { ...doc.handmade!.text!, hash: 'not-these-words' } } }, { byok: false }).blocked).toMatch(/Confirm the words again/);
  });

  it('a 1,800-word book quotes about 15 cents charged', () => {
    const e = estimateVerbatimPlan(1800, 15, { byok: false, parts: 4 });
    expect(e.usd).toBeGreaterThan(0.1);
    expect(e.usd).toBeLessThan(0.2);
    expect(e.imageCount).toBe(0);
  });
});

describe('splitSpan', () => {
  it('splits at a clause end near the middle, else a word', () => {
    const tokens = 'one two three four five six seven, eight nine ten eleven twelve thirteen fourteen'.split(' ');
    const pieces = splitSpan(tokens, 0, tokens.length, 8);
    expect(pieces.map((p) => tokens.slice(p.from, p.to).join(' '))).toEqual(['one two three four five six seven,', 'eight nine ten eleven twelve thirteen fourteen']);
    const flat = 'a b c d e f g h i j k l'.split(' ');
    const halves = splitSpan(flat, 0, flat.length, 6);
    expect(halves.length).toBe(2);
    expect(halves[0].to).toBe(halves[1].from);
  });
});
