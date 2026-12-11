// VIS-1 on the server (docs/features/direct.md): the checkable camera and light words, the USER-SET guard on Director
// commits and re-plans, the summary line, the panel op sanitizer and the redraw's parts. Synthetic fixtures only.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, normalizeDoc, pageSpecHash, type ComicDoc, type Panel } from '../../../../shared/comic/doc.js';
import { applyOps, type DocOp } from '../../../../shared/comic/ops.js';
import { partsOf } from '../../../../shared/comic/parts.js';
import { staleReasons } from '../../../../shared/comic/anchors.js';
import { SHOTS } from '../../../../shared/comic/direct/vocab.js';
import { historyV5Doc } from '../../../../shared/comic/history/__fixtures__/books.js';
import { SHOT_TEXT, compilePage } from '../prompts.js';
import { summarizeDocForDirector } from '../director.js';
import { normalizePlan } from '../writer.js';
import { StudioSession } from '../session.js';
import { fakeDocStore } from '../orchestrator.fakes.js';
import { coversPlan, fixPanelMeta } from '../actions/panelFix.js';
import { carryUserSet, respectUserSet, targetedPanelIds, userSetLine } from './userSet.js';

const v5 = (): ComicDoc => normalizeDoc(historyV5Doc());
const withPanel = (doc: ComicDoc, panelId: string, patch: Partial<Panel>): ComicDoc => applyOps(doc, [{ op: 'panel', pageId: 'pg_1', id: panelId, patch }]);

describe('the vocabulary speaks the prompt’s words', () => {
  it('every shot’s words are SHOT_TEXT, byte for byte', () => {
    for (const s of SHOTS) expect(s.words).toBe(SHOT_TEXT[s.id]);
    expect(Object.keys(SHOT_TEXT).sort()).toEqual(SHOTS.map((s) => s.id).sort());
  });
});

describe('panelBlock for a directed panel', () => {
  it('a panel without userSet compiles exactly as before (people alone adds nothing)', () => {
    const doc = v5();
    const plain = compilePage(doc, doc.pages[0]).prompt;
    const people = withPanel(doc, 'pg_1_p2', { userSet: { people: true } });
    expect(compilePage(people, people.pages[0]).prompt).toBe(plain);
    expect(plain).toContain('Camera: close-up (head and shoulders).');
  });

  it('a camera the person set is said in checkable words; a light they picked is its own line', () => {
    let doc = withPanel(v5(), 'pg_1_p2', { shot: 'close_up', angle: 'low angle', userSet: { camera: true } });
    doc = withPanel(doc, 'pg_1_p3', { mood: 'night', userSet: { mood: true } });
    const prompt = compilePage(doc, doc.pages[0]).prompt;
    expect(prompt).toContain('Camera: CLOSE-UP: head and shoulders fill the panel. FROM BELOW: the camera is below eye level, looking up.');
    expect(prompt).toContain('Light: NIGHT: dark sky, deep blue shadows, light only from lamps or windows.');
    // The mood leaves the detail line (it is not said twice); panel 1 is untouched.
    const p3 = prompt.slice(prompt.indexOf('PANEL 3 of 3'));
    expect(p3).not.toMatch(/Detail:[^\n]*night/);
    expect(prompt).toContain('Camera: establishing shot (the whole location).');
  });

  it('a mood in the writer’s own words keeps today’s detail line even when marked', () => {
    const doc = withPanel(v5(), 'pg_1_p3', { userSet: { mood: true } });
    const prompt = compilePage(doc, doc.pages[0]).prompt;
    expect(prompt).not.toContain('Light: ');
    expect(prompt).toContain('tense');
  });
});

describe('USER-SET', () => {
  const marked = (): ComicDoc => {
    let doc = withPanel(v5(), 'pg_1_p2', { shot: 'close_up', mood: 'night', userSet: { camera: true, mood: true } });
    doc = withPanel(doc, 'pg_1_p3', { direction: { cast: { ch_maya: { expression: 'laughing' } }, by: 'user' }, userSet: { people: true } });
    return doc;
  };

  it('targetedPanelIds reads the focus and "page N panel M" words', () => {
    const doc = marked();
    expect([...targetedPanelIds(doc, { text: 'make page 1 panel 2 wider' })]).toEqual(['pg_1_p2']);
    expect([...targetedPanelIds(doc, { text: 'panel 3 on page 1 should be at dusk' })]).toEqual(['pg_1_p3']);
    expect([...targetedPanelIds(doc, { text: 'change panel 2', focus: { pageId: 'pg_1' } })]).toEqual(['pg_1_p2']);
    expect([...targetedPanelIds(doc, { text: 'change panel 2' })]).toEqual([]); // six pages, no page in focus
    expect([...targetedPanelIds(doc, { focus: { pageId: 'pg_1', panelIds: ['pg_1_p3'] } })]).toEqual(['pg_1_p3']);
    expect([...targetedPanelIds(doc, { focus: { pageId: 'pg_1', panelN: 1 } })]).toEqual(['pg_1_p1']);
    expect([...targetedPanelIds(doc, null)]).toEqual([]);
    // VIS-5: "panel 2" with ONE page named in the same words is that page's panel (the Director's direct_panel reads
    // this same function, so the two never disagree); two pages named, or a page the book lacks, name no bare panel.
    expect([...targetedPanelIds(doc, { text: 'On page 1, make panel 2 a close-up' })]).toEqual(['pg_1_p2']);
    expect([...targetedPanelIds(doc, { text: 'On page 1, make panel 2 a close-up', focus: { pageId: 'pg_2' } })]).toEqual(['pg_1_p2']);
    const two = targetedPanelIds(doc, { text: 'make panel 2 on page 1 and panel 3 on page 2 close-ups' });
    expect(two.has('pg_1_p2')).toBe(true);
    expect(two.has('pg_2_p2')).toBe(false);
    expect(two.has('pg_1_p3')).toBe(false);
    expect([...targetedPanelIds(doc, { text: 'make panel 2 like page 1 and page 2' })]).toEqual([]);
    expect([...targetedPanelIds(doc, { text: 'On page 99, make panel 2 a close-up', focus: { pageId: 'pg_1' } })]).toEqual([]);
  });

  it('an untargeted Director op keeps the person’s fields and drops what is left empty; a targeted one may change them', () => {
    const doc = marked();
    const ops: DocOp[] = [
      { op: 'panel', pageId: 'pg_1', id: 'pg_1_p2', patch: { shot: 'wide', action: 'Maya leaps' } },
      { op: 'panel', pageId: 'pg_1', id: 'pg_1_p2', patch: { mood: 'sunny' } },
      { op: 'panel', pageId: 'pg_1', id: 'pg_1_p3', patch: { castIds: ['ch_arjun'], direction: { cast: { ch_arjun: { expression: 'grim' } }, light: 'cold', by: 'writer' } } },
      { op: 'panel', pageId: 'pg_1', id: 'pg_1_p1', patch: { shot: 'wide' } }
    ];
    const { ops: kept, kept: n } = respectUserSet(ops, doc, { text: 'make it rain' });
    expect(n).toBe(3);
    expect(kept).toEqual([
      { op: 'panel', pageId: 'pg_1', id: 'pg_1_p2', patch: { action: 'Maya leaps' } },
      { op: 'panel', pageId: 'pg_1', id: 'pg_1_p3', patch: { direction: { cast: { ch_maya: { expression: 'laughing' } }, light: 'cold', by: 'writer' } } },
      { op: 'panel', pageId: 'pg_1', id: 'pg_1_p1', patch: { shot: 'wide' } }
    ]);
    const targeted = respectUserSet(ops, doc, { text: 'on page 1 panel 2 make it wide and sunny' });
    expect(targeted.ops.slice(0, 2)).toEqual(ops.slice(0, 2));
    // A book nobody directed passes through untouched (the same array).
    const plain = v5();
    expect(respectUserSet(ops, plain, null).ops).toBe(ops);
  });

  it('page_panels ops get the person’s fields back on untargeted panels', () => {
    const doc = marked();
    const replaced = doc.pages[0].panels.map((p) => ({ ...p, shot: 'wide' as const, mood: undefined, userSet: undefined }));
    const { ops, kept } = respectUserSet([{ op: 'page_panels', id: 'pg_1', panels: replaced }], doc, { text: '' });
    expect(kept).toBe(1);
    const panels = (ops[0] as Extract<DocOp, { op: 'page_panels' }>).panels;
    expect(panels[1]).toMatchObject({ shot: 'close_up', mood: 'night', userSet: { camera: true, mood: true } });
    expect(panels[0].shot).toBe('wide');
  });

  it('a Director commit keeps the picks; a person’s own commit is never filtered', () => {
    const session = new StudioSession({ projectId: 'p_vis', userId: 'u_vis', doc: marked(), store: fakeDocStore() });
    session.directing = { text: 'make it brighter' };
    session.commit([{ op: 'panel', pageId: 'pg_1', id: 'pg_1_p2', patch: { shot: 'wide' } }], { origin: 'director' });
    expect(session.doc.pages[0].panels[1].shot).toBe('close_up');
    session.directing = { text: 'page 1 panel 2 wide please' };
    session.commit([{ op: 'panel', pageId: 'pg_1', id: 'pg_1_p2', patch: { shot: 'wide' } }], { origin: 'director' });
    expect(session.doc.pages[0].panels[1].shot).toBe('wide');
    session.directing = { text: 'anything' };
    session.commit([{ op: 'panel', pageId: 'pg_1', id: 'pg_1_p2', patch: { shot: 'insert' } }], { origin: 'user' });
    expect(session.doc.pages[0].panels[1].shot).toBe('insert');
  });

  it('carryUserSet moves only the marked parts onto a re-planned panel', () => {
    const doc = marked();
    const old = doc.pages[0].panels[1];
    const next: Panel = { id: 'pn_new', n: 2, size: 'large', shot: 'wide', action: 'New beat', castIds: ['ch_arjun'], mood: 'calm', lines: [] };
    expect(carryUserSet(old, next)).toEqual({ ...next, shot: 'close_up', mood: 'night', userSet: { camera: true, mood: true } });
    const people = doc.pages[0].panels[2];
    expect(carryUserSet(people, next)).toMatchObject({ castIds: people.castIds, direction: { cast: { ch_maya: { expression: 'laughing' } } }, shot: 'wide' });
  });

  it('the writer’s re-plan carries the picks to the same-numbered panel, except on a panel the turn names', () => {
    const base = createEmptyDoc('doc_vis', 'Saffron Run', 1);
    base.format.pageCount = 1;
    base.cast = [{ id: 'ch_maya', name: 'Maya', tier: 'lead', look: { summary: 'Courier' }, refs: [], sheet: emptyRender() }];
    const panel = (n: number, shot: string) => ({ n, size: 'medium', shot, angle: '', action: `Beat ${n}`, castIds: ['ch_maya'], placeId: '', mood: '', lines: [] });
    const first = normalizePlan({ pages: [{ n: 1, summary: 'One', layout: '', turnHook: '', panels: [panel(1, 'medium'), panel(2, 'medium')] }], newCast: [] }, { doc: base, targets: null, pageCount: 1 });
    const doc: ComicDoc = { ...base, pages: first.value!.pages };
    const directed = applyOps(doc, [{ op: 'panel', pageId: doc.pages[0].id, id: doc.pages[0].panels[1].id, patch: { shot: 'extreme_close_up', userSet: { camera: true } } }]);
    const rewrite = { pages: [{ n: 1, summary: 'One again', layout: '', turnHook: '', panels: [panel(1, 'wide'), panel(2, 'wide')] }], newCast: [] };
    const kept = normalizePlan(rewrite, { doc: directed, targets: [directed.pages[0]], pageCount: 1 }).value!.pages[0];
    expect(kept.panels.map((p) => p.shot)).toEqual(['wide', 'extreme_close_up']);
    expect(kept.panels[1].userSet).toEqual({ camera: true });
    const named = normalizePlan(rewrite, { doc: directed, targets: [directed.pages[0]], pageCount: 1, userSetTargets: new Set([directed.pages[0].panels[1].id]) }).value!.pages[0];
    expect(named.panels.map((p) => p.shot)).toEqual(['wide', 'wide']);
  });

  it('the Director summary names the picks in one line, and says nothing when there are none', () => {
    const doc = marked();
    expect(userSetLine(doc)).toBe('USER-SET (the person chose these in the Panel sheet; keep them unless they name that panel): p1 panel 2 camera, mood; p1 panel 3 people');
    expect(summarizeDocForDirector(doc)).toContain(userSetLine(doc));
    expect(userSetLine(v5())).toBe('');
    expect(summarizeDocForDirector(v5())).not.toContain('USER-SET');
  });
});

describe('a one-panel redraw and what it makes current', () => {
  const drawn = (): ComicDoc => {
    const doc = v5();
    const page = doc.pages[0];
    page.render = { ...page.render, parts: partsOf(doc, page), specHash: pageSpecHash(doc, page) };
    return doc;
  };

  it('only a redraw with picks drew the plan; a quick fix keeps the panel’s reasons', () => {
    expect(coversPlan({ mode: 'redraw', picks: ['shot:close_up'] })).toBe(true);
    expect(coversPlan({ mode: 'redraw', picks: ['junk'] })).toBe(false);
    expect(coversPlan({ mode: 'redraw' })).toBe(false);
    expect(coversPlan({ mode: 'fix', picks: ['shot:close_up'] })).toBe(false);
    const doc = withPanel(withPanel(drawn(), 'pg_1_p2', { shot: 'extreme_close_up', userSet: { camera: true } }), 'pg_1_p3', { mood: 'storm' });
    const page = doc.pages[0];
    const redraw = fixPanelMeta(doc, { type: 'fix_panel', pageId: 'pg_1', panelId: 'pg_1_p2', mode: 'redraw', picks: ['shot:extreme_close_up'] });
    expect(staleReasons(doc, page, { parts: redraw.parts }).map((r) => r.text)).toEqual(['Panel 3: the mood']);
    expect(redraw.specHash).toBe(page.render.specHash);
    const hands = fixPanelMeta(doc, { type: 'fix_panel', pageId: 'pg_1', panelId: 'pg_1_p2', mode: 'fix', instruction: 'Fix the hands' });
    expect(staleReasons(doc, page, { parts: hands.parts }).map((r) => r.text)).toEqual(['Panel 2: the shot', 'Panel 3: the mood']);
    // Panel 3 alone was the last change: its redraw makes the page current (today's spec hash).
    const only3 = withPanel(drawn(), 'pg_1_p3', { mood: 'storm', userSet: { mood: true } });
    const done = fixPanelMeta(only3, { type: 'fix_panel', pageId: 'pg_1', panelId: 'pg_1_p3', mode: 'redraw', picks: ['mood:storm'] });
    expect(done.specHash).toBe(pageSpecHash(only3, only3.pages[0]));
  });
});

describe('the panel op sanitizer', () => {
  it('keeps the three userSet keys (true only), and null clears', async () => {
    const { sanitizePatchOps } = await import('../jobs.js');
    const doc = v5();
    const [op] = sanitizePatchOps(doc, [{ op: 'panel', pageId: 'pg_1', id: 'pg_1_p2', patch: { userSet: { camera: true, mood: 'yes', evil: true } } }]);
    expect(op).toEqual({ op: 'panel', pageId: 'pg_1', id: 'pg_1_p2', patch: { userSet: { camera: true } } });
    const [cleared] = sanitizePatchOps(doc, [{ op: 'panel', pageId: 'pg_1', id: 'pg_1_p2', patch: { userSet: null } }]);
    expect(cleared).toEqual({ op: 'panel', pageId: 'pg_1', id: 'pg_1_p2', patch: { userSet: undefined } });
    const after = applyOps(withPanel(doc, 'pg_1_p2', { userSet: { camera: true } }), [cleared]);
    expect('userSet' in after.pages[0].panels[1]).toBe(false);
  });
});
