// @vitest-environment node
// PUB-1 client patches (docs/features/publishing-releases.md): the link card's design (`release`) and the cover's
// design keys on a `cover` patch (masthead preset, title block, kicker, badge). Everything goes through the real entry
// point, jobs.ts sanitizePatchOps, the way a client batch reaches the doc. Synthetic docs only.
import { describe, expect, it } from 'vitest';
import { emptyRender, normalizeDoc, type AssetRef, type ComicDoc } from '../../../../shared/comic/doc.js';
import { applyOps, type DocOp } from '../../../../shared/comic/ops.js';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities.js';
import { releaseLookOf, releaseLookOps } from '../../../../shared/comic/release/look.js';
import { plannedDoc } from '../orchestrator.fakes.js';
import { sanitizePatchOps } from '../jobs.js';
import type { SanitizeCtx } from '../extensions.js';
import { opTexts } from '../safety/index.js';

const sctx: SanitizeCtx = { userId: 'user-1', caps: DEFAULT_CAPS, rating: 'PG-13', now: 1_800_000_000_000 };
const art = (n: number): AssetRef => ({ path: `u/user-1/p/proj-1/img/p${n}.webp`, source: 'generated', at: 1, w: 800, h: 1200, safety: { assessed: 'G', at: 1 } });

/** plannedDoc with pages 1 and 2 drawn (page 3 planned only). */
const drawnDoc = (): ComicDoc => {
  const doc = plannedDoc();
  doc.pages = doc.pages.map((p) => (p.n < 3 ? { ...p, render: { ...emptyRender(), status: 'ready', asset: art(p.n) } } : p));
  return doc;
};
const sanitize = (doc: ComicDoc, ops: unknown[]) => sanitizePatchOps(doc, ops, sctx);

describe('release op: the link card design', () => {
  it('keeps only known keys of a card whose picture is a drawn page of this comic', () => {
    const doc = drawnDoc();
    const [op] = sanitize(doc, [
      { op: 'release', card: { template: 'panel', crop: { pageId: 'pg_2', box: { x: 0.1, y: 0.1, w: 0.5, h: 0.4 } }, line: '  Maya runs the market  ', tone: 'colour', swatch: '#AA3322', extra: 'x', url: 'https://x.example' } }
    ]);
    expect(op).toEqual({ op: 'release', card: { template: 'panel', crop: { pageId: 'pg_2', box: { x: 0.1, y: 0.1, w: 0.5, h: 0.4 } }, line: 'Maya runs the market', tone: 'colour', swatch: '#aa3322' } });
    const after = applyOps(doc, [op]);
    expect(after.release?.card?.template).toBe('panel');
    // null goes back to today's Cover card.
    expect(sanitize(after, [{ op: 'release', card: null }])).toEqual([{ op: 'release', card: null }]);
  });

  it('refuses a picture from a page that is not drawn, a made-up page, a missing quote, a long line or an unknown design', () => {
    const doc = drawnDoc();
    expect(() => sanitize(doc, [{ op: 'release', card: { template: 'panel', crop: { pageId: 'pg_3', box: { x: 0, y: 0, w: 1, h: 1 } } } }])).toThrow(/isn’t drawn/);
    expect(() => sanitize(doc, [{ op: 'release', card: { template: 'panel', crop: { pageId: 'pg_99', box: { x: 0, y: 0, w: 1, h: 1 } } } }])).toThrow(/isn’t drawn/);
    expect(() => sanitize(doc, [{ op: 'release', card: { template: 'panel', crop: 'pg_1' } }])).toThrow(/part of a page/);
    expect(() => sanitize(doc, [{ op: 'release', card: { template: 'quote', quoteLineId: 'ln_9_9' } }])).toThrow(/isn’t in the comic/);
    expect(() => sanitize(doc, [{ op: 'release', card: { template: 'poster', line: 'x'.repeat(41) } }])).toThrow(/up to 40/);
    expect(() => sanitize(doc, [{ op: 'release', card: { template: 'billboard' } }])).toThrow(/A card is one of/);
    expect(() => sanitize(doc, [{ op: 'release', card: 'poster' }])).toThrow(/Pick a card design/);
    // A quote of a line this comic has is kept.
    expect(sanitize(doc, [{ op: 'release', card: { template: 'quote', quoteLineId: 'ln_1_2' } }])).toEqual([{ op: 'release', card: { template: 'quote', quoteLineId: 'ln_1_2' } }]);
  });

  it("the card's line goes through the batch-wide word screen (its words are published)", () => {
    const op: DocOp = { op: 'release', card: { template: 'quote', quoteLineId: 'ln_1_2', crop: { pageId: 'pg_1', box: { x: 0, y: 0, w: 1, h: 1 } }, line: 'Maya runs', tone: 'colour', swatch: '#aa3322' } };
    expect(opTexts(op)).toEqual(['Maya runs']);
    expect(opTexts({ op: 'cover', patch: { kicker: 'Book one', badge: { kind: 'text', text: 'No. 2' }, titleStyle: { preset: 'poster' } } })).toEqual(['Book one', 'No. 2']);
  });
});

describe('cover patch: the masthead, kicker and badge', () => {
  it('accepts a preset, a title block, a title colour, a kicker and a badge, cleaned and clamped', () => {
    const doc = drawnDoc();
    const [op] = sanitize(doc, [
      {
        op: 'cover',
        patch: {
          kicker: '  Book one  ',
          badge: { kind: 'text', text: 'No. 2', extra: 1 },
          titleStyle: { preset: 'storybook', box: { x: 0.2, y: 0.9, w: 0.95, h: 0.3 }, title: { textColor: '#FFCC00', font: 'bowlby-one-sc', nonsense: 1 }, taglineY: 0.5, other: 1 }
        }
      }
    ]);
    expect(op).toMatchObject({ op: 'cover', patch: { kicker: 'Book one', badge: { kind: 'text', text: 'No. 2' } } });
    const ts = (op as Extract<DocOp, { op: 'cover' }>).patch.titleStyle!;
    expect(ts.preset).toBe('storybook');
    // The block stays inside the cover.
    expect(ts.box!.x + ts.box!.w).toBeLessThanOrEqual(1);
    expect(ts.box!.y + ts.box!.h).toBeLessThanOrEqual(1);
    expect(ts.title).toMatchObject({ textColor: expect.stringMatching(/^#ffcc00$/i) });
    expect(ts.title).not.toHaveProperty('nonsense');
    expect(ts).not.toHaveProperty('other');
    expect(ts.taglineY).toBe(0.5);
  });

  it('refuses an unknown preset, an over-long kicker or badge, and a badge that is not words', () => {
    const doc = drawnDoc();
    expect(() => sanitize(doc, [{ op: 'cover', patch: { titleStyle: { preset: 'gothic' } } }])).toThrow(/title look/);
    expect(() => sanitize(doc, [{ op: 'cover', patch: { kicker: 'k'.repeat(41) } }])).toThrow(/up to 40/);
    expect(() => sanitize(doc, [{ op: 'cover', patch: { badge: { kind: 'text', text: 'No. 1234567890' } } }])).toThrow(/up to 12/);
    expect(() => sanitize(doc, [{ op: 'cover', patch: { badge: { kind: 'issue' } } }])).toThrow(/A badge is a few words/);
    expect(() => sanitize(doc, [{ op: 'cover', patch: { titleStyle: { box: 'top' } } }])).toThrow(/title position/);
  });

  it('null (or an empty kicker) clears a key, and the applied cover loses it', () => {
    const doc = drawnDoc();
    doc.cover = { ...doc.cover, kicker: 'Book one', badge: { kind: 'text', text: 'No. 2' } };
    const ops = sanitize(doc, [{ op: 'cover', patch: { kicker: '', badge: null } }]);
    const after = applyOps(doc, ops);
    expect(after.cover).not.toHaveProperty('kicker');
    expect(after.cover).not.toHaveProperty('badge');
  });

  it('a handmade book keeps its cover exactly as drawn: design keys are refused, its title edit is not', () => {
    const doc = normalizeDoc({ ...drawnDoc(), handmade: { v: 1 } as unknown as ComicDoc['handmade'] });
    expect(doc.handmade).toBeTruthy();
    expect(() => sanitize(doc, [{ op: 'cover', patch: { kicker: 'Book one' } }])).toThrow(/handmade book keeps its cover/);
    expect(() => sanitize(doc, [{ op: 'cover', patch: { titleStyle: { preset: 'poster' } } }])).toThrow(/handmade book keeps its cover/);
    expect(sanitize(doc, [{ op: 'cover', patch: { title: 'Spice Run' } }])).toEqual([{ op: 'cover', patch: { title: 'Spice Run' } }]);
  });

  it("the design card's Undo (releaseLookOps) passes the sanitizer and lands the look back", () => {
    const doc = drawnDoc();
    const before = releaseLookOf(doc);
    const designed = applyOps(doc, releaseLookOps(doc, { preset: 'poster', titleColor: '#112233', kicker: 'Book one', badge: { kind: 'text', text: 'No. 2' }, card: { template: 'poster', line: 'Maya and the market' } }));
    const undo = sanitize(designed, releaseLookOps(designed, before));
    expect(releaseLookOf(applyOps(designed, undo))).toEqual(before);
    const redo = sanitize(doc, releaseLookOps(doc, releaseLookOf(designed)));
    expect(releaseLookOf(applyOps(doc, redo))).toEqual(releaseLookOf(designed));
  });
});
