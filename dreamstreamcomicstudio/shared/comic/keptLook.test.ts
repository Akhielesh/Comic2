// "Page 1 in 4 looks": what makes a look's picture that page (pageSigOf), whether a page is a look's own picture, and
// whether a set of looks still waits for the person (docs/features/comic-studio-v4.md § Choosing a look).
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, normalizeDoc, type ComicDoc, type Msg, type Page, type RenderState, type StyleOption } from './doc.js';
import { applyOps } from './ops.js';
import { chosenLookId, isKeptLook, lookChoiceOpen, lookRetries, looksWaiting, newestLooks, pageSigOf } from './keptLook.js';

const drawn = (path: string): RenderState => ({ ...emptyRender(), status: 'ready', asset: { path, source: 'generated', at: 1 } });
const look = (id: string, patch: Partial<StyleOption> = {}): StyleOption => ({ id, name: `Look ${id}`, spec: `spec ${id}`, render: drawn(`${id}.webp`), ...patch });

const tinyDoc = (): ComicDoc => {
  const doc = createEmptyDoc('p', 'The Kite Shop', 1);
  doc.cast = [{ id: 'c_ravi', name: 'Ravi', tier: 'lead', look: { summary: 'A boy with a paper kite' }, refs: [], sheet: emptyRender() }];
  doc.places = [{ id: 'pl_roof', name: 'Roof', look: 'A flat roof at dusk', refs: [], sheet: emptyRender() }];
  const page = (n: number): Page => ({
    id: `pg_${n}`,
    n,
    summary: '',
    layout: 'Two rows.',
    panels: [
      { id: `pn_${n}_1`, n: 1, size: 'wide', shot: 'wide', action: `Ravi runs on the roof ${n}`, castIds: ['c_ravi'], placeId: 'pl_roof', lines: [{ id: `ln_${n}`, kind: 'speech', speakerId: 'c_ravi', text: 'Up!' }] }
    ],
    render: emptyRender(),
    balloons: []
  });
  doc.pages = [page(1), page(2)];
  doc.planStatus = 'draft';
  return doc;
};
const sig = (doc: ComicDoc, n = 1) => pageSigOf(doc, doc.pages[n - 1]);
const edit = (fn: (d: ComicDoc) => void): ComicDoc => {
  const d = structuredClone(tinyDoc());
  fn(d);
  return d;
};

describe('pageSigOf', () => {
  const base = sig(tinyDoc());

  it('stays the same while only the look, its colours or the characters’ pictures change', () => {
    expect(sig(edit((d) => (d.style = { ...d.style, name: 'Noir ink', spec: 'Heavy blacks', status: 'locked' })))).toBe(base);
    expect(sig(edit((d) => (d.format.colorMode = 'bw')))).toBe(base);
    expect(sig(edit((d) => (d.cast[0].sheet = drawn('ravi.webp'))))).toBe(base);
    expect(sig(edit((d) => (d.pages[1].panels[0].action = 'Another page changed')))).toBe(base);
  });

  it('changes with the panels, who is on the page and how they are described, the place, the shape and the lettering', () => {
    const changed = [
      edit((d) => (d.pages[0].panels[0].action = 'Ravi sits down')),
      edit((d) => (d.pages[0].panels[0].shot = 'close_up')),
      edit((d) => (d.pages[0].layout = 'Three rows.')),
      edit((d) => (d.pages[0].panels[0].castIds = [])),
      edit((d) => (d.cast[0].look = { summary: 'A boy in a yellow raincoat' })),
      edit((d) => (d.places[0].look = 'A roof in the rain')),
      edit((d) => (d.format.pageAspect = '1:1')),
      edit((d) => (d.format.lettering = d.format.lettering === 'in_art' ? 'overlay' : 'in_art')),
      edit((d) => d.pages[0].panels[0].lines.push({ id: 'x', kind: 'caption', text: 'Later' }))
    ].map((d) => sig(d));
    expect(changed.every((s) => s !== base)).toBe(true);
    expect(new Set(changed).size).toBe(changed.length);
  });

  it('a corrected word matters only when words are drawn into the art', () => {
    const say = (lettering: ComicDoc['format']['lettering'], text: string) =>
      sig(edit((d) => {
        d.format.lettering = lettering;
        d.pages[0].panels[0].lines[0].text = text;
      }));
    expect(say('overlay', 'Up!')).toBe(say('overlay', 'Higher!'));
    expect(say('in_art', 'Up!')).not.toBe(say('in_art', 'Higher!'));
  });
});

describe('isKeptLook', () => {
  it('only while the page still shows the look’s own picture', () => {
    const doc = tinyDoc();
    doc.style.options = [look('a', { pageId: 'pg_1' }), look('b')];
    expect(isKeptLook(doc, doc.pages[0])).toBe(false);
    doc.pages[0].render = drawn('a.webp');
    expect(isKeptLook(doc, doc.pages[0])).toBe(true);
    doc.pages[0].render = drawn('redrawn.webp');
    expect(isKeptLook(doc, doc.pages[0])).toBe(false);
    // A small sample is never a page, and a look of page 1 is never page 2.
    doc.pages[1].render = drawn('b.webp');
    expect(isKeptLook(doc, doc.pages[1])).toBe(false);
    doc.pages[1].render = drawn('a.webp');
    expect(isKeptLook(doc, doc.pages[1])).toBe(false);
    // The looks may be cleared later: the look picture still says it.
    doc.style.board = { path: 'a.webp', source: 'generated', at: 1 };
    doc.style.options = [];
    doc.pages[0].render = drawn('a.webp');
    expect(isKeptLook(doc, doc.pages[0])).toBe(true);
  });
});

describe('looks waiting for a choice', () => {
  const user = (id: string): Msg => ({ id, role: 'user', text: 'hello', at: 1 });
  const card = (id: string): Msg => ({ id, role: 'assistant', text: '', at: 1, cards: [{ type: 'style_choice', id: `card-${id}` }] });

  it('new looks wait until one is chosen; an older comic waits only while it has no look at all', () => {
    const doc = tinyDoc();
    expect(looksWaiting(doc)).toBe(false);
    doc.style.options = [look('a'), look('b')];
    expect(looksWaiting(doc)).toBe(true);
    doc.style.spec = 'A look it already has';
    expect(looksWaiting(doc)).toBe(false);
    doc.style.chosen = false;
    expect(looksWaiting(doc)).toBe(true);
    doc.style.chosen = true;
    expect(looksWaiting(doc)).toBe(false);
    // Every picture failed: there is nothing to choose from.
    doc.style.chosen = false;
    doc.style.options = [look('a', { render: { ...emptyRender(), status: 'failed', error: 'busy' } })];
    expect(looksWaiting(doc)).toBe(false);
  });

  it('what was chosen, and the page each look shows, survive saving and opening again; an older comic gains neither', () => {
    const doc = tinyDoc();
    const saved = applyOps(doc, [
      { op: 'style_option', id: 'o1', patch: { name: 'Noir ink', spec: 'Heavy blacks', pageId: 'pg_1', pageSig: sig(doc) } },
      { op: 'style', patch: { chosen: false } }
    ]);
    const opened = normalizeDoc(JSON.parse(JSON.stringify(saved)));
    expect(opened.style.options[0]).toMatchObject({ id: 'o1', pageId: 'pg_1', pageSig: sig(doc) });
    expect(opened.style.chosen).toBe(false);
    expect('chosen' in normalizeDoc(JSON.parse(JSON.stringify(doc))).style).toBe(false);
  });

  it('the next message closes the choice, so nothing waits on it for ever', () => {
    const doc = tinyDoc();
    doc.style = { ...doc.style, chosen: false, options: [look('a'), look('b')] };
    doc.conversation = [user('u1'), card('m1')];
    expect(lookChoiceOpen(doc)).toBe(true);
    doc.conversation = [user('u1'), card('m1'), { id: 'm2', role: 'assistant', text: 'Saved.', at: 2 }];
    expect(lookChoiceOpen(doc)).toBe(true);
    doc.conversation = [...doc.conversation, user('u2')];
    expect(lookChoiceOpen(doc)).toBe(false);
    // Still drawing: open whatever was said meanwhile.
    doc.style.options[1].render = { ...emptyRender(), status: 'rendering' };
    expect(lookChoiceOpen(doc)).toBe(true);
  });

  it('chosenLookId finds the look in use by its picture, else by its name and words', () => {
    const doc = tinyDoc();
    doc.style = { ...doc.style, status: 'locked', name: 'Look b', spec: 'spec b', options: [look('a'), look('b')] };
    expect(chosenLookId(doc)).toBe('b');
    doc.style.board = { path: 'a.webp', source: 'generated', at: 1 };
    expect(chosenLookId(doc)).toBe('a');
    doc.style.status = 'drafted';
    expect(chosenLookId(doc)).toBeNull();
  });

  it('the newest set is the one asked for last: a page’s looks and small samples never mix', () => {
    const doc = tinyDoc();
    doc.style.options = [look('a'), look('b'), look('c', { pageId: 'pg_1' }), look('d', { pageId: 'pg_1' })];
    expect(newestLooks(doc).map((o) => o.id)).toEqual(['c', 'd']);
    doc.style.options = [];
    expect(newestLooks(doc)).toEqual([]);
  });

  it('a retry sends each look as what it was: a page’s look for that page, a sample as a sample', () => {
    expect(lookRetries([look('a'), look('c', { pageId: 'pg_1' }), look('d', { pageId: 'pg_1' })])).toEqual([
      { kind: 'style_option', count: 1, action: { type: 'render_style_options', directions: [{ name: 'Look a', spec: 'spec a' }] } },
      {
        kind: 'page',
        count: 2,
        action: { type: 'render_style_options', pageId: 'pg_1', directions: [{ name: 'Look c', spec: 'spec c' }, { name: 'Look d', spec: 'spec d' }] }
      }
    ]);
  });
});
