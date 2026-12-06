// @vitest-environment node
// Use what's already yours (STY-4, style-from-drawings.md § Reuse and refusals) on the server, with synthetic comics, an
// in-memory Image workspace and the fake asset store only (no network, no database, nothing spent): the rights matrix
// (own comic ok; another member's private comic not found, a public one refused with the closest looks; a path the
// source comic does not hold; the content check; the rating; a photo as the look; a web link), the writes (only this
// comic's own ref lane, provenance kept, never in a publication), library_use behind the flag, a picture tile answered
// with one tap, find_images (only the caller's own, at most 12), use_image (free: no reservation, no spend), the
// Director's two golden turns, and the counters (enums and counts only).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
import type { Card, ComicDoc, RefAsset, SourceNoteCard } from '../../../../shared/comic/doc.js';
import { itemIdOf } from '../../../../shared/comic/style/sourceRules.js';
import { ACTION_HANDLERS } from '../actions/index.js';
import { runDirectorTurn } from '../director.js';
import { runFeatureAction, startAction } from '../jobs.js';
import { fakeDocStore, newSession, plannedDoc, scriptedLlm, testContext, type FakeDocStore, type ScriptStep, type TestContext } from '../orchestrator.fakes.js';
import { buildSnapshot, planSnapshot } from '../publication/snapshot.js';
import { createDirectorTurn, type DirectorTurn } from '../tools.js';
import { FIND_IMAGES_MAX, findImages, styleToolGroup } from '../tools/style.js';
import { __setSourcePort, adoptItem, imageFolderOf, type SourcePort } from './adopt.js';

type OptionsCard = Extract<Card, { type: 'options' }>;

const ON: StudioCaps = { ...DEFAULT_CAPS, styleSamples: true };
const OFF: StudioCaps = { ...DEFAULT_CAPS, styleSamples: false };
const ME = 'user-1';
const HERE = 'here-1';
const SKY = 'sky-1';
const FILE = '0f0e0d0c-0b0a-4908-8706-050403020100.webp';
const THEIR_FILE = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.webp';

const lane = (user: string, doc: string, dir: string, name: string) => `u/${user}/p/${doc}/${dir}/${name}.webp`;
const G = { assessed: 'G' as const, at: 1 };
const art = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ path, source: 'upload', at: 1, w: 900, h: 900, photo: false, safety: G, ...extra });

/** "Sky Lanterns": the person's own other comic, with a dragon, a photo, a blocked picture, a tiny one and a PG-13 one. */
const skyDoc = (): ComicDoc => {
  const d = plannedDoc(SKY);
  d.brief = { ...d.brief, title: 'Sky Lanterns' };
  d.settings = { ...d.settings, rating: 'PG-13' };
  d.cover.render = { ...d.cover.render, status: 'ready', asset: { path: lane(ME, SKY, 'img', 'cover'), source: 'generated', at: 1, w: 800, h: 1200, safety: G } };
  d.pages[0].render = { ...d.pages[0].render, status: 'ready', asset: { path: lane(ME, SKY, 'img', 'p1'), source: 'generated', at: 1, w: 1024, h: 1536, safety: G } };
  d.cast[0].refs = [art(lane(ME, SKY, 'ref', 'dragon'), { caption: 'A small dragon with lantern wings' })];
  d.style.refs = [
    art(lane(ME, SKY, 'ref', 'photo'), { caption: 'A photo of a park', photo: true }),
    art(lane(ME, SKY, 'ref', 'bad'), { safety: { assessed: 'X', at: 1 } }),
    art(lane(ME, SKY, 'ref', 'tiny'), { w: 120, h: 120 }),
    art(lane(ME, SKY, 'ref', 'storm'), { caption: 'A stormy battle', safety: { assessed: 'PG-13', at: 1 } })
  ];
  d.style.palette = ['#1d3557', '#e63946', '#f1faee'];
  return d;
};

const dragonId = itemIdOf({ kind: 'comic', projectId: SKY, path: lane(ME, SKY, 'ref', 'dragon') });

interface World {
  store: FakeDocStore;
  images: Map<string, Map<string, Buffer>>;
  calls: { listOwn: string[]; loadOwn: string[]; listImages: string[]; readImage: string[] };
  port: SourcePort;
}

const world = (): World => {
  const store = fakeDocStore();
  store.docs.set(SKY, { userId: ME, doc: skyDoc() });
  // Another member's comics: one public (its art is theirs), one private (it does not exist for this caller).
  const theirs = skyDoc();
  theirs.id = 'their-pub';
  store.docs.set('their-pub', { userId: 'user-2', doc: theirs, isPublic: true });
  store.docs.set('their-priv', { userId: 'user-2', doc: { ...skyDoc(), id: 'their-priv' } });
  const images = new Map<string, Map<string, Buffer>>([
    [ME, new Map([[FILE, Buffer.from('my picture bytes')]])],
    ['user-2', new Map([[THEIR_FILE, Buffer.from('their picture bytes')]])]
  ]);
  const calls: World['calls'] = { listOwn: [], loadOwn: [], listImages: [], readImage: [] };
  const port: SourcePort = {
    async loadOwn(projectId, userId) {
      calls.loadOwn.push(userId);
      return store.load(projectId, userId);
    },
    async loadPublic(projectId) {
      return store.loadPublic(projectId);
    },
    async listOwn(userId, limit) {
      calls.listOwn.push(userId);
      return [...store.docs.entries()].filter(([, r]) => r.userId === userId).map(([projectId]) => ({ projectId })).slice(0, limit);
    },
    async listImages(userId, limit) {
      calls.listImages.push(userId);
      return [...(images.get(userId)?.keys() ?? [])].map((file) => ({ file })).slice(0, limit);
    },
    async readImage(userId, file) {
      calls.readImage.push(userId);
      return images.get(userId)?.get(file) ?? null;
    }
  };
  return { store, images, calls, port };
};

let w: World;
beforeEach(() => {
  logged.lines.length = 0;
  w = world();
  __setSourcePort(w.port);
});
afterEach(() => {
  __setSourcePort(null);
});

const hereDoc = (edit: (d: ComicDoc) => void = () => undefined): ComicDoc => {
  const d = plannedDoc(HERE);
  d.style = { status: 'empty', refs: [], options: [] };
  edit(d);
  return d;
};

const setup = (doc = hereDoc(), caps: StudioCaps = ON, llm = scriptedLlm()): { ctx: TestContext; doc: () => ComicDoc } => {
  const session = newSession(doc, w.store, ME);
  const ctx = testContext(session, { caps, llm });
  return { ctx, doc: () => session.doc };
};

const notesIn = (d: ComicDoc): SourceNoteCard[] => d.conversation.flatMap((m) => (m.cards || []).filter((c): c is SourceNoteCard => c.type === 'source_note'));

describe('adoptItem: the rights matrix', () => {
  it('the person’s own picture becomes the look: copied into this comic’s own ref lane, its words kept, the drawings lead, free', async () => {
    const { ctx, doc } = setup();
    const r = await adoptItem(ctx, { itemId: dragonId });
    expect(r).toMatchObject({ ok: true, already: false, from: 'comic', title: 'Sky Lanterns', led: true, to: { kind: 'style' } });
    if (r.ok !== true) throw new Error('refused');
    expect(r.message).toBe('Added a small dragon with lantern wings from Sky Lanterns to the look.');
    expect(r.added).toHaveLength(1);
    expect(r.added[0]).toMatch(new RegExp(`^u/${ME}/p/${HERE}/ref/`));
    // The bytes were copied from the source path by the server (the client never names a foreign path).
    expect(ctx.assetsFake.crops.map((c) => c.path)).toEqual([lane(ME, SKY, 'ref', 'dragon')]);
    const ref = doc().style.refs[0]!;
    expect(ref).toMatchObject({
      path: r.added[0],
      source: 'upload',
      addedBy: 'library',
      caption: 'A small dragon with lantern wings',
      photo: false,
      safety: G,
      provenance: { kind: 'comic', projectId: SKY, title: 'Sky Lanterns', item: dragonId }
    });
    expect(ref.derivedFrom).toBeUndefined();
    expect(doc().style.lead).toBe('samples');
    expect(doc().style.status).toBe('drafted');
    // Free: no reservation, no spend line.
    expect(ctx.billingFake.reserves).toEqual([]);
    expect(doc().spend.entries).toEqual([]);
    await ctx.settled();
  });

  it('the same picture again is "already there", and adds nothing', async () => {
    const { ctx, doc } = setup();
    await adoptItem(ctx, { itemId: dragonId });
    const again = await adoptItem(ctx, { itemId: dragonId });
    expect(again).toMatchObject({ ok: true, already: true, added: [] });
    expect(doc().style.refs).toHaveLength(1);
    expect(ctx.assetsFake.crops).toHaveLength(1);
    await ctx.settled();
  });

  it('a character’s picture: on the character, the look untouched', async () => {
    const { ctx, doc } = setup();
    const r = await adoptItem(ctx, { itemId: dragonId, to: { kind: 'character', id: 'c_maya' } });
    expect(r).toMatchObject({ ok: true, led: false, message: 'Added a small dragon with lantern wings from Sky Lanterns to Maya.' });
    expect(doc().cast[0]!.refs[0]).toMatchObject({ addedBy: 'library', provenance: { kind: 'comic', projectId: SKY } });
    expect(doc().style.lead).toBeUndefined();
    expect(doc().style.refs).toEqual([]);
  });

  it('a forged project id (another member’s private comic) loads nothing: not found, nothing copied', async () => {
    const { ctx, doc } = setup();
    const id = itemIdOf({ kind: 'comic', projectId: 'their-priv', path: lane('user-2', 'their-priv', 'ref', 'dragon') });
    const r = await adoptItem(ctx, { itemId: id });
    expect(r).toMatchObject({ ok: false, code: 'not_found', looks: [] });
    // The store was asked only with the caller's own id.
    expect(new Set(w.calls.loadOwn)).toEqual(new Set([ME]));
    expect(ctx.assetsFake.crops).toEqual([]);
    expect(doc().style.refs).toEqual([]);
  });

  it('another member’s public comic is refused with one sentence and three closest looks, nothing copied', async () => {
    const { ctx, doc } = setup();
    const id = itemIdOf({ kind: 'comic', projectId: 'their-pub', path: lane(ME, SKY, 'ref', 'dragon') });
    const r = await adoptItem(ctx, { itemId: id });
    expect(r).toMatchObject({ ok: false, code: 'other_member' });
    if (r.ok !== false) throw new Error('adopted');
    expect(r.words).toMatch(/belongs to another member/);
    expect(r.looks).toHaveLength(3);
    expect(ctx.assetsFake.crops).toEqual([]);
    expect(doc().style.refs).toEqual([]);
  });

  it('a path the source comic does not hold (or another lane) is not found, even in a comic of the person’s own', async () => {
    const { ctx } = setup();
    for (const path of [lane(ME, SKY, 'ref', 'nope'), lane('user-2', 'their-pub', 'ref', 'dragon')]) {
      const r = await adoptItem(ctx, { itemId: itemIdOf({ kind: 'comic', projectId: SKY, path }) });
      expect(r, path).toMatchObject({ ok: false, code: 'not_found' });
    }
    expect(ctx.assetsFake.crops).toEqual([]);
  });

  it('the content check, the rating, a photo, a tiny picture: each says its rule in one sentence', async () => {
    const { ctx } = setup(hereDoc((d) => (d.settings = { ...d.settings, rating: 'G' })));
    const at = (name: string) => itemIdOf({ kind: 'comic', projectId: SKY, path: lane(ME, SKY, 'ref', name) });
    expect(await adoptItem(ctx, { itemId: at('bad') })).toMatchObject({ ok: false, code: 'blocked', looks: [] });
    const rated = await adoptItem(ctx, { itemId: at('storm') });
    expect(rated).toMatchObject({ ok: false, code: 'over_rating', limit: 'G' });
    if (rated.ok !== false) throw new Error('adopted');
    expect(rated.looks.length).toBeGreaterThan(0);
    expect(await adoptItem(ctx, { itemId: at('photo') })).toMatchObject({ ok: false, code: 'photo_as_style', offer: 'likeness' });
    expect(await adoptItem(ctx, { itemId: at('tiny') })).toMatchObject({ ok: false, code: 'too_small', offer: 'snap' });
    // A photo is fine for a character (it shows who someone is).
    expect(await adoptItem(ctx, { itemId: at('photo'), to: { kind: 'character', id: 'c_maya' } })).toMatchObject({ ok: true });
    expect(ctx.assetsFake.crops).toHaveLength(1);
  });

  it('a web link is never fetched: it says where pictures can come from', async () => {
    const { ctx } = setup();
    const r = await adoptItem(ctx, { itemId: 'https://example.test/someone/art.png' });
    expect(r).toMatchObject({ ok: false, code: 'web_link', looks: [] });
    expect(w.calls.loadOwn).toEqual([]);
  });

  it('a character that is gone is "no owner"; a full look is "no room"', async () => {
    const { ctx } = setup();
    expect(await adoptItem(ctx, { itemId: dragonId, to: { kind: 'character', id: 'c_gone' } })).toMatchObject({ ok: false, code: 'no_owner' });
    const full = setup(hereDoc((d) => (d.style.refs = Array.from({ length: 12 }, (_, i) => art(lane(ME, HERE, 'ref', `s${i}`))))));
    expect(await adoptItem(full.ctx, { itemId: dragonId })).toMatchObject({ ok: false, code: 'full' });
  });
});

describe('adoptItem: review fixes (STY-4)', () => {
  it('reads the source comic under the caller’s own ceiling: a PG account’s comic stored at PG-13 gives a PG picture', async () => {
    // A picture with no verdict of its own takes its comic's rating; a PG account's comics are PG wherever it is stored.
    const kite = lane(ME, SKY, 'ref', 'kite');
    const sky = w.store.docs.get(SKY)!.doc;
    sky.style.refs = [...sky.style.refs, { path: kite, source: 'upload', at: 1, w: 900, h: 900, photo: false }];
    const pg: StudioCaps = { ...ON, ratingCeiling: 'PG' };
    const { ctx, doc } = setup(hereDoc(), pg);
    const r = await adoptItem(ctx, { itemId: itemIdOf({ kind: 'comic', projectId: SKY, path: kite }) });
    expect(r).toMatchObject({ ok: true, already: false });
    expect(doc().style.refs).toHaveLength(1);
    // A picture whose own verdict is PG-13 is still above a PG comic.
    const storm = await adoptItem(ctx, { itemId: itemIdOf({ kind: 'comic', projectId: SKY, path: lane(ME, SKY, 'ref', 'storm') }) });
    expect(storm).toMatchObject({ ok: false, code: 'over_rating', limit: 'PG' });
    await ctx.settled();
  });

  it('this comic’s own reference is already there (nothing copied); its own page gets no "From:" title', async () => {
    const own = lane(ME, HERE, 'ref', 'cat');
    const page = lane(ME, HERE, 'img', 'p1');
    const { ctx, doc } = setup(
      hereDoc((d) => {
        d.style.refs = [art(own)];
        d.pages[0]!.render = { ...d.pages[0]!.render, status: 'ready', asset: { path: page, source: 'generated', at: 1, w: 1024, h: 1536, safety: G } };
      })
    );
    const again = await adoptItem(ctx, { itemId: itemIdOf({ kind: 'comic', projectId: HERE, path: own }) });
    expect(again).toMatchObject({ ok: true, already: true, added: [], message: 'That picture is already there.' });
    expect(ctx.assetsFake.crops).toEqual([]);
    expect(doc().style.refs.map((r) => r.path)).toEqual([own]);
    const drawn = await adoptItem(ctx, { itemId: itemIdOf({ kind: 'comic', projectId: HERE, path: page }) });
    expect(drawn).toMatchObject({ ok: true, already: false, message: 'Added page 1 to the look.' });
    const added = doc().style.refs.find((r) => r.path !== own)!;
    expect(added.provenance).toEqual({ kind: 'comic', projectId: HERE, item: itemIdOf({ kind: 'comic', projectId: HERE, path: page }) });
    await ctx.settled();
  });

  it('a name keeps its capital mid-sentence (“Added Maya’s sheet”)', async () => {
    const sheet = lane(ME, SKY, 'img', 'maya-sheet');
    const sky = w.store.docs.get(SKY)!.doc;
    sky.cast[0]!.sheet = { ...sky.cast[0]!.sheet!, status: 'ready', asset: { path: sheet, source: 'generated', at: 1, w: 1024, h: 1024, safety: G } };
    const { ctx } = setup();
    const r = await adoptItem(ctx, { itemId: itemIdOf({ kind: 'comic', projectId: SKY, path: sheet }) });
    expect(r).toMatchObject({ ok: true });
    if (r.ok !== true) throw new Error('refused');
    expect(r.message).toBe(`Added ${sky.cast[0]!.name}’s sheet from Sky Lanterns to the look.`);
    await ctx.settled();
  });

  it('a miss is counted by its code, like a rule refusal (enums only)', async () => {
    const { ctx } = setup();
    await adoptItem(ctx, { itemId: itemIdOf({ kind: 'comic', projectId: SKY, path: lane(ME, SKY, 'ref', 'nope') }) });
    await adoptItem(ctx, { itemId: dragonId, to: { kind: 'character', id: 'c_gone' } });
    const refusals = logged.lines.filter(([e]) => e === 'comic_source_refusal').map(([, p]) => p);
    expect(refusals).toEqual([{ code: 'not_found' }, { code: 'no_owner' }]);
  });
});

describe('adoptItem: an Image workspace picture', () => {
  it('is read from the caller’s own folder, saved into this comic’s ref lane, and says "from Images"', async () => {
    const { ctx, doc } = setup();
    const r = await adoptItem(ctx, { itemId: `image:${FILE}` });
    expect(r).toMatchObject({ ok: true, from: 'image', message: 'Added your picture from Images to the look.' });
    expect(w.calls.readImage).toEqual([ME]);
    expect(doc().style.refs[0]).toMatchObject({ addedBy: 'library', source: 'upload', provenance: { kind: 'image', item: `image:${FILE}` } });
    expect(doc().style.refs[0]!.path).toMatch(new RegExp(`^u/${ME}/p/${HERE}/ref/`));
    expect(doc().style.refs[0]!.dhash).toMatch(/^[0-9a-f]{16}$/);
    await ctx.settled();
  });

  it('another member’s file is out of reach: the id names a file only, read from the caller’s own folder', async () => {
    const { ctx, doc } = setup();
    for (const id of [`image:${THEIR_FILE}`, `image:u/user-2/standalone/${THEIR_FILE}`]) {
      expect(await adoptItem(ctx, { itemId: id }), id).toMatchObject({ ok: false, code: 'not_found' });
    }
    expect(new Set(w.calls.readImage)).toEqual(new Set([ME]));
    expect(await adoptItem(ctx, { itemId: 'image:../../x.webp' })).toMatchObject({ ok: false, code: 'not_found' });
    expect(doc().style.refs).toEqual([]);
    expect(imageFolderOf(ME)).toBe(`u/${ME}/standalone/`);
  });
});

describe('a publication never carries where a picture came from', () => {
  it('the snapshot has no provenance, no source comic id and no ref', async () => {
    const { ctx, doc } = setup();
    await adoptItem(ctx, { itemId: dragonId });
    await adoptItem(ctx, { itemId: dragonId, to: { kind: 'character', id: 'c_maya' } });
    await ctx.settled();
    const d = doc();
    const plan = planSnapshot(d, { assetKey: 'K'.repeat(22), pageIds: d.pages.map((p) => p.id), includeCover: true, languages: ['en'] });
    const json = JSON.stringify(buildSnapshot(d, plan));
    expect(json).not.toContain('provenance');
    expect(json).not.toContain(SKY);
    expect(json).not.toContain('Sky Lanterns');
    expect(json).not.toContain('/ref/');
  });
});

describe('library_use: the action behind the flag', () => {
  it('off: today’s honest "not yet" line, before anything runs', async () => {
    const { ctx, doc } = setup(hereDoc(), OFF);
    const out = await runFeatureAction(ctx, ACTION_HANDLERS.library_use!, { type: 'library_use', itemId: dragonId } as never, { confirmed: true });
    expect(out.outcome).toMatchObject({ status: 'blocked', code: 'NOT_AVAILABLE' });
    expect(doc().style.refs).toEqual([]);
    expect(w.calls.loadOwn).toEqual([]);
  });

  it('on: free and instant, with the words its Undo toast says', async () => {
    const { ctx, doc } = setup();
    expect(ACTION_HANDLERS.library_use!.spend).toBe(false);
    const out = await startAction(ctx, { type: 'library_use', itemId: dragonId }, { confirmed: true, origin: 'user' });
    expect(out.outcome).toMatchObject({ status: 'done' });
    expect(out.outcome.message).toMatch(/^Added a small dragon with lantern wings from Sky Lanterns to the look\. /);
    expect(doc().style.refs).toHaveLength(1);
    expect(ctx.billingFake.reserves).toEqual([]);
    await ctx.settled();
  });

  it('a refusal says its rule as a source_note card in the conversation, with the closest looks', async () => {
    const { ctx, doc } = setup();
    const id = itemIdOf({ kind: 'comic', projectId: 'their-pub', path: lane(ME, SKY, 'ref', 'dragon') });
    const out = await startAction(ctx, { type: 'library_use', itemId: id }, { confirmed: true, origin: 'user' });
    expect(out.outcome).toMatchObject({ status: 'blocked', code: 'CONTENT_POLICY' });
    const said = doc().conversation.at(-1)!;
    expect(said.role).toBe('assistant');
    expect(said.text).toMatch(/belongs to another member/);
    const [note] = notesIn(doc());
    expect(note).toMatchObject({ type: 'source_note', code: 'other_member', itemId: id });
    expect(note!.looks).toHaveLength(3);
  });

  it('a malformed id is a bad request, and nothing is read', async () => {
    const { ctx } = setup();
    const out = await startAction(ctx, { type: 'library_use', itemId: 'comic:x:../../etc' }, { confirmed: true, origin: 'user' });
    expect(out.outcome).toMatchObject({ status: 'blocked' });
    expect(w.calls.loadOwn).toEqual([]);
  });
});

describe('find_images: only the caller’s own, at most 12', () => {
  it('reads with the caller’s id only, numbers what it found, and caps at 12', async () => {
    // Twenty comics of the person's own with a dragon each, plus the other member's.
    for (let i = 0; i < 20; i++) w.store.docs.set(`mine-${i}`, { userId: ME, doc: { ...skyDoc(), id: `mine-${i}` } });
    const { ctx } = setup();
    const found = await findImages(ctx, { query: 'the dragon' });
    expect(found.length).toBeGreaterThan(0);
    expect(found.length).toBeLessThanOrEqual(FIND_IMAGES_MAX);
    expect(new Set([...w.calls.listOwn, ...w.calls.loadOwn])).toEqual(new Set([ME]));
    for (const f of found) {
      expect(f.path.startsWith(`u/${ME}/`)).toBe(true);
      expect(f.projectId).not.toMatch(/^their-/);
    }
    const all = await findImages(ctx, {});
    expect(all).toHaveLength(FIND_IMAGES_MAX);
  });

  it('Image workspace pictures answer "my images" (no words are kept with them)', async () => {
    const { ctx } = setup();
    const found = await findImages(ctx, { query: 'my images', from: 'images' });
    expect(found).toEqual([{ itemId: `image:${FILE}`, path: `u/${ME}/standalone/${FILE}`, from: 'image', label: 'Your picture', where: 'Images' }]);
    expect(w.calls.listImages).toEqual([ME]);
    expect(await findImages(ctx, { query: 'dragon', from: 'images' })).toHaveLength(1);
  });

  it('the group is offered only with the flag on and never on a handmade book', () => {
    const turn = createDirectorTurn({ userText: 'use the dragon from my last comic' });
    expect(styleToolGroup.when!(setup().ctx, turn)).toBe(true);
    expect(styleToolGroup.when!(setup(hereDoc(), OFF).ctx, turn)).toBe(false);
    const handmade = setup(hereDoc((d) => (d.handmade = { photos: [], pages: [] } as unknown as ComicDoc['handmade'])));
    expect(styleToolGroup.when!(handmade.ctx, turn)).toBe(false);
    expect(Object.keys(styleToolGroup.activity!)).toEqual(['find_images', 'use_image']);
  });
});

describe('use_image: free, and a refusal is a card, never a general "can’t"', () => {
  const toolsOf = (ctx: TestContext, turn: DirectorTurn) => Object.fromEntries(styleToolGroup.tools(ctx, turn).map((t) => [t.spec.function.name, t]));

  it('both tools are free and say so', () => {
    const { ctx } = setup();
    for (const t of styleToolGroup.tools(ctx, createDirectorTurn({}))) {
      expect(t.cost).toBe('free');
    }
  });

  it('adopts picture n: no reservation, no spend line', async () => {
    const { ctx, doc } = setup();
    const turn = createDirectorTurn({ userText: 'use the dragon from my last comic' });
    const tools = toolsOf(ctx, turn);
    const list = await tools.find_images!.execute({ query: 'dragon' });
    expect(list).toMatch(/^Found \d+:\n1\. /);
    const n = turn.foundImages!.findIndex((f) => f.itemId === dragonId) + 1;
    const said = await tools.use_image!.execute({ n });
    expect(said).toMatch(/Free, with Undo\./);
    expect(doc().style.refs[0]).toMatchObject({ addedBy: 'library' });
    expect(ctx.billingFake.reserves).toEqual([]);
    expect(doc().spend.entries).toEqual([]);
    expect(doc().spend.totalUsd).toBe(0);
    await ctx.settled();
  });

  it('another member’s comic posts one source_note card with the closest looks', async () => {
    const { ctx } = setup();
    const turn = createDirectorTurn({ userText: "copy @someone's comic style" });
    const tools = toolsOf(ctx, turn);
    const said = await tools.use_image!.execute({ from: 'member' });
    expect(said).toMatch(/^Not used: That comic belongs to another member/);
    expect(said).toMatch(/closest looks: /);
    await tools.use_image!.execute({ from: 'member' });
    const notes = turn.cards.filter((c): c is SourceNoteCard => c.type === 'source_note');
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ code: 'other_member' });
    expect(notes[0]!.looks).toHaveLength(3);
  });

  it('without find_images first, it says to search', async () => {
    const { ctx } = setup();
    const tools = toolsOf(ctx, createDirectorTurn({}));
    // A tool argument error goes back to the model as words (it never ends the turn).
    expect(String(await tools.use_image!.execute({ n: 1 }).catch((e: Error) => e.message))).toMatch(/Call find_images first/);
  });
});

describe('the Director (golden turns, scripted model)', () => {
  const call = (name: string, args: unknown, i = 0): ScriptStep => ({ text: '', toolCalls: [{ id: `t${i}`, name, arguments: JSON.stringify(args) }] });
  const reply = (d: ComicDoc) => [...d.conversation].reverse().find((m) => m.role === 'assistant')!;

  it('"use the dragon from my last comic": find_images, picture options, and one tap adopts it', async () => {
    const llm = scriptedLlm({
      director: [
        call('find_images', { query: 'dragon' }, 1),
        call(
          'ask_user',
          {
            question: 'Which picture?',
            options: [
              { label: 'The dragon', visual: { kind: 'image', n: 1 } },
              { label: 'The cover', visual: { kind: 'image', n: 2 } }
            ]
          },
          2
        )
      ]
    });
    const { ctx, doc } = setup(hereDoc(), ON, llm);
    await runDirectorTurn(ctx, { text: 'use the dragon from my last comic', attachments: [] });
    await ctx.settled();
    const msg = reply(doc());
    const card = (msg.cards || []).find((c): c is OptionsCard => c.type === 'options')!;
    expect(card).toBeDefined();
    expect(card.choices[0]).toMatchObject({ visual: { kind: 'image', from: 'comic', projectId: SKY }, action: { type: 'library_use', itemId: dragonId } });
    // A picture choice is free: no price on it.
    expect(JSON.stringify(card)).not.toMatch(/usd|\$/i);
    // One tap: no model call, no typing, no reservation (the Director's own turn reserved its text call above).
    const before = llm.calls.length;
    const reserved = ctx.billingFake.reserves.length;
    const out = await startAction(ctx, { type: 'pick_option', msgId: msg.id, cardId: card.id, optionId: card.choices[0]!.id }, { confirmed: true, origin: 'user' });
    expect(out.outcome).toMatchObject({ status: 'done' });
    expect(llm.calls.length).toBe(before);
    expect(doc().style.refs[0]).toMatchObject({ provenance: { kind: 'comic', projectId: SKY, item: dragonId } });
    const answered = reply(doc()).cards!.find((c) => c.id === card.id) as OptionsCard;
    expect(answered.answered).toEqual([card.choices[0]!.id]);
    // A second tap on the answered card changes nothing.
    const again = await startAction(ctx, { type: 'pick_option', msgId: msg.id, cardId: card.id, optionId: card.choices[1]!.id }, { confirmed: true, origin: 'user' });
    expect(again.outcome.status).toBe('blocked');
    expect(doc().style.refs).toHaveLength(1);
    expect(ctx.billingFake.reserves).toHaveLength(reserved);
    expect(ctx.billingFake.reserves.every((r) => r.operation === 'comic.text.director')).toBe(true);
  });

  it('"copy @someone’s comic style": the reason and the closest looks, never the refusal redirect', async () => {
    const llm = scriptedLlm({
      director: [call('use_image', { from: 'member' }, 1), { text: "That comic belongs to another member, so I can't copy its art. These looks are close." }]
    });
    const { ctx, doc } = setup(hereDoc(), ON, llm);
    await runDirectorTurn(ctx, { text: "copy @someone's comic style", attachments: [] });
    await ctx.settled();
    const msg = reply(doc());
    const cards: Card[] = msg.cards || [];
    const note = cards.find((c): c is SourceNoteCard => c.type === 'source_note');
    expect(note).toMatchObject({ code: 'other_member' });
    expect(note!.looks).toHaveLength(3);
    expect(cards.some((c) => c.type === 'options' && c.question === 'How should we go on?')).toBe(false);
    expect(msg.text).toMatch(/another member/);
  });

  it('with the flag off the tools are not offered and the IMAGES rule is not in the prompt', async () => {
    const llm = scriptedLlm({ director: [{ text: 'Sure.' }] });
    const { ctx } = setup(hereDoc(), OFF, llm);
    await runDirectorTurn(ctx, { text: 'use the dragon from my last comic', attachments: [] });
    const req = llm.calls.find((c) => c.role === 'director')!;
    const names = (req.tools || []).map((t) => t.function.name);
    expect(names).not.toContain('find_images');
    expect(names).not.toContain('use_image');
    expect(JSON.stringify(req.messages)).not.toContain('IMAGES:');
  });
});

describe('counters: enums and counts only', () => {
  it('an adoption, a refusal and a search log no path, title, id or word', async () => {
    const { ctx } = setup();
    await adoptItem(ctx, { itemId: dragonId });
    await adoptItem(ctx, { itemId: 'https://example.test/x.png' });
    await findImages(ctx, { query: 'the secret dragon' });
    await ctx.settled();
    const lines = logged.lines.filter(([e]) => e === 'comic_source_adopt' || e === 'comic_source_refusal' || e === 'comic_find_images');
    expect(lines.map(([e]) => e).sort()).toEqual(['comic_find_images', 'comic_source_adopt', 'comic_source_refusal']);
    expect(Object.fromEntries(lines)).toEqual({
      comic_source_adopt: { from: 'comic', to: 'style' },
      comic_source_refusal: { code: 'web_link' },
      comic_find_images: { comics: 1, images: 0, found: expect.any(Number), words: 2 }
    });
    const text = JSON.stringify(logged.lines);
    for (const secret of ['Sky Lanterns', SKY, 'dragon', 'secret', 'example.test', 'u/user-1']) expect(text).not.toContain(secret);
  });
});
