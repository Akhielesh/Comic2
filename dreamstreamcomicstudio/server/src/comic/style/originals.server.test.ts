// @vitest-environment node
// Studio Originals as looks on the server (STY-5, style-from-drawings.md § Studio Originals as looks), with synthetic
// comics and the fake asset store (the kits' pages are the bundled files, read only): adoption reads no network (fetch
// throws), fails closed on a page whose hash does not match (and removes any crop already cut), refuses Tide and Bubble
// ("isn't out yet") with the closest published look, refuses a G comic with the closest looks it allows, writes only to
// this comic's own ref lane, and is free; an Undo takes the kit's look away with its crops; one Library look at a time;
// the measure keeps a kit-only look and takes each measure's band from its source in a mixed one, and a row swapped to
// the other source re-measures for free; the title exemption (one rule) and the Director's ways to a kit (use_image
// {original}, an `original` option, a set_style or propose_styles naming a title); a preset's sample picture
// (COMIC_LIBRARY_PRESET_BOARD) as one STYLE SOURCE with the preset's words leading. Nothing is spent.
import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const logged = vi.hoisted(() => ({ lines: [] as Array<[string, Record<string, unknown>]> }));
vi.mock('../../lib/logger.js', () => ({
  logger: {
    info: (event: string, payload: Record<string, unknown>) => logged.lines.push([event, payload]),
    warn: (event: string, payload: Record<string, unknown>) => logged.lines.push([event, payload]),
    error: vi.fn(),
    debug: vi.fn()
  }
}));

import { DEFAULT_CAPS, type StudioCaps } from '../../../../shared/comic/capabilities.js';
import type { Card, ComicDoc, RefAsset } from '../../../../shared/comic/doc.js';
import type { DocOp } from '../../../../shared/comic/ops.js';
import { KIT_KEYS, ORIGINAL_STYLE_KITS, kitTraitId } from '../../../../shared/comic/originalStyles.js';
import { drawnLookOf } from '../../../../shared/comic/style/drawnLook.js';
import { lookRestoreOf } from '../../../../shared/comic/style/lookRestore.js';
import { bandsOf, STYLE_MEASURES } from '../../../../shared/comic/style/fingerprint.js';
import { kitFps, kitOnly, lookProfileOf, mixedOf, originalMeasures, presetArtLed } from '../../../../shared/comic/style/mix.js';
import { styleSamplesOf } from '../../../../shared/comic/style/sampleSet.js';
import { synthStyle } from '../../../../shared/comic/style/__fixtures__/synthStyles.js';
import { kitKeyOfLook, kitLookId } from '../../../../shared/comic/style/sourceRules.js';
import { ACTION_HANDLERS } from '../actions/index.js';
import { __setPresetBoardLookup } from '../actions/library.js';
import { runDirectorTurn } from '../director.js';
import { JOB_TIMINGS, startAction } from '../jobs.js';
import { fakeDocStore, newSession, plannedDoc, scriptedLlm, testContext, type FakeDocStore, type ScriptStep, type TestContext } from '../orchestrator.fakes.js';
import { originalsRoot } from '../originals/book.js';
import { KitPageMismatch, readKitPage } from '../originals/kits.js';
import { buildSnapshot, planSnapshot } from '../publication/snapshot.js';
import { buildDirectorTools, createDirectorTurn, kitTitleRedirect, namesArtistOrBrand, originalChoiceOf, styleTurnRelevant, type DirectorTool } from '../tools.js';
import { __setKitPageReader, adoptItem, type KitPageReader } from './adopt.js';
import { measureStyleSamples } from './measure.js';

type OptionsCard = Extract<Card, { type: 'options' }>;

const ON: StudioCaps = { ...DEFAULT_CAPS, styleSamples: true };
const OFF: StudioCaps = { ...DEFAULT_CAPS, styleSamples: false };
const ME = 'user-1';
const HERE = 'here-1';
const D1 = `u/${ME}/p/${HERE}/img/d1.png`;
const GLASS = ORIGINAL_STYLE_KITS['glass-hills'];
const HARBOR = ORIGINAL_STYLE_KITS.harbor;

let store: FakeDocStore;
let reads: number;
let realReader: KitPageReader;
const realFetch = globalThis.fetch;

beforeEach(() => {
  logged.lines.length = 0;
  JOB_TIMINGS.retryBackoffMs = 0;
  store = fakeDocStore();
  reads = 0;
  // The real reader (the bundled pages, hash-checked), counted.
  const real: KitPageReader = (key, crop) => {
    reads += 1;
    return readKitPage(originalsRoot(), key, crop);
  };
  realReader = __setKitPageReader(real);
  // No network anywhere in an adoption: any fetch fails the test.
  globalThis.fetch = (() => {
    throw new Error('adoption must not reach the network');
  }) as typeof fetch;
});
afterEach(() => {
  __setKitPageReader(realReader);
  globalThis.fetch = realFetch;
});

const hereDoc = (edit: (d: ComicDoc) => void = () => undefined): ComicDoc => {
  const d = plannedDoc(HERE);
  d.style = { status: 'empty', refs: [], options: [] };
  edit(d);
  return d;
};

const setup = (doc = hereDoc(), caps: StudioCaps = ON, llm = scriptedLlm()): { ctx: TestContext; doc: () => ComicDoc } => {
  const session = newSession(doc, store, ME);
  const ctx = testContext(session, { caps, llm });
  return { ctx, doc: () => session.doc };
};

const toolNamed = (tools: DirectorTool[], name: string) => tools.find((t) => t.spec.function.name === name);

const kitRefs = (d: ComicDoc) => d.style.refs.filter((r) => r.provenance?.kind === 'original');

describe('adopting a Studio Original’s look', () => {
  it('reads only the bundled pages (no network), puts 2-3 crops in this comic’s own ref lane, leads at Inspired, free', async () => {
    const { ctx, doc } = setup();
    const r = await adoptItem(ctx, { itemId: 'original:glass-hills' });
    expect(r).toMatchObject({ ok: true, already: false, from: 'original', title: GLASS.title, led: true, message: `Added the look of ${GLASS.title}.` });
    expect(reads).toBe(GLASS.crops.length);
    const refs = kitRefs(doc());
    expect(refs).toHaveLength(GLASS.crops.length);
    refs.forEach((ref, i) => {
      const crop = GLASS.crops[i]!;
      expect(ref.path).toMatch(new RegExp(`^u/${ME}/p/${HERE}/ref/`));
      expect(ref).toMatchObject({
        source: 'upload',
        role: 'inspiration',
        addedBy: 'library',
        photo: false,
        caption: crop.alt,
        fp: crop.fp,
        provenance: { kind: 'original', key: 'glass-hills', title: GLASS.title, item: 'original:glass-hills' }
      });
      // No verdict is written: the lazy check rates each crop once, like any picture.
      expect(ref.safety).toBeUndefined();
    });
    expect(doc().style).toMatchObject({ lead: 'samples', strength: 'inspired', status: 'drafted' });
    const profile = doc().style.profile!;
    expect(profile.original).toMatchObject({ key: 'glass-hills', title: GLASS.title });
    expect(kitOnly(profile)).toBe(true);
    expect(lookProfileOf(profile)!.traits.every((t) => t.from === 'original')).toBe(true);
    // Free: no reservation, no spend line.
    expect(ctx.billingFake.reserves).toEqual([]);
    expect(doc().spend.entries).toEqual([]);
    await ctx.settled();
    // The measure that follows keeps a kit-only look (never clears it).
    expect(doc().style.profile?.original?.key).toBe('glass-hills');
    expect(doc().style.profile?.bands).toEqual(bandsOf(kitFps(doc().style.profile!.original!)));
  });

  it('the same look again is "already there" and adds nothing', async () => {
    const { ctx, doc } = setup();
    await adoptItem(ctx, { itemId: 'original:harbor' });
    const before = reads;
    const again = await adoptItem(ctx, { itemId: 'original:harbor' });
    expect(again).toMatchObject({ ok: true, already: true, added: [], message: `The look of ${HARBOR.title} is already there.` });
    expect(kitRefs(doc())).toHaveLength(HARBOR.crops.length);
    // Nothing is read or cut again.
    expect(reads).toBe(before);
    await ctx.settled();
  });

  it('a page whose hash does not match adds nothing (fail closed), and a crop already cut is removed again', async () => {
    let n = 0;
    __setKitPageReader(async (key, crop) => {
      n += 1;
      if (n === 2) throw new KitPageMismatch();
      return readKitPage(originalsRoot(), key, crop);
    });
    const { ctx, doc } = setup();
    const r = await adoptItem(ctx, { itemId: 'original:harbor' });
    expect(r).toMatchObject({ ok: false, code: 'unreadable', words: "That Studio Original's look couldn't be checked, so nothing was added." });
    expect(doc().style.refs).toEqual([]);
    expect(doc().style.lead).toBeUndefined();
    expect(ctx.assetsFake.removed.flat()).toHaveLength(1);
    expect(logged.lines.some(([e, p]) => e === 'comic_original_kit_mismatch' && p.key === 'harbor')).toBe(true);
  });

  it('Tide and Bubble are held: "isn’t out yet" with the closest published look, nothing read', async () => {
    const { ctx, doc } = setup();
    for (const [held, closest] of [['tide', 'harbor'], ['bubble', 'hat-shop']] as const) {
      const r = await adoptItem(ctx, { itemId: `original:${held}` });
      expect(r, held).toMatchObject({ ok: false, code: 'held_original', words: "That Studio Original isn't out yet." });
      if (r.ok !== false) throw new Error('adopted');
      expect(r.looks).toEqual([kitLookId(closest)]);
    }
    expect(reads).toBe(0);
    expect(doc().style.refs).toEqual([]);
  });

  it('a G comic refuses the PG kit with the closest looks it allows (never a kit); nothing read', async () => {
    const { ctx, doc } = setup(hereDoc((d) => (d.settings = { ...d.settings, rating: 'G' })));
    const r = await adoptItem(ctx, { itemId: 'original:fox' });
    expect(r).toMatchObject({ ok: false, code: 'over_rating', limit: 'G' });
    if (r.ok !== false) throw new Error('adopted');
    expect(r.looks.length).toBeGreaterThan(0);
    expect(r.looks.some((id) => kitKeyOfLook(id))).toBe(false);
    expect(reads).toBe(0);
    expect(doc().style.refs).toEqual([]);
  });

  it('an unknown key is not found', async () => {
    const { ctx } = setup();
    expect(await adoptItem(ctx, { itemId: 'original:nope' })).toMatchObject({ ok: false });
    expect(reads).toBe(0);
  });

  it('one Library look at a time: another kit replaces the first, the person’s own drawing stays', async () => {
    const own: RefAsset = { path: D1, source: 'upload', at: 1, w: 384, h: 512, photo: false, addedBy: 'user' };
    const { ctx, doc } = setup(hereDoc((d) => (d.style.refs = [own])));
    await adoptItem(ctx, { itemId: 'original:harbor' });
    await adoptItem(ctx, { itemId: 'original:fox' });
    const keys = new Set(kitRefs(doc()).map((r) => (r.provenance?.kind === 'original' ? r.provenance.key : '')));
    expect(keys).toEqual(new Set(['fox']));
    expect(doc().style.refs.some((r) => r.path === D1)).toBe(true);
    await ctx.settled();
  });

  it('the Undo’s re-add: library_use of the first kit while the second is still there takes the second’s crops away; the strength stays', async () => {
    const own: RefAsset = { path: D1, source: 'upload', at: 1, w: 384, h: 512, photo: false, addedBy: 'user' };
    const { ctx, doc } = setup(hereDoc((d) => (d.style.refs = [own])));
    await startAction(ctx, { type: 'library_use', itemId: 'original:harbor' }, { confirmed: true, origin: 'user' });
    await startAction(ctx, { type: 'patch', ops: [{ op: 'style_lead', lead: 'samples', strength: 'exact' }] }, { confirmed: false, origin: 'user' });
    await startAction(ctx, { type: 'library_use', itemId: 'original:fox' }, { confirmed: true, origin: 'user' });
    await ctx.settled();
    const fox = kitRefs(doc()).map((r) => r.path);
    const back = await startAction(ctx, { type: 'library_use', itemId: 'original:harbor' }, { confirmed: true, origin: 'user' });
    expect(back.outcome.status).toBe('done');
    const keys = kitRefs(doc()).map((r) => (r.provenance?.kind === 'original' ? r.provenance.key : ''));
    expect(keys).toEqual(HARBOR.crops.map(() => 'harbor'));
    expect(doc().style.refs.some((r) => fox.includes(r.path))).toBe(false);
    expect(doc().style.refs.some((r) => r.path === D1)).toBe(true);
    expect(doc().style).toMatchObject({ lead: 'samples', strength: 'exact' });
    expect(ctx.billingFake.reserves).toEqual([]);
    await ctx.settled();
  });

  it('Undo (the toast’s ops) takes the crops away, gives the lead back, and the look goes with its crops', async () => {
    const { ctx, doc } = setup();
    await adoptItem(ctx, { itemId: 'original:margin' });
    await ctx.settled();
    expect(doc().style.profile?.original?.key).toBe('margin');
    const ops: DocOp[] = [
      ...kitRefs(doc()).map((r): DocOp => ({ op: 'ref_remove', owner: { kind: 'style' }, path: r.path })),
      { op: 'style_lead', lead: null, strength: null },
      { op: 'style', patch: { status: 'empty' } }
    ];
    const out = await startAction(ctx, { type: 'patch', ops }, { confirmed: false, origin: 'user' });
    expect(out.outcome.status).toBe('done');
    await ctx.settled();
    expect(doc().style.refs).toEqual([]);
    expect(doc().style.lead).toBeUndefined();
    expect(doc().style.profile).toBeFalsy();
  });

  it('library_use original:<key> is free and instant with the flag on, today’s "not yet" with it off', async () => {
    const on = setup();
    expect(ACTION_HANDLERS.library_use!.spend).toBe(false);
    const out = await startAction(on.ctx, { type: 'library_use', itemId: 'original:parrots' }, { confirmed: true, origin: 'user' });
    expect(out.outcome).toMatchObject({ status: 'done' });
    expect(out.outcome.message).toMatch(new RegExp(`^Added the look of ${ORIGINAL_STYLE_KITS.parrots.title}\\.`));
    expect(on.ctx.billingFake.reserves).toEqual([]);
    await on.ctx.settled();
    const off = setup(hereDoc(), OFF);
    const blocked = await startAction(off.ctx, { type: 'library_use', itemId: 'original:parrots' }, { confirmed: true, origin: 'user' });
    expect(blocked.outcome.status).toBe('blocked');
    expect(off.doc().style.refs).toEqual([]);
  });

  it('a publication never carries where the crops came from', async () => {
    const { ctx, doc } = setup();
    await adoptItem(ctx, { itemId: 'original:orchard' });
    await ctx.settled();
    const d = doc();
    const plan = planSnapshot(d, { assetKey: 'K'.repeat(22), pageIds: d.pages.map((p) => p.id), includeCover: true, languages: ['en'] });
    const text = JSON.stringify(buildSnapshot(d, plan));
    expect(text).not.toContain('provenance');
    expect(text).not.toContain('original:orchard');
  });

  it('counters carry enums only', async () => {
    const { ctx } = setup();
    await adoptItem(ctx, { itemId: 'original:night-atlas' });
    await adoptItem(ctx, { itemId: 'original:tide' });
    await ctx.settled();
    const lines = logged.lines.filter(([e]) => e === 'comic_source_adopt' || e === 'comic_source_refusal').map(([e, p]) => [e, p]);
    expect(lines).toEqual([
      ['comic_source_adopt', { from: 'original', to: 'style' }],
      ['comic_source_refusal', { code: 'held_original' }]
    ]);
    const text = JSON.stringify(logged.lines);
    for (const secret of ['Night Garden', 'Tide Clock', `u/${ME}`]) expect(text).not.toContain(secret);
  });
});

describe('mixing with the person’s own drawings (the measure)', () => {
  let drawingUrl = '';
  beforeAll(async () => {
    const img = synthStyle({ medium: 'ink_pen', w: 384, h: 512 });
    const png = await sharp(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength), { raw: { width: img.w, height: img.h, channels: 4 } }).png().toBuffer();
    drawingUrl = `data:image/png;base64,${png.toString('base64')}`;
  });

  const mixedSetup = () => {
    const own: RefAsset = { path: D1, source: 'upload', at: 1, w: 384, h: 512, photo: false, addedBy: 'user' };
    const s = setup(hereDoc((d) => (d.style = { ...d.style, refs: [own], lead: 'samples', strength: 'exact', status: 'drafted' })));
    s.ctx.assetsFake.files.set(D1, drawingUrl);
    return s;
  };

  it('each measure takes its band from its source; the strength they chose stays; the drawings still lead', async () => {
    const { ctx, doc } = mixedSetup();
    await measureStyleSamples(ctx);
    const handFp = doc().style.refs.find((r) => r.path === D1)!.fp!;
    expect(handFp).toBeDefined();
    const r = await adoptItem(ctx, { itemId: 'original:harbor' });
    expect(r).toMatchObject({ ok: true, led: false });
    await ctx.settled();
    const profile = doc().style.profile!;
    expect(mixedOf(profile)).toBe(true);
    expect(doc().style.strength).toBe('exact');
    const fromKit = new Set(originalMeasures(profile));
    expect(fromKit.size).toBeGreaterThan(0);
    const kitBands = bandsOf(kitFps(profile.original!));
    const handBands = bandsOf([handFp]);
    for (const m of STYLE_MEASURES) expect(profile.bands[m], m).toEqual(fromKit.has(m) ? kitBands[m] : handBands[m]);
  });

  it('a row swapped to the other source (free) re-measures its bands; "Mix them" stamps the server’s time', async () => {
    const { ctx, doc } = mixedSetup();
    await measureStyleSamples(ctx);
    await adoptItem(ctx, { itemId: 'original:harbor' });
    await ctx.settled();
    const before = new Set(originalMeasures(doc().style.profile));
    const out = await startAction(ctx, { type: 'patch', ops: [{ op: 'style_mix', axis: 'colour', from: 'samples' }] }, { confirmed: false, origin: 'user' });
    expect(out.outcome.status).toBe('done');
    await ctx.settled();
    const after = new Set(originalMeasures(doc().style.profile));
    expect(after.size).toBeLessThan(before.size);
    expect(doc().style.profile?.original?.mix).toEqual({ colour: 'samples' });
    const handBands = bandsOf([doc().style.refs.find((r) => r.path === D1)!.fp!]);
    for (const m of STYLE_MEASURES) if (!after.has(m)) expect(doc().style.profile!.bands[m], m).toEqual(handBands[m]);
    expect(ctx.billingFake.reserves).toEqual([]);
  });

  it('"Only my drawings": the kit’s crops go and the look is the drawings’ again', async () => {
    const { ctx, doc } = mixedSetup();
    await measureStyleSamples(ctx);
    await adoptItem(ctx, { itemId: 'original:harbor' });
    await ctx.settled();
    const ops: DocOp[] = kitRefs(doc()).map((r) => ({ op: 'ref_remove', owner: { kind: 'style' }, path: r.path }));
    await startAction(ctx, { type: 'patch', ops }, { confirmed: false, origin: 'user' });
    await ctx.settled();
    expect(doc().style.profile?.original).toBeUndefined();
    expect(doc().style.profile?.samples).toEqual([D1]);
    expect(doc().style.lead).toBe('samples');
  });

  it('the Undo’s put-back (library_use with restore): the crops where they were, starred and hidden as they were, with the Look card’s corrections and mix; the pages drawn in it read current again; the lead stays; not counted', async () => {
    const { ctx, doc } = mixedSetup();
    await measureStyleSamples(ctx);
    await adoptItem(ctx, { itemId: 'original:harbor' });
    await ctx.settled();
    const crops = kitRefs(doc()).map((r) => r.path);
    expect(crops.length).toBeGreaterThanOrEqual(2);
    const first = HARBOR.profile.traits.find((t) => t.alts.length >= 2)!.axis;
    const second = HARBOR.profile.traits.find((t) => t.axis !== first)!.axis;
    const fixes: DocOp[] = [
      { op: 'ref_move', owner: { kind: 'style' }, path: crops[1]!, to: 0 },
      { op: 'style_sample', path: crops[1]!, best: true },
      { op: 'style_sample', path: crops[0]!, hidden: true },
      { op: 'style_trait', id: kitTraitId('harbor', first), choice: 1 },
      { op: 'style_trait', id: kitTraitId('harbor', second), custom: 'soft grey washes' },
      { op: 'style_mix', axis: 'colour', from: 'samples' }
    ];
    expect((await startAction(ctx, { type: 'patch', ops: fixes }, { confirmed: false, origin: 'user' })).outcome.status).toBe('done');
    await ctx.settled();
    const was = doc();
    const restore = lookRestoreOf(was, 'original:harbor')!;
    expect(restore.pictures).toHaveLength(crops.length);
    expect(restore.traits).toHaveLength(2);
    expect(restore.mix).toEqual({ colour: 'samples' });
    const look = drawnLookOf(was);
    // Another Studio Original's look replaces it; the Undo takes those crops away (its patch), then puts this one back.
    await startAction(ctx, { type: 'library_use', itemId: 'original:fox' }, { confirmed: true, origin: 'user' });
    await ctx.settled();
    expect(drawnLookOf(doc())).not.toEqual(look);
    const away: DocOp[] = kitRefs(doc()).map((r) => ({ op: 'ref_remove', owner: { kind: 'style' }, path: r.path }));
    await startAction(ctx, { type: 'patch', ops: away }, { confirmed: false, origin: 'user' });
    logged.lines.length = 0;
    const back = await startAction(ctx, { type: 'library_use', itemId: 'original:harbor', restore }, { confirmed: true, origin: 'user' });
    expect(back.outcome.status).toBe('done');
    await ctx.settled();
    const now = doc();
    const shape = (d: ComicDoc) => d.style.refs.map((r) => [r.provenance?.kind ?? 'own', r.dhash ?? r.path, !!r.best, !!r.hidden]);
    expect(shape(now)).toEqual(shape(was));
    const traits = now.style.profile?.original?.traits ?? [];
    expect(traits.find((t) => t.axis === first)?.choice).toBe(1);
    expect(traits.find((t) => t.axis === second)?.custom).toBe('soft grey washes');
    expect(now.style.profile?.original?.mix).toEqual({ colour: 'samples' });
    expect(drawnLookOf(now)).toEqual(look);
    expect(now.style).toMatchObject({ lead: 'samples', strength: 'exact' });
    expect(logged.lines.filter(([e]) => e === 'comic_source_adopt')).toEqual([]);
    expect(ctx.billingFake.reserves).toEqual([]);
  });

  it('a restore a client made up is checked field by field: the person’s words as a Look card edit, no other axis, no time from the future', async () => {
    const { ctx, doc } = mixedSetup();
    await measureStyleSamples(ctx);
    const axis = HARBOR.profile.traits[0]!.axis;
    const restore = {
      pictures: [{ at: 0, dhash: 'not hex!', best: true, extra: 'x' }, { at: -4 }, 'nope'],
      traits: [{ axis, custom: `  ${'w'.repeat(400)}  ` }, { axis: 'smell', choice: 1 }, { axis, choice: 2 }],
      mix: { colour: 'samples', lines: 'everything' },
      mixedAt: Date.now() + 86_400_000
    };
    const out = await startAction(ctx, { type: 'library_use', itemId: 'original:harbor', restore } as never, { confirmed: true, origin: 'user' });
    expect(out.outcome.status).toBe('done');
    await ctx.settled();
    const original = doc().style.profile?.original;
    const custom = original?.traits.find((t) => t.axis === axis)?.custom ?? '';
    expect(custom.length).toBeGreaterThan(0);
    expect(custom.length).toBeLessThanOrEqual(90);
    expect(original?.mix).toEqual({ colour: 'samples' });
    expect(original?.mixedAt).toBeUndefined();
    expect(doc().style.refs.some((r) => (r as unknown as Record<string, unknown>).extra !== undefined)).toBe(false);
  });
});

describe('the title exemption (one rule; LAY-5 reuses it)', () => {
  it('a Studio Original’s title is not an artist or a brand; a real one still is', () => {
    expect(namesArtistOrBrand('Glassy', 'in the style of West of the Glass Hills')).toBe(false);
    expect(namesArtistOrBrand('Night look', 'in the style of The Night Garden Atlas, soft washes')).toBe(false);
    for (const kit of KIT_KEYS.map((k) => ORIGINAL_STYLE_KITS[k])) expect(namesArtistOrBrand('A look', `inspired by ${kit.title}`), kit.title).toBe(false);
    expect(namesArtistOrBrand('A look', 'in the style of Mignola')).toBe(true);
    expect(namesArtistOrBrand('A look', 'like Harbor, but drawn like Disney')).toBe(true);
    expect(namesArtistOrBrand('A look', 'in the style of West of the Glass Hills and Mignola')).toBe(true);
  });

  it('style words naming a title send the Director to use_image {original}; a held one says it isn’t out yet', () => {
    expect(kitTitleRedirect('in the style of The Night Garden Atlas', true)).toMatch(/use_image \{original:"night-atlas"\}/);
    expect(kitTitleRedirect('like Harbor', true)).toMatch(/use_image \{original:"harbor"\}/);
    expect(kitTitleRedirect('like When the Tide Clock Stopped', true)).toMatch(/^That Studio Original isn't out yet\..*use_image \{original:"tide"\}.*The Harbor That Listened/);
    expect(kitTitleRedirect('soft watercolour washes, a harbor at dawn', true)).toBeUndefined();
    // Flag off: no kit to adopt, so plain words.
    expect(kitTitleRedirect('like Harbor', false)).toMatch(/Describe the technique/);
  });

  it('the style tools hear a title: styleTurnRelevant, and an `original` option is a free one-tap library_use', () => {
    const doc = hereDoc();
    expect(styleTurnRelevant({ userText: 'make it like Harbor' }, doc)).toBe(true);
    expect(styleTurnRelevant({ userText: 'a boat in the harbor' }, doc)).toBe(false);
    expect(originalChoiceOf({ kind: 'original', key: 'fox' })).toEqual({ visual: { kind: 'original', key: 'fox' }, action: { type: 'library_use', itemId: 'original:fox' } });
    expect(originalChoiceOf({ kind: 'original', key: 'tide' })).toBeUndefined();
    expect(originalChoiceOf({ kind: 'original', key: 'constructor' })).toBeUndefined();
  });

  it('set_style and propose_styles with a title in their words are refused toward use_image (nothing quoted, nothing spent)', async () => {
    const { ctx } = setup();
    const turn = createDirectorTurn({ attachments: [], userText: 'in the style of West of the Glass Hills' });
    const tools = buildDirectorTools(ctx, turn);
    const setStyle = toolNamed(tools, 'set_style')!;
    // A tool's refusal comes back to the model as its result ("Error: …"), never as a write.
    expect(await setStyle.execute({ name: 'Glass look', spec: 'in the style of West of the Glass Hills, with soft edges and a pale sky over the hills' })).toMatch(/^Error: .*use_image \{original:"glass-hills"\}/);
    const propose = toolNamed(tools, 'propose_styles')!;
    expect(await propose.execute({ directions: [{ name: 'Hat Shop look', spec: 'like the Hat Shop book, cut paper' }] })).toMatch(/^Error: .*use_image \{original:"hat-shop"\}/);
    expect(ctx.billingFake.reserves).toEqual([]);
    expect(ctx.session.doc.style.refs).toEqual([]);
    expect(ctx.session.doc.style.options).toEqual([]);
  });

  it('a style name of their own that shares a short form ("Harbor Dusk") is their own look, written as asked', async () => {
    expect(kitTitleRedirect('Harbor Dusk. soft gouache, misty blues', true)).toBeUndefined();
    expect(kitTitleRedirect('Hat Shop Pastels. chalky pastel fills', true)).toBeUndefined();
    expect(kitTitleRedirect('Soft hills. soft pastel glass hills at dusk', true)).toBeUndefined();
    expect(styleTurnRelevant({ userText: 'a diner scene, table nine by the window' }, hereDoc())).toBe(false);
    const { ctx } = setup(hereDoc(), ON);
    const setStyle = toolNamed(buildDirectorTools(ctx, createDirectorTurn({ attachments: [], userText: 'call the style Harbor Dusk' })), 'set_style')!;
    expect(await setStyle.execute({ name: 'Harbor Dusk', spec: 'soft gouache washes, misty blues and pale greys, loose brown ink lines, wide quiet skies' })).toMatch(/^Style: Harbor Dusk \(drafted\)/);
    expect(ctx.session.doc.style).toMatchObject({ name: 'Harbor Dusk', status: 'drafted' });
    expect(ctx.session.doc.style.refs).toEqual([]);
  });
});

describe('the Director (golden turns, scripted model)', () => {
  const call = (name: string, args: unknown, i = 0): ScriptStep => ({ text: '', toolCalls: [{ id: `t${i}`, name, arguments: JSON.stringify(args) }] });
  const reply = (d: ComicDoc) => [...d.conversation].reverse().find((m) => m.role === 'assistant')!;

  it('"in the style of The Night Garden Atlas": use_image {original} adopts the kit, free', async () => {
    const llm = scriptedLlm({ director: [call('use_image', { original: 'night-atlas' }, 1), { text: 'Done: the look of The Night Garden Atlas.' }] });
    const { ctx, doc } = setup(hereDoc(), ON, llm);
    await runDirectorTurn(ctx, { text: 'make it in the style of The Night Garden Atlas', attachments: [] });
    await ctx.settled();
    const req = llm.calls.find((c) => c.role === 'director')!;
    expect((req.tools || []).map((t) => t.function.name)).toContain('use_image');
    expect(kitRefs(doc()).every((r) => r.provenance?.kind === 'original' && r.provenance.key === 'night-atlas')).toBe(true);
    expect(kitRefs(doc()).length).toBeGreaterThanOrEqual(2);
    expect(ctx.billingFake.reserves.every((r) => r.operation === 'comic.text.director')).toBe(true);
  });

  it('a held title answers with a source_note card and the closest published look', async () => {
    const llm = scriptedLlm({ director: [call('use_image', { original: 'bubble' }, 1), { text: "That Studio Original isn't out yet. This one is close." }] });
    const { ctx, doc } = setup(hereDoc(), ON, llm);
    await runDirectorTurn(ctx, { text: 'like Unsent Bubble', attachments: [] });
    await ctx.settled();
    const note = (reply(doc()).cards || []).find((c) => c.type === 'source_note');
    expect(note).toMatchObject({ code: 'held_original', looks: [kitLookId('hat-shop')] });
    expect(doc().style.refs).toEqual([]);
  });

  it('an `original` option on a question: one tap adopts the kit with no model call', async () => {
    const llm = scriptedLlm({
      director: [
        call('ask_user', { question: 'Which look?', options: [{ label: 'Harbor', visual: { kind: 'original', key: 'harbor' } }, { label: 'Fox', visual: { kind: 'original', key: 'fox' } }] }, 1)
      ]
    });
    const { ctx, doc } = setup(hereDoc(), ON, llm);
    await runDirectorTurn(ctx, { text: 'show me some Studio Original looks', attachments: [] });
    await ctx.settled();
    const msg = reply(doc());
    const card = (msg.cards || []).find((c): c is OptionsCard => c.type === 'options')!;
    expect(card.choices[0]).toMatchObject({ visual: { kind: 'original', key: 'harbor' }, action: { type: 'library_use', itemId: 'original:harbor' } });
    expect(JSON.stringify(card)).not.toMatch(/usd|\$/i);
    const before = llm.calls.length;
    const out = await startAction(ctx, { type: 'pick_option', msgId: msg.id, cardId: card.id, optionId: card.choices[0]!.id }, { confirmed: true, origin: 'user' });
    expect(out.outcome).toMatchObject({ status: 'done' });
    expect(llm.calls.length).toBe(before);
    expect(kitRefs(doc()).length).toBe(HARBOR.crops.length);
    await ctx.settled();
  });

  it('edit_style_trait corrects a kit’s line without a read (free)', async () => {
    const { ctx, doc } = setup();
    await adoptItem(ctx, { itemId: 'original:fox' });
    await ctx.settled();
    const tools = buildDirectorTools(ctx, createDirectorTurn({ attachments: [], userText: 'no texture please' }));
    expect(toolNamed(tools, 'read_style')).toBeUndefined();
    const edit = toolNamed(tools, 'edit_style_trait')!;
    const axis = ORIGINAL_STYLE_KITS.fox.profile.traits[0]!.axis;
    const said = await edit.execute({ axis, off: true });
    expect(said).toMatch(/kept off the pages \(free\)/);
    expect(doc().style.profile?.original?.traits.find((t) => t.axis === axis)?.off).toBe(true);
  });
});

describe('a preset’s sample picture (COMIC_LIBRARY_PRESET_BOARD)', () => {
  const PREVIEW = 'library/v1/preview/watercolor-storybook.webp';
  let realLookup: Parameters<typeof __setPresetBoardLookup>[0];
  beforeEach(() => {
    realLookup = __setPresetBoardLookup(async (id) => (id === 'watercolor-storybook' ? { path: PREVIEW, source: 'library', at: 1, w: 1024, h: 1024 } : null));
  });
  afterEach(() => {
    __setPresetBoardLookup(realLookup);
  });

  it('on: the preset’s words lead, its preview joins Style as one STYLE SOURCE (provenance preset), free', async () => {
    const { ctx, doc } = setup(hereDoc(), { ...ON, presetBoard: true });
    ctx.assetsFake.files.set(PREVIEW, `data:image/png;base64,${(await sharp({ create: { width: 640, height: 640, channels: 3, background: '#88aacc' } }).png().toBuffer()).toString('base64')}`);
    const out = await startAction(ctx, { type: 'library_use', itemId: 'preset:watercolor-storybook' }, { confirmed: true, origin: 'user' });
    expect(out.outcome.status).toBe('done');
    const samples = styleSamplesOf(doc());
    expect(samples).toHaveLength(1);
    expect(samples[0]).toMatchObject({ role: 'inspiration', addedBy: 'library', provenance: { kind: 'preset', presetId: 'watercolor-storybook' } });
    expect(samples[0]!.path).toMatch(new RegExp(`^u/${ME}/p/${HERE}/ref/`));
    expect(doc().style).toMatchObject({ presetId: 'watercolor-storybook', lead: 'samples', strength: 'inspired' });
    expect(presetArtLed(doc())).toBe(true);
    expect(ctx.billingFake.reserves).toEqual([]);
    await ctx.settled();
  });

  it('its picture already in Style under another preset’s words: a tap makes it lead again, nothing copied twice', async () => {
    const { ctx, doc } = setup(hereDoc(), { ...ON, presetBoard: true });
    ctx.assetsFake.files.set(PREVIEW, `data:image/png;base64,${(await sharp({ create: { width: 640, height: 640, channels: 3, background: '#88aacc' } }).png().toBuffer()).toString('base64')}`);
    await startAction(ctx, { type: 'library_use', itemId: 'preset:watercolor-storybook' }, { confirmed: true, origin: 'user' });
    await ctx.settled();
    // The grid's tile for another preset: its words, the lead handed back (boardModel presetOps); the picture stays.
    await startAction(ctx, { type: 'use_preset', presetId: 'noir-ink', switchFrom: 'samples' }, { confirmed: true, origin: 'user' });
    expect(doc().style).toMatchObject({ presetId: 'noir-ink' });
    expect(doc().style.lead).toBeUndefined();
    const out = await startAction(ctx, { type: 'library_use', itemId: 'preset:watercolor-storybook' }, { confirmed: true, origin: 'user' });
    expect(out.outcome.status).toBe('done');
    expect(styleSamplesOf(doc())).toHaveLength(1);
    expect(doc().style).toMatchObject({ presetId: 'watercolor-storybook', lead: 'samples', strength: 'inspired' });
    expect(presetArtLed(doc())).toBe(true);
    await ctx.settled();
  });

  it('off (the default): the preset’s words only, no picture', async () => {
    const { ctx, doc } = setup(hereDoc(), ON);
    await startAction(ctx, { type: 'library_use', itemId: 'preset:watercolor-storybook' }, { confirmed: true, origin: 'user' });
    expect(doc().style.presetId).toBe('watercolor-storybook');
    expect(doc().style.refs).toEqual([]);
    expect(presetArtLed(doc())).toBe(false);
  });

  /** Every sample look has a published preview here (a synthetic picture). */
  const allPreviews = async (ctx: TestContext) => {
    __setPresetBoardLookup(async (id) => ({ path: `library/v1/preview/${id}.webp`, source: 'library', at: 1, w: 1024, h: 1024 }));
    const png = `data:image/png;base64,${(await sharp({ create: { width: 640, height: 640, channels: 3, background: '#88aacc' } }).png().toBuffer()).toString('base64')}`;
    for (const id of ['watercolor-storybook', 'noir-ink']) ctx.assetsFake.files.set(`library/v1/preview/${id}.webp`, png);
  };
  const presetOf = (d: ComicDoc) => styleSamplesOf(d).map((r) => (r.provenance?.kind === 'preset' ? r.provenance.presetId : r.provenance?.kind));

  it('one Library look at a time: another preset’s "Use this look" swaps the first preset’s picture (counted, free)', async () => {
    const { ctx, doc } = setup(hereDoc(), { ...ON, presetBoard: true });
    await allPreviews(ctx);
    await startAction(ctx, { type: 'library_use', itemId: 'preset:watercolor-storybook' }, { confirmed: true, origin: 'user' });
    await ctx.settled();
    const first = styleSamplesOf(doc())[0]!.path;
    const out = await startAction(ctx, { type: 'library_use', itemId: 'preset:noir-ink' }, { confirmed: true, origin: 'user' });
    expect(out.outcome).toMatchObject({ status: 'done' });
    expect(out.outcome.message).not.toMatch(/drawings/);
    expect(presetOf(doc())).toEqual(['noir-ink']);
    expect(doc().style.refs.some((r) => r.path === first)).toBe(false);
    expect(doc().style).toMatchObject({ presetId: 'noir-ink', lead: 'samples', strength: 'inspired' });
    expect(ctx.billingFake.reserves).toEqual([]);
    await ctx.settled();
    const adopts = logged.lines.filter(([e]) => e === 'comic_source_adopt').map(([, p]) => p);
    expect(adopts).toEqual([
      { from: 'preset', to: 'style' },
      { from: 'preset', to: 'style' }
    ]);
  });

  it('a Studio Original’s look then a preset’s: the preset’s picture takes its place; Undo’s re-add brings the Original back', async () => {
    const { ctx, doc } = setup(hereDoc(), { ...ON, presetBoard: true });
    await allPreviews(ctx);
    await adoptItem(ctx, { itemId: 'original:harbor' });
    await ctx.settled();
    const out = await startAction(ctx, { type: 'library_use', itemId: 'preset:watercolor-storybook' }, { confirmed: true, origin: 'user' });
    expect(out.outcome).toMatchObject({ status: 'done' });
    expect(out.outcome.message).not.toMatch(/drawings/);
    expect(kitRefs(doc())).toEqual([]);
    expect(presetArtLed(doc())).toBe(true);
    await ctx.settled();
    // The Style panel's Undo re-adds the look the tap replaced (PresetLookRow: library_use original:<key>).
    const back = await startAction(ctx, { type: 'library_use', itemId: 'original:harbor' }, { confirmed: true, origin: 'user' });
    expect(back.outcome).toMatchObject({ status: 'done' });
    expect(kitRefs(doc())).toHaveLength(HARBOR.crops.length);
    expect(presetOf(doc()).includes('watercolor-storybook')).toBe(false);
    await ctx.settled();
  });

  it('a preset’s look then a Studio Original’s: library_use of the preset again (the Undo’s re-add) takes the Original’s crops away', async () => {
    const { ctx, doc } = setup(hereDoc(), { ...ON, presetBoard: true });
    await allPreviews(ctx);
    await startAction(ctx, { type: 'library_use', itemId: 'preset:watercolor-storybook' }, { confirmed: true, origin: 'user' });
    await ctx.settled();
    await startAction(ctx, { type: 'library_use', itemId: 'original:fox' }, { confirmed: true, origin: 'user' });
    await ctx.settled();
    expect(presetOf(doc())).not.toContain('watercolor-storybook');
    expect(kitRefs(doc()).length).toBeGreaterThan(0);
    const back = await startAction(ctx, { type: 'library_use', itemId: 'preset:watercolor-storybook' }, { confirmed: true, origin: 'user' });
    expect(back.outcome).toMatchObject({ status: 'done' });
    expect(kitRefs(doc())).toEqual([]);
    expect(presetOf(doc())).toEqual(['watercolor-storybook']);
    expect(doc().style).toMatchObject({ presetId: 'watercolor-storybook', lead: 'samples', strength: 'inspired' });
    expect(presetArtLed(doc())).toBe(true);
    expect(ctx.billingFake.reserves).toEqual([]);
    await ctx.settled();
  });

  it('the Undo’s put-back of a preset’s picture (library_use with restore): its picture only, where it was; the words, the colour mode, the lead and the conversation stay as the Undo left them; not counted', async () => {
    const { ctx, doc } = setup(hereDoc(), { ...ON, presetBoard: true });
    await allPreviews(ctx);
    // Noir's picture in Style, then Watercolour's words from the grid (the picture stays, not leading).
    await startAction(ctx, { type: 'library_use', itemId: 'preset:noir-ink' }, { confirmed: true, origin: 'user' });
    await ctx.settled();
    await startAction(ctx, { type: 'use_preset', presetId: 'watercolor-storybook', switchFrom: 'samples' }, { confirmed: true, origin: 'user' });
    await ctx.settled();
    const was = doc();
    expect(presetOf(was)).toEqual(['noir-ink']);
    expect(was.style.presetId).toBe('watercolor-storybook');
    expect(was.style.lead).toBeUndefined();
    const restore = lookRestoreOf(was, 'preset:noir-ink')!;
    const words = (d: ComicDoc) => ({ presetId: d.style.presetId, name: d.style.name, spec: d.style.spec, palette: d.style.palette, linework: d.style.linework, avoid: d.style.avoid, colorMode: d.format.colorMode });
    // A Studio Original's look replaces it; its Undo takes those crops and the lead away (its patch), then puts Noir's back.
    await startAction(ctx, { type: 'library_use', itemId: 'original:fox' }, { confirmed: true, origin: 'user' });
    await ctx.settled();
    const away: DocOp[] = [...kitRefs(doc()).map((r): DocOp => ({ op: 'ref_remove', owner: { kind: 'style' }, path: r.path })), { op: 'style_lead', lead: null, strength: was.style.strength ?? null }];
    await startAction(ctx, { type: 'patch', ops: away }, { confirmed: false, origin: 'user' });
    await ctx.settled();
    const said = doc().conversation.length;
    logged.lines.length = 0;
    const back = await startAction(ctx, { type: 'library_use', itemId: 'preset:noir-ink', restore }, { confirmed: true, origin: 'user' });
    expect(back.outcome).toMatchObject({ status: 'done' });
    expect(back.outcome.message).not.toMatch(/Style set to|out of date/);
    await ctx.settled();
    expect(presetOf(doc())).toEqual(['noir-ink']);
    expect(kitRefs(doc())).toEqual([]);
    expect(words(doc())).toEqual(words(was));
    expect(doc().style.lead).toBeUndefined();
    expect(doc().conversation.length).toBe(said);
    expect(logged.lines.filter(([e]) => e === 'comic_source_adopt')).toEqual([]);
    expect(ctx.billingFake.reserves).toEqual([]);
  });

  it('a Studio Original’s look, then a preset with no picture to show: its words lead, the Original’s crops stay in Style', async () => {
    const { ctx, doc } = setup(hereDoc(), ON);
    await adoptItem(ctx, { itemId: 'original:harbor' });
    await ctx.settled();
    const out = await startAction(ctx, { type: 'library_use', itemId: 'preset:noir-ink' }, { confirmed: true, origin: 'user' });
    expect(out.outcome).toMatchObject({ status: 'done' });
    expect(out.outcome.message).toContain("The earlier look's pictures stay in Style.");
    expect(out.outcome.message).not.toMatch(/Your drawings/);
    expect(doc().style.presetId).toBe('noir-ink');
    expect(doc().style.lead).toBeUndefined();
    expect(kitRefs(doc())).toHaveLength(HARBOR.crops.length);
    await ctx.settled();
  });

  it('the Director’s use_preset on a comic a Studio Original leads is still refused, in words that name the look', async () => {
    const { ctx, doc } = setup(hereDoc(), { ...ON, presetBoard: true });
    await adoptItem(ctx, { itemId: 'original:harbor' });
    await ctx.settled();
    const out = await startAction(ctx, { type: 'use_preset', presetId: 'noir-ink' }, { confirmed: true, origin: 'director' });
    expect(out.outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    expect(out.outcome.message).toMatch(new RegExp(`^The look of ${HARBOR.title} leads this comic's look, so “Noir ink” wasn't set\\.`));
    expect(out.outcome.message).not.toMatch(/Your drawings/);
    expect(kitRefs(doc())).toHaveLength(HARBOR.crops.length);
    expect(doc().style.presetId).toBeUndefined();
  });

  it('the person’s own drawings still lead: a preset tap is refused until they switch in Style (their drawings named)', async () => {
    const own: RefAsset = { path: D1, source: 'upload', at: 1, w: 384, h: 512, photo: false, addedBy: 'user' };
    const { ctx, doc } = setup(hereDoc((d) => ((d.style.refs = [own]), (d.style.lead = 'samples'), (d.style.strength = 'exact'))), { ...ON, presetBoard: true });
    await allPreviews(ctx);
    const out = await startAction(ctx, { type: 'library_use', itemId: 'preset:noir-ink' }, { confirmed: true, origin: 'user' });
    expect(out.outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    expect(out.outcome.message).toMatch(/^Your drawings lead this comic's look/);
    expect(doc().style.refs).toEqual([own]);
    expect(doc().style.lead).toBe('samples');
  });
});

describe('a handmade book keeps the look of its own pages', () => {
  const handmade = () => hereDoc((d) => (d.handmade = { photos: [], pages: [] } as unknown as ComicDoc['handmade']));

  it('a Studio Original’s look is refused in one sentence; nothing is read, added or led (counted)', async () => {
    const { ctx, doc } = setup(handmade());
    const r = await adoptItem(ctx, { itemId: 'original:glass-hills' });
    expect(r).toMatchObject({ ok: false, code: 'handmade', words: 'A handmade book keeps the look of its own pages, so nothing was added.' });
    expect(reads).toBe(0);
    expect(doc().style.refs).toEqual([]);
    expect(doc().style.lead).toBeUndefined();
    expect(logged.lines.filter(([e]) => e === 'comic_source_refusal').map(([, p]) => p)).toEqual([{ code: 'handmade' }]);
  });

  it('library_use of a Studio Original or a preset look is refused (CONFLICT), the style untouched', async () => {
    const { ctx, doc } = setup(handmade(), { ...ON, presetBoard: true });
    const before = doc().style;
    for (const itemId of ['original:harbor', 'preset:watercolor-storybook']) {
      const out = await startAction(ctx, { type: 'library_use', itemId }, { confirmed: true, origin: 'user' });
      expect(out.outcome, itemId).toMatchObject({ status: 'blocked', code: 'CONFLICT', message: 'A handmade book keeps the look of its own pages, so nothing was added.' });
    }
    expect(doc().style).toEqual(before);
    expect(reads).toBe(0);
  });
});
