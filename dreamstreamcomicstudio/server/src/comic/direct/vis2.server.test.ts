// VIS-2 on the server: a directed take is stamped for its Change card, and the free actions the person starts carry
// their Undo on the ops event (synthetic comic only; no model call).

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, pageSpecHash, type ComicDoc, type Page } from '../../../../shared/comic/doc.js';
import { applyOps } from '../../../../shared/comic/ops.js';
import { partsOf } from '../../../../shared/comic/parts.js';
import { directEdit } from '../../../../shared/comic/direct/ops.js';
import { fixPanelMeta } from '../actions/panelFix.js';
// Loaded with the file (a cold import inside the test could eat its timeout on a busy machine).
import { sanitizePatchOps } from '../jobs.js';

const drawn = (): ComicDoc => {
  const doc = createEmptyDoc('proj_vis2', 'VIS-2', 1_700_000_000_000);
  doc.cast = [{ id: 'c_a', name: 'Ada', tier: 'lead', look: { summary: 'Ada.' }, refs: [], sheet: emptyRender() }];
  const boxes = [{ x: 0.01, y: 0.01, w: 0.48, h: 0.98 }, { x: 0.51, y: 0.01, w: 0.48, h: 0.98 }];
  const page: Page = {
    id: 'pg_1', n: 1, summary: 'A page.', layout: 'Two panels side by side.',
    panels: [0, 1].map((i) => ({ id: `pn_${i + 1}`, n: i + 1, size: 'medium' as const, shot: 'medium' as const, action: 'A moment.', castIds: ['c_a'], lines: [] })),
    render: emptyRender(), balloons: []
  };
  page.render = { ...emptyRender(), status: 'ready', asset: { path: 'p/1.png', source: 'generated', at: 1, w: 600, h: 900 }, cuts: { status: 'ok', by: 'user', at: 1, cuts: page.panels.map((p, i) => ({ panelId: p.id, drawn: i + 1, box: boxes[i], conf: 1 })) } };
  doc.pages = [page];
  page.render = { ...page.render, parts: partsOf(doc, page), specHash: pageSpecHash(doc, page) };
  return doc;
};

describe('fixPanelMeta change stamp (VIS-2)', () => {
  it('a redraw that drew the picks is a directed take; a repair is not', () => {
    const edit = directEdit(drawn(), { pageId: 'pg_1', panelId: 'pn_2' }, { kind: 'shot', shot: 'close_up' });
    if (edit.ok === false) throw new Error(edit.reason);
    const doc = applyOps(drawn(), edit.ops);
    const directed = fixPanelMeta(doc, { type: 'fix_panel', pageId: 'pg_1', panelId: 'pn_2', mode: 'redraw', instruction: 'x', picks: ['shot:close_up', 'nonsense'] });
    expect(directed.change).toEqual({ kind: 'direct', panelIds: ['pn_2'], picks: ['shot:close_up'] });
    const repair = fixPanelMeta(doc, { type: 'fix_panel', pageId: 'pg_1', panelId: 'pn_2', mode: 'fix', instruction: 'Fix the hands' });
    expect(repair.change).toBeUndefined();
  });
});

describe('the light filter passes the client patch sanitizer (VIS-2)', () => {
  it('a Mood pick on a drawn panel, its Undo and Keep the old drawing are all accepted as sent', () => {
    const doc = drawn();
    const edit = directEdit(doc, { pageId: 'pg_1', panelId: 'pn_2' }, { kind: 'mood', mood: 'night' });
    if (edit.ok === false) throw new Error(edit.reason);
    expect(edit.ops.some((op) => op.op === 'layer')).toBe(true);
    const sent = sanitizePatchOps(doc, edit.ops);
    expect(sent).toHaveLength(edit.ops.length);
    const lit = applyOps(doc, sent);
    expect(lit.pages[0].layers?.[0]).toMatchObject({ kind: 'shape', name: 'Light: Night', clip: 'pn_2', blend: 'multiply' });
    const back = sanitizePatchOps(lit, edit.undo);
    expect(applyOps(lit, back).pages[0].layers ?? []).toEqual([]);
  });
});
