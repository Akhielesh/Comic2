// Plan of work (shared/comic/workPlan.ts): derivation, the next move and every stop, as golden cases on synthetic docs.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, normalizeDoc, normalizeWorkPlan, normalizeWorkPlanCard, pageSpecHash, type ComicDoc, type Page, type WorkPlan, type WorkStep } from './doc';
import { applyOps } from './ops';
import {
  ceilingFor,
  checkpointLabel,
  checkpointable,
  nextStep,
  overCeiling,
  planMaxUsd,
  planSpentUsd,
  planTotalUsd,
  priceMoved,
  progressOf,
  runStepsFor,
  stepLabel,
  stepNoun,
  type StepFacts
} from './workPlan';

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
    expect(stepLabel('sheets', 3)).toBe('Cast sheets (3)');
    const p = runPlan([step('plan', 0.03), step('sheets', 0.1, { count: 2 }), step('pages', 0.4), step('cover', 0.05), step('ready', 0)]);
    expect(checkpointable(p, p.steps[0])).toBe(false);
    expect(checkpointable(p, p.steps[4])).toBe(false);
    expect(checkpointLabel(p, p.steps[1])).toBe('Show me the plan before drawing');
    expect(checkpointLabel(p, p.steps[2])).toBe('Show me the cast before drawing');
    expect(checkpointLabel(p, p.steps[3])).toBe('Show me the pages first');
  });

  it('stepNoun: what a row draws, for a sentence ("not enough credit for drawing 3 pages")', () => {
    expect(stepNoun({ kind: 'plan' })).toBe('the page plan');
    expect(stepNoun({ kind: 'sheets', count: 1 })).toBe('the cast sheet');
    expect(stepNoun({ kind: 'sheets', count: 3 })).toBe('the cast sheets');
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
    expect(normalizeWorkPlan({ ...stored, kind: 'book' })).toBeUndefined();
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
