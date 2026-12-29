// @vitest-environment node
// A comic made into another kind lays its pages out like one (docs/features/page-compositions.md § Page family): the
// family it started with follows the kind, one the person chose stays. Every way a kind can change goes through here.
import { describe, expect, it } from 'vitest';
import { emptyRender, type ComicDoc, type ComicKind, type Format, type Page } from '../../../shared/comic/doc.js';
import { applyOps } from '../../../shared/comic/ops.js';
import { reflowBook, reflowOps } from '../../../shared/comic/reshape.js';
import { applyShapeOps, type BookShape } from '../../../shared/comic/bookShape.js';
import { layoutForKind } from '../../../shared/comic/composition/audience.js';
import { defaultLayoutFormat } from '../../../shared/comic/composition/family.js';
import { compositionRules } from './planLayout.js';
import { newSession, plannedDoc, scriptedLlm, testContext } from './orchestrator.fakes.js';
import { buildTurnToolset, createDirectorTurn } from './tools.js';
import { toolGroups } from './tools/index.js';

const page = (n: number): Page => ({
  id: `pg_${n}`, n, summary: `Beat ${n}.`, layout: '', render: emptyRender(), balloons: [],
  panels: Array.from({ length: 4 }, (_, k) => ({ id: `pn_${n}_${k}`, n: k + 1, size: 'medium' as const, shot: 'medium' as const, action: `Maya passes ${n}.${k}.`, castIds: [], lines: [] }))
});
const comic = (kind: ComicKind, over: Partial<Format> = {}): ComicDoc => {
  const doc = plannedDoc();
  return { ...doc, pages: [1, 2, 3, 4, 5, 6].map(page), format: { ...doc.format, kind, pageCount: 6, ...defaultLayoutFormat(kind, false), ...over } };
};
const familyOf = (doc: ComicDoc) => ({ layoutFamily: doc.format.layoutFamily, layoutVariety: doc.format.layoutVariety });

/** The ways a comic becomes another kind. */
const WAYS: Record<string, (doc: ComicDoc, kind: ComicKind) => Promise<ComicDoc>> = {
  'reshaping the whole comic': async (doc, kind) => applyOps(doc, reflowOps(doc, reflowBook(doc, { kind }, () => `pg_${Math.random().toString(36).slice(2)}`)!).forward),
  'the Director setting the format': async (doc, kind) => {
    const session = newSession(doc);
    const turn = createDirectorTurn({ attachments: [], userText: `make it a ${kind}` });
    await buildTurnToolset(testContext(session, { llm: scriptedLlm({}) }), turn, toolGroups()).tools.find((t) => t.spec.function.name === 'set_format')!.execute({ kind, confirm: true });
    return session.doc;
  }
};

describe.each(Object.entries(WAYS))('%s', (_way, become) => {
  it.each([['comic', 'manga'], ['comic', 'webtoon'], ['webtoon', 'comic'], ['manga', 'comic'], ['comic', 'strip'], ['strip', 'webtoon']] as [ComicKind, ComicKind][])('%s to %s: the pages lay out like one', async (from, to) => {
    const now = await become(comic(from), to);
    expect(now.format.kind).toBe(to);
    expect(familyOf(now)).toEqual(defaultLayoutFormat(to, false));
  });

  it('the family the person chose stays, and so does how much it varies', async () => {
    expect(familyOf(await become(comic('comic', { layoutFamily: 'action', layoutVariety: 'bold' }), 'manga'))).toEqual({ layoutFamily: 'action', layoutVariety: 'bold' });
    expect(familyOf(await become(comic('comic', { layoutVariety: 'bold' }), 'webtoon'))).toEqual({ layoutFamily: 'cinematic', layoutVariety: 'bold' });
  });

  it('an older comic with no family gets none', async () => {
    const now = await become(comic('comic', { layoutFamily: undefined, layoutVariety: undefined }), 'webtoon');
    expect(now.format.layoutFamily ?? null).toBeNull();
  });
});

it('the writer reads the new kind’s pacing', async () => {
  const now = await WAYS['reshaping the whole comic'](comic('comic'), 'manga');
  expect(compositionRules(now)[0]).toContain('Manga pages:');
  expect(compositionRules(now)[0]).not.toContain('Cinematic');
});

it('a book for children gets the calm pages of its kind', () => {
  const book = comic('storybook');
  const kids = { ...book, brief: { ...book.brief, audience: 'kids 4-7' } };
  // A manga for children is laid out as calmly as the picture book it was: nothing to change.
  expect(layoutForKind(kids, 'manga')).toEqual({});
  expect(layoutForKind(kids, 'webtoon')).toEqual(defaultLayoutFormat('webtoon', true));
  // Made for grown-ups, by a young person: their pages stay calm too.
  expect(layoutForKind(comic('comic'), 'webtoon', { youngCreator: true })).toEqual(defaultLayoutFormat('webtoon', true));
});

it('a comic set up as a picture book lays out like one', () => {
  const shape = { kind: 'storybook', aspect: '3:4', pages: 6, lettering: 'classic' } as unknown as BookShape;
  expect(familyOf(applyOps(comic('comic'), applyShapeOps(comic('comic'), shape)))).toEqual(defaultLayoutFormat('storybook', true));
  const chosen = comic('comic', { layoutFamily: 'quiet', layoutVariety: 'steady' });
  expect(familyOf(applyOps(chosen, applyShapeOps(chosen, shape)))).toEqual({ layoutFamily: 'quiet', layoutVariety: 'steady' });
});
