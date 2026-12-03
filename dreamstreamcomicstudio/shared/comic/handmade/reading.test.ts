import { describe, expect, it } from 'vitest';
import { createEmptyDoc, normalizeDoc, type ComicDoc } from '../doc';
import { applyOp, applyOps, type DocOp } from '../ops';
import { inverseOps } from '../undo';
import { estimateHandmadeRead, imageTokensFor, PLATFORM_MARKUP } from '../models';
import { quoteHandmadeRead } from './readQuote';
import { normalizeHandmade } from './book';
import { patchLine } from './ops';
import { hash16, readIsCurrent, readKeyOf, storyPhotos } from './reading';
import { SYNTH_MODEL, synthBook, synthLine, synthRead } from './__fixtures__/synthBook';

const docWith = (book = synthBook({ cover: 'The Moon Picnic' })): ComicDoc => normalizeDoc({ ...createEmptyDoc('c1', 'u1'), handmade: book });

describe('the read key', () => {
  it('is 16 hex, stable, and changes with the photo, the recipe and the model', () => {
    const book = synthBook();
    const p = book.photos[1];
    const k = readKeyOf(p, SYNTH_MODEL);
    expect(k).toMatch(/^[0-9a-f]{16}$/);
    expect(readKeyOf(p, SYNTH_MODEL)).toBe(k);
    expect(readKeyOf({ ...p, recipeHash: 'other' }, SYNTH_MODEL)).not.toBe(k);
    expect(readKeyOf(p, 'google/gemini-3.7-flash')).not.toBe(k);
    expect(readKeyOf({ ...p, ref: { ...p.ref, hash: 'ffffffffffffffff' } }, SYNTH_MODEL)).not.toBe(k);
    expect(hash16('a')).not.toBe(hash16('b'));
  });

  it('a reading is current only for its photo and recipe', () => {
    const p = synthBook().photos[1];
    expect(readIsCurrent(p)).toBe(true);
    expect(readIsCurrent({ ...p, recipeHash: 'moved' })).toBe(false);
  });
});

describe('quoteHandmadeRead (the button and the server quote the same)', () => {
  it('reads the cover and every unread story page; read pages cost nothing', () => {
    const book = synthBook();
    const none = quoteHandmadeRead(book, { byok: false });
    expect(none.pageIds).toEqual([]);
    expect(none.cover).toBe(true);
    // Nothing read: every page, the strips and the order.
    const fresh = { ...book, photos: book.photos.map(({ read: _r, ...p }) => p) };
    const all = quoteHandmadeRead(fresh, { byok: false });
    expect(all.pageIds).toEqual(storyPhotos(fresh).map((p) => p.id));
    expect(all.work.orderPages).toBe(7);
    expect(all.estimate.usd).toBeGreaterThan(0.08);
    expect(all.estimate.usd).toBeLessThan(0.3);
    expect(all.estimate.imageCount).toBe(0);
  });

  it('a page still being straightened waits', () => {
    const book = synthBook();
    const fresh = { ...book, photos: book.photos.map(({ read: _r, ...p }, i) => (i === 3 ? { ...p, flatHash: 'old' } : p)) };
    const q = quoteHandmadeRead(fresh, { byok: false });
    expect(q.waiting).toEqual([fresh.photos[3].id]);
    expect(q.pageIds).not.toContain(fresh.photos[3].id);
  });

  it('"Read this page" reads one page and keeps the order', () => {
    const book = synthBook({ failed: [3] });
    const q = quoteHandmadeRead(book, { byok: false, photoIds: ['page4'] });
    expect(q.pageIds).toEqual(['page4']);
    expect(q.cover).toBe(false);
    expect(q.work.orderPages).toBe(0);
    expect(q.estimate.usd).toBeLessThan(0.03);
  });

  it('own keys pay the provider price; everyone else the platform price', () => {
    const fresh = { ...synthBook(), photos: synthBook().photos.map(({ read: _r, ...p }) => p) };
    const own = quoteHandmadeRead(fresh, { byok: true }).estimate.usd;
    const platform = quoteHandmadeRead(fresh, { byok: false }).estimate.usd;
    expect(platform / own).toBeCloseTo(PLATFORM_MARKUP, 1);
  });
});

describe('image tokens', () => {
  it('follows each provider rule and never goes under it', () => {
    expect(imageTokensFor('google/gemini-3.8-flash', 300, 300)).toBe(258);
    expect(imageTokensFor('google/gemini-3.8-flash', 1536, 2048)).toBe(6 * 258);
    expect(imageTokensFor('google/gemini-3.8-flash', 700, 700)).toBe(1120);
    expect(imageTokensFor('anthropic/claude-sonnet-5.5', 1000, 1000)).toBe(Math.ceil((1000 * 1000) / 750));
    expect(imageTokensFor('anthropic/claude-sonnet-5.5', 3000, 4000)).toBeLessThanOrEqual(1534);
    expect(imageTokensFor('openai/gpt-6-luna', 1024, 1024)).toBe(85 + 170 * 4);
    expect(imageTokensFor('someone/else', 1024, 1024)).toBe(1100);
    expect(imageTokensFor('google/gemini-3.8-flash', 0, 0)).toBe(1100);
  });

  it('a page read costs about a cent and a third of provider money', () => {
    const e = estimateHandmadeRead({ pages: [{ w: 1536, h: 2048 }], strips: false, orderPages: 0 }, { byok: true });
    expect(e.usd).toBeGreaterThan(0.01);
    expect(e.usd).toBeLessThan(0.02);
  });
});

describe('Read ops', () => {
  it('handmade_page_read lands only for the photo and recipe it read', () => {
    const doc = docWith();
    const photo = doc.handmade!.photos[1];
    const read = synthRead(photo, ['New words here.']);
    const ok = applyOp(doc, { op: 'handmade_page_read', photoId: photo.id, read });
    expect(ok.handmade!.photos[1].read!.lines[0].text).toBe('New words here.');
    const stale = applyOp(doc, { op: 'handmade_page_read', photoId: photo.id, read: { ...read, key: 'deadbeefdeadbeef' } });
    expect(stale).toBe(doc);
    const cleared = applyOp(doc, { op: 'handmade_page_read', photoId: photo.id, read: null });
    expect(cleared.handmade!.photos[1].read).toBeUndefined();
  });

  it('handmade_story sets the order with gaps, reasons and names (a permutation only)', () => {
    const doc = docWith();
    const ids = doc.handmade!.photos.map((p) => p.id);
    const order = [{ photoId: ids[0] }, ...ids.slice(1).reverse().map((photoId) => ({ photoId })), { gapId: 'g1', state: 'suspected' as const }];
    const next = applyOp(doc, { op: 'handmade_story', order, joins: { [ids[2]]: 'sentence' }, names: [{ id: 'n_pip', name: 'Pip' }] });
    expect(next.handmade!.order.map((it) => ('photoId' in it ? it.photoId : it.gapId))).toEqual([ids[0], ...ids.slice(1).reverse(), 'g1']);
    expect(next.handmade!.joins).toEqual({ [ids[2]]: 'sentence' });
    expect(next.handmade!.names).toEqual([{ id: 'n_pip', name: 'Pip' }]);
    expect(applyOp(doc, { op: 'handmade_story', order: [{ photoId: 'ghost' }] })).toBe(doc);
  });

  it('handmade_status carries the lease, the confirmation and the check', () => {
    const doc = docWith();
    const reading = applyOp(doc, { op: 'handmade_status', status: 'reading', read: { startedAt: 1, leaseUntil: 2, model: SYNTH_MODEL } });
    expect(reading.handmade!.read).toEqual({ startedAt: 1, leaseUntil: 2, model: SYNTH_MODEL });
    const done = applyOps(reading, [{ op: 'handmade_status', status: 'confirmed', read: null, confirmed: { at: 5, words: 90, hash: 'abc' }, check: null }]);
    expect(done.handmade!.read).toBeUndefined();
    expect(done.handmade!.text).toMatchObject({ confirmedAt: 5, words: 90, hash: 'abc' });
  });

  it('a line edit moves the unclear words after it, drops the one it replaced, and clears a cut it answered', () => {
    const line = synthLine('l1', 'the gren dragn flew over the hil', 0, {
      unclear: [
        { start: 4, end: 8, guess: 'green', why: 'faint' },
        { start: 9, end: 14, guess: 'dragon', why: 'smudged' },
        { start: 29, end: 32, guess: 'hill', why: 'cut_off' }
      ],
      cut: 'end'
    });
    const fixed = patchLine(line, { text: 'the green dragn flew over the hil' })!;
    expect(fixed.edited).toBe(true);
    expect(fixed.unclear!.map((u) => [u.guess, fixed.text.slice(u.start, u.end)])).toEqual([
      ['dragon', 'dragn'],
      ['hill', 'hil']
    ]);
    const end = patchLine(fixed, { text: 'the green dragn flew over the hill' })!;
    expect(end.cut).toBeUndefined();
    const right = patchLine(line, { resolve: 0 })!;
    expect(right.unclear!.length).toBe(2);
    expect(patchLine(line, { kind: 'nope' as never })).toBeNull();
  });

  it('a speaker lands on the quote at that place, or makes an anchor there', () => {
    const line = synthLine('l1', '"Hi," said Ana.', 0, { quotes: [{ start: 1, end: 4, speakerId: 'n_ben', unsure: true }] });
    expect(patchLine(line, { speaker: { at: 1, speakerId: 'n_ana' } })!.quotes).toEqual([{ start: 1, end: 4, speakerId: 'n_ana' }]);
    const bare = synthLine('l1', '"Hi," said Ana.', 0);
    expect(patchLine(bare, { speaker: { at: 1, speakerId: 'narrator' } })!.quotes).toEqual([{ start: 1, end: 2, speakerId: 'narrator' }]);
  });

  it('every client Read op undoes exactly', () => {
    const doc = docWith();
    const photo = doc.handmade!.photos[2];
    const base = applyOp(doc, { op: 'handmade_story', order: [...doc.handmade!.order, { gapId: 'g1', state: 'suspected' }] });
    const ops: DocOp[] = [
      { op: 'handmade_line', photoId: photo.id, lineId: 'l2', patch: { text: '"Yes," said Tam, "but bring a big' } },
      { op: 'handmade_line', photoId: photo.id, lineId: 'l1', patch: { checked: true, breakAfter: true } },
      { op: 'handmade_line', photoId: photo.id, lineId: 'l1', patch: { speaker: { at: 11, speakerId: 'n_pip' } } },
      { op: 'handmade_line', photoId: photo.id, lineId: 'l3', patch: { kind: 'title' } },
      { op: 'handmade_choices', patch: { spelling: 'tidy', tags: 'drop', narratorId: 'n_pip' } },
      { op: 'handmade_gap', gapId: 'g1', state: 'continue' }
    ];
    for (const op of ops) {
      const inv = inverseOps(base, [op]);
      expect(inv, op.op).not.toBeNull();
      const after = applyOp(base, op);
      expect(after, op.op).not.toBe(base);
      expect({ ...applyOps(after, inv!), updatedAt: 0 }).toEqual({ ...base, updatedAt: 0 });
    }
  });
});

describe('normalizeHandmade keeps a reading and drops what is not one', () => {
  it('round-trips a read book and cleans bad parts', () => {
    const book = synthBook({ cover: 'The Moon Picnic' });
    const raw = JSON.parse(JSON.stringify({ ...book, names: [{ id: 'n_pip', name: 'Pip' }, { id: 'bad id!', name: 'x' }], joins: { page2: 'sentence', ghost: 'sentence', page3: 'nope' } }));
    raw.photos[1].read.lines.push({ id: 'l9', text: 'x', box: [0, 0, 0, 0] });
    const out = normalizeHandmade(raw)!;
    expect(out.photos[1].read!.lines.length).toBe(book.photos[1].read!.lines.length);
    expect(out.names).toEqual([{ id: 'n_pip', name: 'Pip' }]);
    expect(out.joins).toEqual({ page2: 'sentence' });
    expect(out.cover!.title!.text).toBe('The Moon Picnic');
    expect(normalizeHandmade(JSON.parse(JSON.stringify(out)))).toEqual(out);
  });
});
