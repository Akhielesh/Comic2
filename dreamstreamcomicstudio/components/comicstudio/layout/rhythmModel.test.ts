// The book strip's words and "Re-pace the book" (rhythmModel.ts).

import { describe, expect, it } from 'vitest';
import { applyOps } from '../../../shared/comic/ops';
import { inverseOps } from '../../../shared/comic/undo';
import { familyPreview } from './layoutModel';
import { rhythmDemoDoc, rhythmDemoWithRepeat } from './rhythmDemoDoc';
import { repacePreview, rhythmShown, rhythmView } from './rhythmModel';

const ON = { composedLayouts: true };

describe('the strip', () => {
  it('shows a book the Director lays out, with more than one page, where layouts are on', () => {
    const doc = rhythmDemoDoc();
    expect(rhythmShown(doc, ON)).toBe(true);
    expect(rhythmShown(doc, {})).toBe(false);
    expect(rhythmShown({ ...doc, pages: doc.pages.slice(0, 1) }, ON)).toBe(false);
    expect(rhythmShown(rhythmDemoDoc({ older: true }), ON)).toBe(false);
    // One page in, eleven to come: the strip shows the plan arriving.
    expect(rhythmShown(rhythmDemoDoc({ arrived: 1 }), ON)).toBe(true);
    // Nothing to re-pace until every page is planned.
    expect(rhythmView(rhythmDemoDoc({ arrived: 5 }))).toMatchObject({ coming: 7, canRepace: false });
    expect(rhythmView(doc)).toMatchObject({ coming: 0, canRepace: true });
  });

  it('names each page’s moment, or what keeps it as it is; kids read no beats', () => {
    const doc = rhythmDemoDoc({ drawn: [1], chosen: [7] });
    const { tiles } = rhythmView(doc, { waiting: new Set(['pg_3']) });
    expect(tiles.map((t) => t.word).slice(0, 5)).toEqual(['Drawn', 'New place', 'Waiting', 'Build-up', 'Action']);
    expect(tiles[0].spoken).toMatch(/^Page 1\. Drawn, so its layout stays\. Opening\. Layout: .+$/);
    expect(tiles[6].spoken).toContain('Your pick');
    // What is said starts with what is seen on the tile: the number, then its word.
    for (const t of tiles.filter((x) => x.word)) expect(t.spoken.replace(/[.,]/g, '')).toMatch(new RegExp(`^Page ${t.n} ${t.word}`));
    const kids = rhythmView(doc, { kids: true }).tiles;
    expect(kids[1].word).toBe('');
    expect(kids[0].word).toBe('Drawn');
    expect(kids.map((t) => t.spoken).join(' ')).not.toMatch(/Reveal|Build-up|Quiet/);
  });

  it('marks a page that repeats the one before it', () => {
    const { tiles } = rhythmView(rhythmDemoWithRepeat());
    expect(tiles.filter((t) => t.repeats).map((t) => t.n)).toEqual([5]);
    expect(tiles[4].spoken).toContain('Same layout as the page before');
  });
});

describe('Re-pace the book', () => {
  it('breaks up a repeat, says what changes and what stays, and undoes exactly', () => {
    const doc = rhythmDemoWithRepeat({ drawn: [1, 2], chosen: [7] });
    const p = repacePreview(doc);
    expect(p.changed.has('pg_4') || p.changed.has('pg_5')).toBe(true);
    for (const id of ['pg_1', 'pg_2', 'pg_7']) expect(p.changed.has(id)).toBe(false);
    expect(p.words).toBe(`Changes ${p.changed.size} page${p.changed.size === 1 ? '' : 's'}. 2 drawn pages and 1 you chose stay as they are.`);
    expect(rhythmView(p.after).tiles.some((t) => t.repeats)).toBe(false);
    expect(p.ops.every((o) => o.op === 'page_composition')).toBe(true);
    expect(applyOps(p.after, inverseOps(doc, p.ops)).pages).toEqual(doc.pages);
  });

  it('leaves pages waiting for an approval alone, and has nothing to offer when every page is settled', () => {
    const doc = rhythmDemoWithRepeat();
    const waiting = new Set(['pg_4', 'pg_5']);
    const p = repacePreview(doc, { waiting });
    expect([...p.changed].some((id) => waiting.has(id))).toBe(false);
    expect(p.words).toContain('Pages waiting for your Approve keep their layouts.');
    const drawn = rhythmDemoDoc({ drawn: Array.from({ length: 12 }, (_, i) => i + 1) });
    expect(rhythmView(drawn).canRepace).toBe(false);
    expect(repacePreview(drawn).ops).toEqual([]);
  });
});

describe('Design these pages (an older comic)', () => {
  it('lays out the undrawn pages once, keeps the drawn ones, says so, and Undo puts the plain rows back', () => {
    const doc = rhythmDemoDoc({ older: true, drawn: [1, 2] });
    expect(doc.format.layoutFamily).toBeUndefined();
    const p = familyPreview(doc, 'cinematic', 'varied');
    expect(p.changes).toBeGreaterThan(5);
    expect(p.words).toBe(`Lays out ${p.changes} pages. 2 drawn pages stay as they are.`);
    const after = applyOps(doc, p.ops);
    expect(after.pages.slice(0, 2)).toEqual(doc.pages.slice(0, 2));
    // Pages 1 and 2 are drawn alike and stay so; nothing laid out now repeats.
    expect(rhythmView(after).tiles.filter((t) => t.repeats).map((t) => t.n)).toEqual([2]);
    const back = applyOps(after, inverseOps(doc, p.ops));
    expect(back.pages).toEqual(doc.pages);
    expect(back.format).toEqual(doc.format);
  });
});
