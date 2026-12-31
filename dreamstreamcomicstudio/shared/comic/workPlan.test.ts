// Plan of work (shared/comic/workPlan.ts): derivation, the next move and every stop, as golden cases on synthetic docs.
import { describe, expect, it } from 'vitest';
import { normalizeStudioHint } from './events';
import { createEmptyDoc, emptyRender, normalizeDoc, normalizeWorkPlan, normalizeWorkPlanCard, pageSpecHash, type Card, type ComicDoc, type Gate, type Msg, type Page, type WorkPlan, type WorkStep } from './doc';
import { applyOps } from './ops';
import {
  BOOK_SHEET_ROOM,
  bookPlanFor,
  ceilingFor,
  checkpointLabel,
  checkpointable,
  nextStep,
  offerDiffers,
  offerFaceOf,
  offerOpen,
  offerWaits,
  pagesFirstRow,
  overCeiling,
  planGrew,
  planMaxUsd,
  planSpentUsd,
  planTotalUsd,
  priceMoved,
  progressOf,
  runStepsFor,
  scaledBookTotal,
  stepLabel,
  stepNoun,
  wasLine,
  type StepFacts
} from './workPlan';
import { profileKeyOf } from './style/sampleSet';

const page = (n: number, castIds: string[]): Page => ({
  id: `pg_${n}`,
  n,
  summary: `Page ${n} beat`,
  layout: 'Row 1: one wide panel. Row 2: two equal panels.',
  panels: [1, 2, 3].map((k) => ({
    id: `pn_${n}_${k}`,
    n: k,
    size: k === 1 ? 'wide' : 'medium',
    shot: k === 1 ? 'establishing' : 'medium',
    action: `Action ${n}.${k}`,
    castIds,
    lines: []
  })),
  render: emptyRender(),
  balloons: []
});

/** A synthetic planned comic: 2 cast without sheets, 3 undrawn pages, no cover. */
const plannedDoc = (): ComicDoc => {
  const doc = createEmptyDoc('wp-1', 'Kite Day', 1_700_000_000_000);
  doc.cast = [
    { id: 'c_pip', name: 'Pip', tier: 'lead', look: { summary: 'A small fox with a blue kite' }, refs: [], sheet: emptyRender() },
    { id: 'c_tam', name: 'Tam', tier: 'support', look: { summary: 'A tall heron' }, refs: [], sheet: emptyRender() }
  ];
  doc.pages = [page(1, ['c_pip']), page(2, ['c_pip', 'c_tam']), page(3, ['c_tam'])];
  doc.planStatus = 'draft';
  return normalizeDoc(doc);
};

const step = (kind: WorkStep['kind'], usd: number, extra: Partial<WorkStep> = {}): WorkStep => ({
  id: kind,
  kind,
  label: stepLabel(kind, extra.count),
  usd,
  status: 'todo',
  ...extra
});

const runPlan = (steps: WorkStep[]): WorkPlan => ({ id: 'wp_a', kind: 'run', status: 'running', steps, createdAt: 1 });

const facts = (over: Partial<StepFacts> = {}): StepFacts => ({ needs: [], fresh: {}, ...over });

describe('runStepsFor (the run kind)', () => {
  it('a new comic: plan, pages at the asked count, cover, ready', () => {
    const doc = normalizeDoc({ ...createEmptyDoc('wp-new', 'Kite Day', 1), format: { ...createEmptyDoc('x').format, pageCount: 8 } });
    expect(runStepsFor(doc)).toEqual([{ kind: 'plan', count: 8 }, { kind: 'pages', count: 8 }, { kind: 'cover' }, { kind: 'ready' }]);
  });

  it('a planned comic: missing sheets, undrawn pages, cover, ready', () => {
    expect(runStepsFor(plannedDoc())).toEqual([{ kind: 'sheets', count: 2 }, { kind: 'pages', count: 3 }, { kind: 'cover' }, { kind: 'ready' }]);
  });

  it('a finished comic needs nothing (no ready row on its own)', () => {
    const doc = plannedDoc();
    doc.cast = doc.cast.map((c) => ({ ...c, sheet: { status: 'ready', history: [], asset: { path: `u/x/${c.id}.webp`, source: 'generated', at: 1 } } }));
    doc.pages = doc.pages.map((p) => ({ ...p, render: { status: 'ready', history: [], asset: { path: `u/x/${p.id}.webp`, source: 'generated', at: 1 }, specHash: pageSpecHash(doc, p) } }));
    doc.cover = { ...doc.cover, render: { status: 'ready', history: [], asset: { path: 'u/x/cover.webp', source: 'generated', at: 1 } } };
    expect(runStepsFor(doc)).toEqual([]);
  });

  it('a handmade book never gets a run plan (its bench has its own Approve)', () => {
    const doc = { ...plannedDoc(), handmade: { status: 'photos' } } as unknown as ComicDoc;
    expect(runStepsFor(doc)).toEqual([]);
  });
});

describe('nextStep: golden moves', () => {
  const plan = () =>
    runPlan([step('plan', 0.03, { count: 8, maxUsd: 0.09 }), step('pages', 0.48, { count: 8 }), step('cover', 0.06), step('ready', 0)]);

  it('runs the first row still to do', () => {
    expect(nextStep(plan(), facts({ needs: [{ kind: 'plan', count: 8 }, { kind: 'pages', count: 8 }, { kind: 'cover' }, { kind: 'ready' }] }))).toEqual({ kind: 'run', step: plan().steps[0] });
  });

  it('skips rows that are done; done when nothing is left', () => {
    const p = plan();
    p.steps = p.steps.map((s, i) => (i < 2 ? { ...s, status: 'done' } : s));
    expect(nextStep(p, facts())).toMatchObject({ kind: 'run', step: { id: 'cover' } });
    p.steps = p.steps.map((s) => ({ ...s, status: 'done' }));
    expect(nextStep(p, facts())).toEqual({ kind: 'done' });
  });

  it('stopped: Stop wins over every other stop', () => {
    expect(nextStep(plan(), facts({ stopped: true, fresh: { plan: 9 }, budgetFits: false }))).toMatchObject({ kind: 'stop', reason: 'stopped' });
  });

  it('grew: a row still to run has more to do than approved', () => {
    const p = plan();
    p.steps[0] = { ...p.steps[0], status: 'done' };
    expect(nextStep(p, facts({ needs: [{ kind: 'pages', count: 10 }] }))).toMatchObject({ kind: 'stop', reason: 'grew', step: { id: 'pages' } });
    // The same count, or fewer, is no growth.
    expect(nextStep(p, facts({ needs: [{ kind: 'pages', count: 8 }] }))).toMatchObject({ kind: 'run', step: { id: 'pages' } });
    expect(nextStep(p, facts({ needs: [{ kind: 'pages', count: 7 }] }))).toMatchObject({ kind: 'run' });
  });

  it('grew: new cast needs sheets the plan never had (the writer added characters)', () => {
    const p = plan();
    p.steps[0] = { ...p.steps[0], status: 'done' };
    expect(nextStep(p, facts({ needs: [{ kind: 'sheets', count: 2 }, { kind: 'pages', count: 8 }] }))).toMatchObject({ kind: 'stop', reason: 'grew' });
  });

  it('a done row needed again (a page failed) is not growth', () => {
    const p = plan();
    p.steps = p.steps.map((s) => (s.kind === 'plan' || s.kind === 'pages' ? { ...s, status: 'done' } : s));
    expect(nextStep(p, facts({ needs: [{ kind: 'pages', count: 1 }, { kind: 'cover' }] }))).toMatchObject({ kind: 'run', step: { id: 'cover' } });
  });

  it('price: the next paid row over its approved quote × 1.15 + $0.01', () => {
    const p = plan();
    p.steps[0] = { ...p.steps[0], status: 'done' };
    // 0.48 × 1.15 + 0.01 = 0.562: 0.56 runs, 0.57 stops.
    expect(nextStep(p, facts({ fresh: { pages: 0.56 } }))).toMatchObject({ kind: 'run' });
    expect(nextStep(p, facts({ fresh: { pages: 0.57 } }))).toMatchObject({ kind: 'stop', reason: 'price', step: { id: 'pages' } });
  });

  it('price: the rows still to run together past the tolerance, even when the next one alone is fine', () => {
    const p = plan();
    p.steps[0] = { ...p.steps[0], status: 'done' };
    // pages 0.48 → 0.55 (fine alone), cover 0.06 → 0.20: 0.75 > (0.54 × 1.15 + 0.01 = 0.631).
    expect(nextStep(p, facts({ fresh: { pages: 0.55, cover: 0.2 } }))).toMatchObject({ kind: 'stop', reason: 'price' });
  });

  it('price: a row with an upper bound (the writer’s repairs) is judged on that bound', () => {
    // plan quoted 0.03, at most 0.09: a fresh 0.08 is inside what the card said.
    expect(nextStep(plan(), facts({ fresh: { plan: 0.08 } }))).toMatchObject({ kind: 'run', step: { id: 'plan' } });
  });

  it('price: what the run spent plus what is left may never pass the approved ceiling', () => {
    // Approved at most 0.63 → ceiling 0.7345. The plan row cost its whole bound and pages quote what they did.
    const p = { ...plan(), approvedUsd: 0.57, ceiling: ceilingFor(0.63) };
    p.steps[0] = { ...p.steps[0], status: 'done', spentUsd: 0.09 };
    expect(overCeiling(p, {})).toBe(false);
    expect(nextStep(p, facts())).toMatchObject({ kind: 'run', step: { id: 'pages' } });
    // A row that spent more than it said (retries) leaves less room: the run stops before passing the ceiling.
    p.steps[0] = { ...p.steps[0], spentUsd: 0.25 };
    expect(planSpentUsd(p.steps)).toBe(0.25);
    expect(overCeiling(p, {})).toBe(true);
    expect(nextStep(p, facts())).toMatchObject({ kind: 'stop', reason: 'price', step: { id: 'pages' } });
    // A plan not approved yet has no ceiling.
    expect(overCeiling(plan(), { pages: 99 })).toBe(false);
  });

  it('budget: the next paid row would cross the cap', () => {
    expect(nextStep(plan(), facts({ budgetFits: false }))).toMatchObject({ kind: 'stop', reason: 'budget', step: { id: 'plan' } });
  });

  it('a free row skips the money stops', () => {
    const p = plan();
    p.steps = p.steps.map((s) => (s.kind === 'ready' ? s : { ...s, status: 'done' }));
    expect(nextStep(p, facts({ budgetFits: false }))).toMatchObject({ kind: 'run', step: { id: 'ready' } });
  });

  it('a free last row finishes even when the paid rows spent past the ceiling (it spends nothing more)', () => {
    // Approved at most 0.63 → ceiling 0.7345; retries made the paid rows cost 0.80, all of it already spent.
    const p = { ...plan(), approvedUsd: 0.57, ceiling: ceilingFor(0.63) };
    p.steps = p.steps.map((s) => (s.kind === 'ready' ? s : { ...s, status: 'done', spentUsd: s.kind === 'pages' ? 0.71 : 0.09 }));
    expect(overCeiling(p, {})).toBe(true);
    expect(nextStep(p, facts())).toMatchObject({ kind: 'run', step: { id: 'ready' } });
    // A paid row still to run is held at the ceiling, as before.
    p.steps = p.steps.map((s) => (s.kind === 'cover' ? { ...s, status: 'todo', spentUsd: 0 } : s));
    expect(nextStep(p, facts())).toMatchObject({ kind: 'stop', reason: 'price', step: { id: 'cover' } });
  });

  it('checkpoint: stops before a row the person ticked, and passes it once seen', () => {
    const p = plan();
    p.steps[0] = { ...p.steps[0], status: 'done' };
    p.steps[1] = { ...p.steps[1], checkpoint: true };
    expect(nextStep(p, facts())).toMatchObject({ kind: 'stop', reason: 'checkpoint', step: { id: 'pages' } });
    expect(nextStep(p, facts({ passCheckpoint: 'pages' }))).toMatchObject({ kind: 'run', step: { id: 'pages' } });
  });

  it('the stop order: grew before price before budget before checkpoint', () => {
    const p = plan();
    p.steps[0] = { ...p.steps[0], status: 'done' };
    p.steps[1] = { ...p.steps[1], checkpoint: true };
    const all = { needs: [{ kind: 'pages' as const, count: 9 }], fresh: { pages: 1 }, budgetFits: false };
    expect(nextStep(p, facts(all))).toMatchObject({ reason: 'grew' });
    expect(nextStep(p, facts({ ...all, needs: [] }))).toMatchObject({ reason: 'price' });
    expect(nextStep(p, facts({ ...all, needs: [], fresh: {} }))).toMatchObject({ reason: 'budget' });
    expect(nextStep(p, facts({ needs: [], fresh: {} }))).toMatchObject({ reason: 'checkpoint' });
  });
});

describe('money and words', () => {
  it('ceilingFor and priceMoved use the quoteIsStale tolerance', () => {
    expect(ceilingFor(1)).toBe(1.16);
    expect(priceMoved(1, 1.16)).toBe(false);
    expect(priceMoved(1, 1.1601)).toBe(true);
    expect(priceMoved(0, 0.01)).toBe(false);
    expect(priceMoved(0, 0.02)).toBe(true);
  });

  it('totals: the quote and the honest upper bound', () => {
    const steps = [step('plan', 0.03, { maxUsd: 0.09 }), step('pages', 0.48), step('ready', 0)];
    expect(planTotalUsd(steps)).toBe(0.51);
    expect(planMaxUsd(steps)).toBe(0.57);
  });

  it('labels, checkpoint words and which rows offer one', () => {
    expect(stepLabel('plan', 8)).toBe('Plan 8 pages');
    expect(stepLabel('pages', 1)).toBe('Draw 1 page');
    expect(stepLabel('sheets', 3)).toBe('Character pictures (3)');
    const p = runPlan([step('plan', 0.03), step('sheets', 0.1, { count: 2 }), step('pages', 0.4), step('cover', 0.05), step('ready', 0)]);
    expect(checkpointable(p, p.steps[0])).toBe(false);
    expect(checkpointable(p, p.steps[4])).toBe(false);
    expect(checkpointLabel(p, p.steps[1])).toBe('Show me the plan before drawing');
    expect(checkpointLabel(p, p.steps[2])).toBe('Show me the cast before drawing');
    expect(checkpointLabel(p, p.steps[3])).toBe('Show me the pages first');
  });

  it('stepNoun: what a row draws, for a sentence ("not enough credit for drawing 3 pages")', () => {
    expect(stepNoun({ kind: 'plan' })).toBe('writing the pages');
    expect(stepNoun({ kind: 'sheets', count: 1 })).toBe('the character picture');
    expect(stepNoun({ kind: 'sheets', count: 3 })).toBe('the character pictures');
    expect(stepNoun({ kind: 'pages', count: 3 })).toBe('drawing 3 pages');
    expect(stepNoun({ kind: 'pages', count: 1 })).toBe('drawing 1 page');
    expect(stepNoun({ kind: 'cover' })).toBe('the cover');
  });

  it('progressOf: "Step n of N" on the row running or next', () => {
    const p = runPlan([step('plan', 0.03, { status: 'done' }), step('pages', 0.4, { status: 'running' }), step('ready', 0)]);
    expect(progressOf(p)).toMatchObject({ index: 2, total: 3, label: 'Drawing pages' });
    expect(progressOf({ steps: p.steps.map((s) => ({ ...s, status: 'done' as const })) })).toMatchObject({ index: 3, total: 3, label: 'Done', step: null });
  });
});

describe('stored shapes', () => {
  const stored: WorkPlan = {
    id: 'wp_a',
    kind: 'run',
    status: 'paused',
    steps: [step('pages', 0.4, { count: 3, checkpoint: true, spentUsd: 0.1 }), step('ready', 0)],
    createdAt: 5,
    approvedUsd: 0.4,
    ceiling: 0.47,
    approvedAt: 6,
    stop: { reason: 'stopped', stepId: 'pages', at: 7 },
    left: { pct: 42 },
    cardId: 'card_1'
  };

  it('an older comic has no plan, and loading keeps it that way', () => {
    expect(normalizeDoc(createEmptyDoc('old')).workPlan).toBeUndefined();
  });

  it('a stored plan round-trips; junk is dropped, never guessed', () => {
    expect(normalizeWorkPlan(stored)).toEqual(stored);
    expect(normalizeDoc({ ...createEmptyDoc('d'), workPlan: stored }).workPlan).toEqual(stored);
    // A kind this build does not know is dropped (an older build reading a later kind never guesses).
    expect(normalizeWorkPlan({ ...stored, kind: 'premiere' })).toBeUndefined();
    expect(normalizeWorkPlan({ ...stored, steps: [] })).toBeUndefined();
    expect(normalizeWorkPlan({ ...stored, steps: [{ ...stored.steps[0], usd: -1 }] })).toBeUndefined();
    expect(normalizeWorkPlan({ ...stored, steps: [stored.steps[0], stored.steps[0]] })).toBeUndefined();
    const { stop: _stop, ...withoutStop } = stored;
    expect(normalizeWorkPlan({ ...stored, stop: { reason: 'nope', at: 1 } })).toEqual(withoutStop);
    expect(normalizeDoc({ ...createEmptyDoc('d'), workPlan: 'junk' as unknown as WorkPlan }).workPlan).toBeUndefined();
  });

  it('the work_plan card keeps its rows and stamp; a malformed one is dropped from its message', () => {
    const card = { type: 'work_plan' as const, id: 'card_1', planId: 'wp_a', kind: 'run' as const, steps: stored.steps, closed: 'replaced' as const };
    expect(normalizeWorkPlanCard(card)).toEqual(card);
    const doc = normalizeDoc({
      ...createEmptyDoc('d'),
      conversation: [{ id: 'm1', role: 'assistant', text: 'Here is the plan.', at: 1, cards: [card, { type: 'work_plan', id: 'bad' } as never] }]
    });
    expect(doc.conversation[0].cards).toEqual([card]);
  });

  it('the server-only work_plan op sets and clears the plan', () => {
    const doc = createEmptyDoc('d');
    const set = applyOps(doc, [{ op: 'work_plan', plan: stored }]);
    expect(set.workPlan).toEqual(stored);
    expect('workPlan' in applyOps(set, [{ op: 'work_plan', plan: null }])).toBe(false);
  });
});

describe('the book kind (KID-4: Make my comic)', () => {
  /** A Simple start's comic before the story is written: two friends without pictures, 4 pages asked. */
  const unwritten = (): ComicDoc => {
    const doc = plannedDoc();
    doc.pages = [];
    doc.planStatus = 'none';
    doc.format = { ...doc.format, pageCount: 4 };
    return normalizeDoc(doc);
  };

  it('is the comic’s own steps without "Ready to publish", the character pictures row covering one more friend', () => {
    expect(bookPlanFor(unwritten())).toEqual([
      { kind: 'plan', count: 4 },
      { kind: 'sheets', count: 2, room: BOOK_SHEET_ROOM },
      { kind: 'pages', count: 4 },
      { kind: 'cover' }
    ]);
    expect(runStepsFor(unwritten()).map((n) => n.kind)).toEqual(['plan', 'sheets', 'pages', 'cover', 'ready']);
    // Nothing to do (or a handmade book): no book either.
    const handmade = unwritten();
    handmade.handmade = {} as never;
    expect(bookPlanFor(handmade)).toEqual([]);
  });

  it('words its rows as a book', () => {
    expect(stepLabel('plan', 4, 'book')).toBe('Write the story');
    expect(stepLabel('sheets', 2, 'book')).toBe('Character pictures (2)');
    expect(stepLabel('pages', 1, 'book')).toBe('Draw 1 page');
    expect(stepLabel('cover', undefined, 'book')).toBe('Cover');
    // The run kind names the same work the same way, and the pages it plans.
    expect(stepLabel('sheets', 2)).toBe('Character pictures (2)');
    expect(stepLabel('plan', 4)).toBe('Plan 4 pages');
  });

  it('one more friend than approved fits the row’s room; two more is a grown plan', () => {
    const plan = { steps: [step('sheets', 0.04, { count: 2, room: 1 }), step('pages', 0.2, { count: 4 })] };
    expect(planGrew(plan, [{ kind: 'sheets', count: 3 }, { kind: 'pages', count: 4 }])).toBe(false);
    expect(planGrew(plan, [{ kind: 'sheets', count: 4 }, { kind: 'pages', count: 4 }])).toBe(true);
    // Pages have no room: one more page is a grown plan.
    expect(planGrew(plan, [{ kind: 'sheets', count: 2 }, { kind: 'pages', count: 5 }])).toBe(true);
    // A row without room is exactly the run kind's rule.
    expect(planGrew({ steps: [step('sheets', 0.04, { count: 2 })] }, [{ kind: 'sheets', count: 3 }])).toBe(true);
  });

  it('a picture that has to be drawn again stops what would be drawn from the old one, and nothing after that', () => {
    const at = (pages: 'todo' | 'done', cover: 'todo' | 'done') => ({
      steps: [step('sheets', 0.04, { count: 2, status: 'done' }), step('pages', 0.2, { count: 4, status: pages }), step('cover', 0.06, { status: cover }), step('ready', 0)]
    });
    const again = [{ kind: 'sheets' as const, count: 1 }];
    expect(planGrew(at('todo', 'todo'), [...again, { kind: 'pages', count: 4 }])).toBe(true);
    expect(planGrew(at('done', 'todo'), again)).toBe(true);
    expect(planGrew(at('done', 'done'), again)).toBe(false); // everything approved is drawn: the ending offers the rest
    expect(planGrew(at('done', 'todo'), [{ kind: 'cover' }])).toBe(false);
  });

  it('"Show me the pages before you draw" stops at the first paid row after the writing; with nothing to write there is none', () => {
    const steps = [step('read', 0.01), step('plan', 0.01), step('ready', 0), step('sheets', 0.04, { count: 1 }), step('pages', 0.2, { count: 4 })];
    expect(pagesFirstRow(steps)?.kind).toBe('sheets');
    expect(pagesFirstRow([step('plan', 0.01), step('pages', 0.2, { count: 4 })])?.kind).toBe('pages');
    expect(pagesFirstRow([step('sheets', 0.04), step('pages', 0.2)])).toBeUndefined();
  });

  it('an idea alone (no cast yet) still gets the hero’s picture row, so the writer’s cast is the book approved', () => {
    const idea = unwritten();
    idea.cast = [];
    const needs = bookPlanFor(idea);
    expect(needs).toEqual([
      { kind: 'plan', count: 4 },
      { kind: 'sheets', count: 1, room: BOOK_SHEET_ROOM },
      { kind: 'pages', count: 4 },
      { kind: 'cover' }
    ]);
    // Approved as offered; the writer then adds the hero and a friend: still the plan approved, not a grown one.
    const plan = { steps: needs.map((n) => step(n.kind, 0.02, { ...(n.count ? { count: n.count } : {}), ...(n.room ? { room: n.room } : {}) })) };
    const written = applyOps(idea, [
      { op: 'character', id: 'c_bo', patch: { name: 'Bo', tier: 'lead' } },
      { op: 'character', id: 'c_kit', patch: { name: 'Kit', tier: 'support' } }
    ]);
    expect(planGrew(plan, runStepsFor(written))).toBe(false);
    // The run kind keeps its own rule: no cast, no sheets row.
    expect(runStepsFor(idea).some((n) => n.kind === 'sheets')).toBe(false);
    // Once the story is written the row is the cast's own again.
    const planned = plannedDoc();
    planned.cast = [];
    expect(bookPlanFor(planned).some((n) => n.kind === 'sheets')).toBe(false);
  });

  it('scales the per-page rows for a shorter book and keeps the pictures and the cover', () => {
    const steps = [step('plan', 0.04), step('sheets', 0.06, { count: 2 }), step('pages', 0.8, { count: 8 }), step('cover', 0.1)];
    expect(scaledBookTotal(steps, 8, 4)).toBeCloseTo(0.02 + 0.06 + 0.4 + 0.1, 4);
    expect(scaledBookTotal(steps, 8, 8)).toBeCloseTo(planTotalUsd(steps), 4);
    expect(scaledBookTotal(steps, 0, 4)).toBeCloseTo(planTotalUsd(steps), 4);
  });

  it('a stored book plan round-trips with its room and its short note; junk in either is dropped', () => {
    const book: WorkPlan = {
      id: 'wp_b',
      kind: 'book',
      status: 'proposed',
      steps: [step('plan', 0.01, { count: 4 }), step('sheets', 0.04, { count: 2, room: 1, maxUsd: 0.06 }), step('pages', 0.2, { count: 4 })],
      createdAt: 1,
      short: { fits: 4 },
      cardId: 'card_b'
    };
    expect(normalizeWorkPlan(book)).toEqual(book);
    expect(normalizeWorkPlan({ ...book, short: {} })).toEqual({ ...book, short: {} });
    expect(normalizeWorkPlan({ ...book, short: { fits: 0.5 } })?.short).toEqual({});
    expect(normalizeWorkPlan({ ...book, short: 'x' })).not.toHaveProperty('short');
    const roomy = normalizeWorkPlan({ ...book, steps: [{ ...book.steps[1], room: 9 }] });
    expect(roomy?.steps[0]).not.toHaveProperty('room');
    expect(normalizeWorkPlanCard({ type: 'work_plan', id: 'card_b', planId: 'wp_b', kind: 'book', steps: book.steps })).toMatchObject({ kind: 'book' });
  });

  it('what the price was, and why it moved, rides the offer; a reason this version does not know is dropped with no harm', () => {
    const book: WorkPlan = { id: 'wp_b', kind: 'book', status: 'proposed', steps: [step('pages', 0.2, { count: 4 })], createdAt: 1, was: { usd: 0.31, reason: 'pages', n: 4 } };
    expect(normalizeWorkPlan(JSON.parse(JSON.stringify(book)))).toEqual(book);
    expect(normalizeWorkPlan({ ...book, was: { usd: 0.31, reason: 'weather' } })).not.toHaveProperty('was');
    expect(normalizeWorkPlan({ ...book, was: { usd: -1, reason: 'pages' } })).not.toHaveProperty('was');
    expect(normalizeWorkPlan({ ...book, was: { usd: 0.31, reason: 'look', n: 0.5 } })?.was).toEqual({ usd: 0.31, reason: 'look' });
    expect(normalizeWorkPlan({ ...book, was: undefined })).not.toHaveProperty('was');
  });

  it('a comic the person said has no cover gets no cover row, in either kind', () => {
    const doc = plannedDoc();
    doc.book = { ...(doc.book ?? { titlePage: false, endPage: false, backCover: 'none', firstPageRight: true, uniformTrim: true }), cover: 'none' };
    expect(runStepsFor(doc).map((n) => n.kind)).toEqual(['sheets', 'pages', 'ready']);
    expect(bookPlanFor(doc).map((n) => n.kind)).toEqual(['sheets', 'pages']);
  });

  it('the per-message hint carries a Simple start and nothing else under that name', () => {
    expect(normalizeStudioHint({ surface: 'phone', input: 'touch', viewing: 'chat', start: 'simple' })).toMatchObject({ start: 'simple' });
    expect(normalizeStudioHint({ surface: 'phone', input: 'touch', viewing: 'chat', start: 'full' })).not.toHaveProperty('start');
  });
});

describe('the style read row (STY-2: What I learned from your drawings)', () => {
  const drawing = (path: string, extra: Record<string, unknown> = {}) => ({ path, source: 'upload' as const, at: 1, w: 800, h: 1000, photo: false, ...extra });
  /** An unwritten comic whose two drawings lead. */
  const led = (): ComicDoc => {
    const doc = plannedDoc();
    doc.pages = [];
    doc.planStatus = 'none';
    doc.format = { ...doc.format, pageCount: 4 };
    doc.style = { ...doc.style, lead: 'samples', refs: [drawing('d1.png'), drawing('d2.png', { best: true })] };
    return normalizeDoc(doc);
  };

  it('opens both kinds when the server asks for it and the drawings have no read; otherwise the steps are as before', () => {
    expect(runStepsFor(led(), { styleRead: true })).toEqual([{ kind: 'read', count: 2 }, { kind: 'plan', count: 4 }, { kind: 'sheets', count: 2 }, { kind: 'pages', count: 4 }, { kind: 'cover' }, { kind: 'ready' }]);
    expect(runStepsFor(led()).map((n) => n.kind)).toEqual(['plan', 'sheets', 'pages', 'cover', 'ready']);
    expect(bookPlanFor(led(), { styleRead: true })).toEqual([
      { kind: 'read', count: 2 },
      { kind: 'plan', count: 4 },
      { kind: 'sheets', count: 2, room: BOOK_SHEET_ROOM },
      { kind: 'pages', count: 4 },
      { kind: 'cover' }
    ]);
    // The hero's picture row still comes right after the story, not after the read.
    const idea = led();
    idea.cast = [];
    expect(bookPlanFor(idea, { styleRead: true }).map((n) => n.kind)).toEqual(['read', 'plan', 'sheets', 'pages', 'cover']);
    // Drawings that do not lead: no read row.
    const notLed = led();
    notLed.style = { ...notLed.style, lead: undefined };
    expect(runStepsFor(notLed, { styleRead: true })[0].kind).toBe('plan');
  });

  it('the same drawings read before cost nothing: no row; another set is read again', () => {
    const doc = led();
    const profile = (readKey: string) => ({
      v: 1 as const, key: readKey, status: 'read' as const, at: 1, samples: [], bands: {} as never, centre: {} as never, palette: [], readKey, readAt: 2
    });
    const same = { ...doc, style: { ...doc.style, profile: profile(profileKeyOf(doc.style.refs!)) } };
    expect(runStepsFor(same, { styleRead: true })[0].kind).toBe('plan');
    const other = { ...doc, style: { ...doc.style, profile: profile('an earlier set') } };
    expect(runStepsFor(other, { styleRead: true })[0]).toEqual({ kind: 'read', count: 2 });
    // A read under way is not offered twice.
    const reading = { ...doc, style: { ...doc.style, profile: { ...profile('x'), status: 'reading' as const, leaseUntil: 9 } } };
    expect(runStepsFor(reading, { styleRead: true })[0].kind).toBe('plan');
  });

  it('words: run, book, the live line, the noun, the detail, and the checkpoint', () => {
    expect(stepLabel('read', 3)).toBe('Learn the style from your 3 drawings');
    expect(stepLabel('read', 1)).toBe('Learn the style from your drawing');
    expect(stepLabel('read', 3, 'book')).toBe('Study your drawings');
    expect(stepNoun({ kind: 'read', count: 2 })).toBe('reading your drawings');
    expect(progressOf({ steps: [step('read', 0.01, { count: 2 })] }).label).toBe('Looking at your drawings');
    const plan = { steps: [step('read', 0.01, { count: 2 }), step('plan', 0.02)] };
    expect(checkpointLabel(plan, plan.steps[1])).toBe('Show me what you learned first');
    expect(checkpointable(plan, plan.steps[0])).toBe(false);
    // A shorter book keeps the read as it is (it does not scale with the pages).
    expect(scaledBookTotal([step('read', 0.01), step('pages', 0.8, { count: 8 })], 8, 4)).toBeCloseTo(0.41, 4);
  });

  it('a drawing added before the read runs grows the plan; once read, the row is done', () => {
    const plan = { steps: [step('read', 0.01, { count: 2 }), step('plan', 0.02, { count: 4 })] };
    expect(planGrew(plan, [{ kind: 'read', count: 3 }, { kind: 'plan', count: 4 }])).toBe(true);
    expect(planGrew({ steps: [{ ...plan.steps[0], status: 'done' }, plan.steps[1]] }, [{ kind: 'read', count: 3 }, { kind: 'plan', count: 4 }])).toBe(false);
    // A run approved without a read never stops because the drawings are not read.
    expect(planGrew({ steps: [plan.steps[1]] }, [{ kind: 'read', count: 2 }, { kind: 'plan', count: 4 }])).toBe(false);
  });
});

describe('the one offer (Book card)', () => {
  const NOW = 1_800_000_000_000;
  const drawn = (p: Page): Page => ({ ...p, render: { status: 'ready', asset: { path: `u/p/${p.id}.webp`, source: 'generated', at: NOW }, history: [], updatedAt: NOW } });
  const offer = (over: Partial<WorkPlan> = {}): WorkPlan => ({
    id: 'wp_1',
    kind: 'book',
    status: 'proposed',
    cardId: 'card_1',
    createdAt: NOW,
    steps: [step('sheets', 0.08, { count: 2, room: 1 }), step('pages', 0.6, { count: 3 }), step('cover', 0.1)],
    ...over
  });
  const book: Card = { type: 'work_plan', id: 'card_1', planId: 'wp_1', kind: 'book', steps: [step('pages', 0.6, { count: 3 })] };
  const said = (id: string, cards: Card[] = [], extra: Partial<Msg> = {}): Msg => ({ id, role: 'assistant', text: 'Here.', at: NOW, ...(cards.length ? { cards } : {}), ...extra });
  const asks = (id: string): Msg => ({ id, role: 'user', text: 'What about the look?', at: NOW });
  const offered = (conversation: Msg[] = [said('a1', [book])], patch: Partial<ComicDoc> = {}): ComicDoc => ({ ...plannedDoc(), workPlan: offer(), conversation, ...patch });
  const look = (id: string, status: 'ready' | 'rendering' = 'ready') => ({
    id,
    name: `Look ${id}`,
    spec: `Look ${id} in soft pencil`,
    render: status === 'ready' ? { status, asset: { path: `u/p/${id}.webp`, source: 'generated' as const, at: NOW }, history: [] } : { status, history: [] }
  });
  const gate = (action: Gate['action']): Gate => ({ id: 'g1', action, title: 'Looks', summary: '', estimateUsd: 0.1, imageCount: 2, model: 'm', createdAt: NOW, status: 'open', reason: 'policy' }) as Gate;

  it('is open while something paid is left, and a book drawn another way ends it for every surface', () => {
    expect(offerOpen(offered())).toBe(true);
    expect(offerOpen({ ...offered(), workPlan: offer({ status: 'running' }) })).toBe(false);
    expect(offerOpen({ ...offered(), workPlan: undefined })).toBe(false);
    expect(offerOpen({ ...offered(), workPlan: offer({ steps: [step('ready', 0)] }) })).toBe(false);
    const pages = plannedDoc().pages.map(drawn);
    expect(offerOpen(offered(undefined, { pages }))).toBe(false);
    // One page short (or one that failed) is not drawn: the offer still stands.
    expect(offerOpen(offered(undefined, { pages: [...pages.slice(0, 2), plannedDoc().pages[2]] }))).toBe(true);
  });

  it('waits for nothing by itself, whatever was said before the card', () => {
    expect(offerWaits(offered())).toBeNull();
    const style = { ...plannedDoc().style, options: [look('o1'), look('o2')] };
    expect(offerWaits(offered([said('a0', [{ type: 'style_choice', id: 'sc' }]), said('a1', [book])], { style }))).toBeNull();
    // Not offered at all: nothing waits.
    expect(offerWaits({ ...offered(), workPlan: offer({ status: 'paused' }) }, { planning: true })).toBeNull();
  });

  it('waits while the pages are being written, for an old plan of work too', () => {
    expect(offerWaits(offered(), { planning: true })).toBe('writing');
    expect(offerWaits({ ...offered(), workPlan: offer({ kind: 'run' }) }, { planning: true })).toBe('writing');
  });

  it('waits while character pictures are being drawn, for the rest of a run too', () => {
    const drawing = (status: 'queued' | 'rendering' | 'ready' | 'failed') => plannedDoc().cast.map((c, i) => (i ? c : { ...c, sheet: { ...emptyRender(), status } }));
    for (const kind of ['book', 'run'] as const) {
      for (const status of ['queued', 'rendering'] as const) expect(offerWaits({ ...offered(undefined, { cast: drawing(status) }), workPlan: offer({ kind }) })).toBe('sheets');
      for (const status of ['ready', 'failed'] as const) expect(offerWaits({ ...offered(undefined, { cast: drawing(status) }), workPlan: offer({ kind }) })).toBeNull();
    }
  });

  it('the rest of a stopped book waits while a page or the cover is drawn beside it; a first book does not', () => {
    const doc = plannedDoc();
    const page = { pages: doc.pages.map((p, i) => (i ? p : { ...p, render: { ...emptyRender(), status: 'queued' as const } })) };
    const cover = { cover: { ...doc.cover, render: { ...emptyRender(), status: 'rendering' as const } } };
    for (const busy of [page, cover]) {
      expect(offerWaits({ ...offered(undefined, busy), workPlan: offer({ kind: 'run' }) })).toBe('drawing');
      expect(offerWaits({ ...offered(undefined, busy), workPlan: offer({ kind: 'book' }) })).toBeNull();
    }
  });

  it('waits for the look: its price, its drawing, then the pick; a pick or a message brings the card back', () => {
    expect(offerWaits(offered(undefined, { gate: gate({ type: 'render_style_options', count: 2 }) }))).toBe('looks');
    const base = plannedDoc().style;
    expect(offerWaits(offered(undefined, { style: { ...base, options: [look('o1', 'rendering')] } }))).toBe('looks');
    const chat = [said('a1', [book]), asks('u2'), said('a2', [{ type: 'style_choice', id: 'sc' }])];
    const options = [look('o1'), look('o2')];
    expect(offerWaits(offered(chat, { style: { ...base, status: 'drafted', options } }))).toBe('looks');
    expect(offerWaits(offered(chat, { style: { ...base, status: 'locked', name: 'Look o2', spec: options[1].spec, options } }))).toBeNull();
    expect(offerWaits(offered([...chat, asks('u3')], { style: { ...base, status: 'drafted', options } }))).toBeNull();
    // The free looks ask the same way, until one is picked.
    const free = (picked?: string): Msg[] => [said('a1', [book]), asks('u2'), said('a2', [{ type: 'style_presets', id: 'sp', presetIds: ['noir-ink'], ...(picked ? { picked } : {}) }])];
    expect(offerWaits(offered(free()))).toBe('looks');
    expect(offerWaits(offered(free('noir-ink')))).toBeNull();
  });

  it('waits for another paid question: one picture, or writing the pages again', () => {
    expect(offerWaits(offered(undefined, { gate: gate({ type: 'render_sheets', characterIds: ['c_pip'] }) }))).toBe('question');
    const rewrite: Card = { type: 'notice', id: 'n1', tone: 'info', text: 'Write the pages again?', fixes: [{ label: 'Write the pages again', free: false, action: { type: 'plan_pages', replaces: true, quotedUsd: 0.2 } }] };
    expect(offerWaits(offered([said('a1', [book]), asks('u2'), said('a2', [rewrite])]))).toBe('question');
    // The new pages landed: the card moved below the question, which asks nothing any more.
    expect(offerWaits(offered([said('a2', [rewrite]), said('a3', [book])]))).toBeNull();
    // A free chip that plans pages is no question.
    expect(offerWaits(offered([said('a1', [book]), said('a2', [], { nextSteps: [{ label: 'Plan the pages', action: { type: 'plan_pages' } }] })]))).toBeNull();
  });

  it('an old plan of work beside an open price keeps its own card and Approve', () => {
    expect(offerWaits({ ...offered(undefined, { gate: gate({ type: 'render_pages' }) }), workPlan: offer({ kind: 'run' }) })).toBeNull();
  });

  it('the face changes with what the card shows, and with nothing else', () => {
    const doc = offered();
    const face = offerFaceOf(doc);
    expect(offerFaceOf({ ...doc, conversation: [], updatedAt: NOW + 5, book: { ...(doc.book ?? { titlePage: false, endPage: false, backCover: 'none', firstPageRight: true, uniformTrim: true }), premieredAt: NOW } })).toBe(face);
    expect(offerFaceOf({ ...doc, pages: doc.pages.slice(0, 2) })).not.toBe(face);
    expect(offerFaceOf({ ...doc, style: { ...doc.style, name: 'Noir ink' } })).not.toBe(face);
    expect(offerFaceOf({ ...doc, cast: doc.cast.slice(0, 1) })).not.toBe(face);
    expect(offerFaceOf({ ...doc, book: { titlePage: true, endPage: false, backCover: 'none', firstPageRight: true, uniformTrim: true } })).not.toBe(face);
  });

  it('two offers differ by their rows, their counts, or a price past the tolerance in either direction', () => {
    const a = offer();
    expect(offerDiffers(a, { steps: a.steps.map((s) => ({ ...s, id: `${s.id}_b`, usd: s.usd * 1.05 })) })).toBe(false);
    expect(offerDiffers(a, { steps: a.steps.map((s) => ({ ...s, usd: s.usd * 1.4 })) })).toBe(true);
    expect(offerDiffers(a, { steps: a.steps.map((s) => ({ ...s, usd: s.usd * 0.5 })) })).toBe(true);
    expect(offerDiffers(a, { steps: a.steps.slice(1) })).toBe(true);
    expect(offerDiffers(a, { steps: a.steps.map((s) => (s.kind === 'pages' ? { ...s, count: 4 } : s)) })).toBe(true);
  });

  it('says once what the price was, in the reader’s own cost words, and nothing when they read the same', () => {
    const usd = (n: number) => `$${n.toFixed(2)}`;
    const share = (n: number) => `${Math.max(1, Math.round(n * 10))}% of your usage`;
    expect(wasLine({ usd: 1.9, reason: 'pages', n: 12 }, 2.6, usd)).toBe('12 pages now, so it went from $1.90 to $2.60.');
    expect(wasLine({ usd: 1.9, reason: 'characters', n: 1 }, 2.0, usd)).toBe('1 character to draw now, so it went from $1.90 to $2.00.');
    expect(wasLine({ usd: 1.9, reason: 'look' }, 1.4, usd)).toBe('With the new look it went from $1.90 to $1.40.');
    expect(wasLine({ usd: 1.9, reason: 'price' }, 2.4, share)).toBe('The price went from 19% of your usage to 24% of your usage.');
    expect(wasLine({ usd: 1.9, reason: 'pages', n: 12 }, 1.92, share)).toBeNull();
    expect(wasLine(undefined, 1.9, usd)).toBeNull();
  });
});
