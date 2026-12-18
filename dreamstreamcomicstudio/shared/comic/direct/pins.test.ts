// VIS-3 (Point and say): pins on a page, the change grammar, the router's golden and the tray's pinned spots
// (synthetic comic only).

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, normalizeDoc, normalizePagePins, pageSpecHash, PIN_LIMITS, type Character, type ComicDoc, type GuideRef, type Page, type PagePin } from '../doc';
import { applyOps, type DocOp } from '../ops';
import { partsOf } from '../parts';
import { estimateDocJobs } from '../plan';
import { panelFixJobs } from '../panelFix';
import { inverseOps } from '../undo';
import { directEdit } from './ops';
import {
  addPinOps,
  guidesForPins,
  keepPinHereOps,
  newPin,
  pinOnDrawing,
  rebasePinOps,
  orphanGuides,
  PIN_FULL,
  pinBox,
  pinIdsOn,
  pinLabel,
  pinsLandedOps,
  pinsRegion,
  removePinOps,
  spotInstruction,
  spotLines,
  spotsOf,
  updatePinOps
} from './pins';
import { parseChange } from './grammar';
import { routeChange, type RouteKind } from './route';
import { pinSuggestions } from './suggest';
import { itemAction, itemWhy, pinEditUsd, redrawTray } from './tray';
import { trayMayShow } from './trayGate';
import { hasDrawing, quantizePoint, simplify, strokesBox, tidyStroke } from './sketch/strokes';

const person = (id: string, name: string): Character => ({ id, name, tier: 'lead', look: { summary: `${name}, a test person.` }, refs: [], sheet: emptyRender() });
const BOX = (i: number) => ({ x: (i % 2) * 0.5 + 0.01, y: Math.floor(i / 2) * 0.5 + 0.01, w: 0.48, h: 0.48 });

/** One page of four panels with checked edges; drawn and current, or not drawn yet. */
const docOf = (drawn = true): ComicDoc => {
  const doc = createEmptyDoc('proj_pins_test', 'Pins Test', 1_700_000_000_000);
  doc.cast = [person('c_a', 'Ada')];
  const page: Page = {
    id: 'pg_1',
    n: 1,
    summary: 'A test page.',
    layout: 'Two rows of two panels.',
    panels: [0, 1, 2, 3].map((i) => ({ id: `pn_${i + 1}`, n: i + 1, size: 'medium', shot: 'medium', action: `Moment ${i + 1}.`, castIds: ['c_a'], lines: [] })),
    render: emptyRender(),
    balloons: []
  };
  if (drawn) {
    page.render = {
      ...emptyRender(),
      status: 'ready',
      asset: { path: 'test/page-1.png', source: 'generated', at: 1, w: 600, h: 900 },
      cuts: { status: 'ok', by: 'user', at: 1, cuts: page.panels.map((p, i) => ({ panelId: p.id, drawn: i + 1, box: BOX(i), conf: 1 })) },
      qc: { score: 1, issues: [], checkedAt: 1, panelBoxes: page.panels.map((_, i) => BOX(i)), heads: [{ panel: 1, characterId: 'c_a', head: { x: 0.25, y: 0.2 } }] }
    };
  }
  doc.pages = [page];
  if (drawn) page.render = { ...page.render, parts: partsOf(doc, page), specHash: pageSpecHash(doc, page) };
  return doc;
};

const pageOf = (doc: ComicDoc) => doc.pages[0];
const withPins = (doc: ComicDoc, pins: PagePin[], guides?: GuideRef[]): ComicDoc => ({
  ...doc,
  pages: doc.pages.map((p, i) => (i === 0 ? { ...p, pins, ...(guides ? { guides } : {}) } : p))
});
const pin = (id: string, x: number, y: number, text: string, panelId?: string, extra: Partial<PagePin> = {}): PagePin => ({ id, x, y, text, ...(panelId ? { panelId } : {}), at: 1, ...extra });
const guide = (path: string, panelId?: string): GuideRef => ({ path, source: 'upload', at: 1, guide: 'object', ...(panelId ? { panelId } : {}) });

describe('pins on a page (data)', () => {
  it('normalizes: at most three, ids once, centres clamped, radius bounded, words on one line ≤ 140, a gone panel forgotten', () => {
    const raw = [
      { id: 'a', x: -1, y: 2, r: 9, text: 'make\nthe hat\tred', panelId: 'pn_1', at: 5 },
      { id: 'a', x: 0.5, y: 0.5, text: 'twice' },
      { id: 'bad id!', x: 0.5, y: 0.5, text: 'no' },
      { id: 'b', x: 0.5, y: 0.5, r: 0.0001, text: 'x'.repeat(300), panelId: 'gone' },
      { id: 'c', x: 0.1, y: 0.1, text: '' },
      { id: 'd', x: 0.2, y: 0.2, text: 'fourth' }
    ];
    const out = normalizePagePins(raw, ['pn_1'])!;
    expect(out.map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(out[0]).toEqual({ id: 'a', x: 0, y: 1, r: PIN_LIMITS.maxR, text: 'make the hat red', panelId: 'pn_1', at: 5 });
    expect(out[1].r).toBe(PIN_LIMITS.minR);
    expect(out[1].text).toHaveLength(PIN_LIMITS.text);
    expect(out[1].panelId).toBeUndefined();
    expect(normalizePagePins([], ['pn_1'])).toBeUndefined();
    expect(normalizePagePins('nope')).toBeUndefined();
  });

  it('a doc without pins normalizes exactly as before (no keys appear)', () => {
    const doc = docOf();
    const normalized = normalizeDoc(JSON.parse(JSON.stringify(doc)));
    expect('pins' in normalized.pages[0]).toBe(false);
    expect('guides' in normalized.pages[0]).toBe(false);
    expect(pageSpecHash(normalized, normalized.pages[0])).toBe(pageSpecHash(doc, doc.pages[0]));
  });

  it('pins never change the page spec hash or its parts (never hashed)', () => {
    const doc = docOf();
    const pinned = withPins(doc, [pin('p1', 0.25, 0.25, 'make the hat red', 'pn_1')], [guide('u/x/p/y/ref/g.webp', 'pn_1')]);
    expect(pageSpecHash(pinned, pageOf(pinned))).toBe(pageSpecHash(doc, pageOf(doc)));
    expect(partsOf(pinned, pageOf(pinned))).toEqual(partsOf(doc, pageOf(doc)));
  });

  it('add, update and remove are one page op each, with an exact Undo; the fourth pin is refused in words', () => {
    let doc = docOf();
    const ops: DocOp[][] = [];
    for (const [x, y] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75]]) {
      const p = newPin(doc, pageOf(doc), x, y, { now: 7 });
      const r = addPinOps(pageOf(doc), p);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      ops.push(r.ops);
      doc = applyOps(doc, r.ops);
    }
    expect(pageOf(doc).pins!.map((p) => p.panelId)).toEqual(['pn_1', 'pn_2', 'pn_3']);
    const fourth = addPinOps(pageOf(doc), newPin(doc, pageOf(doc), 0.75, 0.75));
    expect(fourth).toEqual({ ok: false, reason: PIN_FULL });
    const first = pageOf(doc).pins![0];
    const said = updatePinOps(pageOf(doc), first.id, { text: '  make the hat   red ' });
    expect(said.ok).toBe(true);
    if (!said.ok) return;
    const before = doc;
    const inverse = inverseOps(doc, said.ops);
    doc = applyOps(doc, said.ops);
    expect(pageOf(doc).pins![0].text).toBe('make the hat red');
    expect(applyOps(doc, inverse).pages).toEqual(before.pages);
    const gone = removePinOps(pageOf(doc), pageOf(doc).pins!.map((p) => p.id));
    expect(gone.ok).toBe(true);
    if (!gone.ok) return;
    const cleared = applyOps(doc, gone.ops);
    expect('pins' in pageOf(cleared)).toBe(false);
  });

  it('a gutter pin has no panel; a pin dropped in a panel names it', () => {
    const doc = docOf();
    expect(newPin(doc, pageOf(doc), 0.25, 0.25).panelId).toBe('pn_1');
    expect(newPin(doc, pageOf(doc), 0.5, 0.5).panelId).toBeUndefined();
  });

  it('labels read "Pin 1, panel 2: …" for a screen reader', () => {
    const doc = withPins(docOf(), [pin('p1', 0.75, 0.25, 'make the hat red', 'pn_2'), pin('p2', 0.5, 0.5, '')]);
    expect(pinLabel(pageOf(doc), pageOf(doc).pins![0])).toBe('Pin 1, panel 2: make the hat red');
    expect(pinLabel(pageOf(doc), pageOf(doc).pins![1])).toBe('Pin 2: nothing said yet');
  });

  it('spots keep their page numbers; lines and the instruction say what changes at each; only pins with words count', () => {
    const doc = withPins(docOf(), [pin('p1', 0.25, 0.25, 'make the hat red.', 'pn_1'), pin('p2', 0.5, 0.5, ''), pin('p3', 0.75, 0.75, 'add a kite', 'pn_4')]);
    const page = pageOf(doc);
    expect(spotsOf(page, ['p3'])).toEqual([{ n: 3, x: 0.75, y: 0.75, r: PIN_LIMITS.defaultR }]);
    expect(spotLines(page, ['p1', 'p2', 'p3'])).toEqual(['Spot 1 (panel 1): make the hat red.', 'Spot 3 (panel 4): add a kite.']);
    expect(spotInstruction(page, ['p1'])).toBe('Change only the numbered spot: Spot 1 (panel 1): make the hat red. Keep everything else exactly as drawn.');
    expect(pinIdsOn(page, ['p1', 'p2', 'zz', 'p1', 3])).toEqual(['p1']);
  });

  it('circles stay round on a portrait page, and a fix area stays inside its panel', () => {
    const box = pinBox({ x: 0.5, y: 0.5, r: 0.1 }, 600 / 900);
    expect(box.h).toBeCloseTo(0.2, 4);
    expect(box.w).toBeCloseTo(0.3, 4);
    const doc = withPins(docOf(), [pin('p1', 0.45, 0.45, 'fix it', 'pn_1')]);
    const region = pinsRegion(pageOf(doc), ['p1'], BOX(0))!;
    expect(region.x + region.w).toBeLessThanOrEqual(BOX(0).x + BOX(0).w + 1e-9);
    expect(region.y + region.h).toBeLessThanOrEqual(BOX(0).y + BOX(0).h + 1e-9);
    expect(pinsRegion(pageOf(doc), ['nope'])).toBeNull();
  });

  it('when a fix lands its pins go; their doodles wait for the take’s Undo, and older doodles no pin points at go', () => {
    const doc = withPins(
      docOf(),
      [pin('p1', 0.25, 0.25, 'add a kite', 'pn_1', { guide: 'g1' }), pin('p2', 0.75, 0.75, 'add a dog', 'pn_4', { guide: 'g2' })],
      [guide('g1', 'pn_1'), guide('g2', 'pn_4'), guide('g3', 'pn_2')]
    );
    expect(orphanGuides(pageOf(doc)).map((g) => g.path)).toEqual(['g3']);
    const ops = pinsLandedOps(pageOf(doc), ['p1']);
    // The pins first: the one op a client can replay (the take's Undo brings pin 1 back with its doodle).
    expect(ops[0]).toMatchObject({ op: 'page', id: 'pg_1' });
    const after = applyOps(doc, ops);
    expect(pageOf(after).pins!.map((p) => p.id)).toEqual(['p2']);
    expect(pageOf(after).guides!.map((g) => g.path)).toEqual(['g1', 'g2']);
    expect(orphanGuides(pageOf(after)).map((g) => g.path)).toEqual(['g1']);
    // The next landing clears what the last one kept.
    const all = applyOps(after, pinsLandedOps(pageOf(after), ['p2']));
    expect('pins' in pageOf(all)).toBe(false);
    expect(pageOf(all).guides!.map((g) => g.path)).toEqual(['g2']);
    expect(pinsLandedOps(pageOf(doc), [])).toEqual([]);
  });

  it('doodles ride only for pins with words whose doodle passed the content screen', () => {
    const doc = withPins(
      docOf(),
      [pin('p1', 0.25, 0.25, 'add a kite', 'pn_1', { guide: 'g1' }), pin('p2', 0.75, 0.75, '', 'pn_4', { guide: 'g2' }), pin('p3', 0.75, 0.25, 'a bird', 'pn_2', { guide: 'g3' })],
      [guide('g1', 'pn_1'), guide('g2', 'pn_4'), { ...guide('g3', 'pn_2'), safety: { assessed: 'X', at: 1 } as never }]
    );
    expect(guidesForPins(pageOf(doc), ['p1', 'p2', 'p3'])).toEqual([{ path: 'g1', spot: 1 }]);
  });
});

describe('what a pin offers', () => {
  it('a person under the pin: New face, New clothes, Take away; the background: Add, Colour, Take away; kids: four big ones', () => {
    const page = pageOf(docOf());
    expect(pinSuggestions(page, { x: 0.25, y: 0.21, panelId: 'pn_1' }).map((c) => c.label)).toEqual(['New face', 'New clothes', 'Take away']);
    expect(pinSuggestions(page, { x: 0.8, y: 0.8, panelId: 'pn_4' }).map((c) => c.label)).toEqual(['Add something', 'Change colour', 'Take away']);
    expect(pinSuggestions(page, { x: 0.8, y: 0.8 }, { kid: true }).map((c) => c.label)).toEqual(['Bigger', 'New colour', 'Take away', 'Add a…']);
  });
});

describe('parseChange (the grammar)', () => {
  it('reads camera, light, faces, poses, positions, adds, removes, recolours, effects and lettering', () => {
    expect(parseChange('close-up from below').intents).toEqual([{ kind: 'camera', shot: 'close_up', angle: 'low' }]);
    expect(parseChange('zoom in').intents).toEqual([{ kind: 'camera', step: 1 }]);
    expect(parseChange('make it night time').intents).toEqual([{ kind: 'light', mood: 'night' }]);
    expect(parseChange('make her smile').intents).toEqual([{ kind: 'expression', face: 'happy' }]);
    expect(parseChange('have him jump').intents).toEqual([{ kind: 'pose', pose: 'jump' }]);
    expect(parseChange('move her to the left').intents).toEqual([{ kind: 'position', side: 'left' }]);
    expect(parseChange('add a kite').intents).toEqual([{ kind: 'add', what: 'kite' }]);
    expect(parseChange('remove the lamp').intents).toEqual([{ kind: 'remove', what: 'lamp' }]);
    expect(parseChange('take it away').intents).toEqual([{ kind: 'remove', what: 'it' }]);
    expect(parseChange('make the hat red').intents).toEqual([{ kind: 'recolour', what: 'hat', colour: 'red' }]);
    expect(parseChange('add rain').intents).toEqual([{ kind: 'effect', tile: 'rain' }]);
    expect(parseChange('make it rain').intents).toEqual([{ kind: 'effect', tile: 'rain' }]);
    expect(parseChange('make the speech bubble bigger').intents).toEqual([{ kind: 'lettering' }]);
    expect(parseChange('make it bigger').intents).toEqual([{ kind: 'edit', words: 'make it bigger' }]);
  });

  it('splits clauses on and/then only before a verb, and is confident only when every clause is understood', () => {
    const two = parseChange('make the hat red and add a kite');
    expect(two.intents.map((i) => i.kind)).toEqual(['recolour', 'add']);
    expect(two.confident).toBe(true);
    expect(parseChange('a red and blue hat').confident).toBe(false);
    expect(parseChange('make her smile, blorp').confident).toBe(false);
    expect(parseChange('').confident).toBe(false);
  });

  it('questions and story-wide words are never confident (they are the Director’s)', () => {
    for (const t of ['what if she was older?', 'why is it dark', 'make the whole comic sadder', 'change the story here', 'redo page 3']) {
      expect(parseChange(t).confident).toBe(false);
    }
  });
});

// ── The router's golden: synthetic phrases × targets ────────────────────────

const FREE_ON_ART = ['add rain', 'make it rain', 'sparkles', 'add sparkles', 'snow', 'add some snow', 'hearts', 'add hearts', 'speed lines', 'add speed lines'];
const SPOT_EDITS = [
  'make the hat red',
  'make her smile',
  'add a kite',
  'remove the lamp',
  'take it away',
  'make it bigger',
  'change the shirt to blue',
  'give him a hat',
  'fix her hand',
  'have her wave',
  'move her to the right',
  'make the sky golden and add a bird',
  'no clouds',
  'make the dog brown',
  'put a hat on him',
  'make the tree taller',
  'get rid of the car'
];
const PLAN_WORDS = ['close-up', 'make it night time', 'make her smile', 'have her wave', 'zoom out', 'from below', 'make it foggy'];
/** Camera and light words: on drawn art they are the panel's plan (staged), never a fix of one spot. */
const STAGED_ON_ART = ['close-up', 'make it night time', 'zoom out', 'from below', 'make it foggy', 'zoom in and add a kite'];
const UNCLEAR = [
  'hmm',
  'what if she was older?',
  'I don’t like it',
  'the story should end here',
  'make page 2 sadder',
  'why is it dark?',
  'blah blah',
  'something else entirely',
  'should this be funnier',
  'not sure',
  'the cover needs work',
  'every panel should be brighter'
];
const TARGETS: (string | undefined)[] = ['pn_1', 'pn_2', 'pn_3', 'pn_4', undefined];

describe('routeChange (the golden: 300 synthetic phrases × targets)', () => {
  const drawn = docOf(true);
  const plan = docOf(false);
  const rows: { phrase: string; drawn: boolean; panelId?: string; want: RouteKind; staged?: true }[] = [];
  for (const panelId of TARGETS) {
    for (const phrase of FREE_ON_ART) rows.push({ phrase, drawn: true, panelId, want: 'free' });
    for (const phrase of SPOT_EDITS) rows.push({ phrase, drawn: true, panelId, want: 'redraw' });
    // A gutter pin has no panel to stage camera or light on: the Director's.
    for (const phrase of STAGED_ON_ART) rows.push({ phrase, drawn: true, panelId, want: panelId ? 'redraw' : 'director', ...(panelId ? { staged: true as const } : {}) });
    for (const phrase of UNCLEAR) rows.push({ phrase, drawn: true, panelId, want: 'director' });
    for (const phrase of PLAN_WORDS) rows.push({ phrase, drawn: false, panelId, want: panelId ? 'free' : 'director' });
    for (const phrase of FREE_ON_ART) rows.push({ phrase, drawn: false, panelId, want: 'director' });
    for (const phrase of ['make the hat red', 'add a kite', 'fix her hand']) rows.push({ phrase, drawn: false, panelId, want: 'director' });
  }

  it('has at least 300 rows', () => {
    expect(rows.length).toBeGreaterThanOrEqual(300);
  });

  it.each(rows.map((r) => [r.phrase, r.drawn ? 'drawn' : 'plan', r.panelId ?? 'gutter', r.want, r] as const))('“%s” on a %s page (%s) → %s', (_p, _d, _t, want, row) => {
    const doc = row.drawn ? drawn : plan;
    const out = routeChange(doc, { pageId: 'pg_1', ...(row.panelId ? { panelId: row.panelId } : {}) }, row.phrase);
    expect(out.kind).toBe(want);
    if (out.kind === 'free') {
      expect(out.ops.length).toBeGreaterThan(0);
      expect(out.priceKind).toBe('none');
      expect(out.label).toBe('Free');
    }
    if (out.kind === 'redraw' && row.staged) {
      // Saved to the panel's plan first (free), so the panel's own redraw draws it; never a spot fix that can't.
      expect(out.staged).toBe(true);
      expect(out.ops.length).toBeGreaterThan(0);
      expect(out.ops.every((o) => o.op === 'panel' || o.op === 'layer')).toBe(true);
      expect(out.priceKind).toBe('panel');
      expect(out.label).toBe(`Redraw panel ${row.panelId!.slice(3)}`);
      expect(!!out.keepPin).toBe(row.phrase.includes(' and add '));
    } else if (out.kind === 'redraw') {
      expect(out.staged).toBeUndefined();
      expect(out.ops).toEqual([]);
      expect(out.priceKind).toBe(row.panelId ? 'panel' : 'page');
      expect(out.label).toBe(row.panelId ? `Redraw panel ${row.panelId.slice(3)}` : 'Fix on page 1');
    }
    if (out.kind === 'director') {
      expect(out.priceKind).toBe('none');
      expect(out.ops).toEqual([]);
      expect(out.label).toBe('Ask the Director');
    }
  });

  it('a free route never spends, and its ops apply as one step (effects stay in the pin’s panel)', () => {
    const out = routeChange(drawn, { pageId: 'pg_1', panelId: 'pn_2' }, 'add rain');
    expect(out.ops).toHaveLength(1);
    const op = out.ops[0];
    expect(op.op).toBe('layer');
    if (op.op !== 'layer') return;
    expect((op.patch as { clip?: string }).clip).toBe('pn_2');
    const after = applyOps(drawn, out.ops);
    expect(pageSpecHash(after, pageOf(after))).toBe(pageSpecHash(drawn, pageOf(drawn)));
  });

  it('plan words on a panel not drawn yet write the same ops as the Panel sheet', () => {
    const out = routeChange(plan, { pageId: 'pg_1', panelId: 'pn_3' }, 'close-up');
    const sheet = directEdit(plan, { pageId: 'pg_1', panelId: 'pn_3' }, { kind: 'shot', shot: 'close_up' });
    expect(sheet.ok).toBe(true);
    if (!sheet.ok) return;
    expect(out.ops).toEqual(sheet.ops);
  });

  it('camera and light words on drawn art write the Panel sheet’s own ops (the light shows at once as its filter)', () => {
    for (const [words, change] of [
      ['close-up', { kind: 'shot', shot: 'close_up' }],
      ['make it night time', { kind: 'mood', mood: 'night' }]
    ] as const) {
      const out = routeChange(drawn, { pageId: 'pg_1', panelId: 'pn_3' }, words);
      const sheet = directEdit(drawn, { pageId: 'pg_1', panelId: 'pn_3' }, change);
      expect(sheet.ok).toBe(true);
      if (!sheet.ok) return;
      // A new light filter's id is fresh each time; everything else is the same op.
      const same = (ops: DocOp[]) => ops.map((o) => (o.op === 'layer' ? { ...o, id: 'x' } : o));
      expect(same(out.ops)).toEqual(same(sheet.ops));
      // Staged, the panel's own redraw carries the plan change (the tray's panel item: fix_panel 'redraw' with picks).
      const tray = redrawTray(applyOps(drawn, out.ops), { byok: true, pageIds: ['pg_1'] });
      const item = tray.items.find((i) => i.panelIds.includes('pn_3'))!;
      expect(item.action).toMatchObject({ type: 'fix_panel', mode: 'redraw', panelId: 'pn_3' });
      expect((item.action as { picks?: string[] }).picks?.length).toBeGreaterThan(0);
    }
    // Nothing the plan can take (no closer shot than the closest): the Director answers.
    const tight: ComicDoc = { ...drawn, pages: drawn.pages.map((p) => ({ ...p, panels: p.panels.map((x) => (x.id === 'pn_3' ? { ...x, shot: 'extreme_close_up' as const } : x)) })) };
    expect(routeChange(tight, { pageId: 'pg_1', panelId: 'pn_3' }, 'zoom in').kind).toBe('director');
  });

  it('nothing said is empty; an unknown page asks the Director', () => {
    expect(routeChange(drawn, { pageId: 'pg_1' }, '   ').kind).toBe('empty');
    expect(routeChange(drawn, { pageId: 'nope' }, 'add a kite').kind).toBe('director');
  });

  it('a lettering sentence never takes a paid route', () => {
    for (const t of ['make the speech bubble bigger', 'move the caption to the top', 'change the words to hello']) {
      expect(['free', 'director']).toContain(routeChange(drawn, { pageId: 'pg_1', panelId: 'pn_1' }, t).kind);
    }
  });
});

// ── The tray's pinned spots ──────────────────────────────────────────────────

describe('pins in the Redraw tray', () => {
  const o = { byok: true };

  it('pins in one panel are ONE panel fix ("Fix 2 spots"), quoted as a directed redraw', () => {
    const doc = withPins(docOf(), [pin('p1', 0.2, 0.2, 'make the hat red', 'pn_1'), pin('p2', 0.3, 0.35, 'add a kite', 'pn_1'), pin('p3', 0.9, 0.9, '', 'pn_4')]);
    expect(trayMayShow(doc, pageOf(doc))).toBe(true);
    const tray = redrawTray(doc, o);
    expect(tray.items).toHaveLength(1);
    const item = tray.items[0];
    expect(item.kind).toBe('panel');
    expect(item.pinsOnly).toBe(true);
    expect(item.pinIds).toEqual(['p1', 'p2']);
    expect(item.reasons).toEqual(['Pin 1: make the hat red', 'Pin 2: add a kite']);
    expect(itemAction(item)).toBe('Fix 2 spots');
    expect(item.action).toMatchObject({ type: 'fix_panel', pageId: 'pg_1', panelId: 'pn_1', mode: 'fix', pins: ['p1', 'p2'] });
    if (item.action.type !== 'fix_panel') return;
    expect(item.action.instruction).toContain('Spot 1 (panel 1): make the hat red.');
    expect(item.action.region).toBeDefined();
    expect(item.usd).toBe(estimateDocJobs(doc, panelFixJobs(), { byok: true, directedCheck: true }).usd);
    expect(item.action.quotedUsd).toBe(item.usd);
  });

  it('pins across panels are ONE page edit with numbered spots', () => {
    const doc = withPins(docOf(), [pin('p1', 0.2, 0.2, 'make the hat red', 'pn_1'), pin('p2', 0.8, 0.8, 'add a kite', 'pn_4')]);
    const [item] = redrawTray(doc, o).items;
    expect(item.kind).toBe('page');
    expect(item.why).toBe('pins');
    expect(itemAction(item)).toBe('Fix 2 spots on page 1');
    expect(itemWhy(item)).toBe('The pins are in 2 panels, so one edit of the page fixes them together.');
    expect(item.action).toMatchObject({ type: 'edit_page', pageId: 'pg_1', pins: ['p1', 'p2'] });
    expect(item.usd).toBe(pinEditUsd(doc, o));
  });

  it('a panel that changed takes its pins along in its one redraw', () => {
    let doc = withPins(docOf(), [pin('p1', 0.2, 0.2, 'make the hat red', 'pn_1')]);
    const edit = directEdit(doc, { pageId: 'pg_1', panelId: 'pn_1' }, { kind: 'shot', shot: 'close_up' });
    if (edit.ok === false) throw new Error(edit.reason);
    doc = applyOps(doc, edit.ops);
    const tray = redrawTray(doc, o);
    expect(tray.items).toHaveLength(1);
    const [item] = tray.items;
    expect(item.pinsOnly).toBeUndefined();
    expect(item.pinIds).toEqual(['p1']);
    expect(item.changes).toBe(2);
    expect(item.action).toMatchObject({ type: 'fix_panel', mode: 'redraw', pins: ['p1'] });
    if (item.action.type !== 'fix_panel') return;
    expect(item.action.instruction).toContain('Spot 1 (panel 1): make the hat red.');
  });

  it('a pin with no words waits on the page, not in the tray; a comic without pins is unchanged', () => {
    const doc = withPins(docOf(), [pin('p1', 0.2, 0.2, '', 'pn_1')]);
    expect(trayMayShow(doc, pageOf(doc))).toBe(false);
    expect(redrawTray(doc, o).items).toEqual([]);
    expect(redrawTray(docOf(), o).items).toEqual([]);
  });

  it('a whole-page redraw waits first: its pins aren’t sent as a fix it would draw over, and the page item says they wait', () => {
    const doc = withPins(docOf(), [pin('p1', 0.2, 0.2, 'make the hat red', 'pn_1', { on: 'test/page-1.png' }), pin('p2', 0.8, 0.8, 'add a kite', 'pn_4', { on: 'test/page-1.png' })]);
    // Drawn before the per-panel record and out of date since: the page is drawn whole.
    const legacy: ComicDoc = { ...doc, pages: [{ ...pageOf(doc), render: { ...pageOf(doc).render, parts: undefined, specHash: 'older' } }] };
    const tray = redrawTray(legacy, o);
    expect(tray.items.map((i) => i.kind)).toEqual(['page']);
    expect(tray.items[0].action.type).toBe('render_pages');
    expect(tray.items[0].pinsWait).toBe(2);
    expect(itemWhy(tray.items[0])).toMatch(/Its 2 pins wait for the new drawing: then check they point at the right spots\.$/);
    expect(tray.usd).toBe(tray.items[0].usd);
  });

  it('after a fresh drawing (or another version) a pin is on an earlier drawing: out of the tray and never sent until kept or moved', () => {
    const doc = withPins(docOf(), [pin('p1', 0.2, 0.2, 'make the hat red', 'pn_1', { on: 'test/page-1.png' })]);
    expect(pinOnDrawing(pageOf(doc), pageOf(doc).pins![0])).toBe(true);
    const page = pageOf(doc);
    const was = page.render.asset!;
    // An edit of that drawing (a panel fix, a page edit) keeps it pointing there.
    const edited = withPins(
      { ...doc, pages: [{ ...page, render: { ...page.render, asset: { ...was, path: 'test/page-1-fix.png' }, origin: 'edit', parentPath: was.path, history: [{ ...was }] } }] },
      page.pins!
    );
    expect(pinOnDrawing(pageOf(edited), page.pins![0])).toBe(true);
    expect(redrawTray(edited, o).items.map((i) => i.pinIds)).toEqual([['p1']]);
    // A fresh drawing of the page: the spot may be anything now.
    const fresh = withPins({ ...doc, pages: [{ ...page, render: { ...page.render, asset: { ...was, path: 'test/page-1-v2.png' }, origin: 'render', history: [{ ...was }] } }] }, page.pins!);
    const p = pageOf(fresh);
    expect(pinOnDrawing(p, p.pins![0])).toBe(false);
    expect(pinLabel(p, p.pins![0])).toBe('Pin 1, panel 1: make the hat red (placed on an earlier drawing of this page)');
    expect(redrawTray(fresh, o).items).toEqual([]);
    expect(trayMayShow(fresh, p)).toBe(false);
    expect(pinIdsOn(p, ['p1'])).toEqual([]);
    // Kept here (free), or moved: it points at the drawing on the page now.
    const kept = keepPinHereOps(p, 'p1');
    expect(kept.ok).toBe(true);
    if (!kept.ok) return;
    const after = applyOps(fresh, kept.ops);
    expect(pageOf(after).pins![0].on).toBe('test/page-1-v2.png');
    expect(redrawTray(after, o).items.map((i) => i.pinIds)).toEqual([['p1']]);
    const moved = updatePinOps(p, 'p1', { x: 0.25 });
    expect(moved.ok && (moved.ops[0] as { patch: { pins: PagePin[] } }).patch.pins[0].on).toBe('test/page-1-v2.png');
    // A new pin records the drawing it was dropped on.
    expect(newPin(fresh, p, 0.3, 0.3).on).toBe('test/page-1-v2.png');
  });

  it('a page that is drawing holds its pins', () => {
    const doc = withPins(docOf(), [pin('p1', 0.2, 0.2, 'add a kite', 'pn_1')]);
    doc.pages[0].render = { ...doc.pages[0].render, status: 'rendering' };
    expect(redrawTray(doc, o).busy).toEqual([{ pageId: 'pg_1', n: 1 }]);
  });
});

describe('Undo and Redo of a pin edit (rebasePinOps)', () => {
  it('a fix that landed since keeps its pin gone: Undo puts back only what that edit changed', () => {
    let doc = withPins(docOf(), [pin('p1', 0.2, 0.2, 'make the hat red', 'pn_1'), pin('p2', 0.8, 0.8, 'add a kite', 'pn_4')]);
    // The person changes pin 2's words (one undoable edit).
    const said = updatePinOps(pageOf(doc), 'p2', { text: 'add a red kite' });
    if (!said.ok) throw new Error(said.reason);
    const inverse = inverseOps(doc, said.ops);
    doc = applyOps(doc, said.ops);
    // Pin 1's fix lands (server side): pin 1 goes.
    doc = applyOps(doc, pinsLandedOps(pageOf(doc), ['p1']));
    expect(pageOf(doc).pins!.map((p) => p.id)).toEqual(['p2']);
    // Undo: pin 2's words go back; pin 1 stays gone (as recorded, the inverse would bring it back).
    expect(applyOps(doc, inverse).pages[0].pins!.map((p) => p.id)).toEqual(['p1', 'p2']);
    const undone = applyOps(doc, rebasePinOps(doc, inverse, said.ops));
    expect(pageOf(undone).pins).toEqual([expect.objectContaining({ id: 'p2', text: 'add a kite' })]);
    // Redo puts the words back, still without pin 1.
    const redone = applyOps(undone, rebasePinOps(undone, said.ops, inverse));
    expect(pageOf(redone).pins).toEqual([expect.objectContaining({ id: 'p2', text: 'add a red kite' })]);
  });

  it('Undo of a drop removes only that pin; Undo of a removal brings it back in its place; other ops pass through', () => {
    let doc = withPins(docOf(), [pin('p1', 0.2, 0.2, 'make the hat red', 'pn_1')]);
    const dropped = addPinOps(pageOf(doc), pin('p2', 0.8, 0.8, '', 'pn_4'));
    if (!dropped.ok) throw new Error(dropped.reason);
    const undoDrop = inverseOps(doc, dropped.ops);
    doc = applyOps(doc, dropped.ops);
    // Pin 1 is changed by another edit after the drop: the drop's Undo leaves that alone.
    doc = applyOps(doc, (updatePinOps(pageOf(doc), 'p1', { text: 'make the hat blue' }) as { ops: DocOp[] }).ops);
    const afterUndo = applyOps(doc, rebasePinOps(doc, undoDrop, dropped.ops));
    expect(pageOf(afterUndo).pins).toEqual([expect.objectContaining({ id: 'p1', text: 'make the hat blue' })]);
    const gone = removePinOps(pageOf(afterUndo), ['p1']);
    if (!gone.ok) throw new Error(gone.reason);
    const back = inverseOps(afterUndo, gone.ops);
    const removed = applyOps(afterUndo, gone.ops);
    expect(pageOf(applyOps(removed, rebasePinOps(removed, back, gone.ops))).pins).toEqual([expect.objectContaining({ id: 'p1', text: 'make the hat blue' })]);
    const other: DocOp[] = [{ op: 'panel', pageId: 'pg_1', id: 'pn_1', patch: { shot: 'wide' } }];
    expect(rebasePinOps(doc, other, other)).toBe(other);
  });
});

describe('sketch strokes', () => {
  it('simplify keeps a straight line as its two ends and keeps a corner', () => {
    const line = Array.from({ length: 50 }, (_, i) => ({ x: i / 49, y: 0.5 }));
    expect(simplify(line)).toHaveLength(2);
    const corner = [...Array.from({ length: 20 }, (_, i) => ({ x: i / 19, y: 0 })), ...Array.from({ length: 20 }, (_, i) => ({ x: 1, y: i / 19 }))];
    expect(simplify(corner).length).toBeGreaterThanOrEqual(3);
  });

  it('quantizes, clamps and keeps pressure to two decimals; a speck is not a drawing', () => {
    expect(quantizePoint({ x: 1.5, y: -2, p: 0.123456 })).toEqual({ x: 1, y: 0, p: 0.12 });
    const tidy = tidyStroke({ points: [{ x: 0.1, y: 0.1 }, { x: 0.1, y: 0.1 }, { x: 0.5, y: 0.5 }], pen: true });
    expect(tidy.points).toHaveLength(2);
    expect(tidy.pen).toBe(true);
    expect(hasDrawing([{ points: [{ x: 0.5, y: 0.5 }, { x: 0.505, y: 0.5 }] }])).toBe(false);
    expect(hasDrawing([tidy])).toBe(true);
    expect(strokesBox([])).toBeNull();
  });
});
