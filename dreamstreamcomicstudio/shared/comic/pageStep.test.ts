import { describe, expect, it } from 'vitest';
import { createEmptyDoc, normalizeDoc, pageSpecHash, type ComicDoc, type Page, type QcReport } from './doc';
import { noteClause, pageReason, pageStepOf, wantsALook, type PageStep } from './pageStep';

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
  it('a name keeps its capital; an ordinary first word does not', () => {
    expect(noteClause('Mira’s coat is blue here. It should be red.', ['Mira'])).toBe('Mira’s coat is blue here');
    expect(noteClause('Panel 3 · The map is missing.', ['The Lighthouse'])).toBe('the map is missing');
    expect(noteClause('I see two boats.')).toBe('I see two boats');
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

  it('a note set aside is not a reason: the page is fine again', () => {
    expect(stepOf(book(2, 1, (p) => check(p, { ...measured, findings: [{ ...theMap, dismissed: true }] }))).kind).toBe('fine');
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
