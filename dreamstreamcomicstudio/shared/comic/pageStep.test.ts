import { describe, expect, it } from 'vitest';
import { createEmptyDoc, normalizeDoc, pageSpecHash, type ComicDoc, type Page, type QcReport } from './doc';
import { panelFixBlocker } from '../../components/comicstudio/layout/panelFixModel';
import { noteClause, pageReason, pageStepOf, wantsALook, type PageStep } from './pageStep';
import { UNREAD_CHECK } from './reviewNotes';

const withQc = (qc: Partial<QcReport>): ComicDoc => {
  const doc = createEmptyDoc('lighthouse', 'Lighthouse');
  doc.cast = [{ id: 'c1', name: 'Mira' } as ComicDoc['cast'][number]];
  doc.pages = [
    {
      id: 'p1',
      n: 1,
      panels: [{ id: 'a', n: 1, lines: [] }, { id: 'b', n: 2, lines: [] }],
      render: { status: 'ready', asset: { path: 'u/p1.webp', at: 10, safety: { verdict: 'pass' } }, qc: { score: 0.5, issues: [], checkedAt: 11, ...qc } }
    } as unknown as ComicDoc['pages'][number]
  ];
  return normalizeDoc(doc);
};
const reasonOf = (qc: Partial<QcReport>) => {
  const doc = withQc(qc);
  return pageReason(doc, doc.pages[0]);
};
const finding = (id: string, note: string, more: object = {}) => ({ id, panel: 2, kind: 'identity', severity: 'minor', note, ...more }) as unknown as NonNullable<QcReport['findings']>[number];

describe('pageReason: what one drawn page asks for', () => {
  it('says the most serious note as part of a sentence, with its panel', () => {
    expect(reasonOf({ findings: [finding('f1', 'The sky is darker than planned.'), finding('f2', 'The boat has nobody steering it.', { severity: 'major' })] })).toMatchObject({
      text: 'the boat has nobody steering it',
      panel: 2,
      noteId: 'f2',
      major: true
    });
  });
  it('a note set aside is not a reason, and a page with no note has none', () => {
    expect(reasonOf({ findings: [finding('f1', 'The map is missing.', { dismissed: true })] })).toBeNull();
    expect(reasonOf({})).toBeNull();
  });
  it('a check that read nothing is not a reason, and never hides another note that still stands', () => {
    const unread = `${UNREAD_CHECK} — balloons were placed from the layout; review them.`;
    expect(reasonOf({ issues: [unread] })).toBeNull();
    expect(reasonOf({ issues: [unread], findings: [finding('f1', 'The boat has nobody steering it.', { severity: 'major' })] })).toMatchObject({ text: 'the boat has nobody steering it', noteId: 'f1', major: true });
    expect(reasonOf({ issues: [unread, 'Panel 2: the map is missing.'] })?.text).toContain('the map is missing');
  });
  it('the studio’s own name for a character’s picture is said in everyday words', () => {
    expect(reasonOf({ findings: [finding('f1', 'The coat does not match the character sheet.')] })?.text).toBe('the coat does not match the character picture');
    expect(noteClause('Two model sheets show a hat; a bed sheet hangs from the mast.')).toBe('two character pictures show a hat; a bed sheet hangs from the mast');
  });
  it('a name keeps its capital; an ordinary first word does not', () => {
    expect(noteClause('Mira’s coat is blue here. It should be red.', ['Mira'])).toBe('Mira’s coat is blue here');
    expect(noteClause('Panel 3 · The map is missing.', ['The Lighthouse'])).toBe('the map is missing');
    expect(noteClause('I see two boats.')).toBe('I see two boats');
  });
  it('a title, an initial or a short form never cuts the sentence', () => {
    expect(noteClause('Dr. Moss is missing from the boat. The sea is calm.', ['Dr. Moss'])).toBe('Dr. Moss is missing from the boat');
    expect(noteClause('Panel 2 · Mrs. Vale wears the wrong hat.')).toBe('Mrs. Vale wears the wrong hat');
    expect(noteClause('Isla J. Reed has no glasses. She should.', ['Isla J. Reed'])).toBe('Isla J. Reed has no glasses');
    expect(noteClause('The clock reads 3 p.m. instead of noon.')).toBe('the clock reads 3 p.m. instead of noon');
    expect(noteClause('No. 7 is missing on the door.')).toBe('no. 7 is missing on the door');
    expect(noteClause('Wait... the lamp is out.')).toBe('wait... the lamp is out');
    // An ordinary end is still an end.
    expect(noteClause('This is plan B. The boat is gone.')).toBe('this is plan B');
    expect(noteClause('The answer is no. The boat is gone!')).toBe('the answer is no');
  });
});

// ── The next step ────────────────────────────────────────────────────────────

const BOXES = [{ x: 0, y: 0, w: 1, h: 0.48 }, { x: 0, y: 0.52, w: 1, h: 0.48 }];
/** A check that measured both panels' edges, so a fault in either can be fixed on its own. */
const measured = { boxesFrom: 'vision', panelBoxes: BOXES, panelShapes: ['rect', 'rect'], beats: [1, 2], crosses: [] } as unknown as Partial<QcReport>;
const theMap = finding('f1', 'The map is missing.', { severity: 'major' });

/** A book of `n` drawn pages, up to date with their script; `edit` changes page `at`. */
const book = (n: number, at = 1, edit: (page: Page) => void = () => undefined): ComicDoc => {
  const one = withQc({});
  const doc = normalizeDoc({ ...one, pages: Array.from({ length: n }, (_, i) => ({ ...structuredClone(one.pages[0]), id: `p${i + 1}`, n: i + 1 })) });
  for (const page of doc.pages) page.render = { ...page.render, specHash: pageSpecHash(doc, page) };
  edit(doc.pages[at - 1]);
  return doc;
};
const stepOf = (doc: ComicDoc, at = 1, opts?: { offPlan?: boolean }): PageStep => pageStepOf(doc, doc.pages[at - 1], opts);
const check = (page: Page, qc: Partial<QcReport>) => {
  page.render.qc = { score: 0.5, issues: [], checkedAt: 11, ...qc };
};

describe('pageStepOf: the one step a drawn page leads with', () => {
  it('a fine page is read from here', () => {
    expect(stepOf(book(3), 2)).toEqual({ pageId: 'p2', n: 2, kind: 'fine', line: 'Page 2 is ready to read.', step: { label: 'Read from here', does: { type: 'read' } }, nextPageId: 'p3' });
  });

  it('a fault says what it is and opens the fixes of that very panel', () => {
    const step = stepOf(book(8, 7, (p) => check(p, { ...measured, findings: [theMap] })), 7);
    expect(step).toMatchObject({ kind: 'fault', line: 'Page 7: the map is missing.', step: { label: 'Fix something', does: { type: 'fix_panel', panelId: 'b' } } });
  });

  it('a panel whose edges are not checked opens the page, and so does a fault of the whole page', () => {
    const unchecked = book(2, 1, (p) => check(p, { findings: [theMap] }));
    expect(stepOf(unchecked).step).toEqual({ label: 'Fix something', does: { type: 'open_page' } });
    const whole = book(2, 1, (p) => check(p, { ...measured, issues: ['The page reads out of order.'] }));
    expect(stepOf(whole)).toMatchObject({ line: 'Page 1: the page reads out of order.', step: { label: 'Fix something', does: { type: 'open_page' } } });
  });

  it('a drawing stored as out of date opens the page: its panel fixes would only say it is not drawn', () => {
    const old = book(2, 1, (p) => {
      check(p, { ...measured, findings: [theMap] });
      p.render.status = 'stale';
    });
    expect(stepOf(old)).toMatchObject({ kind: 'fault', line: 'Page 1: the map is missing.', step: { label: 'Fix something', does: { type: 'open_page' } } });
    expect(panelFixBlocker(old.pages[0], old.pages[0].panels[1])).not.toBeNull();
  });

  it('a note set aside is not a reason: the page is fine again', () => {
    expect(stepOf(book(2, 1, (p) => check(p, { ...measured, findings: [{ ...theMap, dismissed: true }] }))).kind).toBe('fine');
  });

  it('a page the run marked is over once the person answered it, and not before', () => {
    const marked = (edit: (page: Page) => void) => stepOf(book(2, 1, edit), 1, { offPlan: true }).kind;
    const aside = { ...theMap, dismissed: true as const };
    expect(marked((p) => check(p, { ...measured, findings: [aside] }))).toBe('fine');
    expect(marked((p) => check(p, { ...measured, findings: [aside, finding('f2', 'The sky is darker than planned.')] }))).toBe('fault');
    // The drawing still misses its layout, or its shape: setting a note aside does not change that.
    const off = { status: 'mismatch', by: 'guide', note: 'off', at: 10, cuts: [] } as unknown as Page['render']['cuts'];
    expect(marked((p) => { check(p, { findings: [aside] }); p.render.cuts = off; })).toBe('fault');
    expect(marked((p) => { check(p, { findings: [aside] }); p.render.asset = { ...p.render.asset!, w: 1000, h: 1000 }; })).toBe('fault');
    // Marked for its score alone, with no cuts and no note: nobody has answered that, so it is never called ready.
    expect(marked((p) => { check(p, { findings: [], score: 0.5 }); p.composition = { id: 'stack' } as unknown as Page['composition']; })).toBe('fault');
  });

  it('a safety note is told, never offered as something to fix', () => {
    const step = stepOf(book(2, 1, (p) => check(p, { ...measured, findings: [finding('f1', 'Blocked by the content policy.')] })));
    expect(step).toMatchObject({ kind: 'fault', step: { label: 'See why', does: { type: 'open_page' } } });
  });

  it('a page changed since it was drawn shows what changed', () => {
    const edited = book(2, 1, (p) => {
      p.panels[0].action = 'The lighthouse at night, its lamp out.';
    });
    expect(stepOf(edited)).toMatchObject({ kind: 'changed', line: 'Page 1 changed since it was drawn.', step: { label: 'See what changed', does: { type: 'open_page' } } });
    expect(stepOf(book(2, 1, (p) => void (p.render.status = 'stale'))).kind).toBe('changed');
  });

  it('the order: failed or held back, then a fault, then a change, then fine', () => {
    const all = (page: Page) => {
      check(page, { ...measured, findings: [theMap] });
      page.panels[0].action = 'The lighthouse at night, its lamp out.';
    };
    const held = book(1, 1, (p) => {
      all(p);
      p.render.asset!.safety = { verdict: 'quarantined', quarantined: true } as never;
    });
    expect(stepOf(held)).toMatchObject({ kind: 'withheld', line: 'Page 1 is held back by the safety check.', step: { label: 'See why', does: { type: 'open_page' } } });
    const failed = book(1, 1, (p) => {
      all(p);
      p.render.status = 'failed';
    });
    expect(stepOf(failed)).toMatchObject({ kind: 'failed', line: 'Page 1 could not be drawn.', step: { label: 'See why', does: { type: 'open_page' } } });
    expect(stepOf(book(1, 1, all)).kind).toBe('fault');
    const steps = [held, failed, book(1, 1, all), book(1, 1, (p) => void (p.render.status = 'stale')), book(1)].map((d) => stepOf(d));
    expect(steps.map(wantsALook)).toEqual([true, true, true, true, false]);
  });

  it('a page the run marked as off its layout is a fault even when its check has no words for it', () => {
    expect(stepOf(book(2), 1, { offPlan: true })).toMatchObject({ kind: 'fault', line: 'Page 1: it came out differently from the plan.', step: { label: 'Fix something', does: { type: 'open_page' } } });
    expect(stepOf(book(2, 1, (p) => check(p, { findings: [theMap] })), 1, { offPlan: true }).line).toBe('Page 1: the map is missing.');
  });

  it('a page not drawn yet is named as such; one being drawn offers nothing', () => {
    const undrawn = book(2, 2, (p) => void (p.render = { status: 'none', history: [] }));
    expect(stepOf(undrawn, 2)).toMatchObject({ kind: 'undrawn', line: 'Page 2 is not drawn yet.', step: { label: 'Open the page', does: { type: 'open_page' } } });
    const drawing = stepOf(book(2, 1, (p) => void (p.render.status = 'rendering')));
    expect(drawing).toMatchObject({ kind: 'drawing', line: 'Page 1 is being drawn.' });
    expect(drawing.step).toBeUndefined();
    expect([stepOf(undrawn, 2), drawing].map(wantsALook)).toEqual([false, false]);
    // Drawn panel by panel, a page has no picture of its own and is not "not drawn yet".
    const inPanels = book(2, 2, (p) => {
      p.render = { status: 'none', history: [] };
      p.artMode = 'panels';
      p.panels = p.panels.map((panel, i) => ({ ...panel, frame: { box: BOXES[i], src: { path: `u/${panel.id}.webp`, source: 'generated', at: 10 } } }) as unknown as Page['panels'][number]);
    });
    expect(stepOf(inPanels, 2).kind).not.toBe('undrawn');
  });

  it('the last page has no next page', () => {
    const doc = book(3);
    expect(doc.pages.map((p) => pageStepOf(doc, p).nextPageId)).toEqual(['p2', 'p3', undefined]);
  });

  it('no line and no label names a price or uses a long dash', () => {
    const docs = [book(1), book(1, 1, (p) => check(p, { findings: [theMap] })), book(1, 1, (p) => void (p.render.status = 'failed')), book(1, 1, (p) => void (p.render.status = 'stale'))];
    for (const step of docs.map((d) => stepOf(d))) expect(`${step.line} ${step.step?.label}`).not.toMatch(/[$€£%≈—–]|\bfree\b/i);
  });
});
