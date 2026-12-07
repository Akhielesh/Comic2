// Use what's already yours (STY-4): which pictures may be adopted, the one sentence when not, the closest looks, the
// item ids, a comic's adoptable pictures and the card and choice shapes. Synthetic data only.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, isChoiceAction, isImageVisual, isOriginalVisual, normalizeDoc, normalizeOptionsCard, normalizeSourceNoteCard, SOURCE_CODES, type ComicDoc, type OptionChoice, type RefAsset, type StyleFingerprint } from '../doc';
import { adoptedIn, tileHolds } from '../pickedTile';
import { CARD_SETTLE_RULES, cardSettle, summaryOf } from '../settle';
import { SAMPLE_LOOKS } from '../sampleLooks';
import { LOOK_PRINTS } from './looks';
import { KIT_KEYS, ORIGINAL_STYLE_KITS } from '../originalStyles';
import { closestLooks, decideSource, heldClosest, isWebLink, itemIdOf, kitKeyOfLook, kitLookId, labelMidSentence, looksFor, looksLikeWriting, paletteDistance, parseItemId, sourceItemsOf, sourceWords, type SourceFacts } from './sourceRules';

const BANNED = /\b(child|children|kid|kids|toddler|years? old|aged? \d|picasso|disney|pixar|marvel|ghibli)\b/i;

const docOf = (edit: (d: ComicDoc) => void = () => undefined, id = 'doc_1'): ComicDoc => {
  const d = createEmptyDoc(id, 'Sky Lanterns', 1);
  edit(d);
  return d;
};
const STYLE = { to: { kind: 'style' as const } };
const CHAR = { to: { kind: 'character' as const, id: 'c1' } };
const art = (over: Partial<Extract<SourceFacts, { kind: 'comic' | 'image' | 'upload' }>> = {}): SourceFacts => ({ kind: 'comic', w: 800, h: 800, photo: false, ...over });

describe('decideSource: the rights matrix', () => {
  const pg13 = docOf();
  const g = docOf((d) => (d.settings = { ...d.settings, rating: 'G' }));

  it('own comic art is allowed into the look, a character and a place', () => {
    expect(decideSource(art(), STYLE, pg13)).toEqual({ ok: true });
    expect(decideSource(art(), CHAR, pg13)).toEqual({ ok: true });
    expect(decideSource({ kind: 'image', w: 1024, h: 1024 }, { to: { kind: 'place', id: 'p1' } }, pg13)).toEqual({ ok: true });
  });

  it("another member's comic, public or private, is refused with the closest looks", () => {
    const d = decideSource({ kind: 'member' }, STYLE, pg13);
    expect(d).toMatchObject({ ok: false, code: 'other_member', words: "That comic belongs to another member, so I can't copy its art. These have a similar feel:" });
    expect(looksFor('other_member', {}, 'PG-13', pg13)).toHaveLength(3);
  });

  it('a PG-13 source into a G comic is refused, naming the limit', () => {
    const d = decideSource(art({ rating: 'PG-13' }), STYLE, g);
    expect(d).toMatchObject({ ok: false, code: 'over_rating', limit: 'G', words: "That one is rated above this comic's G limit." });
    // The verdict wins over the comic's rating when it has one.
    expect(decideSource(art({ rating: 'PG-13', safety: { assessed: 'G', at: 1 } }), STYLE, g)).toEqual({ ok: true });
    expect(decideSource(art({ safety: { assessed: 'PG-13', at: 1 } }), CHAR, g)).toMatchObject({ code: 'over_rating' });
  });

  it('a Studio Original (STY-5): a PG kit is fine for PG and PG-13, over a G comic’s limit; Tide and Bubble are held', () => {
    expect(decideSource({ kind: 'original', rating: 'PG' }, STYLE, pg13)).toEqual({ ok: true });
    expect(decideSource({ kind: 'original', rating: 'PG' }, STYLE, docOf((d) => (d.settings = { ...d.settings, rating: 'PG' })))).toEqual({ ok: true });
    expect(decideSource({ kind: 'original', rating: 'PG' }, STYLE, g)).toMatchObject({ ok: false, code: 'over_rating', limit: 'G' });
    // An account ceiling lower than the comic's rating wins.
    expect(decideSource({ kind: 'original', rating: 'PG' }, { ...STYLE, ceiling: 'G' }, pg13)).toMatchObject({ ok: false, code: 'over_rating', limit: 'G' });
    expect(decideSource({ kind: 'original', held: true }, STYLE, pg13)).toMatchObject({ ok: false, code: 'held_original', words: "That Studio Original isn't out yet." });
  });

  it('quarantined or blocked is refused with the content check’s own words, and offers nothing', () => {
    for (const safety of [{ quarantined: true as const, at: 1 }, { assessed: 'X' as const, at: 1 }]) {
      const d = decideSource(art({ safety }), CHAR, pg13);
      expect(d).toEqual({ ok: false, code: 'blocked', words: "That image didn't pass the content check, so it can't be used as a reference." });
    }
  });

  it('a photo as a style is refused with a likeness offer; the same photo is fine on a character', () => {
    expect(decideSource(art({ photo: true }), STYLE, pg13)).toMatchObject({ code: 'photo_as_style', offer: 'likeness', words: "That's a photo, so it shows who someone is, not a drawing style." });
    expect(decideSource(art({ photo: true }), CHAR, pg13)).toEqual({ ok: true });
  });

  it('too small or blurry, and mostly writing, as the look', () => {
    expect(decideSource(art({ w: 200, h: 900 }), STYLE, pg13)).toMatchObject({ code: 'too_small', offer: 'snap', words: 'Too small to learn from.' });
    expect(decideSource(art({ quality: { blurry: true } }), STYLE, pg13)).toMatchObject({ code: 'too_small' });
    expect(decideSource(art({ caption: 'A handwritten page of text in pencil' }), STYLE, pg13)).toMatchObject({ code: 'writing', offer: 'handmade' });
    expect(decideSource(art({ caption: 'A dragon breathing fire over a lantern' }), STYLE, pg13)).toEqual({ ok: true });
  });

  it('a web link is refused and never fetched; a held Original says it is not out yet', () => {
    expect(isWebLink('https://example.test/comic.png')).toBe(true);
    expect(decideSource({ kind: 'link' }, STYLE, pg13)).toMatchObject({ code: 'web_link', words: "I can use images you add, ones from your comics, and the Studio Originals. Save it and add it if it's yours to use." });
    expect(decideSource({ kind: 'original', held: true }, STYLE, pg13)).toMatchObject({ code: 'held_original', words: "That Studio Original isn't out yet." });
    expect(looksFor('held_original', {}, 'PG-13', pg13)).toHaveLength(1);
  });

  it('every sentence describes the medium, never the maker', () => {
    for (const code of SOURCE_CODES) expect(sourceWords(code, 'PG')).not.toMatch(BANNED);
    expect(looksLikeWriting(undefined)).toBe(false);
  });
});

describe('closestLooks', () => {
  const doc = docOf();
  const bw: StyleFingerprint = { ...LOOK_PRINTS['noir-ink'] };

  it('ranks by medium, then palette, then hand, over the six looks with sample art', () => {
    const near = closestLooks({ fp: LOOK_PRINTS['retro-pop'] }, 'PG-13', doc);
    expect(near[0]).toBe('retro-pop');
    expect(near).toHaveLength(3);
    // The looks with sample art and (STY-5) the published Studio Originals' looks.
    for (const id of near) expect([...SAMPLE_LOOKS, ...KIT_KEYS.map(kitLookId)]).toContain(id);
    // A black-and-white picture gets the black-and-white looks first (presets only: as before STY-5).
    expect(closestLooks({ fp: bw }, 'PG-13', doc, 3, { kits: 'none' }).slice(0, 2).sort()).toEqual(['manga-screentone', 'noir-ink']);
    // With the kits, the black-and-white Original joins them ahead of every colour look.
    const withKits = closestLooks({ fp: bw }, 'PG-13', doc);
    expect(withKits.sort()).toEqual(['manga-screentone', 'noir-ink', 'original:margin']);
  });

  it('ranks the Studio Originals by their crops: a kit’s own print finds that kit first; only kits on request', () => {
    for (const key of KIT_KEYS) {
      const near = closestLooks({ fp: ORIGINAL_STYLE_KITS[key].fp }, 'PG-13', doc, 3, { kits: 'only' });
      expect(near[0], key).toBe(kitLookId(key));
      for (const id of near) expect(kitKeyOfLook(id), id).toBeDefined();
    }
    expect(kitKeyOfLook('original:tide')).toBeUndefined();
    expect(kitKeyOfLook('noir-ink')).toBeUndefined();
  });

  it('the Originals are PG: never offered to a G comic; a held book offers its closest published one', () => {
    for (const id of closestLooks({ fp: ORIGINAL_STYLE_KITS.harbor.fp }, 'G', doc, 6)) expect(id.startsWith('original:'), id).toBe(false);
    expect(closestLooks({}, 'G', doc, 3, { kits: 'only' })).toEqual([]);
    expect(heldClosest('tide', 'PG-13')).toEqual(['original:harbor']);
    expect(heldClosest('bubble', 'PG')).toEqual(['original:hat-shop']);
    expect(heldClosest('tide', 'G')).toEqual([]);
    for (const id of looksFor('held_original', { fp: ORIGINAL_STYLE_KITS.fox.fp }, 'PG-13', doc)) expect(kitKeyOfLook(id)).toBe('fox');
  });

  it('a G comic never gets a look too grim for young readers', () => {
    expect(closestLooks({ fp: bw }, 'G', doc)).not.toContain('noir-ink');
  });

  it('with nothing known, the comic’s own ranked looks stand', () => {
    expect(closestLooks({}, 'PG-13', doc)).toHaveLength(3);
    expect(paletteDistance([], [])).toBe(0);
    expect(paletteDistance(['#ff0000'], ['#ff0000'])).toBeCloseTo(0, 5);
  });
});

describe('item ids', () => {
  it('round-trip the two forms and refuse anything else', () => {
    const comic = { kind: 'comic' as const, projectId: 'proj_A1', path: 'u/user1/p/proj_A1/pages/p1.webp' };
    expect(parseItemId(itemIdOf(comic))).toEqual(comic);
    const file = '0f8fad5b-d9cb-469f-a165-70867728950e.webp';
    expect(parseItemId(`image:${file}`)).toEqual({ kind: 'image', file });
    // Only the file name of an image is kept: the server rebuilds the folder from the caller's own id.
    expect(parseItemId(`image:u/someone/standalone/${file}`)).toEqual({ kind: 'image', file });
    for (const bad of ['https://example.test/a.png', 'comic:proj:u/x/p/y/../../z.webp', 'comic::u/a/p/b/c.webp', 'image:../../x.webp', 42]) expect(parseItemId(bad)).toBeUndefined();
  });

  it('name a Studio Original or a preset look by key (STY-5); whether it may be used is the server’s', () => {
    expect(parseItemId('original:glass-hills')).toEqual({ kind: 'original', key: 'glass-hills' });
    expect(parseItemId(itemIdOf({ kind: 'original', key: 'harbor' }))).toEqual({ kind: 'original', key: 'harbor' });
    // A held book is named (so it can be refused with its own words), never adopted.
    expect(parseItemId('original:tide')).toEqual({ kind: 'original', key: 'tide' });
    expect(parseItemId('preset:noir-ink')).toEqual({ kind: 'preset', presetId: 'noir-ink' });
    expect(parseItemId(itemIdOf({ kind: 'preset', presetId: 'retro-pop' }))).toEqual({ kind: 'preset', presetId: 'retro-pop' });
    for (const bad of ['original:', 'original:../x', 'original:Harbor', 'original:a/b', 'preset:', 'preset:../x', 'preset:Noir Ink']) expect(parseItemId(bad), bad).toBeUndefined();
  });
});

describe('a label mid-sentence (the toast and the server say the same)', () => {
  it('a generic first word reads small; a name keeps its capital', () => {
    expect(labelMidSentence('Page 2')).toBe('page 2');
    expect(labelMidSentence('A red lantern')).toBe('a red lantern');
    expect(labelMidSentence('Cover')).toBe('cover');
    expect(labelMidSentence('  The harbour  ')).toBe('the harbour');
    expect(labelMidSentence('Maya’s sheet')).toBe('Maya’s sheet');
    expect(labelMidSentence('Sky Lanterns cover')).toBe('Sky Lanterns cover');
    // Only a whole first word: a name that starts like one is left alone.
    expect(labelMidSentence('Pagey the dog')).toBe('Pagey the dog');
    expect(labelMidSentence('Anna')).toBe('Anna');
  });
});

describe("a comic's adoptable pictures", () => {
  const ref = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ path, source: 'upload', at: 1, w: 900, h: 900, ...extra });
  const doc = docOf((d) => {
    d.cover.render = { ...d.cover.render, status: 'ready', asset: { path: 'u/u1/p/doc_1/cover/c.webp', source: 'generated', at: 1, w: 800, h: 1200 } };
    d.cast = [{ id: 'c1', name: 'Pip', refs: [ref('u/u1/p/doc_1/ref/pip.webp', { caption: 'A small dragon with lantern wings', photo: false })], sheet: { status: 'ready', history: [], asset: { path: 'u/u1/p/doc_1/sheet/pip.webp', source: 'generated', at: 1 } } } as unknown as ComicDoc['cast'][number]];
    d.style.refs = [ref('u/u1/p/doc_1/ref/bad.webp', { safety: { quarantined: true, at: 1 } }), ref('u/u1/p/doc_1/ref/ok.webp', { note: 'Sunset sketch' })];
  });

  it('lists the cover, sheets and uploads with their words, and never a blocked one', () => {
    const items = sourceItemsOf(doc);
    expect(items.map((i) => [i.kind, i.label])).toEqual([
      ['cover', 'Cover'],
      ['character', 'Pip’s sheet'],
      ['upload', 'Sunset sketch'],
      ['upload', 'A small dragon with lantern wings']
    ]);
    expect(items.find((i) => i.path.endsWith('pip.webp') && i.kind === 'upload')).toMatchObject({ caption: 'A small dragon with lantern wings', owner: 'Pip', photo: false });
    expect(items.some((i) => i.path.endsWith('bad.webp'))).toBe(false);
  });

  it('the adoption lookup alone keeps a blocked one in, so it answers the content check reason', () => {
    const bad = sourceItemsOf(doc, { withBlocked: true }).find((i) => i.path.endsWith('bad.webp'));
    expect(bad?.safety?.quarantined).toBe(true);
    expect(decideSource({ kind: 'comic', ...(bad?.safety ? { safety: bad.safety } : {}) }, { to: { kind: 'style' } }, doc)).toMatchObject({ ok: false, code: 'blocked' });
  });

  it('leaves out a platform library picture (not the person’s own lane)', () => {
    const d = docOf((x) => {
      x.style.refs = [ref('lib/looks/noir.webp'), ref('u/u1/p/doc_1/ref/mine.webp')];
    });
    expect(sourceItemsOf(d).map((i) => i.path)).toEqual(['u/u1/p/doc_1/ref/mine.webp']);
  });
});

describe('cards and choices', () => {
  it('a library_use choice is a free choice action; a bad owner or id is not', () => {
    expect(isChoiceAction({ type: 'library_use', itemId: 'image:x.webp' })).toBe(true);
    expect(isChoiceAction({ type: 'library_use', itemId: 'image:x.webp', to: { kind: 'character', id: 'c1' }, role: 'inspiration' })).toBe(true);
    expect(isChoiceAction({ type: 'library_use', itemId: 'image:x.webp', to: { kind: 'inbox' } })).toBe(false);
    expect(isChoiceAction({ type: 'library_use', itemId: '' })).toBe(false);
  });

  it('an image visual keeps a path, a known source and (from a comic) its comic; a bad one is dropped', () => {
    expect(isImageVisual({ kind: 'image', path: 'u/a/p/b/c.webp', from: 'comic', projectId: 'b' })).toBe(true);
    expect(isImageVisual({ kind: 'image', path: 'u/a/p/b/c.webp', from: 'comic' })).toBe(false);
    const choice = (visual: unknown): OptionChoice => ({ id: 'o1', label: 'Pip', visual: visual as OptionChoice['visual'] });
    const card = { type: 'options' as const, id: 'k1', question: 'Which one?', choices: [choice({ kind: 'image', path: '', from: 'image' }), choice({ kind: 'image', path: 'u/a/standalone/x.webp', from: 'image' })] };
    const out = normalizeOptionsCard(card);
    expect(out.choices[0].visual).toBeUndefined();
    expect(out.choices[1].visual).toEqual({ kind: 'image', path: 'u/a/standalone/x.webp', from: 'image' });
  });

  it('a Studio Original visual keeps its kit key (KID-2’s slot, STY-5); a bad one is dropped', () => {
    expect(isOriginalVisual({ kind: 'original', key: 'night-atlas' })).toBe(true);
    for (const bad of [{ kind: 'original' }, { kind: 'original', key: '' }, { kind: 'original', key: 'Night Atlas' }, { kind: 'original', key: '../x' }]) expect(isOriginalVisual(bad), JSON.stringify(bad)).toBe(false);
    const choice = (visual: unknown): OptionChoice => ({ id: 'o1', label: 'Harbor', visual: visual as OptionChoice['visual'] });
    const out = normalizeOptionsCard({ type: 'options' as const, id: 'k2', question: 'Which look?', choices: [choice({ kind: 'original', key: 'harbor' }), choice({ kind: 'original', key: 'BAD KEY' })] });
    expect(out.choices[0].visual).toEqual({ kind: 'original', key: 'harbor' });
    expect(out.choices[1].visual).toBeUndefined();
  });

  it('a source note keeps its code, up to three looks, a known offer and limit; a bad one is dropped', () => {
    expect(normalizeSourceNoteCard({ type: 'source_note', id: 'n1', code: 'other_member', looks: ['a', 'a', 'b', 'c', 'd'], offer: 'nope', limit: 'X' })).toEqual({ type: 'source_note', id: 'n1', code: 'other_member', looks: ['a', 'b', 'c'] });
    expect(normalizeSourceNoteCard({ type: 'source_note', id: 'n1', code: 'stolen' })).toBeUndefined();
    const doc = docOf((d) => {
      d.conversation = [{ id: 'm1', role: 'assistant', text: 'Here', at: 1, cards: [{ type: 'source_note', id: 'n1', code: 'web_link', extra: 1 } as never, { type: 'source_note', id: '', code: 'web_link' } as never] }];
    });
    expect(normalizeDoc(doc).conversation[0].cards).toEqual([{ type: 'source_note', id: 'n1', code: 'web_link' }]);
  });

  it('settles once the chat moves past, to the reason in one line', () => {
    expect(CARD_SETTLE_RULES.source_note.kind).toBe('status');
    const card = { type: 'source_note' as const, id: 'n1', code: 'over_rating' as const, limit: 'G' as const, looks: ['ligne-claire'] };
    const doc = docOf((d) => {
      d.conversation = [{ id: 'm1', role: 'assistant', text: 'x', at: 1, cards: [card] }, { id: 'm2', role: 'user', text: 'ok', at: 2 }];
    });
    const settle = cardSettle(doc, 0, card);
    expect(settle.state).toBe('settled');
    expect(summaryOf(card, doc, settle)?.text).toBe("That one is rated above this comic's G limit.");
  });

  it('an adopted picture holds its tile only while it is still in that owner', () => {
    const item = 'image:0f8fad5b-d9cb-469f-a165-70867728950e.webp';
    const doc = docOf((d) => (d.style.refs = [{ path: 'u/u1/p/doc_1/ref/a.webp', source: 'upload', at: 1, provenance: { kind: 'image', item } }]));
    expect(adoptedIn(doc, { kind: 'style' }, item)).toBe(true);
    expect(tileHolds(doc, { type: 'library_use', itemId: item })).toBe(true);
    expect(tileHolds(doc, { type: 'library_use', itemId: item, to: { kind: 'character', id: 'c1' } })).toBe(false);
  });

  it('a Studio Original’s look holds its tile while any of its crops is in Style (STY-5); a preset’s preview never does', () => {
    const crop = (path: string, key: string): RefAsset => ({ path, source: 'upload', at: 1, role: 'inspiration', provenance: { kind: 'original', key, title: 'T', item: `original:${key}` } });
    const doc = docOf((d) => (d.style.refs = [crop('u/u1/p/doc_1/ref/a.webp', 'harbor'), crop('u/u1/p/doc_1/ref/b.webp', 'harbor')]));
    expect(adoptedIn(doc, { kind: 'style' }, 'original:harbor')).toBe(true);
    expect(tileHolds(doc, { type: 'library_use', itemId: 'original:harbor' })).toBe(true);
    expect(adoptedIn(doc, { kind: 'style' }, 'original:fox')).toBe(false);
    const preset = docOf((d) => (d.style.refs = [{ path: 'u/u1/p/doc_1/ref/p.webp', source: 'upload', at: 1, provenance: { kind: 'preset', presetId: 'noir-ink', item: 'preset:noir-ink' } }]));
    expect(adoptedIn(preset, { kind: 'style' }, 'preset:noir-ink')).toBe(false);
  });
});
