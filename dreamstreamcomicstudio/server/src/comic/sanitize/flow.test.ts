// @vitest-environment node
// The patch that puts a comic's pages back in another format (sanitize/flow.ts): it only moves the panels the comic has.
import { describe, expect, it } from 'vitest';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities.js';
import { emptyRender, normalizeDoc, type Page } from '../../../../shared/comic/doc.js';
import { applyOps, type DocOp } from '../../../../shared/comic/ops.js';
import { sanitizePatchOps } from '../jobs.js';
import { opTexts } from '../safety/index.js';
import { plannedDoc } from '../orchestrator.fakes.js';

const page = (n: number): Page => ({
  id: `pg_${n}`, n, summary: `Beat ${n}.`, layout: 'Row 1: two equal panels.', render: emptyRender(), balloons: [],
  panels: [1, 2].map((k) => ({ id: `pn_${n}_${k}`, n: k, size: 'medium' as const, shot: 'medium' as const, action: `Maya climbs ${n}.${k}.`, castIds: [], lines: [] }))
});
const book = () => normalizeDoc({ ...plannedDoc(), pages: [page(1), page(2)] });
const send = (doc: ReturnType<typeof book>, op: Record<string, unknown>) => sanitizePatchOps(doc, [{ op: 'pages_flow', ...op }], { userId: 'user-1', caps: DEFAULT_CAPS, rating: 'PG-13', now: 5 } as never);
const all = ['pn_1_1', 'pn_1_2', 'pn_2_1', 'pn_2_2'];

describe('pages_flow from a tab', () => {
  it('takes one page for two, with only the words a page has', () => {
    const doc = book();
    const ops = send(doc, { pages: [{ id: 'pg_1', panels: all, summary: '  Both beats. ', junk: 1, render: { status: 'ready', asset: { path: 'x.png' } } }], gone: ['pg_2'] });
    const after = applyOps(doc, ops);
    expect(after.pages.map((p) => [p.id, p.summary, p.panels.map((x) => x.id), p.render])).toEqual([['pg_1', 'Both beats.', all, emptyRender()]]);
    expect(JSON.stringify(ops)).not.toMatch(/junk|x\.png/);
  });

  it.each<[string, Record<string, unknown>]>([
    ['a panel left out', { pages: [{ id: 'pg_1', panels: all.slice(1) }], gone: ['pg_2'] }],
    ['a panel twice', { pages: [{ id: 'pg_1', panels: [...all, 'pn_1_1'] }], gone: ['pg_2'] }],
    ['a panel the comic does not have', { pages: [{ id: 'pg_1', panels: [...all.slice(1), 'pn_9_9'] }], gone: ['pg_2'] }],
    ['a page nobody named', { pages: [{ id: 'pg_1' }] }],
    ['a page in both lists', { pages: [{ id: 'pg_1' }, { id: 'pg_2' }], gone: ['pg_2'] }]
  ])('refuses %s, and says the pages changed', (_what, op) => {
    expect(() => send(book(), op)).toThrow(/The pages changed since/);
  });

  it.each<[string, Record<string, unknown>]>([
    ['no pages', { pages: [] }],
    ['a page id that is not one', { pages: [{ id: '../x', panels: all, summary: '', layout: '' }], gone: ['pg_1', 'pg_2'] }],
    ['a size that is not one', { pages: [{ id: 'pg_1', panels: [{ id: 'pn_1_1', size: 'huge' }, ...all.slice(1)] }], gone: ['pg_2'] }],
    ['a frame showing a picture from elsewhere', { pages: [{ id: 'pg_1', panels: [{ id: 'pn_1_1', frame: { box: { x: 0, y: 0, w: 1, h: 1 }, src: { path: 'u/someone/p/x/img/a.webp' } } }, 'pn_1_2'] }, { id: 'pg_2' }] }],
    ['a format that is not one', { format: { kind: 'zine' }, pages: [{ id: 'pg_1' }, { id: 'pg_2' }] }],
    ['a drawing on a page that comes back', { pages: [{ id: 'pg_1' }, { id: 'pg_3', summary: 'x', layout: '', panels: ['pn_2_1', 'pn_2_2'], drawing: { status: 'ready', asset: { path: 'x.png' } } }], gone: ['pg_2'] }]
  ])('refuses %s', (_what, op) => {
    expect(() => send(book(), op)).toThrow();
  });

  it('only its words are read for the content rules, never its ids: a random id is nobody’s wording', () => {
    const op = { op: 'pages_flow', pages: [{ id: 'pg_1', panels: ['pn_1_1', { id: 'pn_1_2', size: 'wide' }], summary: 'Both beats.' }], gone: ['pg_2'] } as unknown as DocOp;
    expect(opTexts(op)).toEqual(expect.arrayContaining(['Both beats.']));
    expect(opTexts(op).filter((t) => /^p[gn]_/.test(t))).toEqual([]);
    // A panel written out still has its words read.
    expect(opTexts({ op: 'page_panels', id: 'pg_1', panels: [{ id: 'pn_1_1', n: 1, action: 'They run', lines: [] }] } as unknown as DocOp)).toContain('They run');
  });

  it('a page nobody has filled yet moves along with the others', () => {
    const doc = normalizeDoc({ ...plannedDoc(), pages: [page(1), { ...page(2), panels: [] }] });
    const ops = send(doc, { pages: [{ id: 'pg_1' }, { id: 'pg_2', layout: 'Row 1: one wide panel.', panels: [] }] });
    expect(applyOps(doc, ops).pages.map((p) => [p.layout, p.panels.length])).toEqual([['Row 1: two equal panels.', 2], ['Row 1: one wide panel.', 0]]);
  });

  it('somebody, or a scene, taken out of the comic since stays out, and the pages still go back', () => {
    const doc = book();
    const who = doc.cast[0].id;
    const ops = send(doc, { pages: [{ id: 'pg_1', continuity: { sceneId: 'sc_gone', cast: { c_gone: { state: 'soaked' }, [who]: null }, notes: ['Night.'], by: 'writer' } }, { id: 'pg_2' }] });
    expect(applyOps(doc, ops).pages[0].continuity).toMatchObject({ cast: { [who]: null }, notes: ['Night.'] });
    expect(JSON.stringify(ops)).not.toContain('gone');
  });

  it('a page put in Trash since is not made a second time', () => {
    const doc = applyOps(book(), [{ op: 'page_delete', id: 'pg_2', deletedAt: 3 } as DocOp]);
    expect(() => send(doc, { pages: [{ id: 'pg_1', panels: ['pn_1_1'] }, { id: 'pg_2', summary: 'x', layout: '', panels: ['pn_1_2'] }] })).toThrow(/already exists/);
  });
});
