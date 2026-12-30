// @vitest-environment node
// The owner's reading (GET /api/comic/projects/:id/reading): the public snapshot's shape for a comic nobody else may see.
// What must hold: every picture and recording is named, never located; the studio's page numbers; nothing of a page the
// owner may not be served; a version that changes only when what is read changes; and a live doc that is never touched.
// That it shows what the web's own reader shows is held in components/comicstudio/reader/ownReading.test.ts. Invented
// comics only.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyRender, normalizeDoc, type AssetRef, type Character, type ComicDoc, type Page, type PageLayer } from '../../../../shared/comic/doc.js';
import { castCropBox, castPageShown, castPlateMembers } from '../../../../shared/comic/finish.js';
import { buildSource } from '../../../../shared/comic/handmade/source.js';
import { goldenBook } from '../../../../shared/comic/handmade/__fixtures__/synthStory.js';
import { lineSourceHash } from '../../../../shared/comic/i18n.js';
import { tableReadStatus } from '../../../../shared/comic/tableRead.js';
import { buildOwnReading, OWN_READING_MAX_PAGES } from './ownReading.js';
import { snapshotPaths } from './snapshot.js';
import { FIXTURE_PROJECT, FIXTURE_USER, fxAsset, legacyPublishedDoc } from './__fixtures__/ship2Books.js';

const LANE = `u/${FIXTURE_USER}/p/${FIXTURE_PROJECT}`;
const img = (name: string) => `${LANE}/img/${name}.webp`;
const BLOCKED = { assessed: 'BLOCKED', quarantined: true, at: 1, by: 'check' } as unknown as AssetRef['safety'];
const NAME = /^pub\/own[0-9a-f]{19}\/(cover|page|cast)-[0-9a-f]{12}(-w(480|1080))?\.webp$/;
const AUDIO_NAME = /^pub\/own[0-9a-f]{19}\/audio-[0-9a-f]{12}\.wav$/;

const read = (doc: ComicDoc, audio?: string) => buildOwnReading(doc, FIXTURE_PROJECT, audio);
const live = (doc: ComicDoc, audio?: string) => Object.values(read(doc, audio).livePathOf);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Two drawn pages and a cover, with the comic's private matter around them. */
const comic = (): ComicDoc => legacyPublishedDoc();

/** Page `n` as page 1 of the fixture is, with its own ids and picture. */
const pageLike = (n: number, over: Partial<Page> = {}): Page => {
  const base = clone(comic().pages[0]);
  const id = (s: string) => s.replace(/_1/, `_${n}`);
  return {
    ...base,
    id: `pg_${n}`,
    n,
    panels: base.panels.map((p) => ({ ...p, id: id(p.id), lines: p.lines.map((l) => ({ ...l, id: id(l.id), text: `Line ${n}` })) })),
    balloons: base.balloons.map((b) => ({ ...b, lineId: id(b.lineId) })),
    render: { ...base.render, asset: fxAsset(`p${n}`) },
    ...over
  };
};

/** A Hindi edition of every line, in work (nothing reviewed). */
const withHindi = (doc: ComicDoc): ComicDoc => ({
  ...doc,
  i18n: {
    glossary: [],
    editions: {
      hi: {
        lang: 'hi',
        register: 'everyday',
        balloons: {},
        lines: Object.fromEntries(
          doc.pages.flatMap((p) => p.panels.flatMap((pn) => pn.lines.map((l) => [l.id, { text: `हिंदी ${l.id}`, status: 'machine' as const, sourceHash: lineSourceHash(l), at: 1 }])))
        )
      }
    }
  }
});

/** Every line of these editions recorded for the words as they are; one of them for words that changed since. */
const recorded = (doc: ComicDoc, langs: string[], stale?: string): ComicDoc => {
  const editions = Object.fromEntries(
    langs.map((lang) => {
      const status = tableReadStatus(doc, lang);
      return [lang, { clips: Object.fromEntries(status.script.map((l) => [l.key, { hash: l.key === stale ? 'deadbeef' : status.hashes[l.key], path: `${LANE}/audio/${lang}-${l.key}.wav`, ms: 900, at: 1 }])) }];
    })
  );
  return { ...doc, tableRead: { cast: {}, editions } };
};

const sheet = (name: string, over: Partial<AssetRef> = {}): Character['sheet'] => ({ status: 'ready', history: [], asset: { path: `${LANE}/img/${name}.webp`, source: 'generated', at: 1, w: 1536, h: 1024, ...over } });
const member = (id: string, name: string, tier: Character['tier'], s: Character['sheet']): Character => ({ id, name, tier, kind: 'person', look: { summary: 'PRIVATE-LOOK' }, refs: [], sheet: s });

/** Meet the cast on: a lead with a drawn sheet, a support whose drawing the family uploaded, one without a sheet. */
const withCastPage = (doc: ComicDoc): ComicDoc => ({
  ...doc,
  book: { titlePage: false, endPage: false, backCover: 'none', firstPageRight: true, uniformTrim: true, castPage: true },
  cast: [
    member('c_maya', 'Maya', 'lead', sheet('maya-sheet')),
    member('c_toma', 'Toma', 'support', sheet('toma-sheet', { source: 'upload', w: 1000, h: 1100, path: `${LANE}/ref/toma-sheet.webp` })),
    member('c_extra', 'A baker', 'extra', emptyRender())
  ]
});

const box = { x: 0.1, y: 0.1, w: 0.4, h: 0.3 };
/** Page 1 shown in frames: one cut from the drawing, one with another picture, one with a picture uploaded for it. */
const withFrames = (doc: ComicDoc): ComicDoc => {
  const p1 = doc.pages[0];
  const page: Page = {
    ...p1,
    artMode: 'panels',
    panels: p1.panels.map((pn, j) => ({
      ...pn,
      frame: { box: { x: 0.02, y: 0.02 + 0.32 * j, w: 0.96, h: 0.3 }, ...(j === 1 ? { src: { path: img('take-2') } } : j === 2 ? { src: { path: `${LANE}/ref/upload-1.webp` } } : {}) }
    })),
    render: { ...p1.render, cuts: { status: 'ok', by: 'vision', at: 5, cuts: p1.panels.map((pn, j) => ({ panelId: pn.id, drawn: j + 1, box, conf: 0.9 })) } } as Page['render']
  };
  // The doc knows both pictures: another take of the page, and an upload nobody has checked yet.
  page.render = { ...page.render, history: [...page.render.history, fxAsset('take-2'), { path: `${LANE}/ref/upload-1.webp`, source: 'upload', at: 1, w: 800, h: 800 }] };
  return { ...doc, pages: [page, ...doc.pages.slice(1)] };
};
/** Overlays on page 1: a picture, a sticker of the site's library, a shape, and a guide readers never see. */
const withLayers = (doc: ComicDoc): ComicDoc => {
  const layers: PageLayer[] = [
    { id: 'ly_pic', kind: 'image', box, src: { path: img('overlay') } },
    { id: 'ly_star', kind: 'image', box, src: { lib: { pack: 'fluent', id: 'star', v: '1' } } },
    { id: 'ly_box', kind: 'shape', box, shape: { type: 'rect' } },
    { id: 'ly_guide', kind: 'image', box, src: { path: img('guide') }, print: false }
  ];
  return { ...doc, pages: [{ ...doc.pages[0], layers }, ...doc.pages.slice(1)] };
};

/** A handmade book: the child's story and photographed pages, two of its pages drawn, the first one's words lettered. */
const handmadeBook = (): ComicDoc => {
  const base = comic();
  const book = goldenBook();
  const segment = buildSource(book).scenes[0].segments[0];
  const first = { ...base.pages[0], panels: base.pages[0].panels.map((p, i) => ({ ...p, lines: i ? p.lines : [{ id: 'ln_1_1', kind: 'caption' as const, text: 'They play.', src: { segmentId: segment.id, from: segment.from, to: segment.to } }] })) };
  return { ...base, handmade: book, pages: [first, base.pages[1]] };
};

/** The same value with the keys of every object in the opposite order. */
const reordered = <T>(v: T): T => {
  if (Array.isArray(v)) return v.map(reordered) as T;
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, reordered(x)])) as T;
};
const frozen = <T>(v: T): T => {
  if (v && typeof v === 'object') {
    Object.values(v).forEach(frozen);
    Object.freeze(v);
  }
  return v;
};
/** Everything a comic can hold at once. */
const everything = (): ComicDoc => {
  const doc = withLayers(withFrames(withCastPage(comic())));
  const pages = [...doc.pages, pageLike(3, { render: { status: 'ready', history: [], asset: fxAsset('p3', { safety: BLOCKED }) } }), pageLike(4, { render: emptyRender() })];
  return recorded(withHindi({ ...doc, pages }), ['en', 'hi']);
};

afterEach(() => vi.unstubAllEnvs());

describe('a finished comic', () => {
  it('has every page, the cover and both smaller copies of each, named and never located', () => {
    const { answer, livePathOf } = read(comic());
    expect(answer.v).toBe(1);
    expect(answer.version).toMatch(/^[0-9a-f]{16}$/);
    expect(answer.comic).toEqual({
      id: FIXTURE_PROJECT,
      title: 'Spice Run',
      description: 'A courier races through a spice market.',
      aspect: comic().format.pageAspect,
      pageCount: 2,
      drawnPages: 2,
      languages: ['en'],
      defaultLang: 'en',
      webOnly: false
    });
    const { doc } = answer;
    expect(doc.pages.map((p) => [p.id, p.n, p.render.status])).toEqual([['pg_1', 1, 'ready'], ['pg_2', 2, 'ready']]);
    expect(doc.format.pageCount).toBe(2);
    expect(doc.cover).toMatchObject({ title: 'Spice Run', tagline: 'Hot on the trail', render: { status: 'ready' } });
    for (const asset of [doc.cover.render.asset!, ...doc.pages.map((p) => p.render.asset!)]) {
      expect(asset.path).toMatch(NAME);
      expect(asset.variants!.map((v) => v.w)).toEqual([480, 1080]);
    }
    // Every name opens something, and nothing else is signed: 3 pictures in 3 sizes.
    expect(Object.keys(livePathOf).sort()).toEqual(snapshotPaths(doc).sort());
    expect(Object.values(livePathOf).sort()).toEqual(['cover', 'p1', 'p2'].flatMap((n) => [img(n), img(`${n}_w480`), img(`${n}_w1080`)]).sort());
    expect({ id: doc.id, rev: doc.rev, createdAt: doc.createdAt, updatedAt: doc.updatedAt }).toEqual({ id: 'publication', rev: 0, createdAt: 0, updatedAt: 0 });
  });

  it('names no storage place, account or comic anywhere in the doc, and none of its private words, whatever it holds', () => {
    vi.stubEnv('COMIC_READER_MOTION', 'all');
    const text = JSON.stringify(read(everything(), 'hi').answer.doc);
    expect(text).not.toMatch(/"u\/|\bu\/|user-fx|proj-fx/);
    expect(text).not.toMatch(/PRIVATE/);
  });

  it('says what it is called as the comic does, and never makes up a description', () => {
    const untitled = comic();
    untitled.brief = { ...untitled.brief, title: '', logline: undefined };
    untitled.cover = { ...untitled.cover, title: undefined };
    expect(read(untitled).answer.comic).toMatchObject({ title: 'Untitled comic', description: '' });
    const long = comic();
    long.brief = { ...long.brief, logline: 'word '.repeat(100) };
    expect(read(long).answer.comic.description.length).toBeLessThanOrEqual(200);
  });

  it('gives an unchanged picture the same name every time, a redrawn one a new name, and two comics different names', () => {
    const before = read(comic()).answer.doc;
    const redrawn = comic();
    redrawn.pages[0].render.asset = fxAsset('p1-take2');
    const after = read(redrawn).answer.doc;
    expect(after.pages[1].render.asset).toEqual(before.pages[1].render.asset);
    expect(after.pages[0].render.asset!.path).not.toBe(before.pages[0].render.asset!.path);
    expect(buildOwnReading(comic(), 'another-comic').answer.doc.pages[1].render.asset!.path).not.toBe(before.pages[1].render.asset!.path);
  });
});

describe('a comic in the making', () => {
  it('shows a page that is being redrawn, waits or failed with the picture it has, leaves out one never drawn, and keeps the studio’s numbers', () => {
    const doc = comic();
    const asset = (n: number) => fxAsset(`p${n}`);
    doc.pages = [
      pageLike(1, { render: { status: 'rendering', asset: asset(1), history: [] } }),
      pageLike(2, { render: { status: 'failed', asset: asset(2), history: [], error: 'PRIVATE-ERROR' } }),
      pageLike(3, { render: { status: 'rendering', history: [] } }),
      pageLike(4, { render: emptyRender() }),
      pageLike(5, { render: { status: 'queued', asset: asset(5), history: [] } })
    ];
    doc.cover = { ...doc.cover, render: { ...doc.cover.render, status: 'rendering' } };
    const { answer } = read(doc);
    expect(answer.doc.pages.map((p) => p.n)).toEqual([1, 2, 5]);
    expect(answer.doc.pages.every((p) => p.render.status === 'ready' && NAME.test(p.render.asset!.path))).toBe(true);
    expect(answer.doc.cover.render.status).toBe('ready');
    expect(answer.doc.format.pageCount).toBe(3);
    expect(answer.comic).toMatchObject({ pageCount: 5, drawnPages: 3, webOnly: false });
  });

  it('a chapter that opens on a page without a picture opens on the next page that has one', () => {
    const doc = comic();
    const undrawn = { render: emptyRender() };
    doc.pages = [
      pageLike(1, { chapterTitle: 'One' }),
      pageLike(2, { ...undrawn, chapterTitle: 'Two' }),
      pageLike(3),
      pageLike(4),
      pageLike(5, { render: { status: 'none', history: [], withheld: 'safety' }, chapterTitle: 'Three' }),
      pageLike(6, { ...undrawn, chapterTitle: 'Four' }),
      pageLike(7),
      pageLike(8, { ...undrawn, chapterTitle: 'Five' }),
      pageLike(9, { chapterTitle: 'Six' }),
      pageLike(10, { ...undrawn, chapterTitle: 'Seven' })
    ];
    expect(read(doc).answer.doc.pages.map((p) => [p.n, p.chapterTitle])).toEqual([[1, 'One'], [3, 'Two'], [4, undefined], [5, undefined], [7, 'Four'], [9, 'Six']]);
  });

  it('with nothing drawn has no page, no cover picture and nothing to sign', () => {
    const doc = comic();
    doc.pages = doc.pages.map((p) => ({ ...p, render: emptyRender() }));
    doc.cover = { ...doc.cover, render: emptyRender() };
    const { answer, livePathOf } = read(doc);
    expect(answer.doc.pages).toEqual([]);
    expect(answer.doc.cover.render).toEqual({ status: 'none', history: [] });
    expect(answer.comic).toMatchObject({ pageCount: 2, drawnPages: 0, webOnly: false });
    expect(livePathOf).toEqual({});
  });
});

describe('pictures the owner may not be served', () => {
  it('a blocked page keeps its place, without its words, translations, picture or recordings, and is never signed', () => {
    let doc = comic();
    doc.pages = [doc.pages[0], doc.pages[1], pageLike(3)];
    doc = recorded(withHindi(doc), ['en', 'hi']);
    doc.pages[1].render.asset = fxAsset('p2', { safety: BLOCKED });
    const { answer, livePathOf } = read(doc, 'hi');
    expect(answer.doc.pages.map((p) => p.n)).toEqual([1, 2, 3]);
    expect(answer.doc.pages[1]).toEqual({ id: 'pg_2', n: 2, summary: '', layout: '', panels: [], balloons: [], render: { status: 'none', history: [], withheld: 'safety' } });
    expect(answer.comic).toMatchObject({ pageCount: 3, drawnPages: 2 });
    expect(JSON.stringify(answer)).not.toContain('ln_2_');
    expect(Object.keys(answer.doc.i18n!.editions.hi.lines).sort()).toEqual(['ln_1_1', 'ln_1_2', 'ln_1_3', 'ln_3_1', 'ln_3_2', 'ln_3_3']);
    expect(Object.values(livePathOf).filter((p) => p.includes('p2') || p.includes('ln_2'))).toEqual([]);
    // The other pages' recordings are still current: which voice reads which line did not move.
    expect(Object.keys(answer.doc.castAudio!.editions.en)).toEqual(expect.arrayContaining(['title', 'ln_1_1', 'ln_3_3']));
  });

  it('a page that is withheld already keeps its place too', () => {
    const doc = comic();
    doc.pages[0].render = { status: 'none', history: [], withheld: 'safety' };
    const { answer } = read(doc);
    expect(answer.doc.pages.map((p) => [p.n, p.render.withheld])).toEqual([[1, 'safety'], [2, undefined]]);
    expect(answer.doc.pages[0].panels).toEqual([]);
  });

  it('a withheld cover loses its picture and keeps its title, its tagline and their recordings', () => {
    const doc = recorded(comic(), ['en']);
    doc.cover.render.asset = fxAsset('cover', { safety: BLOCKED });
    const { answer, livePathOf } = read(doc, 'en');
    expect(answer.doc.cover).toMatchObject({ title: 'Spice Run', tagline: 'Hot on the trail', render: { status: 'none', history: [], withheld: 'safety' } });
    expect(answer.doc.cover.render.asset).toBeUndefined();
    expect(Object.keys(answer.doc.castAudio!.editions.en)).toEqual(expect.arrayContaining(['title', 'tagline']));
    expect(Object.values(livePathOf).filter((p) => p.includes('/cover'))).toEqual([]);
  });

  it('a blocked frame, overlay or cast picture is left out; the page, its other frames and the rest of the cast stay', () => {
    const doc = withLayers(withFrames(withCastPage(comic())));
    const block = (path: string): AssetRef => ({ path, source: 'generated', at: 1, safety: BLOCKED });
    doc.pages[0].render.history = [...doc.pages[0].render.history.filter((a) => a.path !== img('take-2')), block(img('take-2')), block(img('overlay')) as never];
    doc.cast[0].sheet.asset!.safety = BLOCKED;
    const { answer, livePathOf } = read(doc);
    const [page] = answer.doc.pages;
    expect(page.panels.map((p) => !!p.frame!.src)).toEqual([false, false, true]);
    expect(page.layers!.map((l) => l.id)).toEqual(['ly_star', 'ly_box']);
    expect(answer.doc.cast.map((c) => c.sheet.status)).toEqual(['none', 'ready', 'none']);
    expect(Object.values(livePathOf).filter((p) => /take-2|overlay|maya-sheet/.test(p))).toEqual([]);
  });
});

describe('the pictures around the pages', () => {
  it('names and signs what frames and overlays show: another take, an upload not checked yet, never a guide', () => {
    const { answer, livePathOf } = read(withLayers(withFrames(comic())));
    const [page] = answer.doc.pages;
    expect(page.artMode).toBe('panels');
    expect(page.panels[0].frame!.src).toBeUndefined(); // a cut of the page's own drawing
    expect(livePathOf[page.panels[1].frame!.src!.path]).toBe(img('take-2'));
    expect(livePathOf[page.panels[2].frame!.src!.path]).toBe(`${LANE}/ref/upload-1.webp`);
    expect(livePathOf[page.layers![0].src!.path!]).toBe(img('overlay'));
    expect(Object.values(livePathOf)).not.toContain(img('guide'));
    // A sticker of the site's library is a file of the site: named as the public snapshot names it, with no link.
    expect(page.layers!.find((l) => l.id === 'ly_star')).toEqual({ id: 'ly_star', kind: 'image', box, src: { lib: { pack: 'fluent', id: 'star', v: '1' } } });
    expect(Object.keys(livePathOf).every((name) => NAME.test(name))).toBe(true);
    expect(answer.comic.webOnly).toBe(false);
  });

  it('Meet the cast shows who the owner’s own reader shows: each name opens the whole sheet, and its size gives the same figure', () => {
    const doc = withCastPage(comic());
    const { answer, livePathOf } = read(doc);
    expect(answer.doc.book!.castPage).toBe(true);
    expect(castPageShown(answer.doc)).toBe(true);
    const mine = castPlateMembers(doc);
    const built = castPlateMembers(answer.doc);
    expect(built.map((m) => [m.name, m.role])).toEqual([['Maya', 'Lead'], ['Toma', 'Support']]);
    expect(built.map((m) => [m.id, m.crop, m.asset.w, m.asset.h])).toEqual(mine.map((m) => [m.id, m.crop, m.asset.w, m.asset.h]));
    expect(built.map((m) => livePathOf[m.asset.path])).toEqual(mine.map((m) => m.asset.path));
    // A drawn sheet is a landscape turnaround: the figure is its front view, not the whole picture.
    expect(castCropBox(built[0].asset)).toEqual({ x: 0, y: 0, w: expect.closeTo(1 / 3), h: expect.closeTo(2 / 3) });
    expect(answer.comic.webOnly).toBe(false);
    // Switched off, no sheet is named or signed.
    const off = read({ ...doc, book: { ...doc.book!, castPage: undefined } });
    expect(off.answer.doc.cast.every((c) => c.sheet.status === 'none')).toBe(true);
    expect(Object.values(off.livePathOf).some((p) => p.includes('sheet'))).toBe(false);
  });
});

describe('the version', () => {
  const versionOf = (doc: ComicDoc, audio?: string) => read(doc, audio).answer.version;

  it('is the same for the same comic: keys in another order at every depth, another revision, with or without audio links', () => {
    const doc = everything();
    doc.i18n!.editions = { ...doc.i18n!.editions, 'pt-BR': { ...doc.i18n!.editions.hi, lang: 'pt-BR' }, te: { ...doc.i18n!.editions.hi, lang: 'te' } };
    const version = versionOf(doc);
    expect(versionOf(reordered(doc))).toBe(version);
    expect(versionOf(clone(doc))).toBe(version);
    expect(versionOf(doc, 'hi')).toBe(version);
    expect(versionOf({ ...doc, rev: doc.rev + 40, updatedAt: doc.updatedAt + 9_000 })).toBe(version);
    // A redraw that is only asked for changes nothing to read yet.
    expect(versionOf({ ...doc, pages: doc.pages.map((p, i) => (i === 1 ? { ...p, render: { ...p.render, status: 'queued' as const } } : p)) })).toBe(version);
  });

  it('is another after a changed line, picture, title, edition or recording', () => {
    const base = recorded(withHindi(comic()), ['en']);
    const versions = [base, ...[0, 1, 2, 3, 4].map(() => clone(base))];
    versions[1].pages[0].panels[0].lines[0].text = 'Run!';
    versions[2].pages[1].render.asset = fxAsset('p2-take2');
    versions[3].brief.title = 'Spice Rush';
    versions[4].i18n!.editions.hi.lines.ln_1_1.text = 'भागो!';
    versions[5].tableRead!.editions.en.clips.ln_1_1.path = `${LANE}/audio/en-ln_1_1-b.wav`;
    expect(new Set(versions.map((d) => versionOf(d))).size).toBe(6);
  });
});

describe('editions and recordings', () => {
  it('lists every edition, a draft too, the comic’s own language first', () => {
    const doc = withHindi(comic());
    doc.i18n!.editions = { 'pt-BR': { ...doc.i18n!.editions.hi, lang: 'pt-BR', lines: {} }, ...doc.i18n!.editions };
    const { answer } = read(doc);
    expect(answer.comic).toMatchObject({ languages: ['en', 'hi', 'pt-BR'], defaultLang: 'en' });
    expect(answer.doc.i18n!.editions.hi.lines.ln_1_1.text).toBe('हिंदी ln_1_1');
  });

  it('lists the current recordings of every edition, and signs those of the asked edition alone', () => {
    const doc = recorded(withHindi(comic()), ['en', 'hi'], 'ln_1_2');
    const { answer, livePathOf } = read(doc, 'hi');
    const { editions } = answer.doc.castAudio!;
    expect(Object.keys(editions).sort()).toEqual(['en', 'hi']);
    expect(Object.keys(editions.hi).sort()).toEqual(['ln_1_1', 'ln_1_3', 'ln_2_1', 'ln_2_2', 'ln_2_3', 'tagline', 'title']); // ln_1_2 changed since
    expect(Object.values(editions.hi).every((c) => AUDIO_NAME.test(c.path) && c.ms === 900)).toBe(true);
    const signed = Object.values(livePathOf).filter((p) => p.endsWith('.wav'));
    expect(signed.sort()).toEqual(Object.keys(editions.hi).map((key) => `${LANE}/audio/hi-${key}.wav`).sort());
    for (const clip of Object.values(editions.hi)) expect(livePathOf[clip.path]).toMatch(/\/audio\/hi-/);
    // The same list and names whoever asks for what.
    expect(read(doc).answer).toEqual(answer);
  });

  it('matches an edition however its code is written, and gives no audio links for one it does not know', () => {
    const doc = recorded(comic(), ['en']);
    const audio = (lang?: string) => live(doc, lang).filter((p) => p.endsWith('.wav')).length;
    expect([audio('en'), audio('en-US'), audio('EN')]).toEqual([8, 8, 8]);
    expect([audio(undefined), audio(''), audio('hi'), audio('nonsense'), audio(`en${' '.repeat(30)}`)]).toEqual([0, 0, 0, 0, 0]);
    expect(live(comic(), 'en').some((p) => p.endsWith('.wav'))).toBe(false);
    expect(read(comic()).answer.doc.castAudio).toBeUndefined();
  });
});

describe('what stays out', () => {
  it('a handmade book gives the family’s own cover and no page design; the photographed pages make it the web reader’s', () => {
    const book = handmadeBook();
    const { answer, livePathOf } = read({ ...book, pageDesign: { id: 'studio' } });
    // Its public copy waits for the artist's name to be covered; the family sees their cover as it is.
    expect(livePathOf[answer.doc.cover.render.asset!.path]).toBe(img('cover'));
    expect(answer.doc.pageDesign).toBeUndefined();
    expect(answer.doc.pages).toHaveLength(2);
    expect(JSON.stringify(answer)).not.toContain('handmade');
    expect(answer.comic.webOnly).toBe(true);
    // The photos removed, or no word of theirs on a page of the answer: nothing is missing here.
    const removed = { ...book, handmade: { ...book.handmade!, photos: book.handmade!.photos.map((p) => ({ ...p, flat: undefined })) } };
    expect(read(removed).answer.comic.webOnly).toBe(false);
    expect(read({ ...book, pages: [book.pages[1]] }).answer.comic.webOnly).toBe(false);
  });

  it('Extras, notes and the link card never appear', () => {
    const doc = comic();
    doc.pages[0].readerNote = 'PRIVATE-NOTE';
    doc.release = { extras: { on: true, covers: [img('cover-b')], sketches: ['c_maya'], notes: true } } as unknown as ComicDoc['release'];
    const { answer } = read(doc);
    expect(answer.doc.extras).toBeUndefined();
    expect(answer.doc).not.toHaveProperty('release');
    expect(answer.doc.pages.some((p) => 'readerNote' in p)).toBe(false);
  });
});

describe('webOnly: only what this answer cannot carry', () => {
  it('is false for frames, overlays, motion, the cast page and every page design: the doc says those itself', () => {
    vi.stubEnv('COMIC_READER_MOTION', 'all');
    const moving = comic();
    moving.pages[0].motion = { clips: [{ id: 'mc_1', target: { k: 'line', id: 'ln_1_1' }, role: 'enter', preset: 'pop', at: { anchor: 'reveal', ms: 0 } }] };
    expect(read(moving).answer.doc.pages[0].motion).toBeDefined();
    const designs = (['classic', 'story_under', 'studio', 'picturebook', 'poster'] as const).map((id) => ({ ...comic(), pageDesign: { id } }));
    expect(read(designs[2]).answer.doc.pageDesign).toMatchObject({ id: 'studio' });
    for (const doc of [comic(), moving, withFrames(comic()), withLayers(comic()), withCastPage(comic()), ...designs]) expect(read(doc).answer.comic.webOnly).toBe(false);
  });

  it('is true for a comic of more than 500 pages, which is cut to its first 500', () => {
    const long = (count: number): ComicDoc => ({ ...comic(), pages: Array.from({ length: count }, (_, i) => pageLike(i + 1, { panels: [], balloons: [] })) });
    const cut = read(long(OWN_READING_MAX_PAGES + 1));
    expect(cut.answer.doc.pages).toHaveLength(500);
    expect(cut.answer.doc.pages.at(-1)!.n).toBe(500);
    expect(cut.answer.comic).toMatchObject({ webOnly: true, pageCount: 501, drawnPages: 501 });
    expect(Object.values(cut.livePathOf)).not.toContain(img('p501'));
    const whole = read(long(OWN_READING_MAX_PAGES));
    expect(whole.answer.doc.pages).toHaveLength(500);
    expect(whole.answer.comic.webOnly).toBe(false);
  });

  it('is true for a page composed of its frames’ own pictures without a drawing: the snapshot has no page for it, the web reader does', () => {
    const doc = withFrames(comic());
    doc.pages[0].panels = doc.pages[0].panels.map((p) => ({ ...p, frame: { ...p.frame!, src: { path: img('take-2') } } }));
    doc.pages[0].render = { status: 'none', history: [fxAsset('take-2')] };
    const { answer } = read(doc);
    expect(answer.doc.pages.map((p) => p.n)).toEqual([2]);
    expect(answer.comic.webOnly).toBe(true);
  });
});

it('never changes the doc it reads: a deeply frozen one gives the same answer', () => {
  const doc = everything();
  const before = JSON.stringify(doc);
  const answer = read(clone(doc), 'hi');
  expect(read(frozen(doc), 'hi')).toEqual(answer);
  expect(JSON.stringify(doc)).toBe(before);
  // A stored comic, read back through the store's own reading, says the same.
  expect(read(normalizeDoc(clone(doc)), 'hi').answer.version).toBe(answer.answer.version);
});
