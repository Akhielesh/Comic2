// Series (PUB-2): Start issue 2 (seed, copies, cleanup, ownership), membership, the series guard, the visibility
// matrix of the series page and its refresh, and the mirror's series keys. Synthetic owners, docs and slugs only.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyDoc, isTargetStale, normalizeDoc, sheetSpecHash, type AssetRef, type ComicDoc } from '../../../../shared/comic/doc.js';
import { applyOps } from '../../../../shared/comic/ops.js';
import { issueHudLine, nextMemberAfter, readPublicPointer, readPublicSeries, seriesSoFar, visibilityAtLeast } from '../../../../shared/comic/release/set.js';
import { summarizeComicWork } from '../../../../shared/comic/workspaceActivity.js';
import { copyIntoComicPath, createMemoryAssetStore } from '../assets.js';
import { sanitizePatchOps } from '../jobs.js';
import type { PublicationRow } from '../publication/index.js';
import { configurePublication, getPublicationView } from '../publication/publication.js';
import { createMemoryPublicationStore, mirrorState, type MemoryPublicationStore } from '../publication/store.js';
import { __resetSessionsForTests, getStudioSession } from '../session.js';
import { createMemoryDocStore, type MemoryDocStore } from '../store.js';
import type { AssetStore } from '../types.js';
import { refuseSetDoc, retitleAfterPatch, SET_DOC_REFUSAL } from './guard.js';
import { copyIssueAssets, ISSUE_COPY_LIMIT, nextIssueGreeting, seedNextIssue } from './nextIssue.js';
import { configureSeriesRefresh, publishSeries, refreshSet, SERIES_NOT_SCHEDULED } from './refresh.js';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities.js';
import { changeMembers, leaveSeries, retitleMembers, startNextIssue, type SetsDeps } from './service.js';
import { testContext } from '../orchestrator.fakes.js';

const OWNER = 'owner-a';
const INTRUDER = 'owner-b';
const DATA = 'data:image/webp;base64,UklGRg==';

const art = (project: string, name: string, extra: Partial<AssetRef> = {}): AssetRef => ({
  path: `u/${OWNER}/p/${project}/img/draft-v1-${name}.webp`,
  w: 800,
  h: 1200,
  source: 'generated',
  at: 1,
  safety: { assessed: 'G', at: 1, by: 'qc' },
  ...extra
});

/** Issue 1: a drawn comic with a cast sheet, a look drawing (an upload), a board, pages and private history. */
function issueOne(id = 'issue-1'): ComicDoc {
  const doc = createEmptyDoc(id, 'Moon Pirates', 1);
  return normalizeDoc({
    ...doc,
    brief: { title: 'Moon Pirates', logline: 'Tilly finds a map on the moon.', premise: 'PRIVATE premise', genre: 'adventure', tone: 'warm', notes: ['private note'] },
    style: {
      status: 'locked',
      name: 'Ink wash',
      spec: 'soft ink',
      refs: [{ ...art(id, 'look'), path: `u/${OWNER}/p/${id}/ref/look.webp`, source: 'upload', safety: { assessed: 'G', at: 2, by: 'upload' } }],
      board: art(id, 'board'),
      options: [{ id: 'opt-1', label: 'Old test', render: { status: 'ready', asset: art(id, 'opt'), history: [] } } as never]
    },
    cast: [{ id: 'c1', name: 'Tilly', tier: 'lead', look: { summary: 'red scarf' }, refs: [], sheet: { status: 'ready', asset: art(id, 'tilly'), history: [art(id, 'tilly-old')] } } as never],
    pages: [
      { id: 'p1', n: 1, summary: 'Tilly climbs the rocket', panels: [], balloons: [], render: { status: 'ready', asset: art(id, 'page1'), history: [] } } as never,
      { id: 'p2', n: 2, summary: 'Tilly lands on the moon and sees a door', panels: [], balloons: [], render: { status: 'ready', asset: art(id, 'page2'), history: [] } } as never
    ],
    cover: { title: 'Moon Pirates', lettering: 'in_art', kicker: 'A Tilly story', titleStyle: { preset: 'storybook' } as never, render: { status: 'ready', asset: art(id, 'cover'), history: [] } },
    conversation: [{ id: 'm1', role: 'user', text: 'PRIVATE conversation', at: 1 }],
    memory: 'PRIVATE memory',
    spend: { totalUsd: 3, byKind: { page: 3 }, entries: [] },
    book: { titlePage: true, endPage: true, backCover: 'auto', firstPageRight: true, uniformTrim: true, blurb: 'Tilly sets off for the moon.', premieredAt: 99 },
    publication: { visibility: 'unlisted', status: 'live', slug: 'AAAAAAAAAAAAAAAAA', publishedRev: 1, publishedAt: 1, languages: ['en'] },
    pageDesign: { id: 'picturebook' } as never,
    imageModel: { modelId: 'synthetic-model', lockedAt: 1 } as never
  });
}

const seedFiles = (assets: ReturnType<typeof createMemoryAssetStore>, doc: ComicDoc) => {
  for (const p of [doc.style.board?.path, ...doc.style.refs.map((r) => r.path), ...doc.cast.map((c) => c.sheet.asset?.path)]) if (p) assets.put(p, DATA);
};

describe('copyIntoComicPath (the new storage power)', () => {
  const scope = { userId: OWNER, from: 'issue-1', to: 'issue-2' };
  it('keeps the lane and the private-bucket name prefix, under the new comic', () => {
    expect(copyIntoComicPath(`u/${OWNER}/p/issue-1/img/draft-v1-x.webp`, scope, 'n1')).toBe(`u/${OWNER}/p/issue-2/img/draft-v1-n1.webp`);
    expect(copyIntoComicPath(`u/${OWNER}/p/issue-1/ref/x.webp`, scope, 'n1')).toBe(`u/${OWNER}/p/issue-2/ref/n1.webp`);
  });
  it('refuses another person, another comic, tmp, q/, pub/, variants and traversal', () => {
    for (const bad of [
      `u/${INTRUDER}/p/issue-1/img/x.webp`,
      `u/${OWNER}/p/other/img/x.webp`,
      `u/${OWNER}/tmp/x.webp`,
      `q/${OWNER}/issue-1/x.webp`,
      'pub/AAAAAAAAAAAAAAAAAAAAAA/x.webp',
      `u/${OWNER}/p/issue-1/img/x_w480.webp`,
      `u/${OWNER}/p/issue-1/img/../x.webp`
    ]) expect(copyIntoComicPath(bad, scope, 'n1'), bad).toBeNull();
    expect(copyIntoComicPath(`u/${OWNER}/p/issue-1/img/x.webp`, { ...scope, to: 'issue-1' }, 'n1')).toBeNull();
  });
  it('copies the bytes and keeps every field (an upload stays an upload, its safety verdict travels)', async () => {
    const assets = createMemoryAssetStore();
    const ref = { ...art('issue-1', 'look'), path: `u/${OWNER}/p/issue-1/ref/look.webp`, source: 'upload' as const };
    assets.put(ref.path, DATA);
    const out = await assets.copyIntoComic!(ref, scope);
    expect(out.path).toMatch(new RegExp(`^u/${OWNER}/p/issue-2/ref/`));
    expect(out.source).toBe('upload');
    expect(out.safety).toEqual(ref.safety);
    expect(assets.files.get(out.path)).toBe(DATA);
    await expect(assets.copyIntoComic!({ ...ref, path: `u/${INTRUDER}/p/issue-1/ref/look.webp` }, scope)).rejects.toThrow(/can’t be copied/);
  });
});

describe('seedNextIssue', () => {
  it('carries the look, cast, lettering, page design and book; never pages, conversation, spend or the publication', () => {
    const prev = issueOne();
    const seed = seedNextIssue(prev, { id: 'issue-2', n: 2, seriesTitle: 'Moon Pirates', now: 5 });
    expect(seed.brief.title).toBe('Moon Pirates · Issue 2');
    expect(seed.brief.premise).toBeUndefined();
    expect(seed.brief.logline).toBeUndefined();
    expect(seed.brief.notes).toEqual([]);
    expect(seed.brief.genre).toBe('adventure');
    expect(seed.pages).toEqual([]);
    expect(seed.conversation).toHaveLength(1);
    expect(seed.conversation[0].text).toContain('Issue 2 of Moon Pirates. Tilly is here');
    expect(seed.conversation[0].suggestions).toHaveLength(3);
    expect(seed.memory).toBeUndefined();
    expect(seed.spend.totalUsd).toBe(0);
    expect(seed.publication).toBeUndefined();
    expect(seed.style.options).toEqual([]);
    expect(seed.style.spec).toBe('soft ink');
    expect(seed.cast[0].sheet.history).toEqual([]);
    expect(seed.cast[0].sheet.asset?.path).toBe(prev.cast[0].sheet.asset?.path);
    expect(seed.cover.lettering).toBe('overlay');
    expect(seed.cover.badge).toEqual({ kind: 'text', text: 'No. 2' });
    expect(seed.cover.kicker).toBe('A Tilly story');
    expect(seed.cover.render.status).toBe('none');
    expect(seed.pageDesign).toEqual(prev.pageDesign);
    expect(seed.book?.previously).toEqual({ on: true, text: 'Tilly sets off for the moon.' });
    expect(seed.book?.premieredAt).toBeUndefined();
    expect(seed.imageModel).toEqual(prev.imageModel);
  });

  it('a young age said in issue 1 carries over as a PG clamp, the simple voice and "Book 2", never as an age', () => {
    const young = { ...issueOne(), conversation: [{ id: 'm1', role: 'user' as const, text: "I'm 8 and I love the moon", at: 1 }], settings: { ...issueOne().settings, rating: 'PG-13' as const } };
    const seed = seedNextIssue(young, { id: 'issue-2', n: 2, seriesTitle: 'Moon Pirates', now: 5 });
    expect(seed.settings.rating).toBe('PG');
    expect(seed.settings.voice).toBe('simple');
    expect(seed.conversation).toHaveLength(1);
    expect(seed.conversation[0].text).toMatch(/^Book 2 of Moon Pirates\./);
    expect(JSON.stringify(seed)).not.toMatch(/I'm 8/);
    // A G comic stays G (the clamp only lowers), and a voice the person chose stays theirs.
    const chose = seedNextIssue({ ...young, settings: { ...young.settings, rating: 'G', voice: 'detailed' } }, { id: 'issue-2', n: 2, seriesTitle: 'Moon Pirates', now: 5 });
    expect([chose.settings.rating, chose.settings.voice]).toEqual(['G', 'detailed']);
    // Without a stated age nothing changes.
    const grown = seedNextIssue({ ...issueOne(), settings: { ...issueOne().settings, rating: 'PG-13' } }, { id: 'issue-2', n: 2, seriesTitle: 'Moon Pirates', now: 5 });
    expect([grown.settings.rating, grown.settings.voice]).toEqual(['PG-13', undefined]);
  });

  it('the name a young person signed with stays with that comic; a grown-up’s goes on to the next issue', () => {
    const signed = (over: Partial<ComicDoc>): ComicDoc => ({
      ...issueOne(),
      book: { ...issueOne().book!, author: 'Mina Vale', credits: ['Story by Mina Vale', 'Thanks to mina vale’s cat', 'Made on a rainy week'] },
      reader: { ...(issueOne().reader as object), credits: 'Story by Mina Vale' } as never,
      ...over
    });
    const next = (doc: ComicDoc) => seedNextIssue(doc, { id: 'issue-2', n: 2, seriesTitle: 'Moon Pirates', now: 5 });
    const young = next(signed({ conversation: [{ id: 'm1', role: 'user', text: "I'm 8 and I love the moon", at: 1 }] }));
    expect(JSON.stringify(young).toLowerCase()).not.toContain('mina vale');
    expect(young.book?.credits).toEqual(['Made on a rainy week']);
    const grown = next(signed({}));
    expect(grown.book).toMatchObject({ author: 'Mina Vale', credits: ['Story by Mina Vale', 'Thanks to mina vale’s cat', 'Made on a rainy week'] });
    expect(grown.reader?.credits).toBe('Story by Mina Vale');
  });

  it('the greeting’s verb follows the names it shows', () => {
    const cast = [
      { name: 'Tilly', tier: 'lead' as const },
      { name: '', tier: 'support' as const },
      { name: ' ', tier: 'extra' as const }
    ];
    expect(nextIssueGreeting('Moon Pirates', 2, cast, 1).text).toContain('Tilly is here');
    expect(nextIssueGreeting('Moon Pirates', 2, [...cast, { name: 'Max', tier: 'support' as const }], 1).text).toContain('Tilly and Max are here');
  });

  it('a sheet current in issue 1 stays current in issue 2 once its board is copied; a stale one stays stale', async () => {
    const assets = createMemoryAssetStore();
    const prev = issueOne();
    prev.cast = [
      { ...prev.cast[0], sheet: { ...prev.cast[0].sheet, specHash: sheetSpecHash(prev, prev.cast[0]) } },
      { ...prev.cast[0], id: 'c2', name: 'Max', sheet: { ...prev.cast[0].sheet, asset: art('issue-1', 'max'), specHash: 'out-of-date' } }
    ];
    seedFiles(assets, prev);
    const seed = seedNextIssue(prev, { id: 'issue-2', n: 2, seriesTitle: 'Moon Pirates', now: 5 });
    const { doc } = await copyIssueAssets(assets, seed, { userId: OWNER, from: 'issue-1' });
    expect(doc.style.board?.path).not.toBe(prev.style.board?.path);
    expect(isTargetStale(doc, { kind: 'sheet', id: 'c1' })).toBe(false);
    expect(isTargetStale(doc, { kind: 'sheet', id: 'c2' })).toBe(true);
  });

  it('the series-so-far line names the issue, how it ended and the cast, newest kept when long', () => {
    const line = seriesSoFar(issueOne(), 1);
    expect(line).toContain('Issue 1: "Moon Pirates" — Tilly finds a map on the moon.');
    expect(line).toContain('It ended: Tilly lands on the moon and sees a door.');
    expect(line).toContain('Cast: Tilly.');
    const long = seriesSoFar({ ...issueOne(), memberOf: [{ setId: 's', kind: 'series', n: 1, title: 'x', soFar: 'x'.repeat(700) }] }, 2);
    expect(long.length).toBeLessThanOrEqual(600);
    expect(long.endsWith('Cast: Tilly.')).toBe(true);
  });

  it('copies at most the cap and drops what may not be copied; removes its copies when one fails', async () => {
    const assets = createMemoryAssetStore();
    const prev = issueOne();
    seedFiles(assets, prev);
    const seed = seedNextIssue(prev, { id: 'issue-2', n: 2, seriesTitle: 'Moon Pirates', now: 5 });
    const foreign = { ...seed, style: { ...seed.style, refs: [...seed.style.refs, { ...seed.style.refs[0], path: `u/${INTRUDER}/p/x/ref/stolen.webp` }] } };
    const { doc, copied } = await copyIssueAssets(assets, foreign, { userId: OWNER, from: 'issue-1' });
    expect(doc.style.refs.map((r) => r.path).every((p) => p.startsWith(`u/${OWNER}/p/issue-2/`))).toBe(true);
    expect(doc.style.refs).toHaveLength(1);
    expect(doc.style.refs[0].source).toBe('upload');
    expect(doc.cast[0].sheet.asset?.path.startsWith(`u/${OWNER}/p/issue-2/img/`)).toBe(true);
    expect(copied.length).toBeGreaterThanOrEqual(3);
    expect(ISSUE_COPY_LIMIT).toBe(60);

    const failing: Pick<AssetStore, 'copyIntoComic' | 'remove'> & { removed: string[] } = {
      removed: [],
      async copyIntoComic(asset, scope) {
        if (asset.path.includes('/ref/')) throw new Error('storage down');
        return assets.copyIntoComic!(asset, scope);
      },
      async remove(paths) {
        failing.removed.push(...paths);
      }
    };
    await expect(copyIssueAssets(failing, seed, { userId: OWNER, from: 'issue-1' })).rejects.toThrow(/couldn’t be copied/);
    expect(failing.removed.length).toBeGreaterThan(0);
  });
});

describe('Start issue 2 and membership', () => {
  let docs: MemoryDocStore;
  let assets: ReturnType<typeof createMemoryAssetStore>;
  let deps: SetsDeps;
  beforeEach(async () => {
    __resetSessionsForTests();
    docs = createMemoryDocStore();
    assets = createMemoryAssetStore();
    deps = { store: docs, assets, refresh: async () => undefined, unlink: async () => undefined };
    const one = issueOne();
    seedFiles(assets, one);
    await docs.create({ projectId: 'issue-1', userId: OWNER, doc: one });
  });

  it('one tap: a series around issue 1, issue 2 seeded and numbered, both pointers written', async () => {
    const started = await startNextIssue(deps, { userId: OWNER, projectId: 'issue-1' });
    expect(started.n).toBe(2);
    const set = (await getStudioSession(started.setId, OWNER, docs)).doc;
    expect(set.set?.members).toEqual([{ projectId: 'issue-1', n: 1 }, { projectId: started.projectId, n: 2 }]);
    expect(set.pages).toEqual([]);
    expect(set.brief.title).toBe('Moon Pirates');
    const one = (await getStudioSession('issue-1', OWNER, docs)).doc;
    expect(one.memberOf).toEqual([{ setId: started.setId, kind: 'series', n: 1, title: 'Moon Pirates' }]);
    const two = (await getStudioSession(started.projectId, OWNER, docs)).doc;
    expect(two.memberOf?.[0]).toMatchObject({ setId: started.setId, n: 2, title: 'Moon Pirates' });
    expect(two.memberOf?.[0].soFar).toContain('Issue 1');
    expect(two.cast[0].sheet.asset?.path.startsWith(`u/${OWNER}/p/${started.projectId}/img/`)).toBe(true);
    // My comics groups without loading docs: the summaries carry the series facts.
    expect(summarizeComicWork(set).set).toEqual({ kind: 'series', count: 2 });
    expect(summarizeComicWork(set).stage).toBeUndefined();
    expect(summarizeComicWork(two).series).toEqual({ setId: started.setId, n: 2 });

    // Issue 3 from issue 1 still joins the same series, seeded from the latest issue.
    const third = await startNextIssue(deps, { userId: OWNER, projectId: 'issue-1' });
    expect(third.n).toBe(3);
    expect(third.setId).toBe(started.setId);
  });

  it("another person's comic is a 404 like a missing one", async () => {
    await expect(startNextIssue(deps, { userId: INTRUDER, projectId: 'issue-1' })).rejects.toMatchObject({ status: 404 });
    const started = await startNextIssue(deps, { userId: OWNER, projectId: 'issue-1' });
    await expect(changeMembers(deps, { userId: INTRUDER, setId: started.setId, change: { remove: 'issue-1' } })).rejects.toMatchObject({ status: 404 });
  });

  it('when the new comic cannot be created, its copies are removed', async () => {
    const failing: SetsDeps = { ...deps, store: { ...docs, create: async () => { throw new Error('db down'); } } as never };
    // The series already exists (made by a first start), so only the issue create fails.
    await startNextIssue(deps, { userId: OWNER, projectId: 'issue-1' });
    const before = new Set(assets.files.keys());
    await expect(startNextIssue(failing, { userId: OWNER, projectId: 'issue-1' })).rejects.toThrow('db down');
    expect([...assets.files.keys()].filter((k) => !before.has(k))).toEqual([]);
  });

  it('when the new issue cannot be made, the comic is left exactly as it was: no one-issue series behind it', async () => {
    const before = new Set(assets.files.keys());
    const failing: SetsDeps = { ...deps, store: { ...docs, create: async () => { throw new Error('db down'); } } as never };
    await expect(startNextIssue(failing, { userId: OWNER, projectId: 'issue-1' })).rejects.toThrow('db down');
    expect((await getStudioSession('issue-1', OWNER, docs)).doc.memberOf).toBeUndefined();
    expect([...docs.rows.keys()]).toEqual(['issue-1']);
    expect([...assets.files.keys()].filter((k) => !before.has(k))).toEqual([]);
  });

  it('a pointer to a series that is gone never blocks Start issue: the comic joins the new series', async () => {
    const one = await getStudioSession('issue-1', OWNER, docs);
    one.commit([{ op: 'member_of', value: [{ setId: 'gone-series', kind: 'series', n: 1, title: 'Old' }] }], { origin: 'job' });
    await one.flush();
    const two = await startNextIssue(deps, { userId: OWNER, projectId: 'issue-1' });
    expect((await getStudioSession('issue-1', OWNER, docs)).doc.memberOf?.[0]).toMatchObject({ setId: two.setId, n: 1 });
    // The next tap continues the same series instead of making yet another one.
    const three = await startNextIssue(deps, { userId: OWNER, projectId: 'issue-1' });
    expect([three.setId, three.n]).toEqual([two.setId, 3]);
  });

  it('a renamed series re-points every issue (the story so far kept); the rename hook does it after a brief edit', async () => {
    const two = await startNextIssue(deps, { userId: OWNER, projectId: 'issue-1' });
    const set = await getStudioSession(two.setId, OWNER, docs);
    set.commit([{ op: 'brief', patch: { title: 'Star Pirates' } }], { origin: 'user' });
    await retitleMembers(deps, { userId: OWNER, setId: two.setId });
    const issue2 = (await getStudioSession(two.projectId, OWNER, docs)).doc;
    expect(issue2.memberOf?.[0]).toMatchObject({ title: 'Star Pirates', n: 2 });
    expect(issue2.memberOf?.[0].soFar).toContain('Issue 1');
    expect(issue2.brief.title).toBe('Star Pirates · Issue 2');
    expect((await getStudioSession('issue-1', OWNER, docs)).doc.memberOf?.[0].title).toBe('Star Pirates');
    // The person's own title is never touched, and the hook runs from a brief edit to the series.
    const restoreDocs = configureSeriesRefresh({ docs });
    try {
      set.commit([{ op: 'brief', patch: { title: 'Sky Pirates' } }], { origin: 'user' });
      const tracked: Promise<unknown>[] = [];
      retitleAfterPatch({ session: set, userId: OWNER, projectId: two.setId, track: (w) => (tracked.push(w), w) }, [{ op: 'brief', patch: { title: 'Sky Pirates' } }]);
      await Promise.all(tracked);
      expect(tracked).toHaveLength(1);
    } finally {
      restoreDocs();
    }
    expect((await getStudioSession(two.projectId, OWNER, docs)).doc.memberOf?.[0].title).toBe('Sky Pirates');
  });

  it('reorder renumbers pointers, titles and the series badge; remove and leave close up the series', async () => {
    const two = await startNextIssue(deps, { userId: OWNER, projectId: 'issue-1' });
    const three = await startNextIssue(deps, { userId: OWNER, projectId: 'issue-1' });
    const soFar = (await getStudioSession(three.projectId, OWNER, docs)).doc.memberOf?.[0].soFar;
    expect(soFar).toBeTruthy();
    await changeMembers(deps, { userId: OWNER, setId: two.setId, change: { order: [three.projectId, 'issue-1', two.projectId] } });
    const moved = (await getStudioSession(three.projectId, OWNER, docs)).doc;
    expect(moved.memberOf?.[0].n).toBe(1);
    // A new number never erases the story so far the issue was started with.
    expect(moved.memberOf?.[0].soFar).toBe(soFar);
    expect(moved.brief.title).toBe('Moon Pirates · Issue 1');
    expect(moved.cover.badge).toEqual({ kind: 'text', text: 'No. 1' });
    await expect(changeMembers(deps, { userId: OWNER, setId: two.setId, change: { order: ['issue-1'] } })).rejects.toMatchObject({ status: 409 });

    await leaveSeries(deps, { userId: OWNER, projectId: 'issue-1' });
    const left = (await getStudioSession('issue-1', OWNER, docs)).doc;
    expect(left.memberOf).toBeUndefined();
    const set = (await getStudioSession(two.setId, OWNER, docs)).doc;
    expect(set.set?.members.map((m) => m.projectId)).toEqual([three.projectId, two.projectId]);
    expect((await getStudioSession(two.projectId, OWNER, docs)).doc.memberOf?.[0].n).toBe(2);

    // Deleting the series lets every issue go (each stays in My comics).
    await leaveSeries(deps, { userId: OWNER, projectId: two.setId });
    expect((await getStudioSession(two.projectId, OWNER, docs)).doc.memberOf).toBeUndefined();
  });
});

describe('the series guard (every entry point)', () => {
  const setDoc = normalizeDoc({ ...createEmptyDoc('set-1', 'Moon Pirates', 1), set: { v: 1, kind: 'series', members: [{ projectId: 'issue-1', n: 1 }] } });
  it('refuses Director turns and actions (routes/comic.ts stream, jobs.ts startAction), allows the series words', () => {
    expect(() => refuseSetDoc(setDoc)).toThrow(SET_DOC_REFUSAL);
    expect(() => refuseSetDoc(setDoc, 'brief')).not.toThrow();
    expect(() => refuseSetDoc(issueOne())).not.toThrow();
  });
  it('the edit sanitizer takes only words and settings on a series', () => {
    expect(() => sanitizePatchOps(setDoc, [{ op: 'page_insert', id: 'p1', after: 0 }])).toThrow(SET_DOC_REFUSAL);
    expect(() => sanitizePatchOps(setDoc, [{ op: 'brief', patch: { logline: 'Tilly sails the stars.' } }])).not.toThrow();
  });
  it('the entry points call the guard (a new one must be added here)', async () => {
    const { readFileSync } = await import('node:fs');
    const read = (p: string) => readFileSync(`${process.cwd()}/server/src/${p}`, 'utf8');
    expect(read('routes/comic.ts')).toMatch(/refuseSetDoc\(session\.doc\)/);
    expect(read('comic/jobs.ts').match(/refuseSetDoc\(/g)?.length).toBe(2);
  });
  it('a series has no stages and clients can never write membership', () => {
    expect(summarizeComicWork(setDoc).stage).toBeUndefined();
    expect(() => sanitizePatchOps(setDoc, [{ op: 'set', value: null }])).toThrow();
    expect(() => sanitizePatchOps(issueOne(), [{ op: 'member_of', value: null }])).toThrow();
  });
});

describe('the series page: visibility matrix, refresh, rating, pointers', () => {
  let pubs: MemoryPublicationStore;
  let docs: MemoryDocStore;
  let assets: ReturnType<typeof createMemoryAssetStore>;
  let restore: (() => void)[] = [];
  const SET = 'set-1';
  const KEY = (c: string) => c.repeat(22);
  const SLUG = (c: string) => c.repeat(17);

  const live = (projectId: string, c: string, visibility: 'public' | 'unlisted', rating = 'G'): PublicationRow => ({
    id: `pub-${projectId}`,
    projectId,
    userId: OWNER,
    status: 'live',
    visibility,
    slug: SLUG(c),
    assetKey: KEY(c),
    languages: ['en'],
    allowDownload: true,
    allowEmbed: true,
    showCreator: false,
    snapshot: normalizeDoc({ ...createEmptyDoc(`pub-${projectId}`, `Issue ${c}`, 1), pages: [{ id: 'p', n: 1, panels: [], balloons: [], render: { status: 'ready', asset: { path: `pub/${KEY(c)}/p1.webp`, source: 'generated', at: 1 }, history: [] } } as never], cover: { render: { status: 'ready', asset: { path: `pub/${KEY(c)}/cover.webp`, source: 'generated', at: 1, variants: [{ path: `pub/${KEY(c)}/cover_w480.webp`, w: 480, h: 720 }] }, history: [] } } }),
    card: { v: 1, title: `Issue ${c}`, description: `About ${c}`, kindLabel: 'Comic', pageCount: 1, aspect: '2:3', og: {}, i18n: {} },
    publishedRev: 1,
    safety: { rating },
    publishedAt: 1,
    updatedAt: 1
  });

  beforeEach(async () => {
    __resetSessionsForTests();
    pubs = createMemoryPublicationStore();
    docs = createMemoryDocStore();
    assets = createMemoryAssetStore();
    restore = [configurePublication({ store: pubs }), configureSeriesRefresh({ docs, assets })];
    const set = normalizeDoc({ ...createEmptyDoc(SET, 'Moon Pirates', 1), set: { v: 1, kind: 'series', members: [1, 2, 3].map((n) => ({ projectId: `issue-${n}`, n })) } });
    await docs.create({ projectId: SET, userId: OWNER, doc: set });
    for (const id of [SET, 'issue-1', 'issue-2', 'issue-3']) pubs.seedProject(id, OWNER);
    for (const c of ['a', 'b', 'c']) for (const f of ['cover.webp', 'cover_w480.webp']) assets.put(`pub/${KEY(c)}/${f}`, DATA);
  });
  afterEach(() => {
    restore.forEach((r) => r());
  });

  const seriesRow = (visibility: 'public' | 'unlisted'): PublicationRow => ({ ...live(SET, 's', visibility), snapshot: normalizeDoc({ ...createEmptyDoc('pub-set', 'Moon Pirates', 1) }) });

  it('a public series lists public issues only; an unlisted one lists unlisted and public; held and unrated never', async () => {
    pubs.rows.set('issue-1', live('issue-1', 'a', 'public', 'G'));
    pubs.rows.set('issue-2', live('issue-2', 'b', 'unlisted', 'PG'));
    pubs.rows.set('issue-3', live('issue-3', 'c', 'public', 'PG-13'));
    pubs.forcePrivate('issue-3');
    pubs.rows.set('issue-3', live('issue-3', 'c', 'public', 'PG-13')); // still "live" in the row, but the project is held

    pubs.rows.set(SET, seriesRow('public'));
    await refreshSet(SET, OWNER);
    let page = readPublicSeries(pubs.rows.get(SET)!.snapshot!.series)!;
    expect(page.members.map((m) => m.slug)).toEqual([SLUG('a')]);
    expect(pubs.rows.get(SET)!.safety.rating).toBe('G');
    expect(JSON.stringify(pubs.rows.get(SET)!.snapshot)).not.toMatch(/issue-\d/); // never a project id
    expect(page.members[0].cover?.path.startsWith(`pub/${KEY('s')}/m/`)).toBe(true);

    pubs.rows.set(SET, { ...pubs.rows.get(SET)!, visibility: 'unlisted' });
    await refreshSet(SET, OWNER);
    page = readPublicSeries(pubs.rows.get(SET)!.snapshot!.series)!;
    expect(page.members.map((m) => m.n)).toEqual([1, 2]);
    expect(pubs.rows.get(SET)!.safety.rating).toBe('PG'); // the most grown-up listed issue
  });

  it('an issue links to its series only when the series is at least as public', async () => {
    pubs.rows.set('issue-1', live('issue-1', 'a', 'public'));
    pubs.rows.set('issue-2', live('issue-2', 'b', 'unlisted'));
    pubs.rows.set(SET, seriesRow('unlisted'));
    await refreshSet(SET, OWNER);
    expect(readPublicPointer(pubs.rows.get('issue-1')!.snapshot!.issueOf)).toBeNull(); // public issue, unlisted series
    expect(readPublicPointer(pubs.rows.get('issue-2')!.snapshot!.issueOf)).toEqual({ slug: SLUG('s'), title: 'Moon Pirates', n: 2, count: 2 });
    pubs.rows.set(SET, { ...pubs.rows.get(SET)!, visibility: 'public' });
    await refreshSet(SET, OWNER);
    expect(readPublicPointer(pubs.rows.get('issue-1')!.snapshot!.issueOf)).toMatchObject({ n: 1, count: 1 });
    // An unlisted issue may link to its public series (never the other way round), though the page doesn't list it.
    expect(readPublicPointer(pubs.rows.get('issue-2')!.snapshot!.issueOf)).toMatchObject({ n: 2 });
    expect(readPublicSeries(pubs.rows.get(SET)!.snapshot!.series)!.members.map((m) => m.n)).toEqual([1]);
  });

  it('a takedown removes the copied cover first, and every trigger refreshes', async () => {
    pubs.rows.set('issue-1', live('issue-1', 'a', 'public'));
    pubs.rows.set('issue-2', live('issue-2', 'b', 'public'));
    pubs.rows.set(SET, seriesRow('public'));
    await refreshSet(SET, OWNER);
    const copied = readPublicSeries(pubs.rows.get(SET)!.snapshot!.series)!.members.map((m) => m.cover!.path);
    expect(copied.every((p) => assets.files.has(p))).toBe(true);
    pubs.rows.set('issue-2', { ...pubs.rows.get('issue-2')!, status: 'suspended' });
    await refreshSet(SET, OWNER);
    expect(assets.files.has(copied[1])).toBe(false);
    expect(readPublicSeries(pubs.rows.get(SET)!.snapshot!.series)!.members).toHaveLength(1);
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(`${process.cwd()}/server/src/comic/publication/publication.ts`, 'utf8');
    // publish, update, new link, unpublish and the takedown each refresh the issue's series.
    expect(src.match(/await refreshSeriesOf\(/g)?.length).toBe(5);
  });

  it('a refresh never overwrites a newer write of the series row: it reads again and builds on it', async () => {
    pubs.rows.set('issue-1', live('issue-1', 'a', 'public'));
    pubs.rows.set('issue-2', live('issue-2', 'b', 'unlisted'));
    pubs.rows.set(SET, seriesRow('public'));
    const stale = pubs.rows.get(SET)!;
    expect(await pubs.patchIf!(SET, OWNER, { slug: stale.slug!, assetKey: stale.assetKey!, updatedAt: stale.updatedAt + 1 }, { snapshot: stale.snapshot! })).toBe(false);
    // The owner's Update (Link only, same revision) lands between the refresh's read and its write.
    const patchIf = pubs.patchIf!.bind(pubs);
    let raced = false;
    pubs.patchIf = async (projectId, userId, expect, patch) => {
      if (projectId === SET && !raced) {
        raced = true;
        pubs.rows.set(SET, { ...pubs.rows.get(SET)!, visibility: 'unlisted', updatedAt: pubs.rows.get(SET)!.updatedAt + 5 });
      }
      return patchIf(projectId, userId, expect, patch);
    };
    await refreshSet(SET, OWNER);
    const row = pubs.rows.get(SET)!;
    expect(row.visibility).toBe('unlisted');
    // Built from the Update: an unlisted page lists the unlisted issue too.
    expect(readPublicSeries(row.snapshot!.series)!.members.map((m) => m.n)).toEqual([1, 2]);
  });

  it('pointers carry the PUBLISHED series title, never a later private rename', async () => {
    pubs.rows.set('issue-1', live('issue-1', 'a', 'public'));
    pubs.rows.set(SET, seriesRow('public'));
    const set = await getStudioSession(SET, OWNER, docs);
    set.commit([{ op: 'brief', patch: { title: 'Words that never passed the gate' } }], { origin: 'user' });
    await refreshSet(SET, OWNER);
    expect(readPublicPointer(pubs.rows.get('issue-1')!.snapshot!.issueOf)?.title).toBe('Moon Pirates');
    expect(JSON.stringify(pubs.rows.get('issue-1')!.snapshot)).not.toContain('never passed');
    expect(JSON.stringify(pubs.rows.get(SET)!.snapshot)).not.toContain('never passed');
  });

  it('a removed issue, and every issue of a deleted series, loses its public link to the series', async () => {
    for (const id of ['issue-1', 'issue-2', 'issue-3']) {
      await docs.create({ projectId: id, userId: OWNER, doc: normalizeDoc({ ...createEmptyDoc(id, id, 1), memberOf: [{ setId: SET, kind: 'series', n: Number(id.slice(-1)), title: 'Moon Pirates' }] }) });
    }
    pubs.rows.set('issue-1', live('issue-1', 'a', 'public'));
    pubs.rows.set('issue-2', live('issue-2', 'b', 'public'));
    pubs.rows.set('issue-3', live('issue-3', 'c', 'public'));
    pubs.rows.set(SET, seriesRow('public'));
    await refreshSet(SET, OWNER);
    for (const id of ['issue-1', 'issue-2', 'issue-3']) expect(readPublicPointer(pubs.rows.get(id)!.snapshot!.issueOf)).not.toBeNull();
    const deps: SetsDeps = { store: docs, assets };
    await changeMembers(deps, { userId: OWNER, setId: SET, change: { remove: 'issue-2' } });
    expect(readPublicPointer(pubs.rows.get('issue-2')!.snapshot!.issueOf)).toBeNull();
    expect(readPublicPointer(pubs.rows.get('issue-3')!.snapshot!.issueOf)).toMatchObject({ n: 2, count: 2 });
    await leaveSeries(deps, { userId: OWNER, projectId: SET });
    for (const id of ['issue-1', 'issue-3']) expect(readPublicPointer(pubs.rows.get(id)!.snapshot!.issueOf)).toBeNull();
  });

  it('one refresh reads every issue in one batch and copies only the covers the page does not hold', async () => {
    pubs.rows.set('issue-1', live('issue-1', 'a', 'public'));
    pubs.rows.set('issue-2', live('issue-2', 'b', 'public'));
    pubs.rows.set('issue-3', live('issue-3', 'c', 'public'));
    pubs.rows.set(SET, seriesRow('public'));
    const copies: string[] = [];
    const copyObject = assets.copyObject.bind(assets);
    assets.copyObject = async (src, dst) => {
      copies.push(dst);
      return copyObject(src, dst);
    };
    pubs.reads = 0;
    await refreshSet(SET, OWNER);
    // The series row once, the three issues once (one batch); no read per issue, even while writing their pointers.
    expect(pubs.reads).toBe(2);
    expect(copies).toHaveLength(3);
    await refreshSet(SET, OWNER);
    expect(copies).toHaveLength(3);
  });

  it('a failed read of the issues never empties the page: it keeps its last good list', async () => {
    pubs.rows.set('issue-1', live('issue-1', 'a', 'public'));
    pubs.rows.set(SET, seriesRow('public'));
    await refreshSet(SET, OWNER);
    const before = JSON.stringify(pubs.rows.get(SET)!.snapshot);
    pubs.getMany = async () => {
      throw new Error('db down');
    };
    await refreshSet(SET, OWNER);
    expect(JSON.stringify(pubs.rows.get(SET)!.snapshot)).toBe(before);
    expect(readPublicSeries(pubs.rows.get(SET)!.snapshot!.series)!.members).toHaveLength(1);
  });

  it('publishing the series page writes the issue pointers from the title that passed the gate', async () => {
    pubs.rows.set('issue-1', live('issue-1', 'a', 'public'));
    const restoreGate = configurePublication({ store: pubs, gate: (async () => ({ status: 'cleared', rating: 'G', pages: {}, cover: null, text: { status: 'pass', reasons: [] }, checkedHash: 'h', costUsd: 0 })) as never, newSlug: () => SLUG('s'), newAssetKey: () => KEY('s'), publicUrl: (p: string) => `https://cdn.test/${p}` });
    try {
      const session = await getStudioSession(SET, OWNER, docs);
      const ctx = testContext(session, { assets: assets as never });
      await publishSeries(ctx, { visibility: 'public' });
    } finally {
      restoreGate();
    }
    expect(readPublicPointer(pubs.rows.get('issue-1')!.snapshot!.issueOf)).toMatchObject({ slug: SLUG('s'), title: 'Moon Pirates', n: 1 });
  });

  it('PUB-5: an issue’s owner view carries its series’ rhythm while scheduling is on (its When step’s usual day)', async () => {
    const series = await getStudioSession(SET, OWNER, docs);
    series.commit([{ op: 'collection', patch: { rhythm: { every: 'week', weekday: 5, hour: 17, tz: 'Europe/London' } } }]);
    await series.flush();
    const issue = normalizeDoc({ ...createEmptyDoc('issue-1', 'Issue 1', 1), memberOf: [{ kind: 'series', setId: SET, n: 1, title: 'Moon Pirates' }] });
    await docs.create({ projectId: 'issue-1', userId: OWNER, doc: issue });
    const issueSession = await getStudioSession('issue-1', OWNER, docs);
    const on = await getPublicationView(testContext(issueSession, { assets: assets as never, caps: { ...DEFAULT_CAPS, releaseScheduling: true } }));
    expect(on.seriesRhythm).toEqual({ every: 'week', weekday: 5, hour: 17, tz: 'Europe/London' });
    // Scheduling off: nothing is read and nothing is offered.
    const off = await getPublicationView(testContext(issueSession, { assets: assets as never, caps: DEFAULT_CAPS }));
    expect(off.seriesRhythm).toBeUndefined();
  });

  it('PUB-5: an issue still to come is listed with its time; a series that hides upcoming issues says so; a series page is never scheduled', async () => {
    const NOW = 1_900_000_000_000;
    const restoreNow = configurePublication({ store: pubs, now: () => NOW });
    try {
      pubs.rows.set('issue-1', live('issue-1', 'a', 'public'));
      pubs.rows.set('issue-2', { ...live('issue-2', 'b', 'public'), card: { ...live('issue-2', 'b', 'public').card, releaseAt: NOW + 86_400_000 } as never });
      pubs.rows.set('issue-3', { ...live('issue-3', 'c', 'public'), card: { ...live('issue-3', 'c', 'public').card, releaseAt: NOW - 1000 } as never });
      pubs.rows.set(SET, seriesRow('public'));
      await refreshSet(SET, OWNER);
      let page = readPublicSeries(pubs.rows.get(SET)!.snapshot!.series)!;
      expect(page.members.map((m) => [m.n, m.releaseAt])).toEqual([
        [1, undefined],
        [2, NOW + 86_400_000],
        [3, undefined]
      ]);
      expect(page.showUpcoming).toBeUndefined();

      // The owner hides issues still to come: the page carries the choice (readers apply it at read time).
      const session = await getStudioSession(SET, OWNER, docs);
      session.commit([{ op: 'collection', patch: { showUpcoming: false } }]);
      await session.flush();
      await refreshSet(SET, OWNER);
      page = readPublicSeries(pubs.rows.get(SET)!.snapshot!.series)!;
      expect(page.showUpcoming).toBe(false);

      const ctx = testContext(session, { assets: assets as never, caps: { ...DEFAULT_CAPS, releaseScheduling: true } });
      await expect(publishSeries(ctx, { visibility: 'public', releaseAt: NOW + 86_400_000 })).rejects.toMatchObject({ status: 400, userMessage: SERIES_NOT_SCHEDULED });
    } finally {
      restoreNow();
    }
  });
});

describe('the shared rules', () => {
  it('visibilityAtLeast', () => {
    expect(visibilityAtLeast('public', 'unlisted')).toBe(true);
    expect(visibilityAtLeast('public', 'public')).toBe(true);
    expect(visibilityAtLeast('unlisted', 'public')).toBe(false);
    expect(visibilityAtLeast(undefined, 'unlisted')).toBe(false);
  });
  it('the HUD line and the next issue', () => {
    const p = { slug: 'AAAAAAAAAAAAAAAAA', title: 'Moon Pirates', n: 2, count: 4 };
    expect(issueHudLine(p)).toBe('Moon Pirates · Issue 2 of 4');
    expect(issueHudLine(p, true)).toBe('2/4');
    const series = readPublicSeries({ kind: 'series', members: [{ slug: 'BBBBBBBBBBBBBBBBB', n: 3, title: 'Three', pageCount: 4 }, { slug: 'AAAAAAAAAAAAAAAAA', n: 2, title: 'Two', pageCount: 4 }] });
    expect(nextMemberAfter(series, 2)?.n).toBe(3);
    expect(nextMemberAfter(series, 3)).toBeNull();
  });
  it('forged series keys on a listing row never survive a mirror', () => {
    const state = mirrorState({ setKind: 'series', setCount: 99, seriesSlug: 'ZZZZZZZZZZZZZZZZZ', issueN: 7, keep: 1 }, { isPublic: false, shareSlug: null, publicCover: null, publishedAt: null });
    expect(state).toEqual({ keep: 1 });
    expect(mirrorState({}, { isPublic: true, shareSlug: null, publicCover: null, publishedAt: null, series: { setKind: 'series', setCount: 3 } })).toMatchObject({ setKind: 'series', setCount: 3 });
  });
  it('older docs are unchanged; malformed series data is dropped', () => {
    const old = normalizeDoc(createEmptyDoc('old', 'Old comic', 1));
    expect(old.set).toBeUndefined();
    expect(old.memberOf).toBeUndefined();
    expect(old.book?.previously).toBeUndefined();
    const bad = normalizeDoc({ ...createEmptyDoc('bad', 'x', 1), set: { kind: 'magazine' } as never, memberOf: [{ setId: '../x', n: 0 }] as never });
    expect(bad.set).toBeUndefined();
    expect(bad.memberOf).toBeUndefined();
    const applied = applyOps(old, [{ op: 'member_of', value: [{ setId: 'set-1', kind: 'series', n: 2, title: 'Moon' }] }]);
    expect(applied.memberOf?.[0].n).toBe(2);
  });
});
